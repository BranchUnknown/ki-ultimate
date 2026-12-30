// Two-tier texture cache: decoded fight assets stay pinned in RAM; GPU residency has a separate LRU budget.
(function(){
 'use strict';
 class Textures {
  constructor(gl,budgetMB=256,ramMB=1024){
   this.gl=gl;this.map=new Map();this.budget=budgetMB*1048576;this.ramBudget=ramMB*1048576;
   this.bytes=0;this.ramBytes=0;this.inflight=0;this.queue=[];this.requests=0;this.decodes=0;this.uploads=0;this.packs=typeof KITexturePacks==='undefined'?null:new KITexturePacks(()=>this.requests++);
   this.artDimensions=new Map();this.dimensionWarnings=new Set();
  }
  entry(url,fallback){
   let e=this.map.get(url);
   if(!e){e={url,fallback,tex:null,bitmap:null,size:0,pins:0,dead:false,queued:false,wanted:false,promise:null,failed:false};this.map.set(url,e);}
   else {if(fallback)e.fallback=fallback;this.map.delete(url);this.map.set(url,e);}
   return e;
  }
  async dimensions(url){
   const art=url.split('?')[0].match(/(?:^|\/)arcade\/art\/(.+)$/)?.[1];if(!art)return null;
   if(/^stage_thumbs\/|^kinst2?\/stages\/\d+\/bg_\d+\./.test(art))return [320,240];
   if(/^kinst2?\/fighters\/ramps\.png$/.test(art))return [48,14];
   if(/^portraits_4x\/ki[12]_/.test(art))return art.startsWith('portraits_4x/ki1_')?[176,184]:[256,256];
   if(/^portraits_src\/ki[12]_/.test(art))return art.startsWith('portraits_src/ki1_')?[44,46]:[64,576];
   if(/^portraits_src2\/ki2_/.test(art))return [64,64];
   const slash=art.lastIndexOf('/');if(slash<0)return null;
   const dir=art.slice(0,slash),file=art.slice(slash+1).replace(/\.webp$/i,'.png');
   const base=dir.replace(/\/fighters_c\d+(?=_4x\/|\/)/,'/fighters').replace(/_4x(?=\/)/,'')
    .replace(/^native-additive\/ki([12])\/(\d\d_[^/]+)$/,(_match,game,fighter)=>'kinst'+(game==='2'?'2':'')+'/fighters/'+fighter);
   if(!/^(?:kinst2?\/(?:fighters|finishers|effects|stage_actors|stage_particles)(?:\/|$)|native-additive\/)/.test(base))return null;
   if(!this.artDimensions.has(base))this.artDimensions.set(base,(async()=>{
    const result=new Map();
    try{
     this.requests++;const response=await fetch('arcade/art/'+base+'/meta.json');if(!response.ok)return result;
     const collect=value=>{
      if(Number.isInteger(value.w)&&value.w>0&&Number.isInteger(value.h)&&value.h>0)
       for(const name of [value.file,value.indexFile])if(typeof name==='string')result.set(name.replace(/\.webp$/i,'.png'),[value.w,value.h]);
      for(const child of Object.values(value))if(child&&typeof child==='object')collect(child);
     };
     collect(await response.json());
    }catch(error){/* Some legacy art has no metadata. */}
    return result;
   })());
   const size=(await this.artDimensions.get(base)).get(file),scale=dir.includes('_4x')?4:1;
   return size?size.map(n=>n*scale):null;
  }
  validateDimensions(e,url,bitmap){
   const size=e.dimensions;if(!size||bitmap.width*size[1]===bitmap.height*size[0])return true;
   e.rejectedDimensions=true;
   if(!this.dimensionWarnings.has(url)){
    const warning='Skipped replacement texture '+url+' ('+bitmap.width+'×'+bitmap.height+'). Expected the proportions of '+size.join('×')+'.';
    console.warn(warning);if(!this.dimensionWarnings.size)this.onWarning?.(warning);
    this.dimensionWarnings.add(url);
   }
   bitmap.close();return false;
  }
  async ensure(e){
   if(e.bitmap)return true;if(e.promise)return e.promise;if(e.failed)return false;
   e.promise=(async()=>{
    this.inflight++;
    try{
     e.dimensions??=await this.dimensions(e.url);
     const candidates=[];
     for(const url of [e.url,e.fallback].filter(Boolean)){candidates.push(url);if(url.endsWith('.webp'))candidates.push(url.slice(0,-5)+'.png');}
     let bitmap=null;
     // Direct Stream: frames decoded from the arcade disk image (js/render/direct-stream.js); others fall back to files
     const decode=async (url,source)=>{
      if(!source)return null;
      try{const decoded=await createImageBitmap(source,{premultiplyAlpha:'premultiply',colorSpaceConversion:'none'});this.decodes++;
       return this.validateDimensions(e,url,decoded)?decoded:null;
      }catch(error){return null;}
     };
     const loose=async (url,modified=false)=>{
      try{this.requests++;const response=await fetch(url,modified?{cache:'no-cache'}:undefined);return response.ok?await response.blob():null;}catch(error){return null;}
     };
     const urls=[...new Set(candidates)],triedLoose=new Set(),DS=globalThis.KIDirectStream;
     for(const url of urls){
      bitmap=await decode(url,globalThis.KITextureSource?.blob(url));if(bitmap)break;
      if(this.packs?.preferLoose?.(url)){triedLoose.add(url);bitmap=await decode(url,await loose(url,true));if(bitmap)break;}
     }
     if(!bitmap){
      if(DS?.covers(e.url)&&!DS.has(e.url))await DS.load([e.url]);
      bitmap=await decode(e.url,DS?.image(e.url));
     }
     if(!bitmap)for(const url of urls){
      bitmap=await decode(url,this.packs?.blob(url));
      if(!bitmap&&!triedLoose.has(url))bitmap=await decode(url,await loose(url));
      if(bitmap)break;
     }
     if(!bitmap){e.failed=true;e.failedAt=performance.now();e.retries=(e.retries||0)+1;if(!e.tex)e.tex=false;return false;}
     if(e.dead){bitmap.close();return false;}
     e.bitmap=bitmap;e.size=bitmap.width*bitmap.height*4;this.ramBytes+=e.size;
     if(e.wanted&&!e.tex&&!e.queued){e.queued=true;this.queue.push(e);}
     this.trimRam(e);return true;
    }finally{this.inflight--;}
   })();
   try{return await e.promise;}finally{e.promise=null;}
  }
  upload(e){
   if(e.tex)return e.tex;if(!e.bitmap||e.dead)return null;
   // Eviction may free a texture used by an accumulated quad; submit that batch first.
   this.gl.flush();e.tex=this.gl.texture(e.bitmap);e.tex.url=e.url;this.bytes+=e.size;this.uploads++;   // url: the bitmap behind a texture can be found again (cosmetic head tracking)
   if(e.dimensions){e.tex.pixelW=e.tex.w;e.tex.pixelH=e.tex.h;[e.tex.w,e.tex.h]=e.dimensions;}
   this.trim(e);return e.tex;
  }
  // up to max uploads a frame, and no more once budgetMs of main-thread time went on them: a burst of big frames arriving
  // together used to cost one long frame; now it spreads over a few (decoding itself is already off the main thread)
  pump(max=6,budgetMs=2.5){
   const t0=performance.now();
   for(let i=0;i<max&&this.queue.length;i++){const e=this.queue.shift();e.queued=false;if(!e.dead&&e.bitmap&&!e.tex)this.upload(e);if(performance.now()-t0>budgetMs)break;}
   this.trim();this.trimRam();
  }
  // a failed fetch is tried again after a while (a flaky server, a file that appeared since), three times at most
  retry(e){if(!e.failed||e.rejectedDimensions||e.retries>=3||performance.now()-e.failedAt<5000)return false;e.failed=false;if(e.tex===false)e.tex=null;return true;}
  get(url){
   const e=this.entry(url);e.wanted=true;
   if(e.tex)return e.tex;if(e.failed&&!this.retry(e))return false;if(e.bitmap)return this.upload(e);
   this.ensure(e);return null;
  }
  prefetch(url){
   const e=this.entry(url);e.wanted=true;if(e.tex||(e.failed&&!this.retry(e)))return;
   if(e.bitmap){if(!e.queued){e.queued=true;this.queue.push(e);}}else this.ensure(e);
  }
  has(url){return !!this.map.get(url)?.tex;}
  decoded(url){return !!this.map.get(url)?.bitmap;}
  async preload(assets,{progress=()=>{},concurrency=6,upload=true}={}){
   const unique=new Map();for(const asset of assets){const spec=typeof asset==='string'?{url:asset}:asset;if(!unique.has(spec.url))unique.set(spec.url,spec);}
   const entries=[...unique.values()].map(spec=>this.entry(spec.url,spec.fallback));for(const e of entries)e.pins++;
   let released=false,complete=0,index=0,decodedBytes=entries.reduce((n,e)=>n+(e.bitmap?e.size:0),0),lastReport=-Infinity;const missing=[];
   const release=()=>{if(released)return;released=true;for(const e of entries)e.pins--;this.trimRam();};
   const report=()=>{const now=performance.now();if(complete!==entries.length&&now-lastReport<50)return;lastReport=now;progress({complete,total:entries.length,bytes:decodedBytes});};
   let releasePacks;try{
    // Direct Stream: one disk read per fighter / costume instead of its texture pack; only the frames it does not
    // decode (additive previews, other art) still come from files, fetched one by one
    const DS=globalThis.KIDirectStream;if(DS?.enabled)await DS.load(entries.map(e=>e.url));
    report();if(this.packs)releasePacks=await this.packs.load(entries.filter(e=>!e.bitmap&&!globalThis.KITextureSource?.blob(e.url)&&!(DS?.enabled&&DS.covers(e.url))).map(e=>e.url));await Promise.all(Array.from({length:Math.min(concurrency,entries.length)},async()=>{
     for(;;){const n=index++;if(n>=entries.length)break;const e=entries[n],decoded=!!e.bitmap;if(!await this.ensure(e)){if(!e.rejectedDimensions)missing.push(e.url);}else if(!decoded)decodedBytes+=e.size;complete++;report();}
    }));
    if(missing.length)throw new Error('Could not preload '+missing.length+' fight textures. First missing asset: '+missing[0]);
    // Keep as much of the set GPU-resident as fits. Every other frame remains decoded and immediately uploadable.
    // upload:false (fighter-warm.js): decode only, so a background warm-up never stalls the current screen on GPU uploads
    let warm=0,deadline=performance.now()+4;
    if(upload)for(const e of entries){if(warm+e.size>this.budget)continue;this.upload(e);warm+=e.size;
     if(performance.now()>=deadline){if(globalThis.scheduler?.yield)await scheduler.yield();else await new Promise(resolve=>setTimeout(resolve,0));deadline=performance.now()+4;}
    }
    return {urls:new Set(entries.map(e=>e.url)),bytes:entries.reduce((n,e)=>n+e.size,0),release};
   }catch(error){release();throw error;}finally{releasePacks?.();}
  }
  dropMatching(re){
   this.gl.flush();for(const [url,e]of this.map){re.lastIndex=0;if(!re.test(url))continue;
    if(e.tex){this.gl.free(e.tex);this.bytes-=e.size;e.tex=null;}
    if(!e.pins){if(e.bitmap){e.bitmap.close();this.ramBytes-=e.size;e.bitmap=null;}e.dead=true;this.map.delete(url);}
   }
  }
  trim(protect){
   if(this.bytes<=this.budget)return;this.gl.flush();
   for(const e of this.map.values()){if(this.bytes<=this.budget)break;if(e===protect||!e.tex)continue;this.gl.free(e.tex);this.bytes-=e.size;e.tex=null;}
  }
  trimRam(protect){
   if(this.ramBytes<=this.ramBudget)return;
   for(const [url,e]of this.map){if(this.ramBytes<=this.ramBudget)break;if(e===protect||e.pins||!e.bitmap||e.queued)continue;
    e.bitmap.close();this.ramBytes-=e.size;e.bitmap=null;if(!e.tex&&!e.promise){e.dead=true;this.map.delete(url);}
   }
  }
  // Back on the main menu: let go of the decoded frames the last fights left behind (down to ramMB) and of the empty
  // entries (no texture, image or load), so memory doesn't climb fight after fight. The next fight decodes what it needs again.
  relax(ramMB=192){const keep=this.ramBudget;this.ramBudget=ramMB*1048576;try{this.trimRam();}finally{this.ramBudget=keep;}
   for(const [url,e]of this.map)if(!e.tex&&!e.bitmap&&!e.promise&&!e.pins&&!e.queued){e.dead=true;this.map.delete(url);}
  }
 }
 globalThis.KITextures=Textures;
})();
