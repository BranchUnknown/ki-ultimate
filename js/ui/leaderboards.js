'use strict';
// Online Matches > Leaderboards: the kiultimate.com boards inside the game (docs/leaderboards-design.md, the site's
// leaderboards.php GET /wp-json/ki-ultimate/v1/lb/boards/<board>), plus a This PC view of this player's own records.
// A main-menu screen with KIMenu's interface (step / paint / close / el), so MainMenu drives it like a menu.
//   Left / Right, LB / RB: board        LT / RT: difficulty        Up / Down: scroll
//   X: Season / All Time / This PC      Y: top of the board / my row      A: open this board on kiultimate.com      B: back
(function(){
const B=KIInput.BTN,PICK=B.B|B.Start,BACK=B.A|B.Select;
const BOARDS=[
 {id:'rift-captures',group:'Rift',title:'Shards Captured',unit:'Captured',about:'Invaders who took a carrier\'s Rift Shard.'},
 {id:'rift-defenses',group:'Rift',title:'Defenses',unit:'Defenses',about:'Carriers who beat an invader while holding a Rift Shard.'},
 {id:'rift-shard',group:'Rift',title:'Most Shards Banked',unit:'Shards',about:'The most Rift Shards banked in one run: Ultimate Ladder, Rift Collapse or Survival (earned by winning, kept by clearing the ladder or beating the bosses in Survival).',difficulty:true},
 {id:'ladder-time',group:'Ultimate Ladder',title:'Fastest Clear',unit:'Time',about:'Fastest Ultimate Ladder clear. Ties go to fewer losses.',difficulty:true},
 {id:'ladder-flawless',group:'Ultimate Ladder',title:'Flawless Clears',unit:'Clears',about:'Ultimate Ladder clears without a single loss.',difficulty:true},
 {id:'survival',group:'Survival',title:'Most Wins',unit:'Wins',about:'Wins in one Survival run.',difficulty:true},
];
// the filter: All, then every ladder difficulty (js/engine/ultimate-ladder.js LEVELS: 0 Very Easy … 9 Insanity+)
const DIFFICULTIES=['All','Very Easy','Easy','Normal','Hard','Very Hard','Extreme','Extreme+','Extreme++','Insanity','Insanity+'];
const VIEWS=[{id:'current',label:'This Season'},{id:'all',label:'All Time'},{id:'local',label:'This PC'}];
const VISIBLE=10;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fighterName=id=>{const c=globalThis.KIRoster?.cast.find(x=>x.id===id);return c?(KIRoster.gameTag?.(c)||'')+' '+c.name.toUpperCase():'';};
function time(ms){ms=Math.max(0,Math.round(ms/10));const cs=ms%100,s=Math.floor(ms/100)%60,m=Math.floor(ms/6000);return m+':'+String(s).padStart(2,'0')+'.'+String(cs).padStart(2,'0');}
const value=(board,v)=>board==='ladder-time'?time(v):String(v);
const day=d=>{if(!d)return '';const t=new Date(typeof d==='number'?d:d+'T12:00:00');return isNaN(t)?'':t.toLocaleDateString(undefined,{month:'short',day:'numeric'});};

// This PC: the scores this game posted or would have posted (player-key.js keeps every one in kiu.lbLocal, posting on or
// off) and the Rift record kept before the boards existed (captures, defenses, banked shards; rift.js kiu.riftRecord)
function localRows(board,difficulty=null){
 const log=globalThis.KIPlayerKey?.localScores?.()||[],me=globalThis.KINetplayName?.get?.()||'You',rift=globalThis.KIRift?.record?.()||{};
 const keep=s=>difficulty==null||s.difficulty===difficulty;
 let rows=[];
 if(board==='rift-captures'||board==='rift-defenses'){const n=board==='rift-captures'?rift.captures:rift.defenses;if(n)rows=[{name:me,value:n,verified:true,shard:rift.bestBanked||0}];}
 else if(board==='rift-shard'){
  const banked=(rift.banked||[]).filter(keep).map(b=>({name:me,fighter:b.fighter,value:b.level,shard:b.level,date:b.date,verified:false}));
  rows=banked.length?banked:log.filter(s=>s.board==='rift-shard'&&keep(s)).map(s=>({name:me,fighter:s.fighter,value:s.value,shard:s.value,date:s.ts}));
  rows.sort((a,b)=>b.value-a.value);
 }else if(board==='ladder-time'||board==='ladder-flawless'){
  rows=log.filter(s=>s.board==='ladder'&&keep(s)&&(board==='ladder-time'||!s.losses)).map(s=>({name:me,fighter:s.fighter,value:s.value,losses:s.losses||0,date:s.ts,difficulty:s.difficulty}));
  if(board==='ladder-time')rows.sort((a,b)=>a.value-b.value||a.losses-b.losses);
  else rows=rows.length?[{name:me,value:rows.length,date:rows.at(-1).date,fighter:rows.at(-1).fighter}]:[];
 }else if(board==='survival'){
  rows=log.filter(s=>s.board==='survival'&&keep(s)).map(s=>({name:me,fighter:s.fighter,value:s.value,date:s.ts,difficulty:s.difficulty}));
  // best Survival runs per fighter kept by the ladder before this log (no difficulty recorded)
  if(difficulty==null){const best=globalThis.__app?.arcadeProfile?.ultimate?.().survivalBest||{};for(const [fighter,wins]of Object.entries(best))if(wins&&!rows.some(r=>r.fighter===fighter&&r.value>=wins))rows.push({name:me,fighter,value:wins});}
  rows.sort((a,b)=>b.value-a.value);
 }
 return rows.map((r,i)=>({rank:i+1,mine:true,local:true,...r}));
}

class Boards{
 constructor(mm,{board=0,onBack}={}){
  this.mm=mm;this.onBack=onBack;this.board=board;this.difficulty=0;this.view=0;this.top=0;this.prev=0xFFFF;this.i=0;this.items=[];
  this.data=null;this.status='';this.me=null;this.seq=0;
  this.el=document.createElement('div');this.el.className='lb-screen';
  this.el.innerHTML='<div class="lb-title">LEADERBOARDS</div><div class="lb-tabs"></div><div class="lb-filters"></div><div class="lb-about"></div><div class="lb-board"></div><div class="lb-status"></div>';
  mm.root.appendChild(this.el);
  this.foot=KIMenu.footer(this.el,[
   {key:'x',label:'View',act:()=>this.cycleView(1)},
   {key:'y',label:'Top / Me',act:()=>this.jump()},
   {key:'a',label:'Open on kiultimate.com',act:()=>this.website()},
   {key:'b',label:'Back',act:()=>this.back()}],'lb-foot');
  this.el.querySelector('.lb-board').addEventListener('wheel',e=>{e.preventDefault();this.scroll(e.deltaY>0?3:-3);},{passive:false});
  KIPlayerKey.get().then(k=>{this.me=k?.id||null;this.load();});
 }
 get info(){return BOARDS[this.board];}
 // the chosen difficulty (0 Very Easy … 9 Insanity+), null for All or a board without difficulties
 get level(){return this.info.difficulty&&this.difficulty?this.difficulty-1:null;}
 async load(){
  const seq=++this.seq,info=this.info,view=VIEWS[this.view].id;this.top=0;
  if(view==='local'){this.data={rows:localRows(info.id,this.level),total:null};this.status='';this.paint();return;}
  this.data=null;this.status='Loading…';this.paint();
  const q=new URLSearchParams({limit:'100',season:view});
  if(this.level!=null)q.set('difficulty',String(this.level));
  if(this.me)q.set('around',this.me);
  try{
   const r=await fetch(KIPlayerKey.site()+'wp-json/ki-ultimate/v1/lb/boards/'+info.id+'?'+q,{cache:'no-store',signal:AbortSignal.timeout(15000)});
   if(seq!==this.seq)return;
   if(!r.ok)throw Error(r.status===503||r.status===404?'The leaderboards are not open on kiultimate.com yet. Press X for your records on This PC.':'The leaderboards could not be read ('+r.status+').');
   const d=await r.json();if(seq!==this.seq)return;
   this.data={rows:(d.rows||[]).map(row=>row&&{...row,mine:!!this.me&&row.player===this.me}),total:d.total,me:d.me,season:d.season};this.status='';
   const at=this.data.rows.findIndex(row=>row?.mine);if(at>=VISIBLE)this.top=Math.max(0,at-Math.floor(VISIBLE/2));
  }catch(e){if(seq!==this.seq)return;this.data={rows:[],total:0};this.status=e?.name==='TimeoutError'||e instanceof TypeError?'Could not reach kiultimate.com. Check your connection, or press X for This PC.':String(e.message||e);}
  this.paint();
 }
 paint(){
  const info=this.info,view=VIEWS[this.view];
  let group='';this.el.querySelector('.lb-tabs').innerHTML='<span class="key">'+KIInput.prompt('lb','footer')+'</span>'+BOARDS.map((b,k)=>{const head=b.group!==group?'<i>'+esc(group=b.group)+'</i>':'';return head+'<b data-k="'+k+'" class="'+(k===this.board?'on':'')+'">'+esc(b.title)+'</b>';}).join('')+'<span class="key">'+KIInput.prompt('rb','footer')+'</span>';
  this.el.querySelectorAll('.lb-tabs b').forEach(b=>b.onclick=()=>{this.board=+b.dataset.k;this.load();});
  this.el.querySelector('.lb-filters').innerHTML=
   '<span data-f="view">View <em>'+esc(view.label)+'</em></span>'+
   (info.difficulty?'<span data-f="difficulty">'+KIMenu.trigger('LT')+' Difficulty <em>'+esc(DIFFICULTIES[this.difficulty])+'</em> '+KIMenu.trigger('RT')+'</span>':'')+
   (view.id!=='local'&&this.data?.total!=null?'<span>Players <em>'+this.data.total+'</em></span>':'')+
   (view.id!=='local'&&this.data?.me?'<span class="me">Your rank <em>#'+this.data.me.rank+'</em></span>':'');
  this.el.querySelector('[data-f="view"]').onclick=()=>this.cycleView(1);
  const diff=this.el.querySelector('[data-f="difficulty"]');if(diff)diff.onclick=()=>this.cycleDifficulty(1);
  this.el.querySelector('.lb-about').textContent=info.group+' · '+info.title+' · '+info.about+(view.id==='local'?' Your own records on this PC.':'');
  const rows=this.data?.rows||[],shown=rows.slice(this.top,this.top+VISIBLE),shard=globalThis.KIRift?.shardSvg;
  const head='<div class="lb-row lb-head"><span>Rank</span><span></span><span>Player</span><span>Fighter</span><span class="v">'+esc(info.unit)+'</span><span>'+(view.id==='local'?'':'Trust')+'</span><span>Date</span></div>';
  const body=shown.map(r=>!r?'<div class="lb-gap">· · ·</div>':
   '<div class="lb-row'+(r.rank<=3?' top':'')+(r.mine&&!r.local?' me':'')+'"><span class="rank">'+r.rank+'</span><span class="sh">'+(r.shard&&shard?shard(r.shard,30):'')+'</span><span class="name">'+esc(r.name||'Player')+'</span><span>'+esc(fighterName(r.fighter))+'</span><span class="v">'+esc(value(info.id,r.value))+(info.id==='ladder-time'&&r.losses?'<small> · '+r.losses+' lost</small>':'')+'</span><span class="ver '+(r.local?'':r.verified?'ok':'self')+'">'+(r.local?'':r.verified?'✓ Verified':'Self-reported')+'</span><span class="date">'+esc(day(r.date))+'</span></div>').join('');
  const empty=this.data&&!rows.length&&!this.status?'<div class="lb-empty">'+(view.id==='local'?'No records on this PC for this board yet.':'No one is on this board yet. Be the first.')+'</div>':'';
  this.el.querySelector('.lb-board').innerHTML=head+body+empty+(rows.length>VISIBLE?'<div class="lb-more">'+(this.top+1)+'–'+Math.min(rows.length,this.top+VISIBLE)+' of '+rows.length+' · Up / Down to scroll</div>':'');
  this.el.querySelector('.lb-status').textContent=this.status||(view.id!=='local'&&!globalThis.KIPlayerKey?.posting()?'Post Scores to Leaderboards is off (Online Settings): your own scores stay on this PC.':'');
  KIMenu.onPaint?.(this);
 }
 cycleView(d){this.view=(this.view+d+VIEWS.length)%VIEWS.length;KIMenu.onMove?.();this.load();}
 cycleDifficulty(d){if(!this.info.difficulty)return;this.difficulty=(this.difficulty+d+DIFFICULTIES.length)%DIFFICULTIES.length;KIMenu.onAdjust?.();this.load();}
 cycleBoard(d){this.board=(this.board+d+BOARDS.length)%BOARDS.length;KIMenu.onMove?.();this.load();}
 scroll(d){const n=this.data?.rows.length||0,top=Math.max(0,Math.min(Math.max(0,n-VISIBLE),this.top+d));if(top!==this.top){this.top=top;this.paint();}}
 jump(){const rows=this.data?.rows||[],at=rows.findIndex(r=>r?.mine);this.top=this.top>0||at<0?0:Math.max(0,Math.min(rows.length-VISIBLE,at-Math.floor(VISIBLE/2)));KIMenu.onMove?.();this.paint();}
 website(){KIPlayerKey.openBoards(this.info.id);this.status='Opened this board on kiultimate.com in your browser.';KIMenu.onPick?.();this.paint();}
 back(){KIMenu.onBack?.();this.onBack?.();}
 step(pads){
  const w=pads[0]|pads[1],nw=w&~this.prev;this.prev=w;if(!nw)return;
  if(nw&(B.Left|B.R))this.cycleBoard(-1);
  if(nw&(B.Right|B.L))this.cycleBoard(1);
  if(nw&B.PageUp)this.cycleDifficulty(-1);
  if(nw&B.PageDown)this.cycleDifficulty(1);
  if(nw&B.Up)this.scroll(-1);
  if(nw&B.Down)this.scroll(1);
  if(nw&B.Y)this.cycleView(1);
  if(nw&B.X)this.jump();
  if(nw&BACK){this.back();return;}
  if(nw&PICK)this.website();
 }
 close(){this.seq++;this.el.remove();}
}
globalThis.KILeaderboards=Object.freeze({Boards,BOARDS,localRows,time});
})();
