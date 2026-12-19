// Saved visual loops and per-attacker-move finisher equivalents. No source scripts are rewritten.
(function(){'use strict';
const KEY='kiu.animationEdits.v1';let data,preset,revision=0;
const fighter=/^[12]:(?:[1-9]|1[01])$/,moveKey=/^[12]:(?:[1-9]|1[01]):(?:dance|\d{1,3})$/,pairKey=/^[12]:(?:[1-9]|1[01]):\d{1,3}>[12]:(?:[1-9]|1[01])$/;
// Victim blood / spark placement for a reaction state (display only; the source emission is unchanged): angle rotates each
// particle's path around where it spawned (mirrored with the victim's facing), x / y offset it in arcade units, scale sizes
// sprite and spread, track carries it with the victim's body after it spawns.
function blood(b){if(b===undefined||b===null)return null;if(typeof b!=='object')throw Error('Invalid blood settings');const n=(v,d,lo,hi,what)=>{v=v??d;if(!Number.isFinite(v)||v<lo||v>hi)throw Error('Blood '+what+' must be '+lo+' to '+hi);return v;};const o={angle:n(b.angle,0,-180,180,'angle'),x:n(b.x,0,-512,512,'offset X'),y:n(b.y,0,-512,512,'offset Y'),scale:n(b.scale,1,.1,4,'scale'),track:!!b.track};return o.angle||o.x||o.y||o.scale!==1||o.track?o:null;}
// launch: the victim flies up and off screen at this speed (native-launch.js); 0 / absent = off.
// swallow: a hole opens under the victim, who sinks into it at this speed. A reaction has at most one exit.
// ice: the victim ices over (frost climbs from the feet, native-launch.js / gl.js) at this speed; combines with an exit.
function launch(v,what='Launch'){if(v===undefined||v===null||v===0||v===false)return 0;if(!Number.isFinite(v)||v<.25||v>4)throw Error(what+' speed must be 0.25 to 4');return v;}
// next: a second victim animation (entry / frames / ranges / ticks / intro / hold + timeline extras) that starts when the
// first has played its startup and one pass of its loop. Blood, overlay and particle settings stay the reaction's.
function then(n){if(typeof n!=='object'||Array.isArray(n))throw Error('Invalid second animation');return {...spec(n),hold:n.hold!==false};}
// Frames (ticks) the first animation plays before a reaction's second animation takes over.
// frog: KI1 Orchid's No Mercy 1 frog for KI2 victims (borrowed KI1 Orchid art, catalog keys frog:160 / frog:161). The arcade's
// own victim sequence (KI1 victim trace, board/native): the magic cloud 160 frames 1-15, then the frog 161 sitting loop
// frames 1-16 without 10 (about 3.5 ticks a frame), and when the stomp lands (native-launch.js sets frogState.squash)
// the squash run 20, 17, 21, 24, 28, 31, one tick each, holding 31.
const FROG_CLOUD=15,FROG_SIT=[1,2,3,4,5,6,7,8,9,11,12,13,14,15,16],FROG_SQUASH=[20,17,21,24,28,31];
function frogPose(elapsed,squash){if(squash!==null&&squash!==undefined&&elapsed>=squash)return {key:'frog:161:0',frame:FROG_SQUASH[Math.min(FROG_SQUASH.length-1,elapsed-squash)]};if(elapsed<FROG_CLOUD*2)return {key:'frog:160:0',frame:1+(elapsed>>1)};return {key:'frog:161:0',frame:FROG_SIT[Math.floor((elapsed-FROG_CLOUD*2)*2/7)%FROG_SIT.length]};}
function length(p){const seq=KIHumiliationLoops.sequence(p);return (p.startupEnd===undefined&&p.intro?seq.startup.length:seq.startup.length+seq.loop.length)*p.ticks;}
function spec(p,reaction=false,nested=false){if(reaction&&launch(p.launch)&&launch(p.swallow,'Swallow'))throw Error('Choose one victim exit: launch or swallow');if(!p||!/^((main|\d+(?:t\d+)?|19g|frog):\d{1,3}:\d+)$/.test(p.entry)||![p.start,p.end,p.ticks,p.frames].every(Number.isInteger)||p.start<1||p.end<p.start||p.end>(p.order?.length||p.frames)||p.frames>255||p.ticks<1||p.ticks>30||typeof p.intro!=='boolean'||reaction&&(!Number.isInteger(p.reaction)||p.reaction<0||p.reaction>55))throw Error('Invalid animation/reaction settings.');const states={};if(reaction&&!nested&&p.states){if(typeof p.states!=='object'||Array.isArray(p.states))throw Error('Invalid source reaction states');for(const [id,value]of Object.entries(p.states)){if(!/^\d{1,2}$/.test(id)||+id>55)throw Error('Invalid source reaction state');states[id]=spec(value,true,true);}}if(p.name!==undefined&&(typeof p.name!=='string'||p.name.length>80))throw Error('Animation name must be at most 80 characters');return {...(p.name?{name:p.name}:{}),...(reaction?{...(['source','hide'].includes(p.overlay)?{overlay:p.overlay}:{}),...(['source','hide'].includes(p.shake)||Number.isInteger(p.shake)&&p.shake>=1&&p.shake<=255?{shake:p.shake}:{}),...(p.particles==='hide'?{particles:'hide'}:{}),...(blood(p.blood)?{blood:blood(p.blood)}:{}),...(!nested&&Object.keys(states).length?{states}:{})}:{}),entry:p.entry,start:p.start,end:p.end,ticks:p.ticks,frames:p.frames,intro:p.intro,...KIHumiliationLoops.extras(p,p.frames),...(reaction?{reaction:p.reaction,hold:p.hold!==false,...(launch(p.launch)?{launch:launch(p.launch)}:{}),...(launch(p.swallow,'Swallow')?{swallow:launch(p.swallow,'Swallow')}:{}),...(launch(p.swallow,'Swallow')&&p.hideHole?{hideHole:true}:{}),...(launch(p.ice,'Ice')?{ice:launch(p.ice,'Ice')}:{}),...(p.frog===true?{frog:true}:p.next?{next:then(p.next)}:{})}:{} )};}
function validate(d){if(d?.version!==1||!d.loops||!d.reactions||Array.isArray(d.loops)||Array.isArray(d.reactions))throw Error('Expected a version 1 animation edits file.');const out={version:1,loops:{},reactions:{}};for(const [key,p]of Object.entries(d.loops)){if(!moveKey.test(key))throw Error('Invalid move key.');out.loops[key]=spec(p);}for(const [key,p]of Object.entries(d.reactions)){if(!pairKey.test(key))throw Error('Invalid finisher pairing.');const parsed=key.split('>')[1].split(':').map(Number),max=parsed[0]===1?(parsed[1]===11?48:54):(parsed[1]===11?54:56);if(p.frog&&parsed[0]!==2)throw Error('The Orchid frog reaction is for KI2 victims.');if(p.reaction>=max||Object.entries(p.states||{}).some(([id,value])=>+id>55||value.reaction>=max))throw Error('Reaction is unavailable for this victim.');out.reactions[key]=spec(p,true);}return out;}
function load(){if(!data){try{data=validate(JSON.parse(localStorage.getItem(KEY)));}catch{data={version:1,loops:{},reactions:{}};}}return data;}
function commit(next){next=validate(next);localStorage.setItem(KEY,JSON.stringify(next));data=next;revision++;}
function bundled(group,key){preset??=validate(globalThis.KIAnimationEditDefaults||{version:1,loops:{},reactions:{}});const p=preset[group]?.[key];return p?{...p}:null;}
function local(group,key){const p=load()[group]?.[key];return p?{...p}:null;}
function get(group,key){const saved=local(group,key);if(saved)return saved;const p=bundled(group,key),match=group==='loops'&&/^2:(10|[1-9]):dance$/.exec(key),legacy=match&&p&&KIHumiliationLoops.local?.(match[1]);return legacy?{entry:p.entry,frames:p.frames,...legacy}:p;}
function effective(){bundled('loops','');const saved=load();const keys=new Set([...Object.keys(preset.loops),...Object.keys(saved.loops)]);return {version:1,loops:Object.fromEntries([...keys].map(key=>[key,get('loops',key)])),reactions:{...preset.reactions,...saved.reactions}};}
function set(group,key,p){const d=load();commit({...d,[group]:{...d[group],[key]:p}});}
function remove(group,key){const d=load(),next={...d[group]};delete next[key];commit({...d,[group]:next});}
function identity(a){return a.definition.game+':'+a.definition.type;}
function pair(a,v){return identity(a)+':'+(a.editMove??a.read(0x1E))+'>'+identity(v);}
// Same-game finishers play exactly as the original arcade game: finisher reaction edits apply only
// to cross-play, except KI1 Eyedol, who had no original finishers.
function crossOnly(a,v){return a.definition.game!==v.definition.game||(a.definition.game===1&&a.definition.type===11);}
function reaction(a,v,context={}){const owner=context.actors?.slice(0,2).includes(a)?a:context.actors?.[a.ownerIndex??a.read(0x54)]||a;if(!crossOnly(owner,v))return null;const key=pair(owner,v),preview=v.previewFinisherEdit;if(preview?.key===key)return preview.spec;return get('reactions',key);}
function start(actor,id){actor.editMove=id;actor.moveAnimationEdit=get('loops',identity(actor)+':'+id);delete actor.animationEditPose;actor.editElapsed=0;}
function clear(actor){delete actor.editDanceState;delete actor.moveAnimationEdit;delete actor.animationEditPose;actor.editElapsed=0;}
// Whether a source reaction shakes the screen at all (its first shake pattern, 0 for none): played once, unseen, in a scratch
// training world on the victim's own definition, cached per fighter and reaction. A 'sync' edited reaction only shakes when
// its source would.
const sourceShakeCache=new Map();
function sourceShake(definition,id){
 const key=definition.game+':'+definition.type+':'+id;if(sourceShakeCache.has(key))return sourceShakeCache.get(key);let kind=0;
 try{const w=new KINativeWorld([definition,definition],{training:true,match:{introFrames:0}});for(let f=0;f<4;f++)w.step([0,0]);
  const emit=w.emit.bind(w);w.emit=events=>{for(const e of events)if(e.kind==='screen-shake'&&!kind)kind=e.ticks||3;return emit(events);};
  KINativeReactions.start(w.actors[1],id,w.actors[0]);for(let f=0;f<480&&!kind&&!w.errors.some(Boolean);f++)w.step([0,0]);}
 catch{kind=3;}
 sourceShakeCache.set(key,kind);return kind;
}
// fight load (native-test.js): check the source reactions an attacker's edited finishers use on this victim, ahead of the fight
function warmShakes(attacker,victim){const head=attacker.game+':'+attacker.type+':',tail='>'+victim.game+':'+victim.type;for(const [key,p]of Object.entries(effective().reactions))if(key.startsWith(head)&&key.endsWith(tail)&&(p.shake??'sync')==='sync'&&!p.launch&&!p.swallow)for(const q of [p,...Object.values(p.states||{})])sourceShake(victim,q.reaction);}
function tick(actor){
 let p,elapsed;if(actor.finisherDeath?.started&&actor.finisherDeath.custom){p=actor.finisherDeath.custom;elapsed=actor.finisherDeath.elapsed||0;actor.finisherDeath.elapsed=elapsed+1;}
 else if(actor.humiliationDance||(actor.definition.game===1&&actor.finisherBank===17&&actor.definition.reactionCount>49&&actor.read(0x34,2)===actor.definition.reaction(49).animation)){const d=actor.humiliationDance||(actor.editDanceState||={elapsed:0});if(d.editRevision!==revision){d.editSpec=get('loops',identity(actor)+':dance');d.editRevision=revision;}p=d.editSpec;elapsed=actor.humiliationDance?Math.max(0,d.elapsed-1):d.elapsed++;}
 else if(actor.moveAnimationEdit){p=actor.moveAnimationEdit;elapsed=actor.editElapsed++;}
 if(!p){delete actor.animationEditPose;return;}
 if(p.frog){const f=frogPose(elapsed,actor.frogState?.squash);actor.animationEditPose={...f,frog:true,overlay:'hide',particles:p.particles||'source',blood:p.blood||null};return;}
 const outer=p;if(p.next){const first=length(p);if(elapsed>=first){elapsed-=first;p=p.next;}}
 const count=Math.floor(elapsed/p.ticks),seq=KIHumiliationLoops.sequence(p),duration=p.startupEnd===undefined&&p.intro?seq.startup.length:seq.startup.length+seq.loop.length,frame=p.hold&&count>=duration?seq.loop.at(-1):KIHumiliationLoops.frame(p,elapsed);actor.animationEditPose={key:p.entry,frame,second:p!==outer,overlay:outer.overlay||'sync',particles:outer.particles||'source',blood:outer.blood||null};
 // Screen shake (shake): the source reaction's own shakes (VM op 25) fire on its hidden timeline, often well after the edited
 // animation has landed. 'sync' (default) holds them (native-vm.js) and shakes once as the edited animation reaches its last
 // frame (not for launch / swallow exits); a frame number shakes on that frame; 'source' keeps the original's; 'hide' none.
 const fd=actor.finisherDeath;if(fd?.started&&fd.custom===outer&&!fd.editShook){const mode=outer.shake??'sync';
  if(typeof mode==='number'?frame===mode:mode==='sync'&&!outer.launch&&!outer.swallow&&(!outer.next||p===outer.next)&&count>=duration-1){fd.editShook=true;const ticks=fd.sourceShake||(typeof mode==='number'?3:sourceShake(actor.definition,outer.reaction));if(ticks)actor.events.push(Object.freeze({kind:'screen-shake',ticks,game:actor.definition.game}));}}
}
function hasFor(ch){const id=ch.game+':'+ch.type;return Object.keys(effective().loops).some(k=>k.startsWith(id+':'))||Object.keys(effective().reactions).some(k=>k.endsWith('>'+id));}
function assetsFor(ch,catalog){const id=ch.game+':'+ch.type,all=[...Object.entries(effective().loops).filter(([k])=>k.startsWith(id+':')).map(([,p])=>p),...Object.entries(effective().reactions).filter(([k])=>k.endsWith('>'+id)).map(([,p])=>p)];return [...new Set(all.flatMap(p=>[p,...Object.values(p.states||{})]).flatMap(p=>p.next?[p,p.next]:[p]).flatMap(p=>[p.entry,layerKey(p.entry)]).flatMap(key=>(catalog.entries.get(key)?.runtimeFrames||catalog.entries.get(key)?.frames||[]).filter(f=>f?.asset).map(f=>f.asset)))];}
// the layer drawn over an animation (its second section): native-test.js draws it in place of the source reaction's own layer
function layerKey(entry){const [bank,id]=String(entry).split(':');return bank+':'+id+':1';}
globalThis.KIAnimationEdits=Object.freeze({layerKey,warmShakes,blood,length,frogPose,FROG_SQUASH,get,local,bundled,set,remove,validate,spec,identity,pair,reaction,crossOnly,start,clear,tick,hasFor,assetsFor,get revision(){return revision;},export:()=>JSON.stringify(effective(),null,2),import:text=>commit(validate(JSON.parse(text)))});
})();
