// Source polygon collision on native actors. Produces contacts; acceptance and damage are separate.
(function () {
 'use strict';
 const s8=n=>(n<<24)>>24,s16=n=>(n<<16)>>16;
 const div=(n,d)=>d===0?(n<0?1:-1):Math.trunc(n/d)|0;
 function roundedDistance(square) {
  const value=Math.fround(Math.sqrt(Math.fround(square))),floor=Math.floor(value),fraction=value-floor;
  return fraction===0.5?(floor&1?floor+1:floor):Math.round(value);
 }
 function edges(points) {
  return points.map((p,i)=>{
   const q=points[(i+1)%points.length],dx=p[0]-q[0];
   return {p,q,slope:div((p[1]-q[1])*256,dx),intercept:div(p[0]*q[1]-p[1]*q[0],dx)};
  });
 }
 function intersection(attack,hurt) {
  const defender=edges(hurt);
  for(let i=0;i<attack.length;i++) {
   const p=attack[i],q=attack[(i+1)%attack.length],dx=p[0]-q[0];
   const slope=div((p[1]-q[1])*256,dx),intercept=div(p[0]*q[1]-p[1]*q[0],dx);
   for(let edgeIndex=0;edgeIndex<defender.length;edgeIndex++) {
    const edge=defender[edgeIndex];
    if(Math.min(p[1],q[1])>Math.max(edge.p[1],edge.q[1])||Math.min(edge.p[1],edge.q[1])>Math.max(p[1],q[1]))continue;
    const lo=Math.max(Math.min(p[0],q[0]),Math.min(edge.p[0],edge.q[0])),hi=Math.min(Math.max(p[0],q[0]),Math.max(edge.p[0],edge.q[0]));
    if(lo>hi)continue;
    const x=div(Math.imul(intercept-edge.intercept,256),edge.slope-slope);
    if(lo<=x&&x<=hi)return {attackEdge:i,hurtEdge:edgeIndex};
   }
  }
  return null;
 }
 function intersects(attack,hurt) {return intersection(attack,hurt)!==null;}
 function pointsFromBytes(bytes,p,count,flip,height,bias,distance=0) {
  const points=[];
  for(let i=0;i<count;i++) {
   let y=(bytes[p+2*i+1]-bias)&255;if(y>64)y-=256;
   points.push([s16((flip?-s8(bytes[p+2*i]):s8(bytes[p+2*i]))+distance),s16(height-y)]);
  }
  return points;
 }
 function rectanglePolygons(boxes,flip,height=0,distance=0) {
  return (boxes||[]).map(([x,y,w,h])=>{
   const left=distance+(flip?-x-w:x),top=height-y;
   return [[left,top],[left+w,top],[left+w,top-h],[left,top-h]];
  });
 }
 function customPolygons(actor,kind,flip,distance=0) {
  return rectanglePolygons(actor.customBoxes?.[kind],flip,(actor.read(0x0C,4)|0)/256,distance);
 }
 function hurtIndex(actor){
  return actor.read(0x8B)?actor.read(0x8B)-1:(actor.read(0x2C)&1)?1:(actor.read(0x98,4)|0)>=0x801?2:0;
 }
 function overlayShapes(pool,actor,actorIndex,fighterDistance){
  if(actor.customFighter){
   const flip=!!(actor.read(0x24)&128);
   return {hit:rectanglePolygons(actor.customBoxes?.hit,flip),hurt:rectanglePolygons(actor.customBoxes?.hurt,flip)};
  }
  const flip=!!(actor.read(0x24)&4),hit=[],hurt=[],bodySlot=actor.read(0xAC,4)-1;
  if(actorIndex<2){
   const shape=actor.definition.hurtShape(hurtIndex(actor));
   if(shape[0]>0&&shape[0]<=4)hurt.push(pointsFromBytes(shape,1,shape[0],flip,0,0));
  }
  for(let slot=0;slot<32;slot++){
   const p=slot*12;
   if(!pool.bytes[p+2]||pool.bytes[p]!==actorIndex)continue;
   const polygon=pointsFromBytes(pool.bytes,p+4,4,flip,0,63);
   hit.push(polygon);
   if(actorIndex<2&&slot===bodySlot&&fighterDistance<=156*256)hurt.push(polygon);
  }
  return {hit,hurt};
 }
 function polygonsOverlap(a,b) {
  for(const polygon of [a,b])for(let i=0;i<polygon.length;i++){
   const p=polygon[i],q=polygon[(i+1)%polygon.length],x=q[1]-p[1],y=p[0]-q[0];
   if(!x&&!y)continue;
   const ap=a.map(point=>point[0]*x+point[1]*y),bp=b.map(point=>point[0]*x+point[1]*y);
   if(Math.max(...ap)<=Math.min(...bp)||Math.max(...bp)<=Math.min(...ap))return false;
  }
  return true;
 }
 function overlaps(pool,slot,attacker,victim,victimIndex,context={}) {
  const dx=((victim.read(4,4)-attacker.read(4,4)+128)|0)>>8,dz=((victim.read(8,4)-attacker.read(8,4)+128)|0)>>8;
  const square=(Math.imul(dx,dx)+Math.imul(dz,dz))|0;
  if(square>0x9000||square<0)return false;
  const distance=roundedDistance(square),swap=((victim.read(0x68,4)-attacker.read(0x68,4))|0)<=0;
  const flipVictim=!!(victim.read(0x24)&4)!==swap,flipAttacker=!!(attacker.read(0x24)&4)!==swap;
  const custom=slot===null;
  const attack=custom?null:pointsFromBytes(pool.bytes,slot*12+4,4,flipAttacker,(attacker.read(0x0C,4)|0)>>8,63);
  const attacks=custom?customPolygons(attacker,'hit',!!(attacker.read(0x24)&128)!==swap):null;
  if(victim.customFighter){
   const hurts=customPolygons(victim,'hurt',!!(victim.read(0x24)&128)!==swap,distance);
   return (attacks||[attack]).some(a=>hurts.some(h=>polygonsOverlap(a,h)))?(context.detail?{edgeOffset:0}:true):false;
  }
  const shape=victim.definition.hurtShape(hurtIndex(victim)),count=shape[0];
  if(count<1||count>4)throw new Error('Unsupported source hurt polygon vertex count '+count);
  const hurt=[pointsFromBytes(shape,1,count,flipVictim,(victim.read(0x0C,4)|0)>>8,0,distance)];
  const ownHandle=victim.read(0xAC,4)-1;
  if(attacker.read(0)!==0x12&&(context.fighterDistance===undefined?distance:context.fighterDistance>>8)<=156&&ownHandle>=0&&ownHandle<32) {
   const p=ownHandle*12;
   if(pool.bytes[p+2]&&pool.bytes[p]===victimIndex)hurt.push(pointsFromBytes(pool.bytes,p+4,4,flipVictim,(victim.read(0x0C,4)|0)>>8,63,distance));
  }
  let edgeOffset=0;
  for(const polygon of hurt) {
   if(custom){
    if(attacks.some(a=>polygonsOverlap(a,polygon)))return context.detail?{edgeOffset}:true;
    edgeOffset+=polygon.length;
    continue;
   }
   const hit=intersection(attack,polygon);
   if(hit)return context.detail?{edgeOffset:(edgeOffset+hit.hurtEdge)*16,attackEdge:hit.attackEdge}:true;
   edgeOffset+=polygon.length;
  }
  return false;
 }
 class Collision {
  constructor(){this.frame=0;}
  collect(pool,actors,context={}) {
   const contacts=[];this.frame++;
   for(const fighter of actors.slice(0,2))if(fighter.definition.game===2)fighter.write(-0x1B0,4,0);else fighter.propContactActive=0;
   const order=Array.from({length:32},(_,i)=>this.frame&1?31-i:i);
   for(const slot of order) {
    const p=slot*12,life=pool.bytes[p+2];if(!life)continue;
    if(life!==240)pool.bytes[p+2]--;
    const actorIndex=pool.bytes[p],ownerIndex=pool.bytes[p+1],attacker=actors[actorIndex];
    if(!attacker)throw new Error('Attack references missing native actor');
    if(actorIndex===ownerIndex&&attacker.definition.game===2)attacker.write(-0x1B0,1,pool.bytes[p+2]);
    if(actorIndex===ownerIndex&&attacker.definition.game===1)attacker.propContactActive=pool.bytes[p+2];
    for(let victimIndex=0;victimIndex<Math.min(2,actors.length);victimIndex++) {
     const victim=actors[victimIndex];if(victimIndex===actorIndex||victimIndex===ownerIndex||victim.read(0xA4))continue;
     if(!pool.bytes[p+2]&&attacker.read(0)!==0x12) {
      victim.write(0x5C,1,0);
      // KI1 88008FD8..9034 accepts an expired box under FinisherActive;
      // KI2 103D8..10428 also accepts its authored no-KO phase. Training's
      // damage-only noKO policy must not enable this branch.
      const sourceFinisher=context.finisher||(attacker.definition.game===2&&context.sceneState?.noKO);
      if(context.forceExpiredContact||sourceFinisher||actorIndex===context.authoredComboSide) {contacts.push(Object.freeze({slot,actorIndex,ownerIndex,victimIndex}));continue;}
     }
     if(actorIndex<2 && victim.definition.game===2 && victim.read(-0x1F0)&&!KINativeHurtFilter.allowed(attacker,victim))continue;
     const hit=overlaps(pool,slot,attacker,victim,victimIndex,{...context,detail:true});
     if(hit)contacts.push(Object.freeze({slot,actorIndex,ownerIndex,victimIndex,edgeOffset:hit.edgeOffset}));
    }
   }
   for(let actorIndex=0;actorIndex<2;actorIndex++){
    const attacker=actors[actorIndex],victimIndex=actorIndex^1,victim=actors[victimIndex],attack=attacker.customAttack;
    if(!attack||victim.read(0xA4)||(attacker.read(0x2C)&24))continue;
    const range=attack.move.active.findIndex(([start,end])=>start<=attack.frame&&attack.frame<=end);
    if(range<0||attack.landed.has(range)||!overlaps(pool,null,attacker,victim,victimIndex))continue;
    contacts.push({actorIndex,ownerIndex:actorIndex,victimIndex,customAttack:attack,range});
   }
   for(const shot of context.customShots||[]){
    const actorIndex=shot.side,victimIndex=actorIndex^1,victim=actors[victimIndex];
    if(shot.spent||shot.hit||victim.read(0xA4))continue;
    const pack=actors[actorIndex].customFighter,frame=KINativeCustomFighter.shotFrame(shot);
    const customBoxes=pack.collision[shot.spec.animation+'/'+frame];
    if(!customBoxes?.hit.length)continue;
    const fields={4:shot.x,8:shot.z,12:shot.y,0x68:context.screenLine?.point(shot.x,shot.z)??shot.x,0x24:shot.flip?128:0};
    const proxy={customBoxes,read:offset=>fields[offset]||0};
    if(overlaps(pool,null,proxy,victim,victimIndex))contacts.push({actorIndex,ownerIndex:actorIndex,victimIndex,
     customAttack:{move:shot.spec,landed:shot.landed},customShot:shot,range:0});
   }
   return contacts;
  }
 }
 globalThis.KINativeCollision=Object.freeze({Collision,overlaps,intersects,roundedDistance,overlayShapes,rectanglePolygons});
})();


