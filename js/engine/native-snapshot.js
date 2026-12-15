// Save and reload a whole Ultimate fight (KINativeWorld) in place: const snap=KINativeSnapshot.save(world); ...play on...;
// KINativeSnapshot.restore(world,snap) puts every fighter, projectile, timer, CPU brain, input history, RNG seed and match
// state back exactly as it was, as often as wanted (the snapshot is never used up). Objects keep their identity: code
// holding world.actors[0] or a trainer still holds the live one after a restore. Objects made after the save are dropped.
// Used to branch from one moment of a fight (combo search tools) instead of replaying the fight from its start.
// Not saved, because the fight never changes them: ROM images, fighter definitions (actor.definition is restored as a
// reference, so Spinal's morph still comes back) and frozen objects; functions are kept as references. Not covered:
// Training's random route choice (Math.random), which a search should not use (configure 'manual' or fixed routes).
(function(){
 'use strict';
 const shared=o=>(globalThis.KINative&&o instanceof KINative.Image)||(o.image&&globalThis.KINative&&o.image instanceof KINative.Image&&'game' in o);
 const exotic=o=>o instanceof Promise||o instanceof WeakMap||o instanceof WeakSet||(typeof Node!=='undefined'&&o instanceof Node);   // page objects, if a screen ever hangs one on the world
 // One record per reachable object: what it held at save time. Children are walked too.
 function save(world){
  const records=new Map(),stack=[world];
  const visit=v=>{if(v&&typeof v==='object'&&!records.has(v))stack.push(v);};
  while(stack.length){
   const o=stack.pop();if(records.has(o))continue;
   if(shared(o)||exotic(o)){records.set(o,null);continue;}
   // views (typed arrays, DataViews) share memory blocks: each block is copied once (a CPU's arcade AI machine has
   // ~11 MB under several views); a view itself never changes what it looks at.
   if(ArrayBuffer.isView(o)){records.set(o,null);visit(o.buffer);continue;}
   if(o instanceof ArrayBuffer){records.set(o,{bytes:new Uint8Array(o).slice()});continue;}
   const frozen=Object.isFrozen(o);let record=null;
   if(Array.isArray(o)){if(!frozen)record={items:o.slice()};o.forEach(visit);}
   else if(o instanceof Map){if(!frozen)record={entries:[...o]};o.forEach((v,k)=>{visit(k);visit(v);});}
   else if(o instanceof Set){if(!frozen)record={values:[...o]};o.forEach(visit);}
   else{
    const props=[];
    for(const key of Reflect.ownKeys(o)){
     const d=Object.getOwnPropertyDescriptor(o,key);if(!('value' in d))continue;   // accessors: never call a getter here
     visit(d.value);if(!frozen&&d.writable)props.push(key,d.value);
    }
    if(!frozen)record={props,keys:Reflect.ownKeys(o)};
   }
   records.set(o,record);
  }
  return {records};
 }
 function restore(world,snap){
  for(const [o,r] of snap.records){
   if(!r)continue;
   if(r.bytes){new Uint8Array(o).set(r.bytes);continue;}
   if(r.items){o.length=0;o.length=r.items.length;r.items.forEach((v,i)=>{o[i]=v;});continue;}   // keeps empty slots empty
   if(r.entries){o.clear();for(const [k,v] of r.entries)o.set(k,v);continue;}
   if(r.values){o.clear();for(const v of r.values)o.add(v);continue;}
   // same fields in the same order: just put the values back. Otherwise (a field came or went) rebuild the object in
   // its saved field order, since code that walks an object's fields sees that order.
   const now=Reflect.ownKeys(o);
   if(now.length!==r.keys.length||now.some((k,i)=>k!==r.keys[i]))for(const key of now){const d=Object.getOwnPropertyDescriptor(o,key);if(d.configurable)delete o[key];}
   for(let i=0;i<r.props.length;i+=2)o[r.props[i]]=r.props[i+1];
  }
  return world;
 }
 // A text fingerprint of the whole fight state (same walk as save): equal fingerprints = equal fights. For tests.
 function hash(buffer){   // FNV-1a over 32-bit words (and the tail bytes)
  const words=new Int32Array(buffer,0,buffer.byteLength>>2),tail=new Uint8Array(buffer,words.length<<2);let h=0x811C9DC5|0;
  for(let i=0;i<words.length;i++)h=Math.imul(h^words[i],0x01000193);for(let i=0;i<tail.length;i++)h=Math.imul(h^tail[i],0x01000193);
  return (h>>>0).toString(16);
 }
 function fingerprint(world){
  const ids=new Map(),out=[],stack=[world];
  const ref=v=>{if(v===null||typeof v!=='object')return typeof v==='function'?'f':typeof v==='number'&&Number.isNaN(v)?'NaN':JSON.stringify(v)??String(v);
   if(!ids.has(v)){ids.set(v,ids.size);stack.push(v);}return '#'+ids.get(v);};
  ids.set(world,0);
  while(stack.length){
   const o=stack.shift(),id=ids.get(o);
   if(shared(o)||exotic(o)){out.push(id+'=shared');continue;}
   if(ArrayBuffer.isView(o)){out.push(id+'=view '+ref(o.buffer)+' '+o.byteOffset+'+'+o.byteLength);continue;}
   if(o instanceof ArrayBuffer){out.push(id+'=bytes '+o.byteLength+' '+hash(o));continue;}
   if(Array.isArray(o))out.push(id+'=['+o.map(ref).join(',')+']');
   else if(o instanceof Map)out.push(id+'=M['+[...o].map(([k,v])=>ref(k)+':'+ref(v)).join(',')+']');
   else if(o instanceof Set)out.push(id+'=S['+[...o].map(ref).join(',')+']');
   else out.push(id+'={'+Reflect.ownKeys(o).map(k=>{const d=Object.getOwnPropertyDescriptor(o,k);return String(k)+':'+('value' in d?ref(d.value):'get');}).join(',')+'}');
  }
  return out.join('\n');
 }
 globalThis.KINativeSnapshot=Object.freeze({save,restore,fingerprint});
})();
