// Queue newly earned rewards above the game, even when the current screen changes.
(function(){
'use strict';
const SHADOW_HINT='On character select, highlight an unlocked Shadow Skin and press Select. The color name turns red when Shadow Empowered is on.';
const NAMES={
 silver:'Silver costumes',gold:'Gold costumes',shadow:'Shadow Skins',developer:'Developer Options',
 riftRoyale:'Rift Royale',labs:'Ultratech Labs',allKeycards:'All Ultratech Labs keycards',endings:'Arcade endings',videos:'Arcade videos',
 'endings:1':'All KI1 endings','endings:2':'All KI2 endings','secret:devHint':'Shadow Empowered',
 'secret:announcer':'The Announcer',dadAnnouncerCode:'Dad Announcer',bosses:'Eyedol and Gargos',
 'boss:1':'Eyedol','boss:2':'Gargos','bossCode:1':'Eyedol Arcade Code','bossCode:2':'Gargos Arcade Code',
 riftTimestorm:'Rift Timestorm',astralStages:'Astral Stages',startingCash:'Starting Cash',supreme:'Killer Instinct Supreme',
};
const STYLE=`
.unlock-toast{position:absolute;right:calc(var(--play-area-gutter,240px) + 32px);bottom:105px;z-index:250;width:490px;box-sizing:border-box;
 padding:18px 22px;border:2px solid #d8ae58;border-left-width:7px;border-radius:8px;background:linear-gradient(120deg,#282041,#10101bf5);
 color:#fff5da;box-shadow:0 6px 28px #000b;font:26px/1.25 var(--ui-font,sans-serif);pointer-events:none;animation:unlock-toast-in .23s ease-out}
.unlock-toast strong,.unlock-toast span{display:block}.unlock-toast strong{margin:4px 0;font-size:32px}
.unlock-toast .unlock-toast-heading{color:#ffd679;font-size:19px;letter-spacing:2px;text-transform:uppercase}
.unlock-toast .unlock-toast-detail{margin-top:8px;font-size:22px}
@keyframes unlock-toast-in{from{opacity:0;transform:translateX(32px)}}
@media(prefers-reduced-motion:reduce){.unlock-toast{animation:none}}
`;
const t=text=>globalThis.KILang?.t(text)||text;
const fighter=(game,type)=>globalThis.KIRoster?.cast.find(ch=>ch.game===+game&&ch.type===+type&&!ch.ultimateOnly)?.name;
function describe(id){
 if(NAMES[id])return NAMES[id];
 const [kind,a,b]=id.split(':');
 const arcade='KI'+a+' Arcade';
 switch(kind){
 case 'shadow':{const ch=globalThis.KIRoster?.cast.find(c=>c.id===a);return 'Shadow Skin'+(ch?' · '+ch.name+' (KI'+ch.game+')':'');}
 case 'labkey':return 'Ultratech Labs keycard · '+({red:'Red',black:'Black',white:'White'}[a]||a);
 case 'ultimateLevel':return (globalThis.KIUltimateLadder?.LEVELS[+a]||a)+' · Ultimate Ladder';
 case 'arcadeLevel':return arcade+' · '+(b==='3'?'Hard':'Extra Hard');
 case 'arcadeFreeplay':return arcade+' · Freeplay';
 case 'ending':
 case 'endingVariant':{const name=fighter(a,globalThis.KIMetaProfile?.SLOT_TYPES[a]?.[+b-1]);return 'KI'+a+' '+(kind==='ending'?'ending':'ending variant')+(name?' · '+name:'');}
 case 'pose':
 case 'bio':return (fighter(a,b)||'KI'+a)+' · '+(kind==='pose'?'VS pose':'Biography');
 case 'victory':return (fighter(1,a)||'KI1')+' · '+(['Awesome','Superior','Supreme'][+b]||'Victory')+' victory movie';
 default:return globalThis.KIMetaProfile?.MATCH_CHEATS[id]||id.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/(^|:)([a-z])/g,(_,prefix,c)=>prefix+c.toUpperCase());
 }
}
function queue(host,playSound){
 const pending=[];
 let active=false;
 function next(){
  if(!pending.length){active=false;return;}
  active=true;
  if(!document.getElementById('unlock-toast-style')){
   const style=document.createElement('style');style.id='unlock-toast-style';style.textContent=STYLE;document.head.appendChild(style);
  }
  const id=pending.shift(),title=t(describe(id)),toast=document.createElement('div');
  toast.className='unlock-toast';toast.setAttribute('role','status');toast.setAttribute('aria-atomic','true');
  const heading=document.createElement('span');heading.className='unlock-toast-heading';heading.textContent=t('Unlocked');
  const name=document.createElement('strong');name.textContent=title;toast.append(heading,name);
  if(id==='secret:devHint'){
   const hint=document.createElement('span');hint.className='unlock-toast-detail';hint.textContent=t(SHADOW_HINT);toast.appendChild(hint);
  }
  host.appendChild(toast);
  playSound?.();
  setTimeout(()=>{toast.remove();next();},id==='secret:devHint'?7000:3200);
 }
 return id=>{pending.push(id);if(!active)next();};
}
globalThis.KIUnlockToasts=Object.freeze({queue,describe,SHADOW_HINT});
})();
