// Color wheel (Options › Accessibility › Player 1 / Player 2 Silhouette, A): pick any color for a fighter's silhouette,
// for players who see some colors better than others. Hue goes around the wheel (red at the top, clockwise), saturation
// from the grey centre out to the edge, brightness on its own row. Everything is a menu row (Left / Right on a pad or
// keyboard, read by the screen reader); the mouse can also click or drag on the wheel. The big square shows the color
// on black, the way the silhouette stage draws it.
(function(){
'use strict';
const HUES=[[0,'Red'],[30,'Orange'],[55,'Yellow'],[85,'Lime'],[120,'Green'],[150,'Mint'],[180,'Cyan'],[205,'Sky Blue'],[230,'Blue'],[270,'Purple'],[300,'Magenta'],[330,'Pink'],[360,'Red']];
const hsvToRgb=(h,s,v)=>{h=((h%360)+360)%360/60;const c=v*s,x=c*(1-Math.abs(h%2-1)),m=v-c;
 const [r,g,b]=h<1?[c,x,0]:h<2?[x,c,0]:h<3?[0,c,x]:h<4?[0,x,c]:h<5?[x,0,c]:[c,0,x];return [r+m,g+m,b+m];};
const toHex=rgb=>'#'+rgb.map(x=>Math.round(Math.max(0,Math.min(1,x))*255).toString(16).padStart(2,'0')).join('');
const fromHex=hex=>{const m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return null;const n=parseInt(m[1],16);return [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];};
const rgbToHsv=([r,g,b])=>{const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;
 if(d)h=max===r?60*(((g-b)/d)%6):max===g?60*((b-r)/d+2):60*((r-g)/d+4);return [(h+360)%360,max?d/max:0,max];};
// a plain name for the color (the screen reader says it): the nearest hue, with Pale / Dark, or White / Gray / Black
const name=(h,s,v)=>{
 if(v<.15)return 'Black';
 if(s<.12)return v>.85?'White':'Gray';
 let best=HUES[0];for(const x of HUES)if(Math.abs(x[0]-h)<Math.abs(best[0]-h))best=x;
 return best[1]+(v<.45?' · Dark':s<.4?' · Pale':'');
};
function style(){if(document.getElementById('color-wheel-style'))return;const s=document.createElement('style');s.id='color-wheel-style';
 s.textContent='.cw-panel{display:flex;gap:22px;align-items:center;justify-content:center;margin:2px 0 8px}'+
  '.cw-panel canvas{width:180px;height:180px;cursor:crosshair;touch-action:none;border-radius:50%}'+
  '.cw-swatch{display:flex;flex-direction:column;align-items:center;gap:8px;background:#000;padding:10px;border:2px solid #fff6;border-radius:6px}'+
  '.cw-swatch b{display:block;width:96px;height:96px;border-radius:4px}'+
  '.cw-swatch span{font-size:.8em;opacity:.85}';
 document.head.appendChild(s);}
// mount(menu, state, onChange): state {h,s,v}; draws the wheel and swatch above the menu's rows, redrawn on every paint
function mount(menu,state,onChange){
 style();
 const panel=document.createElement('div');panel.className='cw-panel';panel.setAttribute('aria-hidden','true');
 const SIZE=460,R=SIZE/2-6,canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE;
 const swatch=document.createElement('div');swatch.className='cw-swatch';const chip=document.createElement('b'),hex=document.createElement('span');hex.setAttribute('data-no-i18n','');
 swatch.append(chip,hex);panel.append(canvas,swatch);
 // above the rows: main-menu screens keep their rows in a paged list (.mm-list), other menus straight in the box
 const box=menu.el.querySelector('.mbox'),first=box.querySelector('.mm-list')||box.querySelector('.menu-subtitle')||box.querySelector('.mi');first.parentNode.insertBefore(panel,first);
 const g=canvas.getContext('2d');let wheelV=-1,image=null;
 const draw=()=>{
  if(wheelV!==state.v){wheelV=state.v;image=g.createImageData(SIZE,SIZE);const d=image.data;
   for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const dx=x-SIZE/2,dy=y-SIZE/2,r=Math.hypot(dx,dy);if(r>R)continue;
    const h=(Math.atan2(dx,-dy)*180/Math.PI+360)%360,[cr,cg,cb]=hsvToRgb(h,r/R,Math.max(.25,state.v)),i=(y*SIZE+x)*4;
    d[i]=cr*255;d[i+1]=cg*255;d[i+2]=cb*255;d[i+3]=255;}}
  g.clearRect(0,0,SIZE,SIZE);g.putImageData(image,0,0);
  const a=state.h*Math.PI/180,mx=SIZE/2+Math.sin(a)*state.s*R,my=SIZE/2-Math.cos(a)*state.s*R;
  g.lineWidth=5;g.strokeStyle='#000';g.beginPath();g.arc(mx,my,16,0,7);g.stroke();g.lineWidth=3;g.strokeStyle='#fff';g.beginPath();g.arc(mx,my,16,0,7);g.stroke();
  const c=toHex(hsvToRgb(state.h,state.s,state.v));chip.style.background=c;hex.textContent=c.toUpperCase();
 };
 const pick=e=>{const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left)/b.width*SIZE-SIZE/2,y=(e.clientY-b.top)/b.height*SIZE-SIZE/2;
  state.h=Math.round((Math.atan2(x,-y)*180/Math.PI+360)%360);state.s=Math.min(1,Math.round(Math.hypot(x,y)/R*100)/100);onChange();};
 canvas.addEventListener('pointerdown',e=>{e.stopPropagation();canvas.setPointerCapture(e.pointerId);pick(e);});
 canvas.addEventListener('pointermove',e=>{if(canvas.hasPointerCapture(e.pointerId))pick(e);});
 canvas.addEventListener('click',e=>e.stopPropagation());
 const paint=menu.paint.bind(menu);menu.paint=()=>{paint();draw();};draw();
}
globalThis.KIColorWheel={hsvToRgb,toHex,fromHex,rgbToHsv,name,mount};
})();
