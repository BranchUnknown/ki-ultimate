// Native script sound requests resolve before playback readiness, preserving simulation randomness.
(function(){
 'use strict';
 class Audio {
  // shadowSides[side]: that side's voice clips also get their 3-semitones-down double made now (KIDCS.pitched), so the
  // first shadow voice line in the fight doesn't stall on it.
  // mirrorSide: that side's clips are pitched down too (DCS.MIRROR_PITCH, mirror matches), made now for the same reason
  static async preload(definitions,playerForGame,shadowSides=[],mirrorSide=null){
   // KI1 is always loaded: its announcer voices the regular combo names for KI2 fighters too
   const games=[...new Set([1,2,...definitions.map(d=>d.game)])],players=new Map(await Promise.all(games.map(async game=>[game,await playerForGame(game)]))),jobs=[];
   for(const [game,player]of players){
    if(!player)continue;await player.ready;
    const ids=new Set([...(game===1?[0x0005]:[]),0x1FC,0x9CC,0x119B,0xFB,0x8CB,0x729,0x73A,0x007C,0x150A,0x14EB,0x0D1B,0x153D,0x153E,0x1540,0x1546,0x1583,0x158E,0x14CE,0x14CB,0xC54,0x484,0x589,0x56A,0x56C,0x5ED,0xDBD,0x12D,0x1590,0x1594,...Object.values(globalThis.KINativeVictory?.VOICE||{}),...Audio.COMBO_VOICES]);
    // Projectile impact/clash cues live outside the fighter voice tables.
    const image=definitions.find(d=>d.game===game)?.image;
    if(image){const base=game===1?0x88034214:0x88030734;for(let n=0;n<32;n++){const p=base+n*8,script=image.u32(p),mode=image.u16(p+6);if(mode>2||script&&!(script>=0x88000000&&script<0x88800000))continue;const id=image.u16(p+4);if(id){ids.add(id);ids.add(id+2000);}}}
    const shadowIds=new Set(),mirrorIds=new Set();
    // a fighter with another's voice (Lab › Voice & Sound Banks) loads that voice's samples too
    const voiceOf=d=>{const t=globalThis.KICustomization?.voiceType(d.game,d.type);return t!=null&&d.soundSamplesFor?d.soundSamplesFor(t):[];};
    definitions.forEach((definition,side)=>{if(definition.game!==game)return;for(const sample of [...definition.soundSamples(),...voiceOf(definition)]){ids.add(sample+(side?2000:0));if(game===2)ids.add(sample+4000);if(shadowSides[side]){shadowIds.add(sample+(side?2000:0));if(game===2)shadowIds.add(sample+4000);}if(side===mirrorSide)mirrorIds.add(sample+(side?2000:0));}});
    for(const id of ids){const key=id.toString(16).padStart(4,'0'),track=player.index[key];if(track?.[1]===1)jobs.push({player,key,shadow:shadowIds.has(id),mirror:mirrorIds.has(id)});}
   }
   // each fighter's own sound files (Lab › Voice & Sound Banks, js/data/custom-sounds.js); a bad file never stops the fight
   const ctx=[...players.values()].find(p=>p?.ctx)?.ctx;if(globalThis.KICustomSounds&&ctx)await KICustomSounds.prepare(definitions,ctx).catch(()=>{});
   let cursor=0;await Promise.all(Array.from({length:Math.min(6,jobs.length)},async()=>{
    while(cursor<jobs.length){const {player,key,shadow,mirror}=jobs[cursor++];let buf=await player.load(key);if(!buf)throw new Error('Fighter audio could not be decoded '+player.game+':'+key);
     if(mirror&&globalThis.KIDCS?.pitched&&player.ctx){buf=KIDCS.pitched(player.ctx,buf,KIDCS.MIRROR_PITCH);await new Promise(r=>setTimeout(r,0));}
     if(shadow&&globalThis.KIDCS?.pitched&&player.ctx){KIDCS.pitched(player.ctx,buf,KIDCS.SHADOW_PITCH);await new Promise(r=>setTimeout(r,0));}}
   }));
  }
  // Combo announcer (KI1 8800B63C table 8800BEB8, KI2 the same table at 88013DDC): track 4000 + n for TRIPLE (3 hits)
  // .. KILLER (12+), then ULTRA COMBO and COMBO BREAKER (14EE, used by native-breaker.js).
  static COMBO_VOICES=[5334,5337,5338,5344,5340,5350,5348,5341,5346,5352,5354,5358];
  // Spatial mix: a fighter's own sounds (character sounds and its script voice lines) are panned to where that fighter
  // stands on screen (screenX[side], 0..1920, set by the fight screen as it draws) and follow it; everything else
  // (impacts, projectiles, announcer, music) stays centred. KIAccess.panning: off / normal / wide (fighters a usual distance apart
  // sit about a third / half of the way to each side; near the screen edges wide reaches the speaker).
  // mirrorSide: in a mirror match that side's sounds play 3 semitones down so the two fighters can be told apart.
  constructor(playerForGame){this.playerForGame=playerForGame;this.pending=[];this.screenX=[];this.mirrorSide=null;this.players=new Set();}
  panAt(side){const mode=globalThis.KIAccess?.panning??'normal',x=this.screenX[side];if(mode==='off'||!Number.isFinite(x))return 0;return Math.max(-1,Math.min(1,(x-960)/960*(mode==='wide'?2.5:1.5)));}
  place(side){if(side!==0&&side!==1)return null;return {pan:()=>this.panAt(side),pitch:side===this.mirrorSide?globalThis.KIDCS?.MIRROR_PITCH:1};}
  updatePan(){for(const p of this.players)p.updatePan?.();}
  enqueue(events,frame,random){
   for(const event of events){
    let id=event.id;
    if(event.kind==='character-sound'){
     if(!event.samples.length)continue;
     if(typeof random!=='function')throw new Error('Native character sounds require deterministic random source');
     id=event.samples[(random()>>>0)%event.samples.length]+(event.bankOffset===undefined?(event.side?2000:0):event.bankOffset);
    }else if(event.kind!=='sound')continue;
    if(!Number.isInteger(id))continue;   // never hand the player an undefined track
    // mixer category: fighter voices, tagged / known announcer cues, else the player decides (music / sfx)
    // Shadow-skinned fighters' voices (this.shadowSides, set by the fight screen) take the DCS player's shadow effect chain.
    // Script voice lines (VM op 0x33, voiceSide) keep their mixer category but are flagged so the player routes them there.
    const shadow=!!(event.kind==='character-sound'?this.shadowSides?.[event.side]:event.voiceSide!==undefined&&this.shadowSides?.[event.voiceSide]);
    const category=event.category||(event.kind==='character-sound'?(shadow?'voice-shadow':'voice'):undefined);
    const side=event.kind==='character-sound'?event.side:event.voiceSide;
    this.pending.push({game:event.game,id,category,shadow,expires:frame+30,custom:event.custom,side,breakerSerial:event.breakerSerial});
   }
   // Loading audio must not grow a queue indefinitely or play old combat sounds later.
   if(this.pending.length>128)this.pending.splice(0,this.pending.length-128);
  }
  flush(frame){
   const players=new Map(),waiting=[];
   for(const request of this.pending){
    if(frame>request.expires)continue;
    if(!players.has(request.game))players.set(request.game,this.playerForGame(request.game));
    const player=players.get(request.game);if(!player){waiting.push(request);continue;}
    // While the custom GameOver track plays, script commands may not restart a music-channel track (dance loops).
    const track=player.index?.[request.id.toString(16).padStart(4,'0')];
    if((this.resultLoopsStopped&&track?.[2])||(this.musicMuted&&track?.[0]===0))continue;
    this.players.add(player);
    const play=()=>player.command(request.id,request.category,request.shadow,request.custom?globalThis.KICustomSounds?.buffer(request.custom):null,this.place(request.side));
    if(!this.replaceAnnouncer?.(request,play))play();
    // cross play: a script command on the music channel (a track on channel 0, stop-all 0, stop-music 3E3) also stops the
    // stage's music on the other game's player - one music channel, as in the arcade (native-music.js hold)
    const stage=this.stageMusic?.();if(stage&&stage.game!==request.game&&(request.id===0||request.id===0x3E3||player.index?.[request.id.toString(16).padStart(4,'0')]?.[0]===0))stage.hold?.();
   }
   this.pending=waiting;
  }
  stopResultLoops(){
   if(this.resultLoopsStopped)return;
   this.resultLoopsStopped=true;
   for(const player of this.players)player.stopLoops();
  }
  clear(){this.pending.length=0;this.resultLoopsStopped=false;}
 }
 class FighterCues {
  constructor(app, selections){
   this.app=app;
   this.cues=selections.map(selection=>selection.char.audioCues||[]);
   this.levels=selections.map(({char})=>Number.isFinite(char.audioCueGain)?Math.max(0,Math.min(1,char.audioCueGain)):
    char.standalone&&char.model?.paletteNames?0.25:1);
   this.buffers=new Map();
   this.sources=new Set();this.panners=new Map();
   this.standalone=selections.map(({char})=>!!char.standalone);this.instinct=[false,false];
  }
  updatePan(){const now=this.app.audio?.()?.currentTime||0;for(const {panner,place}of this.panners.values())panner.pan.setTargetAtTime(place.pan(),now,.03);}
  async preload(){
   const ctx=this.app.audio?.();
   if(!ctx)return;
   // sixteen at a time: a browser refuses more than about a thousand requests at once, and two fighters from KI (2013) bring that many
   const left=[...new Set(this.cues.flatMap(cues=>cues.map(cue=>cue.clip)))];
   const next=async()=>{
    for(let clip;!this.disposed&&(clip=left.shift())!==undefined;)try {
     const response=await fetch(clip);
     if(!response.ok)throw Error('HTTP '+response.status);
     const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
     if(!this.disposed)this.buffers.set(clip,buffer);
    }catch(error){console.warn('Custom fighter clip unavailable:',clip,error);}
   };
   await Promise.all(Array.from({length:16},next));
  }
  play(side,move,event,detail,frame,instinct){
   if(this.disposed)return;
   if(instinct!==undefined)this.instinct[side]=instinct;
   if(event==='contact')this.impact(side,this.cues[side].find(cue=>cue.as&&cue.move===move)?.as,detail);
   this.start(side,this.cues[side].filter(cue=>!cue.as&&cue.move===move&&cue.event===event&&
    (event!=='frame'||cue.animation===detail&&cue.frame===frame)&&
    (event!=='contact'||cue.contact==='either'||cue.contact===detail)));
  }
  // A blow of or on a fighter from KI (2013) lands. kind: "impact:heavy" and so on, what his own attack is (undefined: of
  // another game). The arcade fighters bring the sound of their guard and of their blows themselves, and he brings what is
  // missing: his blow always, both sides' guard and body only where the other one is no arcade fighter either.
  impact(side,kind,detail){
   const victim=side^1,both=this.standalone[side]&&this.standalone[victim],strength=/^impact:(light|medium|heavy|shadow)/.exec(kind)?.[1]||'medium';
   const sound=(who,name,contact)=>this.start(who,this.cues[who].filter(cue=>cue.move===name&&cue.event==='contact'&&cue.contact===contact));
   if(kind&&(detail==='hit'||both))sound(side,kind,detail);
   if(kind&&detail==='hit'&&this.instinct[side])sound(side,kind,'instinct');
   if(detail==='block'||both)sound(victim,'guard:'+strength,detail);
  }
  start(side,matched){
   // Cues sharing a pick are takes of one sound: one of them plays, at random (weight: how often this one next to the others).
   const picks=new Map();
   for(const cue of matched)if(cue.pick!==undefined)(picks.get(cue.pick)||picks.set(cue.pick,[]).get(cue.pick)).push(cue);
   const chosen=new Set([...picks.values()].map(FighterCues.oneOf));
   for(const cue of matched){
    if(cue.pick!==undefined&&!chosen.has(cue))continue;
    const buffer=this.buffers.get(cue.clip);
    if(!buffer)continue;
    const ctx=this.app.audio(),bus=this.app.sfxBus();
    const level=this.levels[side];
    if(!ctx||!bus||level===0)continue;
    const source=ctx.createBufferSource(),place=this.audio?.place(side);
    source.buffer=place?.pitch&&place.pitch!==1&&globalThis.KIDCS?.pitched?KIDCS.pitched(ctx,buffer,place.pitch):buffer;
    const gain=level===1?null:ctx.createGain(),panner=place&&ctx.createStereoPanner?ctx.createStereoPanner():null,out=panner||bus;
    if(panner){panner.pan.value=place.pan();panner.connect(bus);this.panners.set(source,{panner,place});}
    if(gain){gain.gain.value=level;gain.connect(out);}
    source.connect(gain||out);
    this.sources.add(source);
    source.onended=()=>{this.sources.delete(source);this.panners.delete(source);source.disconnect();gain?.disconnect();panner?.disconnect();};
    source.start(cue.delay?ctx.currentTime+cue.delay/60:0);
   }
  }
  static oneOf(takes){
   const weight=take=>take.weight>0?take.weight:1;
   let left=Math.random()*takes.reduce((sum,take)=>sum+weight(take),0);
   return takes.find(take=>(left-=weight(take))<0)||takes[takes.length-1];
  }
  release(){
   this.disposed=true;
   for(const source of this.sources)source.stop();
   this.sources.clear();
   this.buffers.clear();
  }
 }
 Audio.FighterCues=FighterCues;
 globalThis.KINativeAudio=Audio;
})();
