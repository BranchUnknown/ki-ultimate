// Stats for Nerds: an optional page of extra match numbers, opened from the end-of-match menu. The numbers come from
// world.stats.details() (js/engine/native-match-stats.js); every definition is in docs/match-stats.md.
(function(){'use strict';
const KEY='kiu.nerdStats',LABEL='Stats For Nerds';
const enabled=()=>{try{return localStorage.getItem(KEY)!=='0';}catch{return true;}};
const setEnabled=on=>{try{localStorage.setItem(KEY,on?'1':'0');}catch{}};
const tenth=v=>String(Math.round(v*10)/10),whole=v=>String(v),percent=v=>Math.round(v*100)+'%',signed=f=>v=>{const s=f(Math.abs(v));return s==='0'?'0':(v<0?'−':'+')+s;};
// [key, label, format, what it means]
const STATS=[
 ['damage','Damage',tenth,'Health taken from the other fighter. One full life bar is 120.'],
 ['comboDamage','Combo Damage',tenth,'Damage done inside combos of 2 or more hits.'],
 ['comboShare','Combo Damage Rate',percent,'How much of the damage came from combos.'],
 ['averageCombo','Average Combo Damage',tenth,'Combo damage divided by the number of combos.'],
 ['manualDamage','Manual Combo Damage',tenth,'Combo damage from everything except auto-doubles: openers, manuals, linkers, enders and juggles.'],
 ['autoDamage','Auto Combo Damage',tenth,'Combo damage from the hits of auto-doubles.'],
 ['dps','Damage Per Second',tenth,'Damage divided by the time spent fighting. Intros, finishers and pauses do not count.'],
 ['comboHits','Combo Hits',whole,'All the hits of all combos added up.'],
 ['landed','Combos Landed',whole,'Combos the other fighter did not break.'],
 ['broken','Combos Broken',whole,'This fighter’s combos that were stopped by a combo breaker.'],
 ['success','Combo Success Rate',percent,'Combos landed out of combos landed and broken.'],
 ['throws','Throws',whole,'Throws that connected. Only in KI2 against KI2: KI1 has no throws, and cross-play turns them off. KI2 Fulgore has none.'],
 ['supers','Supers',whole,'Moves that need super meter, super breakers included. Only KI2 fighters have a super meter.'],
 ['parries','Parries',whole,'Attacks this fighter parried. Only in KI2 against KI2.'],
 ['health','Health Left',tenth,'Health at the end of the match, both life bars together. A fresh fighter has 240.'],
 ['lead','Biggest Health Lead',tenth,'The furthest this fighter was ever ahead in health.']
];
const COMBOS=[['two','2 Hits'],['triple','Triple'],['super','Super'],['hyper','Hyper'],['brutal','Brutal'],['master','Master'],['awesome','Awesome'],['blaster','Blaster'],['monster','Monster'],['king','King'],['killer','Killer'],['ultra','Ultra'],['ultimate','Ultimate']];
const COMBO_TEXT={two:'Combos of 2 hits. The announcer has no name for these.',killer:'Combos of 12 hits or more.',ultra:'Matches finished with an Ultra Combo.',ultimate:'Combos ended with an Ultimate finisher.'};
const GAPS=[['combos','Combos Difference',whole,'How many more or fewer combos than the other fighter.'],['comboHits','Combo Hits Difference',whole,'How many more or fewer combo hits than the other fighter.'],['damage','Damage Difference',tenth,'How much more or less damage than the other fighter.'],['health','Health Difference',tenth,'How much more or less health was left than the other fighter had.']];
const show=(v,f)=>v===null||v===undefined?'n/a':f(v);
// The page as plain rows: {label, values:[P1, P2], desc}. Shared by the screen and the narrator.
function sections(details){
 const [a,b]=details.sides,names=COMBOS.map(c=>c[1]);
 return {
  stats:STATS.map(([k,label,f,desc])=>({label,values:[show(a[k],f),show(b[k],f)],desc})),
  combos:COMBOS.map(([k,label],i)=>({label,values:[whole(a.names[k]),whole(b.names[k])],desc:COMBO_TEXT[k]||'Combos of '+(i+2)+' hits, called '+names[i]+' by the announcer.'})),
  gaps:GAPS.map(([k,label,f,desc])=>({label,values:[show(a[k]-b[k],signed(f)),show(b[k]-a[k],signed(f))],desc}))
 };
}
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s)%60).padStart(2,'0');
const ready=screen=>{const w=screen.world;return !!w?.stats?.details&&!w.training&&w.match.phase==='over';};
function read(screen){const w=screen.world;w.stats.tick(w.actors,true,w);return w.stats.details(w);}
const fighter=(screen,i)=>screen.pick?.[i]?.char?.name||'Player '+(i+1);
const say=text=>globalThis.KILang?.t?.(text)??text;
const spokenValue=v=>v==='n/a'?'not available':v.replace('−','minus ').replace('+','plus ');
const speak=(row,screen)=>say(row.label)+'. '+[0,1].map(i=>'Player '+(i+1)+' '+fighter(screen,i)+', '+spokenValue(row.values[i])).join('. ');
// everything on the page, for the narrator's read-my-stats button
function spoken(screen){const s=sections(read(screen));return [LABEL,...[...s.stats,...s.combos.filter(r=>r.values.some(v=>v!=='0')),...s.gaps].map(r=>speak(r,screen))];}

