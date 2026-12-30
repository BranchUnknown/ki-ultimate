// Persistent arcade entitlements and per-run cabinet settings.
// Cash (story frame): exploring the Ultratech archive, you just happen to have a $5 bill on you.
// 50 cents = one credit = one start or continue, so the $5 bill is 10 credits (2026-12-13; it was $1 a credit). At game
// over the machine mysteriously spits the bill back out, so every run starts with the same cash (js/game/arcade.js). The
// Cash cheat ('startingCash') changes how much you happened to have (CASH_BILLS). Onlooker gifts, the Spinal bonus and the
// parent bailout are gone.
(function(){
'use strict';
const KEY='kiu.arcade.v1',LEVELS=['Very Easy','Easy','Medium','Hard','Extra Hard'];
const cabinet={
 1:{credits:0x8808F3E8,freeplay:0x8803A150,startCost:0x8803A154,continueCost:0x8803A158,difficulty:0x8803A168,end:0x88088522,draw:0x88089F20,actors:[0x8808BC00,0x8808BD00],cpu:[0x8808F5F3,0x8808F5F7]},
 2:{credits:0x887FF124,freeplay:0x88036500,startCost:0x88036504,continueCost:0x88036508,difficulty:0x88036518,end:0x887F7A3A,draw:0x887F9838,actors:[0x887FC0B0,0x887FC1B0],cpu:[0x887FF43B,0x887FF43F]}
};
const CASH=5,CASH_BILLS=[1,5,10,20,50];
// credits for a cash amount (two a dollar; the cabinet counts to 99, so the $50 bill gives 99) and the money a credit count is worth
const credits=dollars=>Math.min(99,Math.max(0,Math.round(dollars*2))),money=n=>'$'+(n%2?(n/2).toFixed(2):String(n/2)),CREDITS=credits(CASH);
const defaults=()=>({difficulty:2,earned:false,freeplayEnabled:false,blood:true,ruleset:'arcade',wins:{medium:false,hard:false,extraHard:false}});
// ultimate: the Ultimate Ladder's settings (difficulty 0..9 = KIUltimateLadder.LEVELS, 6..9 once unlocked; free play on by default, off = the $5 Challenge)
const fresh=()=>({games:{1:defaults(),2:defaults()},ultimate:{difficulty:2,freeplay:true,survival:false,collapse:false,finisherRule:false,survivalStart:0,survivalUnlocked:0,survivalBest:{}},cash:CASH,animationTools:true,hitResolution:true,finisherShortcuts:true,modifiers:{infiniteJuggles:false}});
function unlocked(game,p,level){return level<3||(level===3?(p.wins.medium||p.wins.hard||p.wins.extraHard):(p.wins.hard||p.wins.extraHard));}
function clean(raw){const out=fresh();for(const game of [1,2]){const p=raw?.games?.[game];if(!p)continue;const next=out.games[game];for(const [key,max]of [['difficulty',4]])if(Number.isInteger(p[key])&&p[key]>=0&&p[key]<=max)next[key]=p[key];for(const key of ['medium','hard','extraHard'])next.wins[key]=p.wins?.[key]===true;if(p.earned===true&&!p.wins)next.wins.hard=true;next.earned=next.wins.hard||next.wins.extraHard;next.freeplayEnabled=next.earned&&p.freeplayEnabled===true;next.blood=p.blood!==false;next.ruleset=game===1&&p.ruleset==='snes'?'snes':'arcade';if(!unlocked(game,next,next.difficulty))next.difficulty=2;}if(CASH_BILLS.includes(raw?.cash))out.cash=raw.cash;if(typeof raw?.animationTools==='boolean')out.animationTools=raw.animationTools;if(typeof raw?.hitResolution==='boolean')out.hitResolution=raw.hitResolution;for(const key of Object.keys(out.modifiers))out.modifiers[key]=raw?.modifiers?.[key]===true;out.finisherShortcuts=raw?.finisherShortcuts!==false;const u=raw?.ultimate;if(Number.isInteger(u?.difficulty)&&u.difficulty>=0&&u.difficulty<=9)out.ultimate.difficulty=u.difficulty;out.ultimate.freeplay=u?.freeplay!==false;out.ultimate.survival=u?.survival===true;out.ultimate.collapse=u?.collapse===true&&!out.ultimate.survival;   /* Rift Collapse (KIUltimateLadder.Collapse) */   // Survival: best wins per fighter id
 if(typeof u?.finisherRule==='boolean')out.ultimate.finisherRule=u.finisherRule;   // Challenge: Ultra or Ultimate Only (GitHub #8)
 for(const key of ['survivalStart','survivalUnlocked'])if(Number.isInteger(u?.[key])&&u[key]>=0&&u[key]<=7)out.ultimate[key]=u[key];
 out.ultimate.survivalStart=Math.min(out.ultimate.survivalStart,out.ultimate.survivalUnlocked);
 if(u?.survivalBest&&typeof u.survivalBest==='object')for(const [id,n]of Object.entries(u.survivalBest))if(/^[a-z0-9_]+$/.test(id)&&Number.isInteger(n)&&n>0)out.ultimate.survivalBest[id]=n;return out;}
class Profile {
 constructor(storage){this.storage=storage;try{this.state=clean(JSON.parse(storage?.getItem(KEY)));}catch{this.state=fresh();}}
 save(){try{this.storage?.setItem(KEY,JSON.stringify(this.state));}catch{} }
 game(game){if(!cabinet[game])throw Error('Unknown arcade game');const p=this.state.games[game];return {...p,wins:{...p.wins}};}
 set(game,values){if(!cabinet[game])throw Error('Unknown arcade game');const previous=this.game(game);if('earned'in values&&!values.wins)values={...values,wins:{...previous.wins,hard:values.earned===true,extraHard:values.earned===true&&previous.wins.extraHard}};this.state=clean({...this.state,games:{...this.state.games,[game]:{...previous,...values}}});this.save();return this.game(game);}
 earn(game,level=3){const p=this.game(game),key=level===2?'medium':level===3?'hard':level===4?'extraHard':null;if(!key||p.wins[key])return false;const next=this.set(game,{wins:{...p.wins,[key]:true}});
  for(const difficulty of [3,4])if(!unlocked(game,p,difficulty)&&unlocked(game,next,difficulty))this.onUnlock?.('arcadeLevel:'+game+':'+difficulty);
  if(!p.earned&&next.earned)this.onUnlock?.('arcadeFreeplay:'+game);
  return true;}
 // dollars on you for a Classic run: $5, or the Cash cheat's amount once it is unlocked (cheat: meta-profile has('startingCash'))
 cashFor(cheat){return cheat?this.state.cash:CASH;}
 setCash(dollars){if(!CASH_BILLS.includes(dollars))throw Error('Unknown cash amount');this.state.cash=dollars;this.save();}
 ultimate(){return {...this.state.ultimate,survivalBest:{...this.state.ultimate.survivalBest}};}
 setUltimate(values){this.state=clean({...this.state,ultimate:{...this.state.ultimate,...values}});this.save();return this.ultimate();}
 reset(){this.state=fresh();this.save();}
}
function configure(m,game,{credits=CREDITS,difficulty=2,freeplay=false,blood=true}={}){const c=cabinet[game];if(!c||!Number.isInteger(credits)||credits<0||credits>99||!Number.isInteger(difficulty)||difficulty<0||difficulty>4)throw Error('Invalid arcade settings');m.dip=(m.dip&~3)|(blood?3:0);m.wr32(c.freeplay,freeplay?1:0);m.wr32(c.startCost,1);m.wr32(c.continueCost,1);m.wr32(c.difficulty,difficulty);m.wr32(c.credits,freeplay?Math.max(1,credits):credits);}
// Observe the original final-boss win pose, never a forced native result or attract-mode win.
function result(m,game){const c=cabinet[game],state=m.rd8(c.end);if(state!==8&&state!==9)return null;if(m.rd8(c.draw)===2)return {draw:true};const winner=(state&1)^1,loser=winner^1;
 // The source tests zero versus nonzero, not FF specifically. A real KI1
 // ladder opponent normally uses 10; KI2 commonly uses FF. Attract has two CPUs.
 const humanWinner=m.rd8(c.cpu[winner])===0,cpuLoser=m.rd8(c.cpu[loser])!==0,humanLoser=m.rd8(c.cpu[loser])===0,cpuWinner=m.rd8(c.cpu[winner])!==0;
 return {win:humanWinner&&cpuLoser,loss:humanLoser&&cpuWinner,human:humanWinner&&cpuLoser?winner:humanLoser&&cpuWinner?loser:undefined,boss:(humanWinner&&cpuLoser?m.rd8(c.actors[loser]):m.rd8(c.actors[winner]))===11};}
function completed(m,game){const r=result(m,game);return !!(r?.win&&r.boss);}
function seed(m,game,entropy=crypto.getRandomValues(new Uint32Array(2))){
 if(!cabinet[game]||entropy.length<2)throw Error('Invalid arcade entropy');
 // The restored cabinet otherwise resumes the same power-on random streams.
 // Keep the original PRNGs and shuffle routines; only supply fresh boot seeds.
 m.wr32(game===1?0x8808F448:0x887FF4A4,entropy[0]|(game===1?0xAAAAAAAA:0x88884444));
 m.wr32(game===1?0x88087268:0x887F6760,entropy[1]);
}
class Run {
 constructor(){this.streak=0;this.resultActive=false;this.continues=0;}
 // a match result, once: win streak and ladder clear (no credits are handed out any more)
 observe(r){if(!r){this.resultActive=false;return null;}if(this.resultActive)return null;this.resultActive=true;if(r.win){this.streak++;return {streak:this.streak,completed:r.boss};}if(r.loss)this.continues++;this.streak=0;return {loss:!!r.loss};}
}
globalThis.KIArcadeProfile=Object.freeze({Profile,Run,configure,completed,result,seed,unlocked,cabinet,LEVELS,CASH,CASH_BILLS,credits,money});
})();
