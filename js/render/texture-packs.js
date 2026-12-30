// Indexed image bundles: compressed images retain their formats, but avoid thousands of HTTP round trips.
(function(){
 'use strict';
 class Packs {
  constructor(onRequest=()=>{}){this.cache=new Map();this.references=new Map();this.onRequest=onRequest;}
  async load(urls){
   const dirs=new Set(urls.map(url=>url.slice(0,url.lastIndexOf('/'))));
   for(const dir of dirs)this.references.set(dir,(this.references.get(dir)||0)+1);
   await Promise.all([...dirs].map(dir=>{
    if(this.cache.has(dir))return this.cache.get(dir);
    const promise=(async()=>{
     try{
      this.onRequest();const r=await fetch(dir+'/textures.kipack',{cache:'no-cache'});if(!r.ok)return null;
      const blob=await r.blob(),prefix=new DataView(await blob.slice(0,8).arrayBuffer());
      if(prefix.byteLength!==8||prefix.getUint32(0,true)!==0x5054494B)return null;
      const length=prefix.getUint32(4,true);if(length>blob.size-8||length>16*1048576)return null;
      const index=JSON.parse(await blob.slice(8,8+length).text());
      for(const entry of Object.values(index))if(!Array.isArray(entry)||entry.length!==3||!Number.isInteger(entry[0])||!Number.isInteger(entry[1])||entry[0]<0||entry[1]<1||entry[0]+entry[1]>blob.size-8-length)return null;
      return {blob,index,base:8+length,preferLoose:r.headers?.get('X-KI-Loose-Textures')==='1'};
     }catch(error){return null;}
    })();
    this.cache.set(dir,promise);promise.then(pack=>this.cache.set(dir,pack));return promise;
   }));
   let released=false;return ()=>{if(released)return;released=true;for(const dir of dirs){const n=this.references.get(dir)-1;if(n){this.references.set(dir,n);}else{this.references.delete(dir);this.cache.delete(dir);}}};
  }
  blob(url){
   const slash=url.lastIndexOf('/'),pack=this.cache.get(url.slice(0,slash));if(!pack||!pack.index)return null;
   const entry=pack.index[url.slice(slash+1)];return entry?pack.blob.slice(pack.base+entry[0],pack.base+entry[0]+entry[1],entry[2]):null;
  }
  preferLoose(url){return !!this.cache.get(url.slice(0,url.lastIndexOf('/')))?.preferLoose;}
 }
 globalThis.KITexturePacks=Packs;
})();
