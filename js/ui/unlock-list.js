// The Vault > Unlockable Content > Cosmetics > Skins / Colors: each arcade fighter as a row (portrait, name, unlock
// state). Skins: the per-fighter Shadow skin (meta-profile shadowFor: Ultimate Ladder clear or rival finisher). Colors:
// the Silver and Gold colors (meta-profile 'silver' / 'gold'). Locked rows are greyed; unlocked ones glow green.
(function(){
'use strict';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const KINDS={
 skins:{title:'SKINS',subtitle:'Clear the Ultimate Ladder with a fighter, or finish your rival with a finisher, to unlock their shadow skin.',
  unlocks:['shadow'],tags:(p,ch)=>[['Shadow skin',p.shadowFor(ch)]]},
 colors:{title:'COLORS',subtitle:'Silver: clear the Ultimate Ladder’s $5 Challenge at any difficulty, or clear KI1 or KI2 Arcade on Hard or Extra Hard. Gold: clear the Ultimate Ladder on Extreme in either credit mode, or clear KI1 or KI2 Arcade on Extra Hard with Freeplay off.',
  unlocks:['silver','gold'],tags:(p,ch)=>[['Silver',p.has('silver')||p.has('silver:'+ch.id)],['Gold',p.has('gold')||p.has('gold:'+ch.id)]]}
};
const fighters=()=>KIRoster.cast.filter(ch=>!ch.ultimateOnly);
const hasNew=(kind,profile)=>{
 const keys=KINDS[kind].unlocks;
 return profile.vaultNew(...keys)||fighters().some(ch=>profile.vaultNew(...keys.map(key=>key+':'+ch.id)));
};
class View {
 constructor(root,kind,profile,onExit){const spec=KINDS[kind];this.onExit=onExit;this.profile=profile;this.kind=kind;this.i=0;this.prev=0xFFFF;
  const cast=this.cast=fighters(),rows=cast.map(ch=>{const tags=spec.tags(profile,ch),open=tags.filter(t=>t[1]).length;
   return '<div class="ulk-row'+(open===tags.length?' on':open?' part':'')+'"><img alt="" src="'+esc(ch.portraitUrl)+'"><div class="ulk-name">'+esc(ch.name.toUpperCase())+'<small>KI'+ch.game+'</small></div>'+
    '<div class="ulk-tags">'+tags.map(([label,on])=>'<span class="'+(on?'on':'off')+'">'+esc(label)+' · '+(on?'Unlocked':'Locked')+'</span>').join('')+'</div></div>';});
  const total=cast.reduce((n,ch)=>n+spec.tags(profile,ch).filter(t=>t[1]).length,0),all=cast.reduce((n,ch)=>n+spec.tags(profile,ch).length,0);
  this.el=document.createElement('div');this.el.className='menu unlock-list';
  this.el.innerHTML='<div class="mbox"><h1>'+spec.title+'</h1><div class="ulk-rows">'+rows.join('')+'</div><p class="records-hint">Up / Down scroll · Back exits</p></div>';
  this.info=spec.subtitle+'\n\n'+total+' / '+all+' unlocked.';root.append(this.el);this.rows=[...this.el.querySelectorAll('.ulk-row')];
  this.rows.forEach((r,i)=>r.addEventListener('click',()=>{this.i=i;this.check();KIMenu.onMove?.();this.paint();}));
  KIMenu.footer(this.el,[{key:'b',label:'Back',act:()=>this.close()}]);this.paint();}
 check(){
  const fighter=this.cast[this.i];
  if(fighter)this.profile.checkVault(...KINDS[this.kind].unlocks.map(key=>key+':'+fighter.id));
 }
 paint(){this.rows.forEach((r,i)=>{
  r.classList.toggle('cur',i===this.i);
  const id=this.cast[i].id;
  const badge=r.querySelector('.vault-new-dot');
  const pending=this.profile.vaultNew(...KINDS[this.kind].unlocks.map(key=>key+':'+id));
  if(pending&&!badge){
   const dot=document.createElement('span');dot.className='vault-new-dot';
   dot.setAttribute('role','img');dot.setAttribute('aria-label','New unlock');r.append(dot);
  }else if(!pending)badge?.remove();
 });this.rows[this.i]?.scrollIntoView({block:'nearest'});}
 move(d){this.i=Math.max(0,Math.min(this.rows.length-1,this.i+d));KIMenu.onMove?.();this.paint();}
 step(pads){const B=KIInput.BTN,pad=(pads[0]|pads[1])>>>0,now=pad&~this.prev;this.prev=pad;
  if(now&B.Up)this.move(-1);else if(now&B.Down)this.move(1);else if(now&B.R)this.move(-5);else if(now&B.L)this.move(5);
  if(now&B.B){this.check();this.paint();}
  if(now&(B.A|B.Select|B.Start))this.close();}   // the menus' Back (pad B, Select) or Start, as in records-view.js
 close(){this.el.remove();this.onExit();}
}
globalThis.KIUnlockList=Object.freeze({View,KINDS,hasNew});
})();
