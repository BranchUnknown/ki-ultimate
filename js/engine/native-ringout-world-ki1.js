// KI1 stage 6-9 ring-out world lifecycle (selected stage's rules; cross-play uses the stage's game).
// Landing 88008794 (per frame via 880021A4): rule/enter in native-ringout-rules.js; 88086235 = falling side (880088B8).
// Height 88000ED0/88017214: round((y*880354F8 + 8808DFDC) * 65536), per fighter (8808DE78 / DE7C).
// Stage3DFrame 88014138: below 8808DFE0 -> 8803570C/D; at or below 8808DE74 the 3D stage hands off (8808DE3C) to the
// screen path 8801457C; otherwise 88001E78 runs with t8 = F0 (>= E6): victory level 88086230 = 2 (Supreme).
// 8801457C: 8808DE42 starts at -1200 (0xFB50), +30 per frame while < F0, then plays sound 8808DF60 once; once >= 0 it
// calls 88001E78 with t8 = 8808DF66 (< E6 on every KI1 stage): 88086236++ and EndMatch(568) on the 0x30th call.
// Screen pictures and landing overlay are rendered by KINativeRingOutRenderer; native-test.js draws the faller at source +58 scale.
// camera/pose calls, the landing's SetWinPose, and 88008794's x/z fall projection; reported as an event instead.
(function(){'use strict';
// 88035D40 + index*0x28: +8 hand-off height 8808DE74, +0C/+0E 8808DF64/66, +10 8808DF6A. The index (stage struct
// +44) and 8808DFDC / 8808DFE0 come from the disk-loaded stage struct (880359D8 -> 88610010); values below are read
// from the fight-state snapshots ki_fight_stage6..9 (ki-arcade/out/state, stages3d packs).
const STAGE={6:{index:1,base:14.0,floor:0xE0000},7:{index:0,base:Math.fround(14.4),floor:0xE6666},8:{index:2,base:14.0,floor:0xE0000},9:{index:3,base:14.0,floor:0xE0000}};
const f32=u=>new Float32Array(new Uint32Array([u]).buffer)[0];
function round(x){const n=Math.floor(x),f=x-n;return f===.5?(n&1?n+1:n):Math.round(x);}
function configure(world,image,stage){
 const s=image?.game===1&&STAGE[stage];if(!s){world.ringOutDataKI1=null;return;}
 const p=0x88035d40+s.index*0x28,data=KINativeRingOutBoundaries.decode(image,stage);
 world.ringOutDataKI1=Object.assign(data,{scale:f32(image.u32(0x880354f8)),base:s.base,floor:s.floor,handoff:image.u32(p+8)|0,t8:image.u32(p+16)<<16>>16,sound:SOUND[stage],
  // 8801457C presentation: landing row 8808DF64 (record +0C) and the landing shake table 88035D28 (ten offsets)
  presentation:{landingY:image.u16(p+12)<<16>>16,shake:Array.from({length:10},(_,i)=>image.u16(0x88035d28+i*2)<<16>>16)}});
}
const SOUND={6:0x5f5,7:0x4f7,8:0x5f5,9:0x46a}; // 8808DF60 from the same snapshots
function height(data,y){return round(Math.fround(Math.fround(Math.fround(Math.fround(y)*data.scale)+data.base)*65536));}
function detect(world,side){
 const data=world.ringOutDataKI1,scene=world.sceneState;if(!data||world.training||scene.ringOut||scene.teamFall||scene.ringOutSelectedSide!==side||world.match.phase!=='fight')return false;
 // KI1 ring-out stages (6-9) are 3D: native x is already the arcade's centred x, so no camera origin
 // (adding it put every knockdown outside the ring)
 const actor=world.actors[side],proxy=KINativeTeamFall.reader(world,side,{read:(field,n)=>actor.read(field,n)});
 const rule=KINativeRingOutRules.evaluate(data,proxy,{clock:world.match.remaining,selected:true,outside:KINativeRingOutBoundaries.outside(data,{read:(f,n)=>f===4&&n===4?(proxy.read(4,4)|0):actor.read(f,n)})});if(!rule)return false;
 if(KINativeTeamFall.relay(world,side))return KINativeTeamFall.start(world,side,rule);
 KINativeRingOutRules.enter(actor,side,rule,scene);Object.assign(scene.ringOut,{stage:data.stage,started:world.t,level:0,screen:null,count:0});
 KINativeFinalKO.restoreRates(scene.finalKO,world.actors);world.match.phase='finisher';return true;
}
// 88001E78 with t8 = F0, every frame a fighter is below the floor: it draws the faller again over the finished stage
// (level 2, native-test.js), then puts it in the falling pose for the next frame (88001F6C): reaction bits off, stream
// anim 180 (Cinder's flame layer too), frame 4 / 1 on bit 2 of the frame counter, scale 0A00. Eyedol keeps his own.
// The hand-off screen keeps the last pose. A KI2 fighter has the same tumble as anim 170 (native-stage-fall.js).
function pose(world,s){
 const a=world.actors[s.side],game=a.definition.game,type=a.definition.type;a.write(0x2C,1,a.read(0x2C)&0xCF);
 if(game===1&&type===11)return;
 if(!s.screen||!s.pose)s.pose=game===2?s.poseFrames=(s.poseFrames||0)%12+1:world.t&4?4:1;
 a.write(0x34,2,game===2?170:180);a.frame=s.pose;a.write(0x58,4,0x0A000A00);a.finisherBank=13;
 if(game===1&&type===7)a.write(0x94,1,180);
}
function advance(world){
 const scene=world.sceneState,s=scene.ringOut,data=world.ringOutDataKI1;if(!s||s.game!==1||!data||s.complete)return false;s.elapsed++;
 const h=world.actors.slice(0,2).map(a=>height(data,a.read(12,4)|0)),below=h.map(v=>v<data.floor);
 if(!s.screen&&below.some((b,i)=>b&&h[i]<=data.handoff)){s.screen={step:-1200,height:0,landing:0,shake:0,sound:false,overlayCalls:0};world.emit([{kind:'stage-ringout-screen',game:1,stage:s.stage,side:s.side,script:0x8801457c}]);}
 if(s.level===2)pose(world,s);
 if(!s.screen){if(below[0]||below[1])s.level=2;return true;}
 const q=s.screen,t=KINativeRingOutPresentation.screenClock(q,data.presentation);Object.assign(q,t.state);
 q.view={row:t.row,shake:t.shake,actorY:t.actorY,overlay:t.overlay};   // what the screen shows this frame (renderer)
 // 880147F4 runs on every overlay frame; its counter 8808DE4A (cleared with the screen state) only ever adds 1 and stops at
 // (count - 2) << 8808DF68, so the call number fixes the frame (the count is disk-bank data, applied by the renderer)
 q.view.overlayCall=t.overlay?q.overlayCalls++:null;
 if(s.stage===7&&t.actorY!==null&&t.actorY>=data.presentation.landingY&&world.actors[s.side].definition.game===2)s.hideFaller=true;
 if(t.sound)world.emit([{kind:'sound',game:1,id:data.sound}]);
 if(q.step<0)return true;
 if(data.t8>=0xe6){s.level=2;return true;} // no KI1 stage takes this branch
 if(++s.count!==0x30)return true;
 s.complete=true;const event=world.match.finish(s.side^1,'ring-out');world.match.phase='over';world.match.wait=0;if(world.options.onMatchEvent)world.options.onMatchEvent(event);return true;
}
globalThis.KINativeRingOutWorldKI1=Object.freeze({configure,detect,advance,height,STAGE,SOUND});})();
