// Source throw pose requests and held-opponent placement. Scene ownership replaces RAM globals.
(function(){
'use strict';
// Source throw inventory (engine-throw-inventory); excludes Tusk Ultra and Glacius freeze ender/No Mercy.
const THROW_MOVES={1:[5,78,79],2:[15,48,64],3:[40,44,56],4:[5,78,79],5:[5,78,79],6:[],7:[5,78,79],8:[5,78,79],9:[5,78,79],10:[5,19,78,79],11:[5,78,79]};
function isThrowMove(actor,id){return actor.definition.game===2&&!!THROW_MOVES[actor.definition.type]?.includes(id);}
const signed8=n=>n<<24>>24;
// match statistics: the grab connected
function landed(actor,context){if(isThrowMove(actor,actor.read(-0x180)))context.stats?.throwLanded(context.actorIndex);}
function targetFor(actor,context,poseOnly=true){
 const target=context.opponent;if(!target)throw new Error('Native throw requires opponent');
 if(actor.definition.game!==2||(poseOnly&&target.definition.game!==2))throw new Error('Native cross-game throw poses require semantic mapping');
 return target;
}
function pose(actor,group,context){
 const state=context.sceneState;if(!state)throw new Error('Native throw requires scene ownership');
 if(state.grabOwner!==((context.side||0)|128))return false;
 // Near-term cross-game fallback: a KI1 victim has none of KI2's thrown-pose moves (table 88030050). Hold it in KI1's
 // indefinite airborne pose (reaction 20, as between Ultra hits); the throw's placement carries it and the release
 // hit's reaction ends the hold. Replace with per-throw pose mappings.
 if(actor.definition.game===2&&context.opponent?.definition.game===1){
  // being grabbed ends a KI1 fade / Heatsink like any hit (native-combat clears +95 / +97 on contact)
  const target=context.opponent;target.write(0x10,4,0);target.write(0x3C,2,0);target.write(0x95,1,0);target.write(0x97,1,0);
  // Tusk's fifth-ender lift replaces an existing combo reaction. The KI2
  // held pose retains the reacting bit through the slam.
  const comboLift=actor.definition.type===4&&actor.read(-0x180)===94&&group===2;
  KINativeReactions.start(target,20,actor);
  if(comboLift)target.timer=50*256;   // KI2 holds through the slam, 47–49 active frames after the lift.
  state.throwPosePending=1;landed(actor,context);return true;
 }
 const target=targetFor(actor,context),move=actor.definition.image.u8(0x88030050+(group<<4)+target.read(0)-1);
 target.write(0x10,4,0);target.write(0x3C,2,0);target.write(0xBF,1,move);state.throwPosePending=1;landed(actor,context);return true;
}
function place(actor,group,frame,context){
 const target=targetFor(actor,context,false),image=actor.definition.image,type=target.definition.game===2?target.read(0):KINative.counterpartType(target.read(0));
 const table=image.u32(0x88030184+((group<<4)+type)*4),x=signed8(image.u8(table+frame*2)),y=image.u8(table+frame*2+1);
 const direction=context.cameraDirection||[256,0],sign=context.side?-1:1;
 target.write(0x90,4,0);target.write(0x0C,4,actor.read(0x0C,4)+(y<<8));target.write(0x10,4,-0x400);
 target.write(4,4,actor.read(4,4)+Math.imul(direction[0]*sign,x));target.write(8,4,actor.read(8,4)+Math.imul(direction[1]*sign,x));
}
function pending(actor,context){
 if(actor.definition.game!==2||!actor.read(0xBF))return false;
 const move=actor.read(0xBF);actor.write(0xBF,1,0);KINativeMoves.start(actor,move,context);actor.write(0xF6,2,context.frameCounter||0);return true;
}
globalThis.KINativeGrabs=Object.freeze({pose,place,pending,isThrowMove,THROW_MOVES});
})();
