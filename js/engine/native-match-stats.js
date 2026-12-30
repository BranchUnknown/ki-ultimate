// Ultimate presentation statistics, kept outside original actor RAM and gameplay RNG.
(function(){'use strict';
// Stats for Nerds (js/ui/nerd-stats.js), per side, beside the results-screen counters above. Definitions:
// docs/match-stats.md. Combos here are the same ones COMBOS counts: 2 or more hits.
const NAMES=['two','triple','super','hyper','brutal','master','awesome','blaster','monster','king','killer','ultra','ultimate'];
const extra=()=>({comboDamage:0,autoDamage:0,comboHits:0,landed:0,broken:0,throws:0,supers:0,parries:0,lead:0,names:Object.fromEntries(NAMES.map(n=>[n,0]))});
const nameOf=r=>r.ultimate?'ultimate':r.ultra?'ultra':r.count<3?'two':NAMES[Math.min(r.count,12)-2];   // the announcer's own ladder: 3 Triple .. 12+ Killer
const BREAK_WINDOW=60;   // frames after a combo closed in which a breaker still belongs to it
// KI2 supers: the moves whose every command needs super meter (motion step ED). They count as they start, because a few never
// spend it (Gargos's, Spinal's 97, Fulgore's 34, Orchid's 31). Anything else that spends it (super breakers) counts as it spends.
const superMoves=new WeakMap();
function supers(definition){let set=superMoves.get(definition);if(!set){const free=new Set();set=new Set();for(const entry of new KINativeInputs(definition).list(0))for(const motion of entry.motions)if(!motion.unavailable)(motion.steps.some(s=>s.op===0xED)?set:free).add(motion.move);for(const id of free)set.delete(id);superMoves.set(definition,set);}return set;}
const side=()=>({damage:0,hits:0,blocked:0,projectiles:0,combos:0,bestHits:0,bestDamage:0,manual:0,auto:0,juggle:0});
class Stats{
 constructor(){this.reset();}
 reset(){this.sides=[side(),side()];this.active=[null,null];this.lastCombo=[null,null];
  this.extra=[extra(),extra()];this.recent=[null,null];this.throwing=[false,false];this.spending=[false,false];this.steps=0;this.fightFrames=0;this.ultimateSeen=false;}
 // add (n = 1) or take back (n = -1) a finished combo
 file(i,r,n){const d=this.extra[i];if(r.hits<2)return;d.comboHits+=n*r.hits;d.comboDamage+=n*r.damage;d.autoDamage+=n*r.auto;if(!r.broken){d.landed+=n;d.names[nameOf(r)]+=n;}}
 refile(i,r,change){this.file(i,r,-1);Object.assign(r,change);this.file(i,r,1);}
 close(i){const c=this.active[i];if(c){this.lastCombo[i]={hits:c.hits,damage:c.damage};const r=this.recent[i]={hits:c.hits,count:c.count,damage:c.damage,auto:c.auto,ultra:c.ultra,broken:c.broken,ultimate:c.ultimate,frame:this.steps};this.file(i,r,1);}if(c?.hits>=2){const s=this.sides[i];s.combos++;s.bestHits=Math.max(s.bestHits,c.hits);s.bestDamage=Math.max(s.bestDamage,c.damage);for(const kind of c.kinds)if(kind in s)s[kind]++;}this.active[i]=null;}
 comboPayout(i,damage){
  this.sides[i].damage+=damage;
  const c=this.active[i];if(c){c.damage+=damage;if(c.bank)c.auto+=Math.round(damage*c.bankAuto/c.bank);}
 }
 // a move starts: it may count as one throw and one super
 move(i,actor,id){if(i>1)return;this.throwing[i]=this.spending[i]=false;if(actor?.definition.game===2&&!actor.customFighter&&supers(actor.definition).has(id))this.superMove(i);}
 throwLanded(i){if(i<2&&!this.throwing[i]){this.throwing[i]=true;this.extra[i].throws++;}}
 superMove(i){if(i<2&&!this.spending[i]){this.spending[i]=true;this.extra[i].supers++;}}
 // the super just counted became something else within its first frames (its meter is given back)
 superTaken(i){if(this.spending[i]){this.spending[i]=false;this.extra[i].supers--;}}
 // side broke the other fighter's combo (also right after its last hit, once the combo has closed)
 breaker(i){const o=i^1,c=this.active[o],r=this.recent[o];this.extra[o].broken++;if(c)c.broken=true;else if(r&&!r.broken&&this.steps-r.frame<=BREAK_WINDOW)this.refile(o,r,{broken:true});}
 hit(hit,world){const i=hit.contact.ownerIndex;if(hit.parried&&hit.contact.victimIndex<2)this.extra[hit.contact.victimIndex].parries++;if(i!==0&&i!==1)return;const s=this.sides[i];s.damage+=Math.max(0,hit.damage.before-hit.damage.after);if(hit.blocked||hit.absorbed){s.blocked++;return;}
  s.hits++;if(hit.contact.actorIndex>1||hit.contact.customShot)s.projectiles++;
  if(hit.chipOnly)return;
  if(!hit.tracking?.continued)this.close(i);
  const c=this.active[i]||={hits:0,damage:0,kinds:new Set(),count:0,auto:0,bank:0,bankAuto:0,ultra:false,broken:false,ultimate:false};const loss=Math.max(0,hit.damage.before-hit.damage.after);c.hits++;c.damage+=loss;c.count=Math.max(c.count,hit.combo?.count??c.hits);if(world?.sceneState.ultra)c.ultra=true;
  const auto=this.isAuto(hit,world?.actors[i]);if(auto)c.auto+=loss;
  // Blitz Bubble Damage pays a combo out at its end: remember how much of it auto-doubles banked
  const bank=world?.actors[hit.contact.victimIndex]?.bubbleBank;if(bank&&bank.owner===world.actors[i]){const add=bank.count>1?Math.max(0,bank.damage-c.bank):bank.damage;if(bank.count<=1)c.bankAuto=0;c.bank=bank.damage;if(auto)c.bankAuto+=add;}
  if(hit.tracking?.continued&&hit.tracking.kind)c.kinds.add(hit.tracking.kind);
 }
 // An auto-double's own hits. The move record is used, not tracking.kind: that one keeps the last button press, and a CPU
 // fighter starts combo moves without one.
 isAuto(hit,owner){if(hit.contact.actorIndex>1||hit.contact.customShot)return false;const custom=hit.contact.customAttack;if(custom)return /^auto.?double/i.test(custom.move?.name||'');
  return owner?owner.breakerAttack?.kind==='auto':hit.tracking?.kind==='auto';}
 // the health gap, the fight clock and an Ultimate's combo (the engine names it when its finisher ends)
 observe(world){const m=world.match,scene=world.sceneState,health=world.actors.slice(0,2).map(a=>m.health(a));this.steps++;
  for(let i=0;i<2;i++)this.extra[i].lead=Math.max(this.extra[i].lead,health[i]-health[i^1]);
  if(m.phase==='fight'&&!scene.ultra&&!scene.finisher&&world.actors[0].read(0x54,2)&&world.actors[1].read(0x54,2))this.fightFrames++;
  this.ultimate(scene);}
 ultimate(scene){const u=scene.ultimateCombo;if(!u||this.ultimateSeen)return;this.ultimateSeen=true;const c=this.active[u.side],r=this.recent[u.side];if(c)c.ultimate=true;else if(r)this.refile(u.side,r,{ultimate:true});}
 tick(actors,finished=false,world=null){if(world&&!world.training&&!finished)this.observe(world);else if(world)this.ultimate(world.sceneState);for(let i=0;i<2;i++)if(finished||!(actors[i^1].read(0x2D)||(actors[i^1].read(0x2C)&16)||(actors[i^1].definition.game===2&&actors[i^1].read(-0x181))))this.close(i);}
 comboDamage(i,count){
  const active=this.active[i],previous=this.lastCombo[i];
  if(count!==undefined&&previous?.hits===count&&active?.hits!==count)return previous.damage;
  return active?.damage??previous?.damage??null;
 }
 // Everything the Stats for Nerds page shows. Health in life-bar units (a full bar = 120); null = this fighter's game does
 // not have it. Reads only.
 details(world){
  const defs=world.definitions,cross=defs[0].game!==defs[1].game,seconds=this.fightFrames/60,unit=n=>n/256;
  const sides=this.sides.map((s,i)=>{
   const d=this.extra[i],custom=!!world.actors[i].customFighter,ki2=defs[i].game===2,holds=ki2&&!cross&&!custom,combos=s.combos;
   return {damage:unit(s.damage),comboDamage:unit(d.comboDamage),comboShare:s.damage?d.comboDamage/s.damage:null,averageCombo:combos?unit(d.comboDamage)/combos:null,
    manualDamage:unit(d.comboDamage-d.autoDamage),autoDamage:unit(d.autoDamage),dps:seconds?unit(s.damage)/seconds:null,
    combos,comboHits:d.comboHits,landed:d.landed,broken:d.broken,success:d.landed+d.broken?d.landed/(d.landed+d.broken):null,
    throws:holds&&globalThis.KINativeGrabs?.THROW_MOVES[defs[i].type]?.length?d.throws:null,supers:ki2?d.supers:null,parries:holds&&!world.players?.[i]?.sack?d.parries:null,
    health:unit(world.match.health(world.actors[i])),lead:unit(d.lead),names:{...d.names}};});
  return {seconds,sides};
 }
 snapshot(actors){return this.sides.map((s,i)=>({...s,score:actors[i].read(0xB4,4)>>>0}));}
}
Stats.NAMES=Object.freeze(NAMES);
globalThis.KINativeMatchStats=Stats;
})();