// holder.menu is the menu being driven (the fight screen, or the online session). The menu underneath is only hidden, so
// Back returns to exactly what was there: a cast vote, a set score, a ladder result.
function open(screen,holder){
 if(!ready(screen)||holder.menu?.nerdStats)return;
 const under=holder.menu,s=sections(read(screen));let page;
 const back=()=>{page.remove();holder.menu=under;for(const m of under?.menus||[under])if(m)m.prev=0xFFFF;under?.paint?.();};
 const line=(label,values,name)=>'<span class="ns-label"'+(name?' data-no-i18n':'')+'>'+label+'</span>'+values.map(v=>'<span class="ns-value'+(v==='n/a'?' ns-none':'')+'" data-no-i18n>'+v+'</span>').join('');
 const row=(r,name)=>({label:line(r.label,r.values,name),html:true,cls:'ns-row',desc:r.desc,speak:()=>speak(r,screen)});
 const head=text=>({label:line(text,['P1','P2']),html:true,cls:'ns-head',skip:true});
 const left=[head('Match'),...s.stats.map(r=>row(r)),{label:'',cls:'ns-blank',skip:true},{label:'Back',act:back,cls:'ns-back'}];
 const right=[head('Combos By Name'),...s.combos.map(r=>row(r,true)),head('Differences'),...s.gaps.map(r=>row(r))];
 const items=left.flatMap((item,i)=>[item,right[i]]);
 screen.root.classList.add('nt-nerd-open');
 page=new KIMenu(screen.root,LABEL,items,{cls:'nt-match-options nt-nerd-stats',columns:2,onCancel:back,
  subtitle:'P1 '+fighter(screen,0)+' · P2 '+fighter(screen,1)+' · Fight Time '+clock(read(screen).seconds)});
 page.nerdStats=true;
 page.remove=()=>{KIMenu.prototype.close.call(page);screen.root.classList.remove('nt-nerd-open');};
 page.close=()=>{page.remove();under?.close();};   // closed from outside (a rematch, the other player leaving): both go
 holder.menu=page;
}
const item=(screen,holder=screen)=>({label:LABEL,act:()=>open(screen,holder)});
// the end-of-match menu's rows, plus the page's own while the setting is on
const add=(items,screen,holder=screen)=>enabled()&&ready(screen)?[...items,item(screen,holder)]:items;
globalThis.KINerdStats={LABEL,enabled,setEnabled,sections,spoken,open,add,isOpen:screen=>!!screen?.root?.classList.contains('nt-nerd-open')};
})();
