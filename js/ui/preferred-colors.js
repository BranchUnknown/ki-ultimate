// The player's default outfit per fighter: on the select screen's colour list, LB + RB (L1 + R1) makes the highlighted colour that
// fighter's default (again on the same colour clears it). The select screen then opens on it, a glowing dot marks it in
// the list, and CPU opponents wear it too when it is a plain colour (no skin or recolour rules); a CPU playing the same
// fighter in the same colour as the player still gets the next colour, as before.
// Saved in localStorage kiu.defaultColors: { fighter id: { bank, label, color, skin, rules } }.
(function(){
'use strict';
const KEY='kiu.defaultColors';let cache=null;
const all=()=>{if(cache)return cache;try{const v=JSON.parse(localStorage.getItem(KEY));cache=v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{cache={};}return cache;};
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(all()));}catch{}};
const get=id=>(id&&all()[id])||null;
function set(id,entry){if(!id)return;all()[id]=entry;save();}
function clear(id){delete all()[id];save();}
// the bank entry e (KICustomization.banks) is this fighter's saved default
const matches=(id,bankName,e)=>{const p=get(id);return !!p&&!!e&&p.bank===bankName&&p.label===e.label&&p.color===e.color;};
// a CPU's colour (and the cursor's preview colour): the saved default when it is one of the six plain arcade colours
function color(ch){const p=ch&&get(ch.id);return p&&!p.skin&&!p.rules&&Number.isInteger(p.color)&&p.color>=0&&p.color<=5?p.color:(ch?.defaultColor||0);}
globalThis.KIPreferredColors={get,set,clear,matches,color};
})();
