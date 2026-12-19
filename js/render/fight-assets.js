// Exact URL manifests for both art modes, all animation/effect sections and the selected palettes.
(function(){
 'use strict';
 function manifest(fighters,mode="both",{additive=true}={}){
  const assets=new Map();
  for(const fighter of fighters){
   const ch=fighter.ch,color=fighter.color||0;
   for(const [meta,original]of [[fighter.meta,false],[fighter.meta1,true]]){
    const m=fighter.original===undefined?mode:fighter.original?'original':'upscale';   // per fighter (native-test.js data.art1x)
    if(!meta || (m === "upscale" && original) || (m === "original" && !original))continue;
    const base=original?ch.dir.replace('_4x',''):ch.dir,costume=original?ch.costumeDir(color).replace('_4x',''):ch.costumeDir(color);
    for(const animation of meta.anims)for(const g of animation.frames){
     if(!g||!g.file||!g.w)continue;
     if(!additive&&g.blend==='add')continue;
     if(g.asset){assets.set(g.asset,{url:g.asset});continue;}   // frames the meta points elsewhere (e.g. 4X metas' additive frames at their 1x source)
     const file=original?g.file:g.file.replace(/\.png$/,'.webp'),dir=g.blend==='add'?base:costume,url='arcade/'+dir+'/'+file;
     assets.set(url,{url,fallback:dir===base?undefined:'arcade/'+base+'/'+file});
     // Shadow/additive draw flags can select the base palette even for an ordinary frame.
     if(dir!==base)assets.set('arcade/'+base+'/'+file,{url:'arcade/'+base+'/'+file});
    }
   }
  }
  return [...assets.values()];
 }
 globalThis.KITextureAssets=Object.freeze({manifest,preload:(cache,fighters,options={})=>cache.preload(manifest(fighters,options.mode),options)});
})();
