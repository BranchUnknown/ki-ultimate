'use strict';

// Input rectangles are measured from the source image origin, x right and y down.
// The source anchor marks the fighter's feet. Output uses arcade pixels from that anchor.
function importCollision(source, animationMap) {
 const anchor=source?.anchor,scale=source?.pixelsPerArcadePixel;
 if(source?.version!==1||!Array.isArray(anchor)||anchor.length!==2||!anchor.every(Number.isFinite)||!Number.isFinite(scale)||scale<=0||!Array.isArray(source.frames)||!source.frames.length){
  throw Error('Collision data needs version 1, anchor [x,y], positive pixelsPerArcadePixel and a non-empty frames array.');
 }
 const animations=new Map(animationMap.entries.map(entry=>[entry.key,entry.pose_times.length]));
 const frames=Object.create(null);
 for(const [index,entry] of source.frames.entries()){
  const fail=message=>{throw Error('Collision frame '+(index+1)+': '+message);};
  const count=animations.get(entry?.animation),frame=entry?.frame;
  if(!count||!Number.isInteger(frame)||frame<1||frame>count)fail('expected an animation key and a valid one-based pose index');
  const origin=entry.anchor??anchor;
  if(!Array.isArray(origin)||origin.length!==2||!origin.every(Number.isFinite))fail('anchor must be [x,y]');
  const key=entry.animation+'/'+frame;
  if(frames[key])fail('duplicate pose '+key);
  const boxes=kind=>{
   const list=entry[kind]??[];
   if(!Array.isArray(list)||list.length>32)fail(kind+' must be a list of up to 32 rectangles');
   return list.map(box=>{
    if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)fail(kind+' rectangles must be [x,y,width,height] with positive dimensions');
    const result=[(box[0]-origin[0])/scale,(box[1]-origin[1])/scale,box[2]/scale,box[3]/scale];
    if(result.some(value=>!Number.isFinite(value)||Math.abs(value)>4096))fail(kind+' rectangle exceeds arcade bounds');
    return result;
   });
  };
  frames[key]={hit:boxes('hit'),hurt:boxes('hurt')};
 }
 return {version:1,frames};
}
module.exports={importCollision};
