// KI2 8800C2CC / C308 / C32C / C390 / C314 -> 88016354 / 88016368.
// Disk pixels are prepared before fighting; source sector counters and animation bindings remain live.
(function(){'use strict';
const BASE=0x880164D8,STRIDE=0x58;
function describe(actor,opcode,a,b,context={}){
 const image=actor.definition.image,target=opcode===0x8F||opcode===0xA7?context.opponent:actor;if(!target)throw Error('KI2 art stream requires target');
 const type=opcode===0x8E||opcode===0x8F?a:target.read(0),table=opcode===0x43?image.u32(0x880163B4+a*4):image.u32(0x8800C37C+b*4),effect=(table-BASE)/STRIDE;
 if(!Number.isInteger(effect)||effect<0||effect>12||type<1||type>11)throw Error('Invalid source KI2 stream '+JSON.stringify({opcode,a,b,type,table}));
 const p=table+(type-1)*8;return {target,type,effect,lba:image.u32(p),sectors:image.u16(p+4)};
}
function bind(target,request,context){
 const bank=globalThis.KINativeKI2StreamArt?.banks[request.type+':'+request.effect];if(!bank||!context.sceneState)return;
 const all=context.sceneState.ki2ArtBindings||=(Object.create(null)),ownerType=target.read(0),bindings=all[ownerType]||=(Object.create(null));
 for(const section of bank.sections)bindings[section.id]={type:request.type,effect:request.effect};
}
function request(actor,opcode,a,b,context={}){
 const r=describe(actor,opcode,a,b,context),target=r.target;if(target.definition.game!==2)return;
 // 88016354: +40 / +4C = 887FEA2C, the round-start rate (not the halved KO clock 887FEA28)
 const rate=context.rates??context.sceneState?.finalKO?.normalRate??actor.definition.baseRates;target.write(0x40,4,rate);target.write(0x4C,4,rate);
 if(context.artStreamingEnabled===false)return r;
 target.write(0xE8,4,r.lba);if(r.sectors){target.write(-0x1C4,2,r.sectors);target.write(-0x1C2,1,1);target.write(-0x1C1,1,45);target.ki2PendingStream={type:r.type,effect:r.effect};bind(target,r,context);}
 context.onArtStream?.({...r,target:target===actor?'self':'opponent',opcode,a,b});return r;
}
function tick(actor,context={}){
 if(actor.definition.game!==2)return;const remaining=actor.read(-0x1C4,2);if(!remaining)return;const limit=actor.read(-0x1C1)===255?10000:actor.read(-0x1C1),count=Math.min(remaining,limit);actor.write(-0x1C4,2,remaining-count);actor.write(-0x1A4,4,actor.read(-0x1A4,4)+count*512);actor.write(0xE8,4,actor.read(0xE8,4)+count);actor.write(-0x1C2,1,0);
}
function frames(actor,animation,section,sceneState){
 const type=actor.read(0)>11?actor.read(0x55):actor.read(0),data=globalThis.KINativeKI2StreamArt,binding=sceneState?.ki2ArtBindings?.[type]?.[animation];
 if(binding)return data?.banks[binding.type+':'+binding.effect]?.sections.find(s=>s.id===animation&&s.section===section)?.frames||[];
 // Art is resident before the round. A uniquely referenced typed chunk can be resolved during the script's
 // stream-request/animation-change boundary without substituting a resident idle placeholder.
 const candidates=(data?.requests?.[type]||[]).map(key=>data.banks[key]?.sections.find(s=>s.id===animation&&s.section===section)?.frames).filter(Boolean);
 return candidates.length===1?candidates[0]:null;
}
// a layer (section) found in exactly one of the fighter's own banks (type:effect), for a resident animation with no stream
// binding: KI2 Glacius's win pose 136 keeps its hand mist in 5:1, while his resident layer table answers every id with the ring
function own(actor,animation,section){const type=actor.read(0)>11?actor.read(0x55):actor.read(0),data=globalThis.KINativeKI2StreamArt;if(!data)return null;const found=[];for(let effect=0;effect<13;effect++){const s=data.banks[type+':'+effect]?.sections.find(s=>s.id===animation&&s.section===section);if(s)found.push(s.frames);}return found.length===1?found[0]:null;}
function asset(frame,palette,resolved=true){return resolved&&frame.colorIndexed&&frame.previewPalette===palette?frame.previewAsset:frame.asset;}
function assets(types){const data=globalThis.KINativeKI2StreamArt;if(!data||!types.length)return [];const keys=new Set(),palettes=new Set([86,...types.map(t=>6*(t-1)+1)]);for(const type of types){for(let effect=0;effect<13;effect++)keys.add(type+':'+effect);for(const key of data.requests?.[type]||[])keys.add(key);}const frames=[...keys].flatMap(key=>data.banks[key]?.sections.flatMap(s=>s.frames.filter(f=>f?.asset))||[]).concat(types.flatMap(type=>Object.values(data.residentSecondary?.[type]||{}).flatMap(frames=>frames.filter(f=>f?.asset))));return [data.paletteAsset,...new Set(frames.flatMap(f=>f.colorIndexed&&palettes.has(f.previewPalette)?[f.asset,f.previewAsset]:[f.asset]))];}
globalThis.KINativeArtStreamKI2=Object.freeze({describe,request,tick,frames,own,asset,assets});
})();
