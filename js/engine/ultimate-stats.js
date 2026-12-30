// Ultimate (native) match statistics for Records > Ultimate: counted once per finished native match (not Training),
// for human players only, kept in this browser (localStorage kiu.ultimateStats).
(function(){'use strict';
const KEY='kiu.ultimateStats';
const fresh=()=>({matches:0,wins:0,losses:0,draws:0,perfects:0,timeouts:0,finishes:{ultra:0,ultimate:0,noMercy:0,humiliation:0,knockOff:0},bestCombo:0,characters:{}});
function load(){try{return Object.assign(fresh(),JSON.parse(localStorage.getItem(KEY)||'{}'));}catch{return fresh();}}
function save(s){try{localStorage.setItem(KEY,JSON.stringify(s));}catch{}}
// world: a native world whose match just ended; picks: [{char}] as on the select screen
function record(world,picks){
 const s=load(),m=world.match,scene=world.sceneState,w=m.winner;let counted=false;
 for(let i=0;i<2;i++){
  if(world.players?.[i]?.cpu||!picks?.[i]?.char)continue;counted=true;
  const a=world.actors[i],c=s.characters[picks[i].char.id]||(s.characters[picks[i].char.id]={name:picks[i].char.name,game:picks[i].char.game,matches:0,wins:0});
  if(picks[i].char.ultimateOnly||a.customFighter){c.imported=true;c.tag=globalThis.KIRoster?.gameTag?.(picks[i].char)||'KIU';}
  c.matches++;s.matches++;s.bestCombo=Math.max(s.bestCombo,a.read(0xE7)||0);
  if(w===null){s.draws++;continue;}
  if(w!==i){s.losses++;continue;}
  c.wins++;s.wins++;
  if(!a.read(0x8F)&&a.read(0x54,2)===0x7800)s.perfects++;
  if(m.reason==='timeout')s.timeouts++;
  else if(m.reason==='ring-out')s.finishes.knockOff++;
  else if(m.reason==='humiliation')s.finishes.humiliation++;
  else if(m.reason==='no-mercy')s.finishes.noMercy++;
  if(scene.ultra)s.finishes.ultra++;
  if(scene.ultimateCombo?.side===i)s.finishes.ultimate++;
 }
 if(counted)save(s);return counted;
}
function pages(){
 const s=load(),chars=Object.values(s.characters).sort((a,b)=>b.matches-a.matches||b.wins-a.wins),pct=(a,b)=>b?Math.round(100*a/b)+'%':'-';
 const imported=chars.filter(c=>c.imported||c.tag),cols=['#','Character','Matches','Wins','Win rate'];
 const rows=(fighters,offset=0)=>fighters.map((c,i)=>[offset+i+1,(c.tag||'KI'+c.game)+' '+c.name,c.matches,c.wins,pct(c.wins,c.matches)]);
 return [{title:'Overview',cols:['Stat','Value'],rows:[['Matches',s.matches],['Wins',s.wins],['Losses',s.losses],['Draws',s.draws],['Win rate',pct(s.wins,s.matches)],['Perfect wins',s.perfects],['Time-out wins',s.timeouts],['Longest combo',s.bestCombo+' hits']]},
  {title:'Finishes',cols:['Finish','Count'],rows:[['Ultras',s.finishes.ultra],['Ultimate Combos',s.finishes.ultimate],['No Mercies',s.finishes.noMercy],['Humiliations',s.finishes.humiliation],['Knock-Offs',s.finishes.knockOff]]},
  {title:'Most Used Characters',cols,rows:chars.length?rows(chars.slice(0,12)):[['-','No matches yet','','','']]},
  ...Array.from({length:Math.ceil(imported.length/12)},(_,i)=>({title:'Imported Fighters',cols,rows:rows(imported.slice(i*12,i*12+12),i*12)}))];
}
const reset=()=>{try{localStorage.removeItem(KEY);}catch{}};
globalThis.KIUltimateStats=Object.freeze({record,pages,load,reset});
})();
