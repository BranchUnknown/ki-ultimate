// Ultratech Labs › Character Customization settings, kept in this browser (localStorage):
//  palettes[fighter id] = {custom: [30], shadow: [4]}: custom colours and legacy Shadow overrides.
//   custom[i] (Custom 1–30) = null (empty) or {name, color, skin?, rules}: a base palette from the fighter’s colors
//    with an optional Shadow effect and up to 8 color swaps.
//   shadow[i] (Shadow Skin 1-4) = null (the default) or {name, color, skin, rules}: a base colour under a Shadow
//    effect ('inverted', 'purple', or 'base': no colour overlay, the base colour as it is), with optional
//    swaps on top. Every Shadow Skin, Base included, keeps the Shadow aura and voice.
//   A swap {from, width, minSat, to, sat, light}: pixels whose hue is within width/2 degrees of `from` (and at least
//   minSat saturated) move to hue `to` (keeping their spread around it), saturation times `sat`, brightness times
//   `light`. gl.js applies them in the sprite shader after any finish / Shadow effect; recolourPixel() is the same maths.
//   A grey swap {mode:'grey', lo, hi, maxSat, to, sat, light}: pixels less than maxSat saturated with brightness
//   between lo and hi (greys, black, white) become hue `to` at saturation `sat`, brightness times `light`.
//  The select screen's colour list has three banks (left / right), built by banks(): Default Colors (Color 1-6, then
//  the alternate outfit), Silver / Gold / Shadow Skin 1-4, and Custom 1–30. A pick carries its swaps as `recolor`.
//  voices['game:type'] = type: Voice & Sound Banks: that fighter's character sounds (voice, grunts, its own hit sounds)
//   come from another fighter of the same game. native-world.js swaps them as they play; the fight's random draws stay
//   as they were (the swap never adds or removes a sound event).
(function(){
 'use strict';
 const KEY='ki-ultimate-customization',MAX_RULES=8,CUSTOM=30,SHADOWS=4,EFFECTS=['inverted','purple','base'];
 let data=null;const packed=new Map();
 const num=(v,lo,hi,d)=>Number.isFinite(+v)?Math.min(hi,Math.max(lo,+v)):d;
 function rule(r={}){if(r.mode==='grey')return {mode:'grey',lo:num(r.lo,0,1,0),hi:num(r.hi,0,1,1),maxSat:num(r.maxSat,0,1,.15),to:num(r.to,0,360,0),sat:num(r.sat,0,1,0),light:num(r.light,0,2,1)};
  return {mode:'hue',from:num(r.from,0,360,0),width:num(r.width,4,360,40),minSat:num(r.minSat,0,1,.15),to:num(r.to,0,360,0),sat:num(r.sat,0,2,1),light:num(r.light,0,2,1)};}
 const baseColor=c=>Number.isInteger(c)&&c>=0&&c<=8?c:0;
 const cleanName=n=>typeof n==='string'?n.replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,24):'';
 function slot(v,shadow){if(!v||typeof v!=='object')return null;
  const out={name:cleanName(v.name),color:baseColor(v.color),rules:(Array.isArray(v.rules)?v.rules:[]).slice(0,MAX_RULES).map(rule)};
  if(shadow)out.skin=EFFECTS.includes(v.skin)?v.skin:'inverted';
  else if(EFFECTS.includes(v.skin))out.skin=v.skin;return out;}
 function clean(raw){
  const out={palettes:{},voices:{}};if(!raw||typeof raw!=='object')return out;
  for(const [id,p]of Object.entries(raw.palettes||{})){if(!/^[a-z0-9_]+$/i.test(id)||!p||typeof p!=='object')continue;
   // an older single palette {apply, rules} becomes Custom 1 on the colour it applied to
   const custom=Array.isArray(p.custom)?p.custom:Array.isArray(p.rules)&&p.rules.length?[{color:Number.isInteger(p.apply)?p.apply:0,rules:p.rules}]:[];
   const entry={custom:Array.from({length:CUSTOM},(_,i)=>slot(custom[i],false)),shadow:Array.from({length:SHADOWS},(_,i)=>slot(p.shadow?.[i],true))};
   if(entry.custom.some(Boolean)||entry.shadow.some(Boolean))out.palettes[id]=entry;}
  for(const [k,t]of Object.entries(raw.voices||{}))if(/^[12]:\d{1,2}$/.test(k)&&Number.isInteger(t)&&t>=0&&t<16)out.voices[k]=t;
  return out;}
 function read(){if(!data){try{data=clean(JSON.parse(localStorage.getItem(KEY)||'null'));}catch{data=clean(null);}}return data;}
 // Palette Studio's Export: everything saved here, as JSON text (the shipped Shadow Skins file is built from it)
 function exportText(){return JSON.stringify(read(),null,1);}
 function save(){packed.clear();try{localStorage.setItem(KEY,JSON.stringify(read()));return true;}catch{return false;}}
 const copy=v=>v&&JSON.parse(JSON.stringify(v));
 // Custom 1–30 for a fighter (null = empty)
 function customSlots(id){return Array.from({length:CUSTOM},(_,i)=>copy(read().palettes[id]?.custom[i])||null);}
 // Shadow Skin 1-4: the shipped skin (js/data/shadow-skins.js), else Invert / Purple
 // on the fighter's default colour, then on the next colour
 function shadowDefault(ch,i){const shipped=slot(globalThis.KIShippedShadowSkins?.[ch?.id]?.[i],true);if(shipped)return shipped;const c=ch?.defaultColor===8||!ch?.defaultColor?0:ch.defaultColor;return {name:'',color:i<2?c:(c+1)%6,skin:EFFECTS[i%2],rules:[]};}
 function shadowSlots(ch){return Array.from({length:SHADOWS},(_,i)=>({...shadowDefault(ch,i),saved:false}));}
 // Only custom slots can be changed. A null value clears the slot.
 function setSlot(id,kind,i,value){if(kind!=='custom'||!Number.isInteger(i)||i<0||i>=CUSTOM)return false;const d=read();
  const p=d.palettes[id]||={custom:Array(CUSTOM).fill(null),shadow:Array(SHADOWS).fill(null)};p.custom[i]=slot(value,false);
  if(!p.custom.some(Boolean)&&!p.shadow.some(Boolean))delete d.palettes[id];return save();}
 const label=(v,fallback)=>v?.name||fallback;
 // The select screen's colour banks for a fighter: [{name, entries: [{label, color, skin, rules, locked, empty}]}].
 // classic: the arcade's six colours only. Fighters with their own outfit colours (3D models) keep one plain list.
 function banks(ch,profile,{classic=false}={}){
  const R=globalThis.KIRoster,count=R.colorCount(ch),entry=(c,extra={})=>({label:R.colorName(ch,c),color:c,skin:null,rules:null,locked:false,...extra});
  if(classic)return [{name:'Colors',entries:Array.from({length:Math.min(6,count)},(_,c)=>entry(c))}];
  if(ch?.model||count<8)return [{name:'Colors',entries:Array.from({length:count},(_,c)=>entry(c,{locked:!ch?.model?.paletteNames&&(c===6||c===7)&&!profile?.has(c===6?'silver':'gold')}))}];
  const defaults=[0,1,2,3,4,5].map(c=>entry(c));if(count>8)defaults.push(entry(8));
  const shadow=!!profile?.shadowFor(ch);
  const special=[entry(6,{locked:!profile?.has('silver')}),entry(7,{locked:!profile?.has('gold')}),
   ...shadowSlots(ch).map((v,i)=>({label:label(v,'Shadow Skin '+(i+1)),color:v.color,skin:v.skin,rules:v.rules.length?v.rules:null,locked:!shadow,shadow:true}))];
  const custom=customSlots(ch.id).flatMap((v,i)=>v?[{label:label(v,'Custom '+(i+1)),color:v.color,skin:v.skin||null,rules:v.rules.length?v.rules:null,locked:(v.color===6||v.color===7)&&!profile?.has(v.color===6?'silver':'gold')}]:[]);
  return [{name:'Default Colors',entries:defaults},{name:'Silver · Gold · Shadow',entries:special},{name:'Custom Colors',entries:custom}];}
 // the shader's uniforms for these rules: 2 vec4 each (from, half width, min sat, 1)(to, sat, light, 0), hues as 0..1
 function pack(rules){const key=JSON.stringify(rules);let u=packed.get(key);if(u)return u;
  u=new Float32Array(MAX_RULES*8);rules.slice(0,MAX_RULES).forEach((r,i)=>u.set(r.mode==='grey'?[r.lo,r.hi,r.maxSat,2,r.to/360,r.sat,r.light,0]:[r.from/360,r.width/720,r.minSat,1,r.to/360,r.sat,r.light,0],i*8));
  u.count=Math.min(rules.length,MAX_RULES);packed.set(key,u);return u;}
 // what a fight draws for this pick (KICosmetics.appearance): its colour slot's swaps, carried on the pick
 function recolor(p){if(!p?.char||p.char.model||!Array.isArray(p.recolor)||!p.recolor.length)return null;return pack(p.recolor.map(rule));}
 function voiceType(game,type){const t=read().voices[game+':'+type];return Number.isInteger(t)&&t!==type?t:null;}
 function setVoice(game,type,t){const d=read();if(t===null||t===undefined||t===type)delete d.voices[game+':'+type];else d.voices[game+':'+type]=t;return save();}
 // the shader's recolour, for one unpremultiplied colour (0..1) - keep in step with gl.js recolour()
 const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
 function hsv(r,g,b){const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;
  if(d>1e-6)h=mx===r?((g-b)/d+6)%6:mx===g?(b-r)/d+2:(r-g)/d+4;return [h/6,mx>0?d/mx:0,mx];}
 function rgb(h,s,v){h=((h%1)+1)%1*6;const i=Math.floor(h),f=h-i,p=v*(1-s),q=v*(1-s*f),t=v*(1-s*(1-f));
  return [[v,t,p],[q,v,p],[p,v,t],[p,q,v],[t,p,v],[v,p,q]][i%6];}
 function recolourPixel(c,u){
  if(!u?.count)return c;let [h,s,v]=hsv(c[0],c[1],c[2]);
  for(let i=0;i<u.count;i++){const o=i*8,from=u[o],half=u[o+1],minSat=u[o+2],to=u[o+4];
   if(u[o+3]>1.5){const g=smooth(u[o]-.03,u[o],v)*(1-smooth(u[o+1],u[o+1]+.03,v))*(1-smooth(u[o+2]-.02,u[o+2]+.06,s));
    if(g<=0)continue;const n=rgb(to,u[o+5],Math.min(1,v*u[o+6]));return [c[0]+(n[0]-c[0])*g,c[1]+(n[1]-c[1])*g,c[2]+(n[2]-c[2])*g];}
   let d=h-from;d-=Math.round(d);const w=(1-smooth(half,half+.04,Math.abs(d)))*smooth(minSat-.06,minSat+.02,s);
   if(w<=0)continue;const n=rgb(to+d,Math.min(1,s*u[o+5]),Math.min(1,v*u[o+6]));
   return [c[0]+(n[0]-c[0])*w,c[1]+(n[1]-c[1])*w,c[2]+(n[2]-c[2])*w];}   // first matching rule wins, as in the shader
  return c;}
 globalThis.KICustomization=Object.freeze({exportText,MAX_RULES,CUSTOM,SHADOWS,EFFECTS,rule,customSlots,shadowSlots,shadowDefault,setSlot,banks,recolor,pack,recolourPixel,voiceType,setVoice,
  reload(){data=null;packed.clear();}});
})();
