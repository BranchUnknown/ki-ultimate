// Translates English UI text as it appears. Switching languages restores source text before applying the next dictionary.
(function(){'use strict';
const KEY='kiu.lang',names=Object.freeze({en:'English',es:'Español',it:'Italiano',fr:'Français','zh-Hans':'简体中文',ja:'日本語','pt-BR':'Português (Brasil)',ru:'Русский',de:'Deutsch',ko:'한국어',nl:'Nederlands'});
const LANGS=Object.keys(names);
let lang='en';try{const v=localStorage.getItem(KEY);if(LANGS.includes(v))lang=v;}catch{}
const FIGHT_CALLOUTS_KEY='kiu.englishFightCallouts';
let englishFightCallouts=true;
try{englishFightCallouts=localStorage.getItem(FIGHT_CALLOUTS_KEY)!=='0';}catch{}
function setEnglishFightCallouts(on){
 englishFightCallouts=!!on;
 try{localStorage.setItem(FIGHT_CALLOUTS_KEY,on?'1':'0');}catch{}
}
const ATTRS=['title','aria-label','placeholder','alt'];
const SKIP=new Set(['SCRIPT','STYLE','TEXTAREA','INPUT','CODE','PRE','CANVAS','SVG']);
const SEPS=[' · ',' › ',' | ',' — ',' - ',': ',' / ', ', '];
const textMap=new WeakMap();   // text node -> {src,out}
const attrMap=new WeakMap();   // element -> {attr:{src,out}}
const cache=new Map();
let lower=null;
function dict(){return (lang==='es'?globalThis.KIStringsES:globalThis.KILocales?.[lang]?.strings)||{};}
function patterns(){return lang==='es'?(globalThis.KIStringsESPatterns||[]):(globalThis.KILocales?.[lang]?.patterns||[]);}
let localizedValues=null;const translatedValues=()=>localizedValues||=new Set(Object.values(dict()));
function lookup(s){
 const d=dict();if(Object.prototype.hasOwnProperty.call(d,s))return d[s];
 if(!lower){lower=new Map();for(const k of Object.keys(d))if(!lower.has(k.toLowerCase()))lower.set(k.toLowerCase(),d[k]);}
 const v=lower.get(s.toLowerCase());if(v===undefined)return null;
 return /[a-z]/.test(s)?v:v.toUpperCase();   // all-caps on screen stays all-caps
}
// Translates one string, or returns null when nothing in it is known.
function tr(s){
 if(cache.has(s))return cache.get(s);
 let out=null;
 const m=/^(\s*)([\s\S]*?)(\s*)$/.exec(s),core=m[2];
 if(core&&/[A-Za-z]{2}/.test(core)){
  let t=lookup(core);
  if(t==null){const w=/^([<(\[«"“¡¿…\s]*)([\s\S]*?)([>)\]»"”!?.,:…·\s]*)$/.exec(core);   // "< Auto >", "(On)", "Loading…", "A · B ·"
   if(w&&(w[1]||w[3])&&w[2]){const i=lookup(w[2])??(/·\s*$/.test(w[3])?tr(w[2]):null);if(i!=null)t=w[1]+i+w[3];}}
  // Sentences built around a name or number: [RegExp, replacement] pairs; $1.. are re-translated when they are known.
  if(t==null)for(const [re,rep] of patterns()){const g=re.exec(core);if(!g)continue;
   t=rep.replace(/\$(\d)/g,(_,k)=>{const v=g[k]??'';return tr(v.trim())==null?v:tr(v);});
   if(!/[a-z]/.test(core))t=t.toUpperCase();
   break;}
  // Text made of parts: every part must be known (or carry no words, like "5" or "KI2"), so prose is never half-translated.
  // text between U+2068 and U+2069 (invisible isolate marks) stays as written: cheat hint words, which are codes
  const part=p=>{if(/^\s*⁨[^⁩]*⁩\s*$/.test(p))return p;const x=tr(p);return x!=null?x:/[A-Za-z]{3}/.test(p)?null:p;};
  if(t==null&&/\n/.test(core)){const lines=core.split(/(\n+)/),got=lines.map((p,i)=>i%2||!p.trim()?p:part(p));
   if(got.every(x=>x!=null))t=got.join('');}
  if(t==null)for(const sep of SEPS){const parts=core.split(sep);if(parts.length<2)continue;
   const got=parts.map(part);if(got.every(x=>x!=null)){t=got.join(sep);break;}}
  if(t!=null)out=m[1]+t+m[3];
 }
 if(cache.size>5000)cache.clear();
 cache.set(s,out);return out;
}
function skipped(el){for(let e=el;e&&e.nodeType===1;e=e.parentElement){if(SKIP.has(e.nodeName.toUpperCase())||e.isContentEditable||e.hasAttribute?.('data-no-i18n'))return true;}return false;}
function doText(n){
 const rec=textMap.get(n),cur=n.data;
 if(rec&&cur===rec.out)return;
 if(!cur||!/[A-Za-z]{2}/.test(cur)){if(rec)textMap.delete(n);return;}
 if(skipped(n.parentElement))return;
 const t=tr(cur);if(t==null||t===cur){if(rec)textMap.delete(n);return;}
 textMap.set(n,{src:cur,out:t});n.data=t;
}
function doAttr(el,a){
 const v=el.getAttribute(a);
 let r=attrMap.get(el);const rec=r?.[a];if(rec&&v===rec.out)return;
 if(rec)delete r[a];
 if(v==null)return;
 if(skipped(el))return;
 const t=tr(v);if(t==null||t===v)return;
 if(!r)attrMap.set(el,r={});r[a]={src:v,out:t};el.setAttribute(a,t);
}
function walk(root){
 if(!root)return;
 if(root.nodeType===3){doText(root);return;}
 if(root.nodeType!==1&&root.nodeType!==9&&root.nodeType!==11)return;
 if(root.nodeType===1){if(skipped(root))return;for(const a of ATTRS)if(root.hasAttribute(a))doAttr(root,a);}
 const it=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode:n=>n.nodeType===1&&SKIP.has(n.nodeName.toUpperCase())?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
 for(let n=it.nextNode();n;n=it.nextNode()){if(n.nodeType===3)doText(n);else for(const a of ATTRS)if(n.hasAttribute(a))doAttr(n,a);}
}
const obs=new MutationObserver(list=>{for(const m of list){
 if(m.type==='characterData')doText(m.target);
 else if(m.type==='attributes')doAttr(m.target,m.attributeName);
 else for(const n of m.addedNodes)walk(n);}});
function start(){if(lang==='en')return;walk(document.documentElement);obs.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRS});}
function restore(){
 obs.disconnect();
 const it=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
 for(let n=it.nextNode();n;n=it.nextNode()){
  if(n.nodeType===3){const r=textMap.get(n);if(r&&n.data===r.out)n.data=r.src;textMap.delete(n);}
  else{const r=attrMap.get(n);if(r){for(const a in r)if(n.getAttribute(a)===r[a].out)n.setAttribute(a,r[a].src);attrMap.delete(n);}}
 }
}
function set(v){
 if(!LANGS.includes(v)||v===lang)return;
 restore();cache.clear();lower=null;localizedValues=null;
 lang=v;try{localStorage.setItem(KEY,v);}catch{}
 document.documentElement.lang=v;
 if(v!=='en')start();
 dispatchEvent(new CustomEvent('ki-lang',{detail:v}));
}
// Developer aid: the visible text that has no translation yet.
function missing(root=document.body){const out=new Set(),it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 for(let n=it.nextNode();n;n=it.nextNode()){const v=n.data.trim();if(!/[A-Za-z]{3}/.test(v)||translatedValues().has(v)||skipped(n.parentElement)||textMap.get(n)?.out===n.data)continue;if(tr(v)==null)out.add(v);}return[...out];}
function source(el){return [...(el?.childNodes||[])].map(n=>{
 if(n.nodeType!==3)return source(n);
 const rec=textMap.get(n);return rec?.out===n.data?rec.src:n.data;
}).join('');}
globalThis.KILang={get lang(){return lang;},get englishFightCallouts(){return englishFightCallouts;},setEnglishFightCallouts,
 fightCallout:s=>englishFightCallouts?String(s):KILang.t(s),
 set,missing,tr,source,t:s=>lang!=='en'?(tr(String(s))??String(s)):String(s),names,cycle:(step=1)=>set(LANGS[(LANGS.indexOf(lang)+step+LANGS.length)%LANGS.length])};
document.documentElement.lang=lang;
if(lang!=='en'){if(document.body)start();else addEventListener('DOMContentLoaded',start,{once:true});}
})();
