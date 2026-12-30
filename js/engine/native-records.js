// Native results enter the original cabinet routines. No JS leaderboard/byte-format reimplementation.
(function(){'use strict';
function snapshot(world,picks){
 if(world.training||!['finish','over'].includes(world.match.phase)||world.recordsInvalid||!world.sceneState.recordTicks)return null;
 const s=world.sceneState,winner=world.match.winner;
 const cabinet=world.actors.slice(0,2).map((a,i)=>!a.customFighter&&!picks?.[i]?.char?.ultimateOnly);
 if(!cabinet.some((eligible,i)=>eligible&&!world.players?.[i]?.cpu))return null;
 const result={winner,ticks:s.recordTicks||0,endCode:s.ultra?2:world.match.reason==='ring-out'?3:world.match.reason==='no-mercy'?(s.endMusic===5?5:4):world.match.reason==='humiliation'?5:0,
  players:Object.freeze(world.actors.slice(0,2).map((a,i)=>Object.freeze({game:cabinet[i]?a.definition.game:0,type:a.definition.type,human:cabinet[i]&&!world.players?.[i]?.cpu,score:a.definition.game===1?a.read(0xB4,4)|0:0,combo:a.read(0xE7),points:s.comboPoints?.[i]||0,damage:s.comboDamage?.[i]||0,hits:s.recordHits?.[i]||0})))};
 Object.defineProperty(result,'token',{value:s});return Object.freeze(result);
}
async function call(r,pc,registers={},stack=[]){
 const b=r.board,m=b.m,done=0x88000000;let returned=false;
 m.rl.fill(0);m.rh.fill(0);m.rl[29]=0x887E0000|0;m.rh[29]=-1;
 for(const [key,value]of Object.entries(registers)){m.rl[key]=value|0;m.rh[key]=value>>31;}
 for(let i=0;i<stack.length;i++)m.wr32(0x887E0010+i*4,stack[i]);
 m.rl[31]=done|0;m.rh[31]=-1;m.T[0]=()=>{returned=true;m.stop=true;return done|0;};b.pc=pc|0;b.npc=undefined;
 for(let f=0;!returned;f++){if(f>1200)throw Error('Native records source call timed out '+pc.toString(16));await KIBoot.frame(b,r.disk);}
 return {v0:m.rl[2],v1:m.rl[3]};
}
function nameWord(game,name){if(!/^[A-Z]{3}$/.test(name))throw Error('Record initials require three letters A-Z');return game===1?(name.charCodeAt(0)-64)|((name.charCodeAt(1)-64)<<5)|((name.charCodeAt(2)-64)<<10):name.charCodeAt(0)|(name.charCodeAt(1)<<8)|(name.charCodeAt(2)<<16);}
class Session{
 constructor(){this.boards=new Map();this.merged=new WeakSet();}
 async board(game){
  if(this.boards.has(game))return this.boards.get(game);
  const r=await KIBoot.openArcade(game),m=r.board.m;
  if(game===1){for(let p=0x88040EE0;p<=0x88040F04;p+=4)m.wr32(p,0);m.wr32(0x88040EF8,0xFFFFFFFF);m.wr32(0x88040EFC,0xFFFFFFFF);}
  else{await call(r,0x880247DC);for(const p of[0x887FF178,0x887FF1F8,0x887FF2A8,0x887FF328])await call(r,0x88024C34,{2:p});}
  this.boards.set(game,r);return r;
 }
 async merge(result){
  if(!result||this.merged.has(result.token||result))return [];this.merged.add(result.token||result);const candidates=[];
  for(const game of[1,2]){
   const active=result.players.map(p=>p.game===game&&p.human);if(!active.some(Boolean))continue;
   const r=await this.board(game),m=r.board.m;
   if(game===1){
    await call(r,0x88025F6C);
    m.wr32(0x88086204,result.winner===null?0:result.winner+1);m.wr32(0x88086220,result.endCode===2?1:0);m.wr32(0x88086224,result.ticks);
    result.players.forEach((p,i)=>{m.wr32(0x8808F844+i*4,active[i]?(p.type-1)*2+1:0xFFFF);m.wr32(0x88086208+i*4,p.game===1?(p.score+(m.rd32(0x88040F00+i*4)|0))|0:0);m.wr32(0x88086210+i*4,p.game===1?p.combo:0);m.wr32(0x88086218+i*4,p.game===1?p.points:0);});
    await call(r,0x880263A8);
    for(let side=0;side<2;side++)if(active[side]){
     const categories=[];for(let category=1;category<=16;category++){if(result.winner===side&&(category===3||category===4))continue;const q=await call(r,0x88030400,{4:side,5:category});if(q.v0)categories.push(category);}
     if(categories.length)candidates.push({game,side,categories,result,committed:false});
     else if(result.winner!==side)await call(r,0x88030958,{4:side});
    }
   }else{
    result.players.forEach((p,i)=>{m.wr8(0x887FF148+i*0x130,active[i]?1:0);m.wr8(0x887FF15B+i*0x130,p.game===2?p.type-1:0);m.wr32(0x887F56D0+i*4,p.game===2?p.combo:0);m.wr32(0x887F56D8+i*4,p.game===2?p.damage:0);m.wr32(0x887F56E0+i*4,p.game===2?p.hits:0);});
    m.wr32(0x887F56C4,result.winner===null?0:result.winner+1);m.wr8(0x887F56FC,result.endCode);m.wr32(0x887F56EC,result.ticks);await call(r,0x88024C78);
    for(let side=0;side<2;side++)if(active[side]){
     const stats=[0x887FF178+side*0x130,0x887FF1F8+side*0x130],masks=[];
     for(const stat of stats)masks.push((await call(r,0x880249B4,{2:stat})).v1);
     if(masks.some(Boolean))candidates.push({game,side,stats,masks,result,committed:false});
    }
   }
  }
  return candidates;
 }
 async commit(candidate,name){
  if(candidate.committed)throw Error('Record result already committed');const {game,side}=candidate,r=await this.board(game),m=r.board.m,word=nameWord(game,name);
  if(game===1){
   m.wr32(0x88040EF8+side*4,word);await call(r,0x8803076C,{4:side});
   if(candidate.result.winner!==side)await call(r,0x88030958,{4:side});
   await call(r,0x88025F94);await call(r,0x88025FE0);
  }else{
   for(let i=0;i<candidate.stats.length;i++)if(candidate.masks[i])await call(r,0x880249C0,{2:candidate.stats[i],27:word});
   await call(r,0x88024834);
  }
  // Two dialect boards may qualify together. Read the latest other-game entry
  // before saving so the second board cannot overwrite the first one's sectors.
  new KICabinetRecords.Store(globalThis.localStorage).capture(r.board,game);candidate.committed=true;return word;
 }
}
globalThis.KINativeRecords=Object.freeze({snapshot,call,nameWord,Session});
})();

