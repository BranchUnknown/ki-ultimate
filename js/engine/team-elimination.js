(function(){
'use strict';
const FULL=0x7800;
class TeamElimination {
 constructor(size){
  if(![3,4,5].includes(size))throw Error('Select three to five fighters per team');
  this.size=size;this.teams=[[],[]];this.reset();
 }
 get drafted(){return this.teams[0].length+this.teams[1].length;}
 get filled(){return this.drafted===this.size*2;}
 get draftSide(){return this.teams[0].length<this.size?0:1;}
 add(side,pick){
  if(this.filled||side!==this.draftSide||!pick?.char)throw Error('Invalid team draft pick');
  this.teams[side].push({...pick});
 }
 remaining(){return this.slots.map(slot=>this.size-slot);}
 reset(){this.slots=[0,0];this.health=[FULL,FULL];this.winner=undefined;}
 pick(stage){
  const out=this.slots.map((index,side)=>({...this.teams[side][index]}));
  out.teamElimination=this;out.teamSlots=this.slots.slice();out.oneBarHealth=this.health.slice();out.teamRemaining=this.remaining();
  if(stage)out.nativeStage=stage;
  return out;
 }
 complete(winner,actors){
  for(let side=0;side<2;side++){
   if(winner===side)this.health[side]=Math.max(1,actors[side].read(0x54,2));
   else{this.slots[side]++;this.health[side]=FULL;}
  }
  const remaining=this.slots.map(slot=>this.size-slot);
  if(!remaining[0]||!remaining[1])this.winner=remaining[0]?0:remaining[1]?1:null;
  return remaining;
 }
}
globalThis.KITeamElimination=TeamElimination;
})();
