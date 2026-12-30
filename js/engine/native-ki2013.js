// Rules of Killer Instinct (2013) for the fighters that come from it (native-custom-fighter.js packs): throws, combo and
// counter breakers, counter hits, armor and shadow counters, recaptures, flip-outs, staggers, wall splats, quick get-ups
// and Instinct. A pack's moves carry the data (frames, damage and traits from the game's own tables); a pack without it
// plays as before. Optional everywhere: other engine files reach it as globalThis.KINative2013?.
(function(){
 'use strict';
 // Two buttons of one strength, in the game's own terms (LP+LK throw, MP+MK counter, HP+HK Instinct).
 const PAIRS=['QPQK','MPMK','FPFK'],MASKS=[9,18,36];
 const ROLES=['breaker','counter','shadowCounter','instinct'];
 const BREAK_LOCK=180,BAIT_LOCK=240,TECH=7,GAUGE=100;
 // per CPU level, in thousandths: break a hit of a combo, tech a throw, answer a block with a shadow counter
 const CPU={breaks:[4,12,30,60,100,150],tech:[50,150,300,450,650,850],counters:[0,10,30,60,100,160],throws:[20,50,90,130,170,210],baits:[0,0,8,16,30,50]};
 const STATE=['customMode','customModeLeft','customStock','customRefill'];
 const FIELDS=['customJumpedIn','customHeld','customStagger','customFlip','customSplat','customFell','customDown','customFloored','customSinks','customReel','customLying','customAloft','customHard','customTouched','customAsk','customParried','customArmorUsed','customShow','customFlipSafe','customInstinctOn','customCooldown','customStop'];

 // ---- Data ----
 function whole(value,least,most){return Number.isInteger(value)&&value>=least&&value<=most;}
 // The move fields this file reads, checked and copied from moves.json.
 function moveData(move,length,reject){
  const range=value=>Array.isArray(value)&&value.length===2&&value.every(n=>whole(n,1,length))&&value[0]<=value[1];
  if(move.role!==undefined&&!ROLES.includes(move.role))reject('unknown role.');
  const out={role:move.role};
  for(const key of ['armor','parry','invincible','projectileProof'])if(move[key]!==undefined){
   if(!range(move[key]))reject(key+' must be a range of its frames.');
   out[key]=Object.freeze([...move[key]]);
  }
  if(move.throw!==undefined){
   // air: it comes out by its own input; against "air": it takes only somebody off the ground
   const t=move.throw;
   if(!t||!range(t.frames)||!Number.isFinite(t.reach)||t.reach<0||t.reach>200)reject('throw needs frames and a reach.');
   if(t.against!==undefined&&(t.against!=='air'||t.air!==true))reject('throw can only be against "air", in a move with an input of its own (air).');
   out.throw=Object.freeze({frames:[...t.frames],reach:t.reach,air:t.air===true,against:t.against});
  }
  // tracks: its hits stand on the opponent, wherever he is (the game's boxes "relative to opponent"): true, or {box [x, y, width, height] in
  // pixels from his feet, ground (true: it stays on the floor under him)}
  if(move.tracks!==undefined&&move.tracks!==false){
   const t=move.tracks===true?{}:move.tracks,box=t?.box??[-36,-80,72,80];
   if(!t||typeof t!=='object'||!Array.isArray(box)||box.length!==4||!box.every(value=>Number.isFinite(value)&&Math.abs(value)<=400)||!(box[2]>0&&box[3]>0))reject('tracks must be true, or have a box of [x, y, width, height].');
   out.tracks=Object.freeze({box:Object.freeze([...box]),ground:t.ground!==false});
  }
  if(move.hold!==undefined){
   const h=move.hold;
   if(!h||!Number.isFinite(h.distance)||h.distance<0||h.distance>200||h.until!==undefined&&!whole(h.until,1,length)||h.swap!==undefined&&!range(h.swap)||h.height!==undefined&&!(h.height>=0&&h.height<=120))reject('hold needs a distance.');
   // (keep: its blows do not let go of him, "most" of them, and one more is the move named "then")
   if(h.keep!==undefined&&!(whole(h.keep?.most,1,20)&&typeof h.keep.then==='string'))reject('hold.keep needs how many blows at most, and the move after them.');
   out.hold=Object.freeze({distance:h.distance,until:h.until??length,swap:h.swap,height:h.height??0,rise:h.rise,walk:h.walk??0,go:h.go===true,keep:h.keep&&Object.freeze({most:h.keep.most,then:h.keep.then})});
  }
  if(move.bait!==undefined&&!whole(move.bait,1,length))reject('bait must be one of its frames.');
  out.bait=move.bait??length;
  if(move.stagger!==undefined&&!whole(move.stagger,1,300))reject('stagger must be 1 to 300 frames.');
  out.stagger=move.stagger;
  // flash: the first frames of a shadow move, for which that game holds everything still: no startup in its tables counts them, and most of its
  // CPU's combos into such a move are only in time without them.
  if(move.flash!==undefined&&!whole(move.flash,1,length-1))reject('flash must be fewer frames than the move has.');
  out.flash=move.flash;
  for(const key of ['recapture','flipOut','wallSplat','unblockable','hard','jumpCancel'])out[key]=move[key]===true;
  if(move.counterHit!==undefined&&!(move.counterHit&&whole(move.counterHit.damage,1,120)&&whole(move.counterHit.stun??0,0,60)))reject('counterHit needs damage and extra stun.');
  out.counterHit=move.counterHit&&Object.freeze({damage:move.counterHit.damage,stun:move.counterHit.stun??0});
  if(move.into!==undefined&&typeof move.into!=='string')reject('into must name a follow-up move.');
  out.intoName=move.into;
  if(move.levels!==undefined&&!(Array.isArray(move.levels)&&move.levels.length&&move.levels.length<=3&&move.levels.every(name=>typeof name==='string')))reject('levels must name up to three follow-up moves.');
  out.levelNames=move.levels;
  // after: only out of these moves (a target combo)
  if(move.after!==undefined&&!(Array.isArray(move.after)&&move.after.length&&move.after.every(name=>typeof name==='string')))reject('after must name moves.');
  out.after=move.after&&Object.freeze([...move.after]);
  if(move.tongue!==undefined&&!(move.tongue&&range(move.tongue.frames)&&Number.isFinite(move.tongue.reach)))reject('tongue needs frames and a reach.');
  out.tongue=move.tongue&&Object.freeze({frames:[...move.tongue.frames],reach:move.tongue.reach,rise:move.tongue.rise??0,gain:move.tongue.gain??0});
  return Object.assign(out,stateData(move,length,reject));
 }
 // Modes and stock (see "Modes and stock" below), as a move names them.
 const MODE=/^[^!\s]/,isMode=name=>typeof name==='string'&&MODE.test(name)&&name!=='instinct';
 const amounts=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length>0&&Object.values(value).every(n=>whole(n,1,99));
 function stateData(move,length,reject){
  const {mode,setMode,charge}=move,out={};
  if(mode!==undefined){
   if(!Array.isArray(mode)||!mode.length||!mode.every(name=>typeof name==='string'&&MODE.test(name.replace(/^!/,''))))reject('mode must list modes: a name, or "!" and a name.');
   out.mode=Object.freeze([...mode]);
  }
  if(setMode!==undefined){
   if(setMode!==''&&!isMode(setMode))reject('setMode must name a mode (not instinct), or be empty to leave it.');
   out.setMode=setMode;
  }
  if(move.modeFrames!==undefined){
   if(!setMode||!whole(move.modeFrames,1,3600))reject('modeFrames must be 1 to 3600 frames of the mode it sets.');
   out.modeFrames=move.modeFrames;
  }
  if(move.modeAt!==undefined){
   if(!whole(move.modeAt,1,length))reject('modeAt must be one of its frames.');
   out.modeAt=move.modeAt;
  }
  for(const key of ['needs','spends','gives'])if(move[key]!==undefined){
   if(!amounts(move[key]))reject(key+' must be amounts of stock, each 1 to 99.');
   out[key]=Object.freeze({...move[key]});
  }
  if(charge!==undefined){
   if(!charge||!whole(charge.from,1,length)||!whole(charge.max,1,600)||charge.into!==undefined&&typeof charge.into!=='string')reject('charge needs a frame to wait on, the most frames it waits and a follow-up move.');
   out.charge=Object.freeze({from:charge.from,max:charge.max,intoName:charge.into});
  }
  return out;
 }
 // Of the whole pack: modes {start}, the mode every round begins in, and stock {name: {max, start, refill}}; refill: frames until
 // one more comes back. airJumps: how many of the airJump moves one time in the air has room for.
 function packState(data,bad){
  const {modes,stock,airJumps}=data,out={};
  if(airJumps!==undefined&&!whole(airJumps,1,9))bad('airJumps must be 1 to 9.');
  if(modes!==undefined&&!(modes&&typeof modes==='object'&&(modes.start===undefined||isMode(modes.start))))bad('modes.start must name a mode (not instinct).');
  if(stock!==undefined&&!(stock&&typeof stock==='object'&&!Array.isArray(stock)))bad('stock must name the things that are counted.');
  for(const [name,entry] of Object.entries(stock??{})){
   if(!entry||!whole(entry.max,1,99)||!whole(entry.start??0,0,entry.max)||entry.refill!==undefined&&!whole(entry.refill,1,3600))bad('stock '+name+' needs a max of 1 to 99, a start up to that, and refill frames of 1 to 3600 if any.');
   out[name]=Object.freeze({max:entry.max,start:entry.start??0,refill:entry.refill??0});
  }
  return {startMode:modes?.start??'',stock:Object.freeze(out),airJumps:airJumps??1};
 }
 // What is wrong with a move once all of them are known. (move: its name, for the import tools, which leave such a move out)
 function fault(move,detail){throw Object.assign(Error('Invalid standalone fighter move data. '+move.name+': '+detail),{move:move.name});}
 // Names are looked up once all moves are known. A mode nothing leads into is a mistake in the pack, not a move that never comes out.
 function finishState(pack){
  const known=new Set(['instinct',pack.startMode,...pack.moves.map(move=>move.setMode)]);
  for(const move of pack.moves){
   const fail=detail=>fault(move,detail);
   for(const name of move.mode||[])if(!known.has(name.replace(/^!/,'')))fail('no move sets the mode '+name.replace(/^!/,'')+'.');
   for(const key of ['needs','spends','gives'])for(const [name,amount] of Object.entries(move[key]||{})){
    const {max}=pack.stock[name]||{};
    if(!max)fail(key+' names '+name+', which the pack does not count.');
    if(amount>max)fail(key+' asks for '+amount+' of '+name+', of which there are at most '+max+'.');
   }
   // what it takes it also needs
   if(move.spends)move.needs=Object.freeze(Object.fromEntries([...new Set([...Object.keys(move.needs||{}),...Object.keys(move.spends)])].map(name=>[name,Math.max(move.needs?.[name]||0,move.spends[name]||0)])));
   // (a move that is over before its clip is cut short on that frame)
   if(move.setMode!==undefined||move.gives)move.modeAt??=move.active[0]?.[0]??move.settle?.at??move.length;
   if(move.charge){
    const {from,max,intoName}=move.charge,into=pack.moves.find(other=>other.followUp&&other.name===intoName);
    if(intoName!==undefined&&!into)fail('no follow-up move named '+intoName);
    if(move.active.some(([first,last])=>from>=first&&from<=last))fail('charge must wait on a frame that does not hit.');
    move.charge=Object.freeze({from,max,into});
   }
  }
 }
 // Instinct: {name, frames, clip (an animation), effects}. Its moves are named by "again" ("againAir" off the ground); "trap":
 // the again move is not played, its projectile is left standing where the fighter is, one at a time (Sadira's webs). "assist": its projectile
 // comes in on its own instead (Rash's bike), and with "mount" it takes him along when it reaches him. "uses": times a match.
 function instinctData(data,moves,animationFor,lengths,bad){
  if(data===undefined)return null;
  const key=animationFor(data?.action);
  if(!data||typeof data.name!=='string'||!whole(data.frames,60,3600)||!lengths.get(key))bad('instinct needs a name, its frames and an animation.');
  const share=(name,least,most,other)=>{const value=data[name]??other;if(!(Number.isFinite(value)&&value>=least&&value<=most))bad('instinct '+name+' is out of range.');return value;};
  const named=key=>{
   if(data[key]===undefined)return null;
   const found=moves.find(move=>move.followUp&&move.name===data[key]);
   if(!found)bad('instinct: no follow-up move named '+data[key]);
   return found;
  };
  const again=named('again'),againAir=named('againAir'),trap=data.trap===true,assist=data.assist===true;
  if((trap||assist)&&!again?.phases.some(phase=>phase.projectiles.length))bad('instinct: a trap or an assist needs a projectile.');
  if(data.uses!==undefined&&!whole(data.uses,1,9))bad('instinct uses must be 1 to 9.');
  return Object.freeze({name:data.name,frames:data.frames,key,freeze:share('freeze',0,120,45),stun:share('stun',0,30,0),kv:share('kv',0,1,1),cost:share('cost',0,1,1),drain:share('drain',0,1,0),
   heal:share('heal',0,60,0),jumpCancel:data.jumpCancel===true,anytime:data.anytime===true,gift:share('gift',0,10000,0),again,againAir,trap,assist,uses:data.uses??2,cooldown:share('cooldown',0,3600,120),atOnce:data.atOnce===true});
 }
 function finishLoad(pack){
  const named=(move,name)=>pack.moves.find(other=>other.followUp&&other.name===name)||fault(move,'no follow-up move named '+name);
  for(const move of pack.moves){
   if(move.intoName)move.into=named(move,move.intoName);
   if(move.hold?.keep)move.lastly=named(move,move.hold.keep.then);
   if(move.throw&&!move.into)fault(move,'a throw needs the follow-up move it leads into.');
   if(move.levelNames)move.levels=move.levelNames.map(name=>named(move,name));
   for(const phase of move.phases){
    for(const [from,to] of [['off','into'],['bounce','hitInto']])if(phase.ride?.[from])phase.ride[to]=named(move,phase.ride[from]);
    for(const shot of phase.projectiles)if(shot.mount!==undefined)shot.board=named(move,shot.mount);
   }
  }
  finishState(pack);
  pack.roles={};
  for(const move of pack.moves)if(move.role&&!move.cancel)pack.roles[move.role]||=move;
  pack.throws=pack.moves.filter(move=>move.throw&&!move.followUp&&!move.throw.air);
  pack.modern=!!(pack.roles.breaker||pack.roles.instinct||pack.throws.length);
 }

 // ---- Fighters' states ----
 const health=actor=>actor.read(0x54,2),height=actor=>actor.read(0x98,4)|0,reacting=actor=>!!(actor.read(0x2C)&16);
 function notice(world,side,text){(world.sceneState.notices||=[])[side]={text,frame:world.t};}
 // Let go of a reaction (or a block): standing, on the ground, nothing left of the hit.
 function free(actor){
  grounded(actor);
  actor.script=0;actor.timer=0;actor.ended=false;actor.reactionTiming=null;actor.reactionFrozen=false;
  actor.write(0x60,4,0);actor.write(0x2E,2,0);actor.write(0x2C,1,actor.read(0x2C)&~31);
  actor.write(0x84,2,0);actor.write(0x7E,2,0);actor.write(0x28,2,0);
  if(actor.definition.game===2)actor.write(-0x181,1,0);
  actor.write(0x2D,1,0);
  resetCombo(actor);
  delete actor.customStagger;delete actor.customHeld;delete actor.customFell;delete actor.customReel;delete actor.customAloft;delete actor.customFloored;delete actor.customSinks;
 }
 function grounded(actor){
  const at=height(actor);
  if(at)actor.write(0x0C,4,(actor.read(0x0C,4)|0)-at);
  actor.write(0x98,4,0);actor.write(0x10,4,0);actor.write(0x3C,2,0);
  actor.write(0x2C,1,actor.read(0x2C)&~2);
 }
 function resetCombo(victim){victim.write(0x90,1,0);victim.customKV=0;victim.customComboCap=0;victim.customJuggleLock=0;}
 // One of the pack's KI2 hit records played on the other fighter without a contact.
 function react(world,victimSide,recordId,frames){
  const victim=world.actors[victimSide],attacker=world.actors[victimSide^1];
  const record=attacker.definition.hitRecord(recordId).slice();
  const mapping=KINativeReactionMap.map(attacker,victim,record[0],{...world.context(victimSide),owner:attacker,ownerSide:victimSide^1});
  world.pool.clear(victimSide);
  KINativeReactions.start(victim,mapping.id,attacker,mapping);
  victim.reactionTiming=frames?{numerator:frames,denominator:27}:mapping.timing||null;
  if(!frames)KINativeHitImpulse.apply(attacker,victim,record,{actorIndex:victimSide^1,comboCount:0,cameraDirection:world.cameraDirection,sceneState:world.sceneState,arenaKind:world.options.arenaKind,fixedLine:true});
  else{victim.write(0x84,2,0);victim.write(0x7E,2,0);}
 }
 function stagger(world,side,frames){
  const actor=world.actors[side];
  grounded(actor);react(world,side,3,frames);
  actor.customStagger=world.t+frames;
 }

 // A finisher has parts in which nothing hits for a while: he reels on until the next blow and does nothing of his own.
 function keep(world,side,frames){
  const actor=world.actors[side];
  grounded(actor);delete actor.customStagger;delete actor.customReel;
  react(world,side,3,frames);
 }

 // ---- Modes and stock ----
 // A mode is a stance, a form or a weapon out: "setMode" enters one, "mode" keeps a move to it ("!name": to outside it). Stock is
 // what a fighter keeps count of: "needs", "spends", "gives". Both start afresh every round (reset).
 const modeOf=actor=>actor.customMode??actor.customFighter?.startMode??'';
 const stockOf=(actor,name)=>actor.customStock?.[name]??actor.customFighter?.stock[name]?.start??0;
 function inMode(actor,names){
  const now=modeOf(actor);let asked=false,found=false;
  for(const name of names){
   const out=name[0]==='!',mode=out?name.slice(1):name,on=mode==='instinct'?actor.customInstinctOn>0:mode===now;
   if(out&&on)return false;
   if(!out){asked=true;found||=on;}
  }
  return found||!asked;
 }
 // "instead": a move given up for this one, whose stock comes back.
 function allowed(actor,move,instead){
  if(move.mode&&!inMode(actor,move.mode))return false;
  for(const name in move.needs)if(stockOf(actor,name)+(instead?.spends?.[name]||0)<move.needs[name])return false;
  return true;
 }
 function count(actor,amounts,sign){
  for(const name in amounts){
   const most=actor.customFighter.stock[name].max;
   (actor.customStock||={})[name]=Math.max(0,Math.min(most,stockOf(actor,name)+sign*amounts[name]));
  }
 }
 const take=(actor,move)=>count(actor,move.spends,-1),giveBack=(actor,move)=>count(actor,move.spends,1);
 // The move for a role: in a fighter with modes there can be one for each.
 function roleMove(actor,name){
  const pack=actor.customFighter,first=pack.roles[name];
  return !first||allowed(actor,first)?first:pack.moves.find(move=>move.role===name&&!move.cancel&&allowed(actor,move));
 }
 // Each simulated frame: a mode with a time of its own runs out, stock comes back, and the move under way does what it does.
 function tick(actor){
  const pack=actor.customFighter;
  if(!pack)return;
  if(actor.customModeLeft!==undefined&&--actor.customModeLeft<=0){delete actor.customMode;delete actor.customModeLeft;}
  for(const name in pack.stock){
   const {max,refill}=pack.stock[name];
   if(!refill)continue;
   const waited=actor.customRefill||={};
   waited[name]=stockOf(actor,name)>=max?0:(waited[name]||0)+1;
   if(waited[name]>=refill){waited[name]=0;count(actor,{[name]:1},1);}
  }
  const attack=actor.customAttack,move=attack?.move;
  if(!move||attack.changed||move.setMode===undefined&&!move.gives||attack.frame<move.modeAt)return;
  attack.changed=true;
  count(actor,move.gives,1);
  if(move.setMode===undefined)return;
  delete actor.customModeLeft;
  if(move.setMode)actor.customMode=move.setMode;else delete actor.customMode;
  if(move.modeFrames)actor.customModeLeft=move.modeFrames;
 }

 // ---- Buttons ----
 // The strength (0 to 2) of a two-button press of one strength in the last few frames, 'mixed', or null.
 function pairPressed(history,ages){
  for(let age=0;age<=ages;age++){
   const word=history.at(age);
   if(word===null||word===undefined)break;
   const fresh=word>>>16&63;
   if(!fresh)continue;
   let pressed=0;
   for(let back=0;back<=3;back++){const entry=history.at(age+back);if(entry===null||entry===undefined)break;pressed|=entry>>>16&63;}
   const found=MASKS.flatMap((mask,strength)=>(pressed&mask)===mask&&fresh&mask?[strength]:[]);
   if(found.length)return {strength:found.length===1?found[0]:'mixed',age};
  }
  return null;
 }

 // ---- Combo breakers ----
 function breakable(world,side){
  const actor=world.actors[side],opponent=world.actors[side^1],state=world.sceneState;
  return !!health(actor)&&reacting(actor)&&!actor.customHeld&&opponent.read(0x8D)>0&&!state.ultra&&!state.finisher&&!state.ringOut;
 }
 function breaking(world,side,context,asked){
  const actor=world.actors[side],opponent=world.actors[side^1],move=roleMove(actor,'breaker'),state=world.sceneState;
  if(!move||!breakable(world,side))return;
  const pressed=pairPressed(world.histories[side],Math.min(12,actor.customSlack||0));
  if(!pressed&&!asked||pressed&&world.t-pressed.age<=(actor.customPress??-1))return;
  if(pressed)actor.customPress=world.t-pressed.age;
  if(KINativeBreaker.locked(state,side,world.t))return;
  if(baited(actor,opponent,{...context,sceneState:state,frameCounter:world.t}))return;
  const window=KINativeBreaker.windowFor(actor,opponent,{...context,hitstop:true});
  if(asked&&!window)return;
  const right=window&&(asked||window.any||context.blitzEasyBreakers||pressed.strength===window.strength);
  if(!right){
   KINativeBreaker.feedback(context,false,KINativeBreaker.attackFor(opponent),!window?'no-window':pressed.strength==='mixed'?'mixed':'strength',pressed.strength==='mixed'?null:pressed.strength);
   KINativeBreaker.fail(actor,context,window?'strength':'timing');
   return;
  }
  (state.breakerTargets||=[])[side]={kind:window.kind,strength:window.strength};
  KINativeBreaker.begin(actor,{...context,opponent});
  if(opponent.customAttack)KINativeCustomFighter.end(opponent);
  world.pool.clear(side^1);
  free(actor);
  KINativeCustomFighter.begin(world,side,move);
  opponent.write(0x8D,1,0);
  react(world,side^1,26);
  opponent.customFlip=world.t;
  fill(actor,15);
 }
 // The counter breaker: any breaker tried against it fails, locks its user out for four seconds and leaves them open.
 // Reached from every kind of breaker (native-breaker.js, native-world.js).
 function baited(victim,attacker,context){
  const attack=attacker?.customAttack,state=context.sceneState;
  if(attack?.move.role!=='counter'||attack.frame>attack.move.bait||!state)return false;
  const side=context.actorIndex??context.side??0,frame=context.frameCounter||0;
  (state.lockouts||=[])[side]={reason:'counter',frame,until:frame+BAIT_LOCK};
  victim.events.push({kind:'breaker-lockout',side,reason:'counter',ticks:BAIT_LOCK});
  (state.notices||=[])[side^1]={text:'Counter Breaker',frame};
  victim.customBaited=true;
  return true;
 }

 // ---- Moves that answer to two buttons ----
 const RISE=21;   // frames the KI2 fighter underneath takes from the ground to his feet
 const WAKE=20;   // and so many before that game's get-up is over its row has hurt boxes again (from frame 32 of 51)
 // His fall looks for the ground at one command of its script (0A: "lower than so many pixels, go on there"; 0B: "back a picture until he is
 // down"). Somebody who is down before that has yet to go through the pictures ahead of it, one a frame, or he would be late getting up.
 function falling(actor){
  const {image}=actor.definition;
  for(let at=actor.script,i=0;i<16;i++,at+=2)if(!image.u8(at)){
   const op=image.u8(at+1),low=image.u8(at+2),high=image.u8(at+3),to=at+7-(at+3&3);
   if(op===0x0A&&high>=0xC0&&image.u8(to+3)===0x88)return true;
   if(op===0x0B&&low>=2&&low<=16&&!(low&1)&&high<16)return i>0;
  }
  return false;
 }
 // Off their feet in a combo: auto-doubles and linkers need an opponent who stands (one from this game: the KI2 cast is kept
 // standing instead), so only what juggles or puts them back on their feet goes on.
 // (launched or thrown down he is off them from that blow on, whether his fall has begun or not)
 const lifted=victim=>!!victim.customFighter?.modern&&reacting(victim)&&(height(victim)>0||!!victim.customDown);
 const reaches=(victim,move)=>!move.cancel||move.recapture||!lifted(victim)||!move.phases.some(phase=>phase.state===3||phase.state===4);
 // Before anything else each frame. True: this frame is taken.
 function before(world,side,context){
  const actor=world.actors[side],pack=actor.customFighter;
  if(!pack.modern)return false;
  const asked=actor.customAsk;
  delete actor.customAsk;
  if(actor.customHeld)return true;
  if(!world.combatEnabled||!world.training&&world.match.phase!=='fight'||context.movementLocked||context.roundTransition||context.finisher||world.sceneState.inputLock||!health(actor))return false;
  delete actor.customLying;
  if(reacting(actor)){
   breaking(world,side,context,asked==='breaker');
   if(!reacting(actor))return true;
   const live=world.sceneState.live2013||0;
   if(height(actor)>0&&!actor.customFloored)actor.customFell=true;
   // reeling on their feet: over on the game's own frame
   else if(actor.customReel!==undefined&&!actor.customFell&&live>=actor.customReel){free(actor);return false;}
   else if(actor.customFell){
    // Quick get-up: any button as they land from a knockdown that allows it. (out of one of that game's: its row is as long as the row of the
    // other get-up, so it only leaves out the lying before it, and it has no hurt boxes at all)
    let pressed=0;
    for(let age=0;age<=2;age++)pressed|=(world.histories[side].at(age)||0)>>>16&63;
    const quick=!actor.customHard&&(pressed||asked==='rise');
    if(!actor.customDown){if(quick){actor.customFell=false;actor.reactionTiming={numerator:1,denominator:2};actor.timer>>=1;}return false;}
    if(quick&&live<=actor.customDown-GETUP+3){actor.customDown=Math.min(actor.customDown,live+GETUP);actor.customFloored=QUICK;}
    else if(actor.customFloored===DOWN&&live>=actor.customDown-WAKE)actor.customFloored=WAKING;
    actor.write(0xA4,1,0);   // (how long he is safe is up to that game here, not to the KI2 get-up)
    if(live>=actor.customDown){free(actor);return false;}   // the game's own time is up
    // The game's knockdowns last longer than the KI2 fall underneath: they stay down until it is time to get up.
    if(live<actor.customDown-RISE){actor.timer=0;if(!falling(actor))actor.customLying=true;}
   }
   return false;
  }
  actor.customFell=false;actor.customHard=false;delete actor.customDown;delete actor.customReel;delete actor.customFloored;delete actor.customSinks;
  // Shadow counter: MP+MK while blocking a hit.
  const counter=roleMove(actor,'shadowCounter');
  if(counter&&actor.read(0x2C)&8&&blocking(world,actor)&&canPay(actor,counter)){
   const pressed=pairPressed(world.histories[side],Math.min(12,2+(actor.customSlack||0)));
   if(asked==='shadowCounter'||pressed?.strength===1&&world.t-pressed.age>(actor.customPress??-1)){
    actor.customPress=world.t;free(actor);start(world,side,counter);return true;
   }
  }
  return false;
 }
 const blocking=(world,actor)=>world.combat.frame-(actor.customTouched??-99)<20;
 const canPay=(actor,move)=>KINativeCustomFighter.meterUnits(actor)+1e-6>=price(actor,move);
 // A move of Instinct's own asks for what any other would: the meter, the mode and the stock.
 const affords=(actor,move)=>canPay(actor,move)&&allowed(actor,move);
 function start(world,side,move){KINativeCustomFighter.begin(world,side,move);world.actors[side].customAttack.hit=false;KINativeCustomFighter.spend(world.actors[side],move);}
 // After the usual checks (the fighter can act or is in a move). True: a move began or the frame is taken. own(age): the two buttons pressed
 // that long ago, with the motion or the direction before them, are a move of their own.
 function role(world,side,context,buffer,own){
  const actor=world.actors[side],pack=actor.customFighter;
  if(!pack.modern)return false;
  const opponent=world.actors[side^1],current=actor.customAttack,airborne=height(actor)>0,asked=actor.customPick;
  delete actor.customPick;
  // A button of the pair may have started a move of its own a moment ago; a run gives way to anything.
  const early=current&&current.frame<=3&&!current.landed.size&&!current.move.role&&!current.move.throw&&!current.move.followUp,open=!current||early||!!current.move.phases.find(phase=>current.frame<=phase.end)?.run;
  const pressed=pairPressed(world.histories[side],buffer),fresh=pressed&&world.t-pressed.age>(actor.customPress??-1);
  const pair=fresh?pressed.strength:null;
  if(pair===null&&!asked||!asked&&own?.(pressed.age))return false;
  const instead=move=>{
   if(early&&current.move.meterCost)KINativeCustomFighter.addMeter(actor,price(actor,current.move));
   if(early)giveBack(actor,current.move);
   actor.customPress=world.t;start(world,side,move);return true;
  };
  if((pair===2||asked==='instinct')&&instinct(world,side,context,open,airborne))return true;
  // Counter breaker: during one's own linker, auto-double or manual, after it hit.
  const counter=roleMove(actor,'counter'),prior=early?current.before:current;
  if(counter&&(pair===1||asked==='counter')&&prior&&prior.landed.size&&reacting(opponent)&&opponent.read(0x8D)!==undefined&&actor.read(0x8D)>=1&&!prior.move.finish&&!prior.move.meterCost&&!enders(prior.move)&&!airborne)return instead(counter);
  if((pair===0||asked==='throw'||asked==='throwBack')&&open&&!airborne&&pack.throws.length){
   const word=pressed?world.histories[side].at(pressed.age):world.held[side],away=actor.read(0x24)&128?512:256;
   const back=asked==='throwBack'||!asked&&!!(word&away);
   const throws=pack.throws.filter(move=>allowed(actor,move)),move=throws.find(move=>(move.input[0]==='B')===back)||throws[0];
   return !!move&&instead(move);
  }
  return false;
 }
 const enders=move=>move.category==='Enders'||move.phases.some(phase=>phase.state===5);

 // ---- Staying together in a combo ----
 // In a combo between two 2013 fighters an auto-double, a linker or an ender steps in as far as its next blow needs:
 // the game keeps the two together, and a clip that steps back or a push would leave the blow short. How fast is in
 // the game's scripts: at most DRAW pixels a frame is an estimate.
 const DRAW=7,INSIDE=6,blows=new WeakMap();
 // For every active window: its first frame, how far its boxes reach from him, and how far he goes by himself up to each frame.
 function blowsOf(pack,move){
  if(blows.has(move))return blows.get(move);
  const gone=[0],windows=[];
  for(const phase of move.phases)for(let frame=phase.start+1;frame<=phase.end;frame++){
   gone[frame]=gone[frame-1]+(frame-phase.start<=(phase.travelFrames??Infinity)?phase.velocityX:0);
   move.active.forEach(([from,to],index)=>{
    if(frame<from||frame>to)return;
    const window=windows[index]||={from,reach:-Infinity};
    for(const [x,,w] of pack.collision[phase.key+'/'+(frame-phase.start)]?.hit||[])window.reach=Math.max(window.reach,x+w);
   });
  }
  const told={gone,windows:windows.filter(window=>window?.reach>-Infinity)};
  blows.set(move,told);
  return told;
 }
 const together=(actor,opponent,attack)=>attack.route>=2&&actor.customFighter?.modern&&opponent.customFighter?.modern&&!attack.move.throw&&!attack.airborne&&reacting(opponent)&&!height(opponent)&&!height(actor);
 // (how far the opponent's trunk, the largest box that can be hit, comes towards him)
 const front=actor=>{const trunk=(actor.customBoxes?.hurt||[]).reduce((best,box)=>!best||box[2]*box[3]>best[2]*best[3]?box:best,null);return trunk?trunk[0]+trunk[2]:KINativeBodies.width(actor);};
 function drawIn(world,side,attack){
  const actor=world.actors[side],opponent=world.actors[side^1],pack=actor.customFighter;
  if(!together(actor,opponent,attack))return;
  const {gone,windows}=blowsOf(pack,attack.move),next=windows.find(window=>window.from>=attack.frame);
  if(!next)return;
  const dx=(opponent.read(4,4)-actor.read(4,4))|0,dz=(opponent.read(8,4)-actor.read(8,4))|0,apart=Math.hypot(dx,dz)/256;
  const short=apart-(next.reach+gone[next.from]-gone[attack.frame-1]+front(opponent)-INSIDE);
  if(!(short>0)||!apart)return;
  const step=Math.min(DRAW,short/(next.from-attack.frame+1));
  actor.write(4,4,actor.read(4,4)+Math.round(dx/apart*step));actor.write(8,4,actor.read(8,4)+Math.round(dz/apart*step));
 }
 // A turning kick can have its leg behind him when it strikes, where bodies that touch keep it from ever landing: in a
 // combo its boxes are moved up to the opponent as long as the two stand no more than BESIDE pixels apart.
 // Outside a combo such a blow reaches as far as his own trunk, so that it lands on somebody right in front of him.
 const BESIDE=72;
 function lent(world,actor,attack,boxes){
  const opponent=world.actors[actor===world.actors[0]?1:0];
  if(!boxes?.length)return null;
  const reach=Math.max(...boxes.map(([x,,w])=>x+w)),moved=by=>by>0?boxes.map(([x,...rest])=>[x+by,...rest]):null;
  if(!together(actor,opponent,attack))return actor.customFighter?.modern&&opponent.customFighter?.modern&&!attack.airborne&&!height(actor)&&!attack.move.throw&&reach<front(actor)?moved(front(actor)+INSIDE-reach):null;
  const apart=Math.hypot((opponent.read(4,4)-actor.read(4,4))|0,(opponent.read(8,4)-actor.read(8,4))|0)/256;
  return apart>BESIDE?null:moved(apart-front(opponent)+INSIDE-reach);
 }
 // ---- Where a combo goes on ----
 // Between two fighters of that game: a medium or fierce jump-in that hit opens a combo by itself, the next button is an auto-double. And a
 // normal linked by hand while the opponent still reels stands where an auto-double would: linkers and enders follow it. But only on somebody
 // who stands: caught in the air (launched, or tossed by a grab) he is at the start of a new combo, and specials follow. So have it the CPU
 // lists of that game: behind a launch and a normal they go on with a special, behind a blow that leaves him standing with a linker.
 const JUMP_IN=20,both=(actor,opponent)=>!!(actor.customFighter?.modern&&opponent.customFighter?.modern);
 // (a normal chained out of another one is what that one was: a chain that opens a combo leads to openers. The game's CPU lists have both.)
 const byHand=(world,side,move,from)=>from?.move.phases.find(phase=>from.frame<=phase.end)?.state===1?!!from.byHand:both(world.actors[side],world.actors[side^1])&&move.phases.some(phase=>phase.state===1)&&reacting(world.actors[side^1])&&world.actors[side].read(0x8D)>0;
 function jumpedIn(world,actor,attack){
  if(attack.landed.size&&!attack.guarded&&attack.move.input.length<3&&attack.move.input.at(-1)[0]!=='Q')actor.customJumpedIn=world.t;
 }
 // the state his next move may start from instead of the one he is in (null: no other)
 function linked(world,side,current){
  const actor=world.actors[side],opponent=world.actors[side^1];
  // (a normal in the air that touched him goes on into a special done in the air: 6 is where those come out of)
  if(current?.airborne)return both(actor,opponent)&&current.landed.size&&current.move.input.length<3&&!current.move.phases.some(phase=>phase.state)?6:null;
  // (and a linker that touched him goes on into a shadow linker: the CPU lists of several fighters do that, never into a plain one)
  const touched=current&&(current.landed.size||current.hit)&&!current.guarded&&reacting(opponent);
  if(touched&&!current.byHand&&both(actor,opponent)&&current.move.phases.find(phase=>current.frame<=phase.end)?.state===3)return 'shadow';
  if(current)return current.byHand&&touched?4:null;
  return world.t-(actor.customJumpedIn??-JUMP_IN)<JUMP_IN&&both(actor,opponent)&&reacting(opponent)?2:null;
 }

 // A normal that sends the opponent up can be jumped out of, to go after him: the CPU lists have a jump behind such normals.
 const LAUNCHES=[26,27,28];
 const launching=(world,side,current,phase)=>both(world.actors[side],world.actors[side^1])&&phase?.state===1&&!current.guarded&&reacting(world.actors[side^1])&&LAUNCHES.includes((current.move.versus?.hit||current.move.hit)?.record);

 // ---- Instinct ----
 // It can be used twice a match ("uses"); after that the meter stays empty.
 const spentAll=actor=>(actor.customInstinctUsed||0)>=(actor.customFighter?.instinct?.uses??Infinity);
 function fill(actor,units){if(actor.customFighter?.instinct&&!actor.customInstinctOn&&!spentAll(actor))actor.customInstinct=Math.max(0,Math.min(GAUGE,(actor.customInstinct||0)+units));}
 const active=actor=>actor.customInstinctOn>0?actor.customFighter?.instinct:null;
 function price(actor,move){return (move.meterCost||0)*(active(actor)?.cost??1);}
 // The fighter's own projectile, called in from outside a move. The first of the two buttons may have started a heavy normal.
 function call(world,side,open){
  const actor=world.actors[side],rules=actor.customFighter.instinct,current=actor.customAttack;
  if(!affords(actor,rules.again))return false;
  actor.customPress=world.t;actor.customCooldown=rules.cooldown;
  KINativeCustomFighter.spend(actor,rules.again);take(actor,rules.again);
  for(const phase of rules.again.phases)for(const spec of phase.projectiles){
   const shot=KINativeCustomFighter.shoot(world,side,spec);
   shot[rules.trap?'trap':'assist']=true;
   if(spec.mount)shot.y=256;   // it runs on the ground, wherever he is
  }
  if(current&&open&&!current.before)KINativeCustomFighter.end(actor);else if(current)KINativeCustomFighter.onward(world,actor);
  return true;
 }
 // The bike reaches its rider: on it in the middle of anything, unless he is off the ground, hit, or holds or is being held.
 function board(world,shot){
  const side=shot.side,actor=world.actors[side],attack=actor.customAttack,state=world.sceneState;
  if(shot.hit||!health(actor)||height(actor)>0||actor.read(0x2C)&26||actor.customHeld||attack&&(attack.move.hold||attack.move.finish||attack.move.phases.some(phase=>phase.ride))||state.ultra||state.finisher)return;
  const length=Math.hypot(shot.dx,shot.dz)||1,ahead=((shot.x-(actor.read(4,4)|0))*shot.dx+(shot.z-(actor.read(8,4)|0))*shot.dz)/length/256;
  if(ahead<-40||ahead>24)return;   // (its nose is well ahead of its seat)
  shot.spent=true;
  actor.write(0x24,1,actor.read(0x24)&~128|(shot.flip?128:0));   // the way the bike goes
  start(world,side,shot.spec.board);
 }
 function instinct(world,side,context,open,airborne){
  const actor=world.actors[side],opponent=world.actors[side^1],rules=actor.customFighter.instinct,current=actor.customAttack;
  if(!rules||world.sceneState.ultra||world.sceneState.finisher)return false;
  if(actor.customInstinctOn){
   if(actor.customCooldown>0)return false;
   if(rules.gift&&!actor.customGift){
    actor.customGift=true;
    for(const each of [actor,opponent])if(each.customFighter)KINativeCustomFighter.addMeter(each,rules.gift);else if(each.definition.game===2)each.write(-0x1FB,1,Math.min(192,each.read(-0x1FB)+96));
    actor.customPress=world.t;return true;
   }
   if(rules.trap){
    if(world.customShots.some(shot=>shot.side===side&&shot.trap&&!shot.spent))return false;
    return call(world,side,open);
   }
   if(rules.assist)return !current?.move.finish&&!current?.move.phases.some(phase=>phase.ride)&&call(world,side,open);
   const next=airborne?rules.againAir:rules.again;
   if(next&&affords(actor,next)&&(open||current?.landed.size||rules.anytime&&!current.move.hold&&!current.move.finish&&current.move!==next)){actor.customPress=world.t;actor.customCooldown=rules.cooldown;start(world,side,next);return true;}
   return false;
  }
  if((actor.customInstinct||0)<GAUGE||spentAll(actor))return false;
  // It cancels a grounded move that touched the opponent, empties the combo meter and freezes the fight for a moment.
  if(current&&!open&&(airborne||!current.landed.size||current.move.finish))return false;
  if(current&&!airborne)KINativeCustomFighter.end(actor);
  actor.customInstinct=0;if(!world.training)actor.customInstinctUsed=(actor.customInstinctUsed||0)+1;
  actor.customInstinctOn=rules.frames;actor.customGift=false;actor.customCooldown=rules.atOnce?0:20;
  opponent.customKV=0;if(reacting(opponent)&&opponent.read(0x90)<101)opponent.write(0x90,1,0);
  actor.customPress=world.t;
  actor.customShow={key:rules.key,frame:0,length:rules.freeze};
  world.match.freeze=Math.max(world.match.freeze,rules.freeze);
  notice(world,side,'Instinct');
  actor.events.push(Object.freeze({kind:'instinct',side}));
  const first=airborne?rules.againAir:rules.again;
  if(rules.atOnce&&rules.assist)call(world,side,false);
  else if(rules.atOnce&&first&&affords(actor,first)){actor.customCooldown=rules.cooldown;start(world,side,first);}
  return true;
 }
 // While the match stands still: the Instinct pose plays, or the start of a shadow move (world.step returns before anyone moves).
 function frozen(world){
  for(let side=0;side<2;side++){
   const actor=world.actors[side],show=actor.customShow;
   if(!show){KINativeCustomFighter.flashing(world,side);continue;}
   const length=actor.customFighter.lengths.get(show.key);
   if(++show.frame>show.length){delete actor.customShow;continue;}
   const frame=1+Math.floor((show.frame-1)*(length-1)/Math.max(1,show.length-1));
   actor.customFrame={key:show.key,frame};actor.customBlend=null;
   const action=actor.customFighter.soundActions.get(show.key);
   if(action!==undefined)for(let f=(show.sounded||0)+1;f<=frame;f++)world.options.onFighterCue?.(side,action,'frame',action,f);
   show.sounded=frame;
  }
 }

 // ---- Enders ----
 // An ender's level follows the white health it takes: the shares of a life bar are ours, the levels' own hits the game's.
 // (a blow with him in hand, after the last one that hand has: hold.keep)
 const LEVELS=[.08,.2,.32];
 function leveled(world,side,move){
  if(move.lastly&&world.actors[side^1].customHeld?.blows>=move.hold.keep.most)return move.lastly;
  if(!move.levels)return move;
  const share=(world.actors[side^1].customWhite?.amount||0)/0x7800,level=Math.min(move.levels.length,LEVELS.filter(least=>share>=least).length);
  if(level)notice(world,side,'Ender Level '+(level+1));
  return level?move.levels[level-1]:move;
 }

 // ---- Contacts (native-combat.js) ----
 function inside(attack,range){return !!range&&attack.frame>=range[0]&&attack.frame<=range[1];}
 // A hit that finds nobody there: invincible frames, a victim who is being held, or one flipping out.
 function untouchable(victim,attacker,move,projectile){
  // (a move against somebody from that game may be a copy with its own numbers: move.versus)
  if(victim.customHeld)return !(move?.hold&&attacker?.customAttack?.move.hold);
  if((victim.customLying||victim.customFloored&&victim.customFloored!==WAKING)&&!move?.finish)return true;
  if(victim.customFlip!==undefined||victim.customFlipSafe>0)return true;
  const attack=victim.customAttack;
  return !!attack&&!attack.move.finish&&(inside(attack,attack.move.invincible)||projectile&&inside(attack,attack.move.projectileProof));
 }
 // Between two 2013 fighters a move's last shot does to him what the move does (it may knock him down); the ones before it only stop him.
 const lastShots=new WeakMap();
 function shotHit(move,spec){
  if(!lastShots.has(move))lastShots.set(move,move.phases.flatMap(phase=>phase.projectiles).at(-1));
  // (only where the row says something of its own for that rival: else the shot's own numbers count, which know how long it flies)
  return lastShots.get(move)===spec&&move.versus.hit!==move.hit?move.versus.hit:null;
 }
 // Armor takes one hit without a reaction, its damage left as white health; a shadow counter takes it and strikes back.
 function shield(victim,record){
  const attack=victim.customAttack;
  if(!attack)return null;
  if(inside(attack,attack.move.parry)){victim.customParried=true;return 'parry';}
  if(!inside(attack,attack.move.armor)||attack.armored)return null;
  attack.armored=true;
  const loss=Math.min(health(victim)-256,record[1]*256),white=victim.customWhite;
  if(loss>0)victim.customWhite={amount:Math.min(health(victim)-256,(white?.amount||0)+loss),time:0,bar:victim.read(0x8F),serial:white?.serial||0};
  return 'armor';
 }
 // A hit on somebody whose attack has not come out yet (or is out): more damage and stun from the game's own counter rows.
 function counterHit(attacker,victim,move){
  if(!move?.counterHit||reacting(victim)||victim.read(0x2C)&8)return null;
  const attack=victim.customAttack;
  const caught=attack?!attack.move.movement&&attack.move.active.length>0&&attack.frame<=attack.move.active.at(-1)[1]:!victim.customFighter&&!!(victim.read(0x2C)&4)&&!victim.read(0x8A)&&victim.breakerAttack&&!height(victim);
  return caught?move.counterHit:null;
 }
 // Before the reaction is chosen.
 // (out of a throw in the air he comes down from where he is held)
 function strike(victim,move,attacker){
  if(move.hold){
   const held=victim.customHeld;
   if(!(attacker&&height(attacker)>0))grounded(victim);
   // (a new combo, but for the one he was caught out of, and for one that began in this hand)
   if(!attacker?.customAttack?.inCombo&&!held?.blows){victim.write(0x2C,1,victim.read(0x2C)&~16);victim.write(0x2D,1,0);if(victim.definition.game===2)victim.write(-0x181,1,0);resetCombo(victim);}
   if(move.hold.keep&&held)victim.customHeld={...held,blows:(held.blows||0)+1};else delete victim.customHeld;
   delete victim.customStagger;
  }
  else if(move.recapture&&height(victim)>0){grounded(victim);victim.customJuggleLock=0;}
 }
 // ---- Flight ----
 // Between two 2013 fighters a blow sends the other one off at the speeds of its own line in that game's attack table (versus.flight, pixels a
 // frame: out and up from the ground, airOut and airUp from the air) under that game's gravity. That is eight times the earth's: with it, and
 // with no other, the frames of its launchers' reactions are the time in the air and the 51 of getting up (GETUP). The camera here does not go
 // up with them: who would fly higher than ROOF is in the air as long, just not as high. Two estimates: DRAG, how soon a push along the ground
 // ends (the tables only say how it starts), and BETWEEN, the share of it that a blow has when the move has another one to come (there the
 // scripts take the attacker along). Chosen by playing the combos that game gives its CPU with all of its fighters: of DRAG .4 to 2 and
 // BETWEEN 0 to .5 most of them connect with .9 to 1 and 0 to .15, and no written advantage is farther off than with another pair.
 const GRAVITY=8*9.81*64/3600*256,ROOF=120*256,DRAG=.9*256,BETWEEN=.15,GETUP=51;
 const DOWN=1,WAKING=2,QUICK=3;   // customFloored
 // The frames of a flight and how high it goes. float: [share, frames], so long he weighs only that share of himself ("EZJuggle" of the line, the
 // blows that send somebody up for a juggle): he flies on one arc here, as long and as high.
 function arc(up,at,[share,light]=[1,0]){
  const soft=Math.max(.01,share)*GRAVITY,down=(speed,from,gravity)=>(speed+Math.sqrt(speed*speed+2*gravity*from))/gravity,peak=(speed,from,gravity)=>from+Math.max(0,speed)**2/2/gravity;
  if(down(up,at,soft)<=light)return {frames:down(up,at,soft),top:peak(up,at,soft)};
  const speed=up-soft*light,from=at+(up+speed)/2*light;
  return {frames:light+down(speed,from,GRAVITY),top:speed>0?peak(speed,from,GRAVITY):peak(up,at,soft)};
 }
 // Returns the frames until he is back on the ground (0: he stays on it, or the KI2 reaction has a launch of its own).
 // (the arcade's fighters have a clock of their own, 0x40, 256 being one step a frame: a speed counts that much of itself, what changes it
 // that much of that)
 function fly(victim,flight,{blocked,launched,more}){
  if(victim.customHeld)return 0;   // (in the hands of the one who struck him: hold.keep)
  const clock=victim.read(0x40,2)/256||1,at=Math.max(0,height(victim)),off=at>0&&!blocked,aloft=off||launched&&!blocked;
  const out=Math.round((off?flight.airOut:blocked?flight.out*flight.guard:flight.out)*(more&&!aloft?BETWEEN:1)*256/clock),push=Math.min(0x4000,Math.abs(out));
  if(out<0)for(const field of [0x7C,0x80])victim.write(field,2,-victim.read(field,2)&0xFFFF);
  victim.write(0x7E,2,0);victim.write(0x84,2,push);victim.write(0x86,2,aloft?0:Math.round(DRAG/clock/clock));
  if(aloft)victim.customAloft=true;else delete victim.customAloft;
  if(!off&&!(launched&&flight.up>0&&!blocked))return 0;
  let up=(off?flight.airUp:flight.up)*256,gravity=GRAVITY;
  const {frames,top}=arc(up,at,flight.float),roof=Math.max(Math.min(ROOF,top),at);
  if(top>roof||flight.float&&top>0){const rise=Math.sqrt(2*(roof-at)),root=(rise+Math.sqrt(2*roof))/frames;gravity=root*root;up=rise*root;}
  // (half a frame of gravity more: the engine takes it off before the first step)
  up=Math.round((up+gravity/2)/clock);gravity=Math.round(gravity/clock/clock);
  victim.write(0x10,4,up);victim.write(0x3C,2,gravity);
  // (kept for a frame: the KI2 reaction to a sweep starts with a hop of its own)
  victim.customAloft=[Math.round(up-gravity*clock),gravity,push];
  return Math.ceil(frames);
 }
 // After it: what the hit leaves the victim in. (aloft: the frames until somebody hit in the air is back on the ground)
 function landed(attacker,victim,move,{attack,airborne,sceneState,cost,stun,aloft}){
  const clock=sceneState?.clock2013||0,live=sceneState?.live2013||0;
  if(victim.customHeld){if(health(victim)){victim.reactionTiming={numerator:HELD,denominator:27};return;}delete victim.customHeld;}   // hold.keep: he hangs there as before
  if(victim.customDown&&attack?.byHand)attack.byHand=false;   // (a normal by hand: see "Where a combo goes on")
  victim.customHard=!!move.hard||!!move.juggleEnd;
  delete victim.customDown;delete victim.customReel;delete victim.customFloored;delete victim.customSinks;
  if(cost&&!move.hold)return;   // (the combo is over, and he falls as the KI2 cast does. A throw of that game fills the meter by itself: what it does to him is written)
  if(aloft)victim.customDown=live+Math.max(aloft+GETUP,move.hard&&move.hit?.down||0);
  else if(move.hit?.down)victim.customDown=live+move.hit.down;
  else if(stun&&victim.customFighter?.modern&&!height(victim)&&victim.reactionTiming){victim.customReel=live+stun;victim.reactionTiming={...victim.reactionTiming,numerator:victim.reactionTiming.numerator+6};}
  if(move.flipOut&&(move.hold?attack?.inCombo:airborne))victim.customFlip=clock;   // (a throw: only out of a juggle)
  if(move.stagger&&!height(victim))victim.customStagger=clock+move.stagger;
  if(move.wallSplat)victim.customSplat=clock+70;
 }
 // Somebody that game knocks down is down from the moment he touches the ground, and nobody hits or throws him there: its rows of landing on the
 // back and of lying have no hurt boxes, and the few moves that hit somebody who is down bring a box for him along. The last part of getting up has
 // boxes again (WAKING), unless he pressed a button for the quick one (QUICK).
 // (The KI2 fall may go over into a hop on the very frame that he touches the ground: he was sinking, and now he rises.)
 function fallen(actor){
  if(!actor.customDown||!actor.customFell||actor.customFloored)return;
  const speed=actor.read(0x10,4)|0;
  if(height(actor)<=0||actor.customSinks&&speed>0)actor.customFloored=DOWN;else actor.customSinks=speed<0;
 }
 // Touched while he gets up he takes it like somebody who stands: it starts a new combo, and he may guard it (that he may is our guess: with
 // the lists that teach to strike somebody as he gets up the blow lands a few frames before he can act, or right then).
 function woken(victim,attacker){if(victim.customFloored===WAKING){attacker?.write(0x8D,1,0);free(victim);}}
 const touched=(victim,frame)=>{victim.customTouched=frame;};
 const stunBonus=attacker=>active(attacker)?.stun||0;
 const kvShare=attacker=>active(attacker)?.kv??1;

 // ---- Every frame ----
 // Where a fighter meets the end of the stage.
 function edges(world){
  const o=world.options;
  if(world.trainingWalls)return [-world.trainingWalls,world.trainingWalls];
  if(o.walls)return [o.walls[0]*256,o.walls[1]*256];
  const edge=(o.arena?o.arena.edge||288:210)*256;
  return [-edge,edge];
 }
 function advance(world){
  const state=world.sceneState;
  state.clock2013=world.t;
  state.live2013=(state.live2013||0)+1;   // without the hit pauses: what the game counts its reactions in
  if(!world.actors[0].customFighter?.modern&&!world.actors[1].customFighter?.modern)return;
  for(let side=0;side<2;side++){
   const actor=world.actors[side],opponent=world.actors[side^1],pack=actor.customFighter;
   if(actor.customShow&&!world.match.freeze)delete actor.customShow;
   fallen(actor);
   if(actor.customAloft?.length){const [up,gravity,out]=actor.customAloft;if(actor.read(0x3C,2)!==gravity){actor.write(0x10,4,up);actor.write(0x3C,2,gravity);actor.write(0x84,2,out);actor.write(0x86,2,0);}actor.customAloft=true;}
   else if(actor.customAloft&&(actor.customFloored||height(actor)<=0&&(actor.read(0x10,4)|0)<=0)){const clock=actor.read(0x40,2)/256||1;delete actor.customAloft;actor.write(0x86,2,Math.round(DRAG/clock/clock));if(actor.customDown)actor.customFell=true;}   // down again: he slides to a stop (and fell, however short the flight was)
   if(actor.customFlipSafe>0)actor.customFlipSafe--;
   // A victim who fell for a counter breaker stands open for the whole of what follows.
   if(actor.customBaited){delete actor.customBaited;const attack=opponent.customAttack;if(attack?.move.role==='counter')KINativeCustomFighter.end(opponent);resetCombo(actor);stagger(world,side,60);}
   if(!health(actor)){delete actor.customFlip;delete actor.customSplat;}
   // Flip-out: on their feet as they land, safe until then.
   if(actor.customFlip!==undefined&&world.t-actor.customFlip>4&&height(actor)<=0){delete actor.customFlip;opponent.write(0x8D,1,0);free(actor);actor.customFlipSafe=4;}
   // Wall splat: thrown against the end of the stage, they stick there, open to a new combo.
   if(actor.customSplat!==undefined){
    if(world.t>actor.customSplat||!reacting(actor)||state.finisher||state.ultra)delete actor.customSplat;
    else{
     const [low,high]=edges(world),x=actor.read(4,4)|0;
     if(x<=low+512||x>=high-512){delete actor.customSplat;opponent.write(0x8D,1,0);resetCombo(actor);stagger(world,side,75);notice(world,side^1,'Wall Splat');}
    }
   }
   if(actor.customStagger!==undefined&&(world.t>actor.customStagger||!reacting(actor)))delete actor.customStagger;
   if(!pack?.modern)continue;
   // Instinct: filled by the damage taken (a bar and a quarter of it is a full meter), spent in its own time.
   const now=health(actor);
   if(actor.customInstinctHealth!==undefined&&now<actor.customInstinctHealth)fill(actor,(actor.customInstinctHealth-now)/384);
   actor.customInstinctHealth=now;
   if(actor.customCooldown>0)actor.customCooldown--;
   if(actor.customInstinctOn){
    if(--actor.customInstinctOn<=0||!now)actor.customInstinctOn=0;
   }
   const attack=actor.customAttack;
   if(!attack)continue;
   if(attack.frame===1&&attack.move.flash&&opponent.customFighter?.modern)world.match.freeze=Math.max(world.match.freeze,attack.move.flash-1);   // the start of a shadow move (frozen)
   if(actor.customParried){delete actor.customParried;if(attack.move.into&&attack.move.parry){KINativeCustomFighter.begin(world,side,attack.move.into);actor.customAttack.hit=false;notice(world,side,'Shadow Counter');continue;}}
   // Riding (Rash's bike): up jumps off, and running somebody over throws him into the air.
   const ride=attack.move.phases.find(phase=>attack.frame<=phase.end)?.ride;
   if(ride?.into&&!attack.landed.size&&(world.histories[side].at(0)||0)&64&&!((world.histories[side].at(1)||0)&64)){KINativeCustomFighter.begin(world,side,ride.into);actor.customAttack.hit=false;continue;}
   // (not off a block: he goes on past)
   if(ride?.hitInto&&attack.landed.size&&!attack.guarded){KINativeCustomFighter.begin(world,side,ride.hitInto);continue;}
   grab(world,side,attack);
   if(attack.move.hold)carry(world,side,actor.customAttack);
   if(attack.move.tongue)lick(world,side,attack);
  }
  for(const shot of world.customShots)if(shot.spec.board&&!shot.spent)board(world,shot);
  for(const actor of world.actors.slice(0,2))if(actor.customHeld){
   const holder=world.actors[actor.customHeld.by];
   if(!holder.customAttack?.move.hold||holder.read(0x2C)&24||!health(holder)){delete actor.customHeld;if(health(actor))free(actor);}
  }
 }
 function gapOf(world){return world.context(0).fighterDistance/256-KINativeBodies.width(world.actors[0])-KINativeBodies.width(world.actors[1]);}
 // How far over and under the thrower's own feet an opponent's may be for a throw against the air (ours: the hands of a fighter of these sizes).
 const OVER=80*256,UNDER=48*256,HELD=240;   // HELD: the frames his reaction is stretched to while he is held
 // Between two 2013 fighters a throw against the air also takes him out of a juggle, while the combo meter lets him be hit (the command lists name
 // one that takes him to the ground only when no combo is on, and one that flips him out of a juggle). It is part of that combo then: the meter goes on.
 const juggled=(actor,victim)=>!!actor.customFighter?.modern&&!!victim.customFighter?.modern&&reacting(victim)&&height(victim)>0&&!victim.customFloored&&victim.read(0x90)<101&&!victim.customJuggleLock;
 function grab(world,side,attack){
  const spec=attack.move.throw,actor=world.actors[side],victim=world.actors[side^1],state=world.sceneState;
  if(!spec||attack.grabbed||attack.frame<spec.frames[0]||attack.frame>spec.frames[1]||gapOf(world)>spec.reach)return;
  const air=spec.against==='air',inCombo=air&&juggled(actor,victim),waking=!air&&victim.customFloored===WAKING,loose=!reacting(victim)||victim.customStagger!==undefined||inCombo||waking,apart=height(victim)-height(actor);
  if(!loose||(air?height(victim)<=0||apart>OVER||apart<-UNDER:height(victim)>0&&!waking)||!health(victim)||blocking(world,victim)&&victim.read(0x2C)&8||victim.customFlipSafe>0||victim.read(3)||victim.read(0xA4)||victim.read(0xF4)
     ||victim.customLeap||victim.customAttack&&(inside(victim.customAttack,victim.customAttack.move.invincible)||victim.customAttack.move.throw)||state.ultra||state.finisher)return;
  attack.grabbed=true;
  woken(victim,actor);
  const cpu=world.players?.[side^1]?.cpu||world.training&&world.trainers?.[side^1]?.mode==='cpu',level=world.options.difficulty??2;
  if(victim.customAttack)KINativeCustomFighter.end(victim);
  grounded(victim);react(world,side^1,3,HELD);
  // (the game has no way out of a throw in the air)
  victim.customHeld={by:side,at:world.t,tech:!air&&!!cpu&&(world.random()>>>0)%1000<CPU.tech[Math.min(5,level)],...(air?{firm:true}:{})};
  KINativeCustomFighter.begin(world,side,attack.move.into);
  const next=actor.customAttack;
  next.hit=false;next.heldSide=1;
  if(inCombo)next.inCombo=true;
  if(air&&next.move.hold)carry(world,side,next);   // in his hands at once: the one caught never touches the ground
 }
 // The thrown fighter goes where the thrower's hands are; the same two buttons in time break the hold.
 function carry(world,side,attack){
  const actor=world.actors[side],victim=world.actors[side^1],spec=attack.move.hold,held=victim.customHeld;
  if(!held)return;
  if(!held.firm&&world.t-held.at<=TECH&&(held.tech&&world.t-held.at===TECH-1||pairPressed(world.histories[side^1],0)?.strength===0)){
   KINativeCustomFighter.end(actor);free(victim);free(actor);victim.customPress=world.t;
   const [x,z]=world.cameraDirection;
   for(const [each,sign] of [[actor,side?1:-1],[victim,side?-1:1]]){each.write(0x7C,2,x*sign);each.write(0x80,2,z*sign);each.write(0x84,2,0x500);each.write(0x86,2,0x38);each.customFlipSafe=10;}
   notice(world,side^1,'Throw Escape');
   return;
  }
  if(attack.frame>spec.until)return;
  const sign=side?-1:1,[x,z]=world.cameraDirection.map(value=>value*sign*(attack.heldSide<0?-1:1));
  let distance=spec.distance;
  if(spec.swap){
   const [from,to]=spec.swap,part=Math.max(0,Math.min(1,(attack.frame-from+1)/(to-from+1)));
   distance*=Math.cos(Math.PI*part);
  }
  // measured along the line the two stood on as the throw began
  const line=attack.line||=[x,z];
  const step=(world.held[side]&768)&&spec.walk?spec.walk*((world.held[side]&256)?-1:1):0;
  attack.walking=!!step&&attack.frame>(spec.rise?.[1]??0);
  if(attack.walking){const dir=world.cameraDirection.map(value=>value*Math.sign(world.cameraDirection[0]||1));actor.write(4,4,actor.read(4,4)+Math.round(dir[0]*step/256));actor.write(8,4,actor.read(8,4)+Math.round(dir[1]*step/256));}
  const up=spec.rise?spec.height*Math.max(0,Math.min(1,(attack.frame-spec.rise[0]+1)/(spec.rise[1]-spec.rise[0]+1))):spec.height;
  victim.write(4,4,(actor.read(4,4)|0)+Math.round(line[0]*distance));victim.write(8,4,(actor.read(8,4)|0)+Math.round(line[1]*distance));
  const at=height(victim),lift=Math.round(up*256)+Math.max(0,height(actor));
  victim.write(0x0C,4,(victim.read(0x0C,4)|0)-at+lift);victim.write(0x98,4,lift);victim.write(0x10,4,0);victim.write(0x84,2,0);victim.write(0x7E,2,0);
  // a carried opponent is thrown by any button, or when the carrier's time is up
  if(attack.move.into&&(attack.frame>=attack.move.length||spec.go&&attack.frame>(spec.rise?.[1]??8)&&(world.histories[side].at(0)||0)>>>16&63)){
   KINativeCustomFighter.begin(world,side,attack.move.into);
   const next=actor.customAttack;next.hit=false;next.heldSide=spec.swap&&attack.frame>=spec.swap[1]?-attack.heldSide:attack.heldSide;actor.customPress=world.t;
  }
 }
 // Rash's tongue: it takes projectiles out of the air for meter, and catches the opponent for the move it leads into.
 function lick(world,side,attack){
  const spec=attack.move.tongue,actor=world.actors[side],victim=world.actors[side^1];
  if(attack.licked||attack.frame<spec.frames[0]||attack.frame>spec.frames[1])return;
  const reach=spec.reach*Math.min(1,(attack.frame-spec.frames[0]+1)/6);
  for(const shot of world.customShots)if(shot.side!==side&&!shot.spent&&Math.hypot(shot.x-(actor.read(4,4)|0),shot.z-(actor.read(8,4)|0))/256<=reach+12){shot.spent=true;KINativeCustomFighter.addMeter(actor,spec.gain);}
  for(let i=2;i<world.actors.length;i++){
   const shot=world.actors[i];
   if(shot?.read(0)===18&&shot.read(0x54)===(side^1)&&Math.hypot((shot.read(4,4)|0)-(actor.read(4,4)|0),(shot.read(8,4)|0)-(actor.read(8,4)|0))/256<=reach+12){world.projectiles.remove(i);KINativeCustomFighter.addMeter(actor,spec.gain);}
  }
 }

 // ---- The CPU's use of it all (native-ai.js) ----
 // Asked once per hit, block or chance; the engine still checks that the thing is possible.
 function think(actor,opponent,level,random,context,frame){
  const pack=actor.customFighter;
  if(!pack?.modern)return;
  const roll=list=>(random()>>>0)%1000<list[level];
  const count=opponent.read(0x8D);
  if(reacting(actor)){
   if(count&&actor.customSeen!==count){actor.customSeen=count;if(count>=2&&roll(CPU.breaks))actor.customAsk='breaker';}
   else if(actor.customFell&&!height(actor)&&level>=2)actor.customAsk='rise';
   return;
  }
  actor.customSeen=0;
  if(actor.read(0x2C)&8){if(actor.customTouched!==actor.customSeenBlock){actor.customSeenBlock=actor.customTouched;if(roll(CPU.counters))actor.customAsk='shadowCounter';}return;}
  if(actor.customInstinct>=GAUGE&&!actor.customInstinctOn&&frame%30===0&&roll([200,300,400,500,650,800]))actor.customPick='instinct';
  else if(actor.customInstinctOn&&pack.instinct?.again&&!actor.customCooldown&&!(pack.instinct.assist&&actor.customAttack?.move.phases.some(phase=>phase.ride))&&frame%45===0&&roll([100,200,300,400,500,600]))actor.customPick='instinct';
  const current=actor.customAttack;
  if(current){
   // an Ultimate during his Ultra: made up his mind once, some way into it
   if(current.move.finish){
    if(current.move.finish==='ultra'&&!current.finishAsked&&current.landed.size>=4){
     current.finishAsked=true;
     if(pack.moves.some(move=>move.finish==='ultimate'&&move.after&&KINativeCustomFighter.ready(actor,opponent,move,context))&&roll([100,150,250,350,500,600]))actor.customFinish='ultimate';
    }
    return;
   }
   if(current.landed.size&&!current.baitAsked){current.baitAsked=true;if(reacting(opponent)&&!enders(current.move)&&roll(CPU.baits))actor.customPick='counter';}
   return;
  }
  const gap=context.fighterDistance/256-KINativeBodies.width(actor)-KINativeBodies.width(opponent);
  if(pack.throws.length&&gap<=pack.throws[0].throw.reach&&frame%15===0&&!height(opponent)&&(!reacting(opponent)||opponent.customStagger!==undefined)&&roll(CPU.throws))actor.customPick=(random()>>>0)&1?'throw':'throwBack';
 }
 function reset(actor){for(const field of [...FIELDS,...STATE,'customBaited','customGift','customPick','customSeen','customSeenBlock','customInstinctHealth','customInstinct','customInstinctUsed'])delete actor[field];}
 // (how far away he is where that is too far for the collision, in pixels; less than nothing: behind the one who strikes)
 function beyond(attacker,victim){
  if(!attacker.customFighter?.modern||!victim.customFighter?.modern)return 0;
  const [x,z]=[4,8].map(axis=>(victim.read(axis,4)-attacker.read(axis,4)+128|0)>>8),square=x*x+z*z;
  if(square<=0x9000)return 0;
  const left=(victim.read(0x68,4)-attacker.read(0x68,4)|0)<=0;
  return KINativeCollision.roundedDistance(square)*(!!(attacker.read(0x24)&128)===left?1:-1);
 }
 // A blow the collision does not see, which asks for bodies within 192 pixels: a hit window that stands on the opponent ("tracks"), or, between two
 // fighters of that game, a box that reaches farther ahead of him than that (a tongue, a spike out of the ground). Both are measured from where the
 // opponent is. The contact it makes this frame, if any.
 function onOpponent(actors,index){
  const attacker=actors[index],victim=actors[index^1],attack=attacker.customAttack,tracks=attack?.move.tracks,away=!tracks&&attack&&beyond(attacker,victim);
  if(!tracks&&!away||victim.read(0xA4)||attacker.read(0x2C)&24)return null;
  const range=attack.move.active.findIndex(([from,to])=>from<=attack.frame&&attack.frame<=to);
  if(range<0||attack.landed.has(range))return null;
  const fields={4:victim.read(4,4),8:victim.read(8,4),12:tracks?(victim.read(0x0C,4)|0)-(tracks.ground?height(victim):0):attacker.read(0x0C,4),0x68:victim.read(0x68,4),0x24:tracks?0:attacker.read(0x24)};
  const spot={customBoxes:{hit:tracks?[tracks.box]:(attacker.customBoxes?.hit||[]).map(([x,...rest])=>[x-away,...rest])},read:offset=>fields[offset]||0};
  return KINativeCollision.overlaps(null,null,spot,victim,index^1)?{actorIndex:index,ownerIndex:index,victimIndex:index^1,customAttack:attack,range}:null;
 }
 globalThis.KINative2013=Object.freeze({drawIn,fly,lent,PAIRS,MASKS,ROLES,GAUGE,BREAK_LOCK,keep,moveData,packState,instinctData,finishLoad,modeOf,stockOf,allowed,take,giveBack,tick,leveled,before,role,baited,active,price,fill,spentAll,reaches,frozen,woken,untouchable,shotHit,launching,shield,counterHit,strike,landed,touched,stunBonus,kvShare,onOpponent,advance,think,reset,byHand,jumpedIn,linked});
})();
