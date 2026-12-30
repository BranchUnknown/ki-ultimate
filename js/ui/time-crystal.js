// Survival's Time Crystal art: one outline cut into exactly five fragments, as SVG strings. The pieces are in the order
// of KIUltimateLadder.FRAGMENTS (js/engine/ultimate-ladder.js), which holds their names and odds.
(function(){
'use strict';
 const O={A:[60,4],B:[94,46],C:[100,112],D:[62,176],E:[22,114],F:[26,48]};
 const M={a:[45,56],b:[77,53],c:[43,119],d:[81,117]};            // facet corners on the whole crystal
 const N={1:[76,62],2:[45,57],3:[38,101],4:[82,107],5:[59,126]}; // fracture corners
 const PIECES=[
  {pts:[O.A,O.B,N[1],N[2],O.F]},
  {pts:[O.F,N[2],N[3],O.E]},
  {pts:[N[2],N[1],N[4],N[5],N[3]]},
  {pts:[O.B,O.C,N[4],N[1]]},
  {pts:[O.E,N[3],N[5],N[4],O.C,O.D]}];
 const FACETS=[ // [points, colour]
  [[O.A,O.F,M.a],'#c9fbff'],[[O.A,M.a,M.b],'#8cf0f7'],[[O.A,M.b,O.B],'#2f9fb8'],
  [[O.F,M.a,M.c,O.E],'#5fdfec'],[[M.a,M.b,M.d,M.c],'#1a8aa5'],[[M.b,O.B,O.C,M.d],'#0d5570'],
  [[O.E,M.c,O.D],'#2aa7bf'],[[M.c,M.d,O.D],'#0f6482'],[[M.d,O.C,O.D],'#083a52']];
 const RAMP=['#07364d','#0d5a75','#1787a3','#36b9cf','#79e6f0','#d2fcff'];
 let ids=0;
 const p=a=>a.map(q=>q.map(n=>+n.toFixed(2)).join(',')).join(' ');
 const mid=a=>[0,1].map(i=>a.reduce((s,q)=>s+q[i],0)/a.length);
 const poly=(pts,fill,x='')=>`<polygon points="${p(pts)}" fill="${fill}" ${x}/>`;
 // gold clock face, centred on the heart
 function clock(detail){
  const [x,y]=[61,87];let s=`<g fill="none" stroke="#ffd27a" stroke-linecap="round"><circle cx="${x}" cy="${y}" r="16" stroke-width="${detail?1.6:3}"/>`;
  if(detail)for(let i=0;i<12;i++){const t=i*Math.PI/6,r=i%3?13.6:12;s+=`<path stroke-width="${i%3?.7:1.3}" d="M${(x+Math.sin(t)*r).toFixed(2)} ${(y-Math.cos(t)*r).toFixed(2)}L${(x+Math.sin(t)*15).toFixed(2)} ${(y-Math.cos(t)*15).toFixed(2)}"/>`;}
  return s+`<path stroke="#fff3d1" stroke-width="${detail?1.8:3}" d="M${x} ${y}V${y-10}M${x} ${y}L${x-6.5} ${y-4}"/></g><circle cx="${x}" cy="${y}" r="${detail?1.8:2.4}" fill="#fff"/>`;
 }
 // a fragment: bevelled edges lit from the upper left round a flat table
 function piece(i,detail){
  const {pts}=PIECES[i],c=mid(pts),inner=pts.map(q=>[c[0]+(q[0]-c[0])*.52,c[1]+(q[1]-c[1])*.52]),id='tp'+(++ids);let s='';
  pts.forEach((q,k)=>{const n=(k+1)%pts.length,m=mid([q,pts[n]]),dx=m[0]-c[0],dy=m[1]-c[1],l=Math.hypot(dx,dy)||1,lit=(-dx*.6-dy*.8)/l;
   s+=poly([q,pts[n],inner[n],inner[k]],RAMP[Math.max(0,Math.min(5,Math.round((lit+1)*2.5)))]);});
  s+=poly(inner,'#24a3bd')+poly([inner[0],inner[1],c],'#fff','opacity=".32"');
  s+=`<clipPath id="${id}">${poly(pts,'#000')}</clipPath><g clip-path="url(#${id})">${clock(detail)}</g>`;
  return s+poly(pts,'none',`stroke="#dffdff" stroke-width="${detail?1.1:2.6}" stroke-linejoin="round"`);
 }
 function whole(detail){
  let s=FACETS.map(f=>poly(f[0],f[1])).join('');
  s+=`<path d="M45 56L77 53L81 117L43 119ZM60 4L45 56M60 4L77 53M62 176L43 119M62 176L81 117M26 48L45 56M94 46L77 53M22 114L43 119M100 112L81 117" fill="none" stroke="#dffdff" stroke-width=".8" opacity=".6"/>`;
  s+=clock(detail)+poly([O.F,[34,51.5],[32,112],[24,109]],'#fff','opacity=".35"');
  return s+poly(Object.values(O),'none',`stroke="#effeff" stroke-width="${detail?1.6:3.4}" stroke-linejoin="round"`);
 }
 function wrap(body,h,box,glow){
  const id='tg'+(++ids),[x,y,w,t]=box;
  if(!glow)return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${+(h*w/t).toFixed(2)}" height="${h}" aria-hidden="true">${body}</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${+(h*w/t).toFixed(2)}" height="${h}" aria-hidden="true"><defs><filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur in="SourceGraphic" stdDeviation="${glow}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g filter="url(#${id})">${body}</g></svg>`;
 }
 const FULL=[0,-10,120,200];
 const crystalSvg=h=>wrap(whole(h>=64),h,FULL,5);
 const ghost=(i,detail)=>poly(PIECES[i].pts,'#0b2a3a','fill-opacity=".55" stroke="#4aa9bb" stroke-opacity=".7" stroke-width="'+(detail?1:2.4)+'" stroke-dasharray="4 3"');
 // one fragment, cropped to itself; missing: only its outline
 function fragmentSvg(i,h,missing=false){
  const xs=PIECES[i].pts.map(q=>q[0]),ys=PIECES[i].pts.map(q=>q[1]),g=10,x=Math.min(...xs)-g,y=Math.min(...ys)-g;
  return wrap(missing?ghost(i,h>=64):piece(i,h>=48),h,[x,y,Math.max(...xs)+g-x,Math.max(...ys)+g-y],missing?0:3);
 }
 // the crystal in progress: the fragments held, outlines for the rest. arriving: that piece gets the class tc-arrive
 function progressSvg(held,h,arriving=-1){
  return wrap(PIECES.map((q,i)=>`<g${i===arriving?' class="tc-arrive"':''}>${held.includes(i)?piece(i,h>=64):ghost(i,h>=64)}</g>`).join(''),h,FULL,3);
 }
 globalThis.KITimeCrystal=Object.freeze({crystalSvg,fragmentSvg,progressSvg});
})();
