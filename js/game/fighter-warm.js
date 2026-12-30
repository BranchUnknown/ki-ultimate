// Silent fighter warm-up: as soon as a fighter is chosen on the character select (colour list or locked in), its
// art metadata, program image, streamed finisher banks and fight textures start loading in the background, so the
// VS / loading screen finds most of it already decoded. One slot per side; a new pick or colour replaces the old
// warm-up. Leases only pin the frames: the fight's own preload takes them over, then releaseAll() unpins these.
(function(){
'use strict';
const texts=new Map(),slots=[null,null];
// art meta.json text, shared with the fight loader (native-test.js) so it is fetched once
function text(url){
 if(!texts.has(url))texts.set(url,fetch(url,{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.text();}).catch(e=>{texts.delete(url);throw e;}));
 return texts.get(url);
}
function cached(url){return texts.get(url)||null;}
const json=url=>text(url).then(t=>JSON.parse(t));
// give the select screen its frame first
const idle=()=>new Promise(resolve=>globalThis.requestIdleCallback?requestIdleCallback(()=>resolve(),{timeout:500}):setTimeout(resolve,50));
const original=(app,ch,color)=>app.originalArt?app.originalArt(ch,color|0):!!app.art1x;   // per fighter (main.js)
function keyOf(app,ch,color){return [ch.game,ch.type,ch.dir,color|0,original(app,ch,color)?1:0,app.artSource?.()||'',app.nativeTesting?1:0].join(':');}
async function assets(app,ch,color,slot){
 const [meta,meta1]=await Promise.all([json('arcade/'+ch.dir+'/meta.json'),json('arcade/'+ch.dir.replace('_4x','')+'/meta.json')]);
 if(slot.dead)return null;
 const art1x=original(app,ch,color),fighter={ch,color,meta,meta1,original:art1x},mode=art1x?'original':'upscale';
 if(!app.nativeTesting)return KITextureAssets.manifest([fighter],mode);   // classic fight (fight.js): its own manifest
 const list=[...KITextureAssets.manifest([fighter],mode,{additive:false}),...(globalThis.KINativeAdditive?.manifest([fighter])||[])];
 const data=globalThis.KINativeFighterData;
 if(data){data.program(ch.game).catch(()=>{});
  if(ch.game===1){const art=await data.streamedArt(1,ch.type,art1x).catch(()=>null);
   for(const bank of art?.costumes?.[String(color|0)]||[])for(const f of bank.frames)if(f?.asset)list.push(f.asset);}
 }
 if(ch.game===2&&globalThis.KINativeArtStreamKI2)list.push(...KINativeArtStreamKI2.assets([ch.type]));
 // every streamed KI2 bank of the fighter (native-test.js finisherBanks 'ki2' / secondBanks) and its resident secondaries
 const streams=globalThis.KINativeKI2StreamArt;
 if(ch.game===2&&streams){for(const bank of Object.values(streams.banks).filter(b=>b.type===ch.type))for(const section of bank.sections)for(const f of section.frames)if(f?.asset)list.push(f.asset);
  for(const frames of Object.values(streams.residentSecondary?.[ch.type]||{}))for(const f of frames)if(f?.asset)list.push(f.asset);}
 // custom finisher reactions / loops this fighter plays (Finisher Reaction Editor and its bundled defaults)
 if(globalThis.KIAnimationCatalog&&globalThis.KIAnimationEdits?.hasFor(ch)){const catalog=await KIAnimationCatalog.load(ch,color|0).catch(()=>null);if(slot.dead)return null;if(catalog)list.push(...KIAnimationEdits.assetsFor(ch,catalog));}
 return list;
}
function release(side){const slot=slots[side];if(!slot)return;slot.dead=true;slot.lease?.release();slots[side]=null;}
function warm(app,side,ch,color,concurrency=2){
 if(!ch||!app?.tex)return;const key=keyOf(app,ch,color);if(slots[side]?.key===key)return;
 release(side);const slot={key,lease:null,dead:false};slots[side]=slot;
 slot.promise=(async()=>{
  await idle();if(slot.dead)return;
  const list=await assets(app,ch,color,slot);if(!list||slot.dead)return;
  // low concurrency, decode only: the select screen keeps animating while this runs; the fight uploads to the GPU
  // (the VS screen asks for more: only its clips play then)
  const lease=await app.tex.preload(list,{concurrency,upload:false});
  if(slot.dead)lease.release();else slot.lease=lease;
 })().catch(()=>{});   // silent: the fight loader reports any real failure
}
function releaseAll(){release(0);release(1);}
// tests: settle the running warm-ups; which sides hold a lease
function settled(){return Promise.all(slots.map(s=>s?.promise)).then(()=>slots.map(s=>!!s?.lease));}
globalThis.KIFighterWarm=Object.freeze({warm,release,releaseAll,settled,text,cached,keyOf});
})();
