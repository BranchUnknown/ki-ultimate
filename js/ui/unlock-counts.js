// The Vault's unlock counts: "Unlocked: X / Y" with a percentage bar on the Vault menus (Unlockable Content, its
// submenus and the Cheat Menu), a count beside each row, and a breakdown card that Y swaps in for the fighter and
// dossier (mainmenu.js unlockCounts / toggleUnlocks). Every count is read from the meta profile with the same tests the
// menus use to lock or open an entry, so the numbers always agree with what the player can open.
(function(){
'use strict';
const leaf=(label,flags)=>({label,have:flags.filter(Boolean).length,total:flags.length});
const group=(label,children)=>({label,children,have:children.reduce((n,c)=>n+c.have,0),total:children.reduce((n,c)=>n+c.total,0)});
const fill=(n,on)=>Array(n).fill(!!on);
const subsets=flags=>Array.from({length:1<<flags.length},(_,m)=>flags.filter((_,i)=>m&(1<<i)));
const KI1_BIO_TYPES=[2,6,5,1,7,9,10,3,4,8];   // mainmenu.js endings(1): Character Bios clip order
const KI1_ATTRACT=18;                          // mainmenu.js attractVideos(1)
const CHEAT_GROUPS=[['Cosmetics','cosmetics'],['Videos','videos'],['Characters','characters'],['Arcade','arcade'],['Modifiers','modifiers']];

// p: KIMetaProfile, MM: MainMenu (its ending / movie tables)
function tree(p,MM){
 const S=KIMetaProfile.SLOT_TYPES,any1=p.anyEnding(1),any2=p.anyEnding(2);
 const endings=game=>leaf('Endings',MM.ENDING_NAMES[game].map((_,i)=>p.endingOpen(game,i+1)));
 const ki1=group('Killer Instinct',[
  endings(1),
  leaf('VS Poses',S[1].map(t=>p.vsPose(1,t))),
  leaf('Victory FMVs',S[1].flatMap(t=>[2,1,0].map(level=>p.victoryLine(t,level)))),
  leaf('Character Bios',KI1_BIO_TYPES.map(t=>p.bio(1,t))),
  leaf('Attract',fill(KI1_ATTRACT,any1)),
  // Eyedol's two deaths, the unused Sabrewulf ending, three disk pictures, the staff roll
  leaf('Extra',[...fill(2,any1),p.sabrewulfAlternate(),...fill(4,any1)])]);
 const variants=MM.KI2_FLAGS.flatMap((flags,i)=>flags.length?subsets(flags).map(set=>p.variantOpen(i+1,flags,set)):[]);
 const ki2=group('Killer Instinct 2',[
  endings(2),
  leaf('Ending Variants',variants),
  leaf('Victory Poses',fill(MM.KI2_VICTORY.length,any2)),
  leaf('Character Bios',S[2].slice(0,10).map(t=>p.bio(2,t))),
  leaf('Attract',fill(MM.KI2_ATTRACT.length,any2)),
  // Gargos's death, four disk pictures, the staff roll
  leaf('Extra',fill(6,any2))]);
 const cast=(globalThis.KIRoster?.cast||[]).filter(ch=>!ch.ultimateOnly);
 const cosmetics=group('Cosmetics',[
  leaf('Skins',cast.map(ch=>p.shadowFor(ch))),
  leaf('Colors',cast.flatMap(ch=>[p.has('silver')||p.has('silver:'+ch.id),p.has('gold')||p.has('gold:'+ch.id)]))]);
 const characters=group('Characters',[leaf('Eyedol',[p.has('boss:1')]),leaf('Gargos',[p.has('boss:2')])]);
 const content=group('Unlockable Content',[group('Arcade Videos',[ki1,ki2]),cosmetics,characters]);
 // a cheat counts once its code has been entered (on or off since)
 const cheats=group('Cheat Menu',[group('Unlocked Cheats',CHEAT_GROUPS.map(([label,kind])=>leaf(label,KIMetaProfile.VAULT_CHEATS[kind].map(id=>p.state.unlocks[id]!==undefined))))]);
 return group('The Vault',[content,cheats]);
}
// the node with this label path, e.g. find(root,'Unlockable Content','Arcade Videos')
function find(node,...path){for(const label of path){node=node?.children?.find(c=>c.label===label);if(!node)return null;}return node;}
const pct=n=>n.total?Math.floor(n.have*100/n.total):0;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const bar=n=>'<span class="uc-bar"><i style="width:'+pct(n)+'%"></i></span>';
const nums=n=>'<span class="uc-num" data-no-i18n>'+n.have+' / '+n.total+'</span>';
// the line under a Vault menu's title
function line(n){return '<span class="uc-label">Unlocked</span>'+nums(n)+bar(n)+'<span class="uc-pct" data-no-i18n>'+pct(n)+'%</span>';}
// the breakdown card: this menu's groups, and one level under each
function card(n){
 const row=(c,depth)=>'<div class="uc-row d'+depth+(c.have===c.total?' done':'')+'"><span class="uc-name">'+esc(c.label)+'</span>'+nums(c)+bar(c)+'</div>';
 const rows=(n.children||[]).map(c=>row(c,0)+(c.children||[]).map(g=>row(g,1)).join('')).join('');
 return '<div class="uc-k">ULTRATECH · RECOVERED ARCHIVE</div><div class="uc-title">'+esc(n.label)+'</div><div class="uc-total">'+line(n)+'</div>'+rows;
}
globalThis.KIUnlockCounts={tree,find,line,card,pct};
})();
