// Arcade-compatible sprite ordering, independent of either game's memory addresses.
(function(){
 'use strict';
 class DrawOrder {
  constructor(indices=Array.from({length:40},(_,i)=>i)) {
   if(![32,40].includes(indices.length)||new Set(indices).size!==indices.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=indices.length))throw new Error('Invalid native draw order');
   this.indices=Uint8Array.from(indices);this.requests=[];
  }
  // by = the slot whose turn made the request; a script can move the other fighter (native-vm.js op 10)
  set(index,rank,by=index) {
   if(!Number.isInteger(index)||index<0||index>=this.indices.length||!Number.isInteger(rank)||rank<1||rank>this.indices.length)throw new RangeError('Invalid native draw rank');
   this.requests.push({slot:index,position:rank,by});
   const order=Array.from(this.indices);if(order[rank-1]===index)return;
   order.splice(order.indexOf(index),1);order.splice(rank-1,0,index);this.indices.set(order);
  }
  static betweenFighters(order,actors){
   const effects=order.filter(i=>actors[i]?.hitEffect||actors[i]?.flareGhost);
   if(!effects.length)return order;
   const stack=order.filter(i=>!effects.includes(i)),front=stack.findLastIndex(i=>i<2);
   stack.splice(front<0?stack.length:front,0,...effects);
   return stack;
  }
 }
 globalThis.KINativeDrawOrder=DrawOrder;
})();
