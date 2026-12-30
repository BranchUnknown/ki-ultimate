// Exact camera subviews from KI1 88030AC0/30B9C and KI2 8802D4C0.
// Decode before play, then reuse one GPU texture outside the fighter-art LRU.
(function(){'use strict';const STRIDE=153840;
function decode(buffer){const bytes=new Uint8Array(buffer),data=new DataView(buffer);if(String.fromCharCode(...bytes.subarray(0,4))!=='KIMC')throw Error('Invalid stage camera pack');const count=data.getUint32(4,true);if(bytes.length!==8+count*STRIDE)throw Error('Truncated stage camera pack');let previous=null;const frames=[],shifts=[];
 for(let camera=0;camera<count;camera++){const at=8+camera*STRIDE,pixels=new Uint16Array(buffer,at+240,76800);shifts.push(new Int8Array(buffer,at,240));for(let y=0;y<240;y++){const dx=data.getInt8(at+y),row=y*320;if(previous)for(let x=0;x<320;x++){const source=x-dx;if(source>=0&&source<320)pixels[row+x]^=previous[row+source];}}frames.push(pixels);previous=pixels;}frames.shifts=shifts;return frames;
}
function skyMask(px,rgba,W,LIM,horizon){
 // pure-black patches above the horizon: sky when connected to the top edge, or when tall and wide enough to be a
 // sky sliver sealed between a pole and its banner (>= 24 rows, >= 40 px, >= 3 px wide somewhere). Teeth gaps,
 // finial tips, rope specks and 1 px seams against a pillar fail that test and stay opaque.
 // Let already-masked sky reach the sloping waterline, without widening the enclosed-object rule.
 const seen=new Uint8Array(76800);
 for(let s=0;s<LIM*320;s++){if(s%320>=W||px[s]||seen[s])continue;const cells=[s];seen[s]=1;let top=false,y0=LIM,y1=0;const rows=new Map();
  for(let k=0;k<cells.length;k++){const i=cells[k],x=i%320,y=(i/320)|0;if(!y)top=true;if(y<y0)y0=y;if(y>y1)y1=y;rows.set(y,(rows.get(y)||0)+1);
   for(const j of [x+1<W?i+1:-1,x>0?i-1:-1,y+1<LIM?i+320:-1,y>0?i-320:-1])if(j>=0&&!px[j]&&!seen[j]){seen[j]=1;cells.push(j);}}
  const sliver=y1-y0+1>=24&&cells.length>=40&&Math.max(...rows.values())>=3;
  if(top||sliver)for(const i of cells){const p=i*4;rgba[p]=rgba[p+1]=rgba[p+2]=rgba[p+3]=0;}}
 if(horizon>LIM){
  const cells=[];
  for(let x=0;x<W;x++)if(!rgba[((LIM-1)*320+x)*4+3])cells.push((LIM-1)*320+x);
  const visited=new Uint8Array(76800);
  for(let k=0;k<cells.length;k++){
   const i=cells[k],x=i%320,y=(i/320)|0;
   for(const j of [x+1<W?i+1:-1,x>0?i-1:-1,y+1<horizon?i+320:-1,y>LIM?i-320:-1]){
    if(j<0||j<LIM*320||px[j]||visited[j])continue;
    visited[j]=1;cells.push(j);const p=j*4;rgba[p]=rgba[p+1]=rgba[p+2]=rgba[p+3]=0;
   }
  }
 }
}
class Motion{
 constructor(buffer){this.frames=decode(buffer);this.max=this.frames.length-1;this.image=new ImageData(320,240);this.index=-1;this.masks=new Map();}
 maskId(mask){return mask?(((mask.width||313)*512+(mask.limit||240))*512+(mask.horizon||mask.limit||240)):-1;}
 maskPixels(index,mask){
  const key=this.maskId(mask);let frames=this.masks.get(key);if(!frames){frames=[];this.masks.set(key,frames);}if(frames[index])return frames[index];
  const rgba=this.maskScratch||(this.maskScratch=new Uint8ClampedArray(76800*4));rgba.fill(255);skyMask(this.frames[index],rgba,mask.width||313,mask.limit||240,mask.horizon||mask.limit||240);
  const runs=[];for(let p=0;p<rgba.length;){if(rgba[p+3]){p+=4;continue;}const start=p;while(p<rgba.length&&!rgba[p+3])p+=4;runs.push(start,p);}
  return frames[index]=Uint32Array.from(runs);
 }
 async prepareMasks(mask){
  if(!mask)return;let deadline=performance.now()+6;
  for(let i=0;i<this.frames.length;i++){this.maskPixels(i,mask);if(performance.now()>=deadline){if(globalThis.scheduler?.yield)await scheduler.yield();else await new Promise(resolve=>setTimeout(resolve,0));deadline=performance.now()+6;}}
 }
 draw(gl,camera,viewport){const index=Math.max(0,Math.min(this.max,Math.trunc(camera)));
  const mask=this.skyMask||null,key=this.maskId(mask);
  if(this.index!==index||this.maskKey!==key){const pixels=this.frames[index],rgba=this.image.data;for(let i=0;i<76800;i++){const v=pixels[i],p=i*4;rgba[p]=(v&31)*255/31;rgba[p+1]=((v>>>5)&31)*255/31;rgba[p+2]=((v>>>10)&31)*255/31;rgba[p+3]=255;}
   // Ultimate stage sky (native-skybox.js), inside the drawn width and above mask.limit (the horizon); see skyMask.
   if(mask){const runs=this.maskPixels(index,mask);for(let n=0;n<runs.length;n+=2)rgba.fill(0,runs[n],runs[n+1]);}
   if(this.texture)gl.updateTexture(this.texture,this.image);else{this.texture=gl.texture(this.image);this.gl=gl;}this.index=index;this.masked=mask;this.maskKey=key;}
  gl.draw(this.texture,...viewport,{filter:true});
 }
 // ---- Widescreen side panels (Options > Display > Widescreen; display only, the fight is unchanged) ----
 // Every camera view of the stage is resident. Content just past the 4:3 edge now was inside the picture at a nearby
 // camera position, so each side shows ONE of those views, whole and unbent (row-by-row rebuilds tore like a worn tape;
 // per-pixel depth estimates were too noisy over the distance). Near and far things shift by different amounts between
 // the two camera positions, so no straight join lines both up. As in panorama stitching, the join is the path through a
 // band just inside the 4:3 picture where the two pictures agree best (lowest-cost top-to-bottom seam): it runs along
 // edges and around pillars. The offset of the copied view is the one whose best seam costs least; the seam is blended
 // over a few px. Past the ends of the stage nothing was filmed: those columns fade to black.
 positions(){
  if(this.P)return this.P;const P=[new Int32Array(240)],s=this.frames.shifts||[];
  for(let c=1;c<this.frames.length;c++){const p=new Int32Array(240),q=P[c-1],d=s[c];for(let y=0;y<240;y++)p[y]=q[y]+(d?d[y]:0);P.push(p);}
  return this.P=P;
 }
 speeds(index){
  const P=this.positions(),lo=Math.max(0,index-32),hi=Math.min(this.max,index+32),raw=new Float64Array(240),v=new Float64Array(240),win=new Float64Array(9);
  if(hi===lo)return v;for(let y=0;y<240;y++)raw[y]=(P[hi][y]-P[lo][y])/(hi-lo);
  for(let y=0;y<240;y++){let n=0;for(let j=-4;j<=4;j++){const yy=y+j;if(yy>=0&&yy<240)win[n++]=raw[yy];}v[y]=win.subarray(0,n).sort()[n>>1];}
  // then a wide average (+-16 rows): a pillar or banner crosses rows whose backgrounds move at different speeds, and
  // row-by-row offsets made its edges wave; a slow change down the screen keeps them straight (the floor still leans)
  const out=new Float64Array(240);for(let y=0;y<240;y++){let t=0,c=0;for(let j=-16;j<=16;j++){const yy=y+j;if(yy>=0&&yy<240){t+=v[yy];c++;}}out[y]=t/c;}
  return out;
 }
 // whether pixel i of view k is open sky under the current sky mask (maskPixels runs are sorted [start, end) byte offsets)
 isSky(k,i){const mask=this.skyMask;if(!mask)return false;const runs=this.maskPixels(k,mask),p=i*4;let lo=0,hi=(runs.length>>1)-1;
  while(lo<=hi){const m=(lo+hi)>>1;if(p<runs[2*m])hi=m-1;else if(p>=runs[2*m+1])lo=m+1;else return true;}return false;}
 // B: the band inside the 4:3 picture the seam may run through
 // Outpainted sides (tools/outpaint: each view extended offline, the original picture kept): one left and one right
 // strip per camera view, drawn against the 4:3 picture with no blend
 drawWide(gl,index,x,y,k,h,W){
  const s=this.wide,strip=(width,at)=>{const image=new ImageData(width,240),d=new Uint32Array(image.data.buffer);
   for(let i=0;i<width*240;i++){const v=s.data[at+i];d[i]=v&0x8000?(0xff000000|(((v>>10)&31)*255/31)<<16|(((v>>5)&31)*255/31)<<8|(v&31)*255/31)>>>0:0;}return image;};
  if(this.sideKey!=='wide:'+index){const at=index*(s.L+s.R)*240,left=strip(s.L,at),right=strip(s.R,at+s.L*240);
   if(this.sideL){gl.updateTexture(this.sideL,left);gl.updateTexture(this.sideR,right);}else{this.sideL=gl.texture(left);this.sideR=gl.texture(right);this.gl=gl;}
   this.sideKey='wide:'+index;}
  gl.draw(this.sideL,x-s.L*k,y,s.L*k,h,{filter:true});gl.draw(this.sideR,x+W*k,y,s.R*k,h,{filter:true});
 }
 sides(index,W,L,R,B=40){
  const key=index+':'+W+':'+L+':'+R+':'+B+':'+this.maskId(this.skyMask),cache=this.sideCache||(this.sideCache=new Map());let hit=cache.get(key);if(hit){cache.delete(key);cache.set(key,hit);return hit;}
  const n=this.frames.length,F=this.frames,speed=this.speeds(index),SKY=-2,FEATHER=3;
  const at=(k,i)=>!F[k][i]&&this.isSky(k,i)?SKY:F[k][i];
  const moving=Array.from(speed).filter(v=>Math.abs(v)>=0.08).sort((a,b)=>Math.abs(a)-Math.abs(b)),vref=moving.length?moving[moving.length>>1]:0;
  const put=(data,p,v,k,a)=>{p*=4;if(v===SKY||a<=0){data[p+3]=0;return;}data[p]=(v&31)*255/31*k;data[p+1]=((v>>>5)&31)*255/31*k;data[p+2]=((v>>>10)&31)*255/31*k;data[p+3]=255*Math.min(1,a);};
  const build=(side,N)=>{
   const width=N+B,img=new ImageData(width,240),data=img.data,d=Math.sign(vref)*(side<0?1:-1),room=d>0?n-1-index:d<0?index:0;
   const steps=vref?Math.min(room,200,Math.ceil((N+B)/Math.abs(vref))):0,k=index+d*steps;
   // band column t (0 = the 4:3 edge, B-1 = deepest inside) as a picture x
   const bx=t=>side<0?t:W-1-t;
   let D=Math.round(vref*d*steps),seam=new Int32Array(240).fill(B);   // seam[y]: band columns < seam come from the copy
   if(steps){
    // cost of joining at (y, t): how much the copy and the picture differ there (a 3-px row window); sky agrees
    // lowest-cost path top to bottom, moving at most one column a row; it must leave at least 4 px of copy.
    // This runs whenever the camera reaches a new view, so it has to fit in a frame: offsets are tried from 0 outward and one
    // is dropped as soon as its cheapest path so far already costs more than the best (the result is the same as trying all).
    const A=F[index],C=F[k],NONE=1e9,from=new Int8Array(240*B),d0=side<0?1:-1,x0=side<0?0:W-1;let best=Infinity,bestO=0,bestSeam=null;
    let prev=new Int32Array(B),acc=new Int32Array(B);const near=new Int32Array(B);
    for(let n=0;n<25;n++){const o=n&1?(n+1)>>1:-(n>>1),Dc=D+o,far=x0+d0*(B-1),extra=Math.abs(o)*40;
     if(Math.min(x0,far)+Dc<0||Math.max(x0,far)+Dc>=W)continue;
     let y=0;
     for(;y<240;y++){
      for(let t=0,p=y*320+x0;t<B;t++,p+=d0){const u=A[p],w=C[p+Dc];if(u===w){near[t]=0;continue;}
       const r=(u&31)-(w&31),g=((u>>>5)&31)-((w>>>5)&31),b=((u>>>10)&31)-((w>>>10)&31);near[t]=(r<0?-r:r)+(g<0?-g:g)+(b<0?-b:b);}
      let low=NONE;acc[0]=acc[1]=acc[2]=acc[3]=NONE;
      for(let t=4;t<B;t++){const c=near[t-1]+near[t]+near[t<B-1?t+1:t];let m=0,f=0;
       if(y){m=prev[t];if(prev[t-1]<m){m=prev[t-1];f=-1;}if(t<B-1&&prev[t+1]<m){m=prev[t+1];f=1;}}
       const v=acc[t]=c+m;from[y*B+t]=f;if(v<low)low=v;}
      if(low+extra>best)break;
      const swap=prev;prev=acc;acc=swap;}
     if(y<240)continue;
     let end=4;for(let t=4;t<B;t++)if(prev[t]<prev[end])end=t;
     const total=prev[end]+extra;
     if(total<best||(total===best&&o<bestO)){best=total;bestO=o;const sm=new Int32Array(240);let t=end;for(let y=239;y>=0;y--){sm[y]=t;t+=from[y*B+t];}bestSeam=sm;}}
    const bestD=D+bestO;
    if(bestSeam){D=bestD;seam=bestSeam;}
   }
   for(let y=0;y<240;y++){const row=y*320;
    // the band: copy outside the seam, the original picture (transparent) inside it, blended over FEATHER px
    for(let t=0;t<B;t++){const x=bx(t),col=side<0?N+t:B-1-t,xk=x+D,a=steps?(seam[y]-t+0.5)/FEATHER+0.5:0;
     if(steps&&xk>=0&&xk<W)put(data,y*width+col,at(k,row+xk),1,a);else data[(y*width+col)*4+3]=0;}
    let last=SKY,fade=1;
    for(let j=0;j<N;j++){const x=side<0?-(j+1):W+j,xk=x+D,col=side<0?N-1-j:B+j;
     if(steps&&xk>=0&&xk<W){last=at(k,row+xk);fade=1;}else{if(last===SKY)last=at(index,row+bx(0));fade*=0.92;}
     put(data,y*width+col,last,fade,1);}
   }
   return img;
  };
  hit={left:build(-1,L),right:build(1,R)};cache.set(key,hit);if(cache.size>48)cache.delete(cache.keys().next().value);return hit;
 }
 drawSides(gl,camera,viewport,W){
  const index=Math.max(0,Math.min(this.max,Math.trunc(camera))),[x,y,w,h]=viewport,k=w/320,B=40;
  const L=Math.ceil(x/k),R=Math.ceil((1920-(x+W*k))/k);if(L<=0&&R<=0)return;
  if(this.wide)return this.drawWide(gl,index,x,y,k,h,W);
  if(this.sideKey!==index+':'+W){const s=this.sides(index,W,L,R,B);
   if(this.sideL){gl.updateTexture(this.sideL,s.left);gl.updateTexture(this.sideR,s.right);}else{this.sideL=gl.texture(s.left);this.sideR=gl.texture(s.right);this.gl=gl;}
   this.sideKey=index+':'+W;}
  gl.draw(this.sideL,x-L*k,y,(L+B)*k,h,{filter:true});gl.draw(this.sideR,x+(W-B)*k,y,(R+B)*k,h,{filter:true});
 }
 release(){if(this.sideL){this.gl.free(this.sideL);this.gl.free(this.sideR);this.sideL=this.sideR=null;}this.sideCache?.clear();this.P=null;if(this.texture)this.gl.free(this.texture);this.texture=null;this.frames=[];this.image=null;this.masks.clear();this.maskScratch=null;}
}
// side pack: 'KIWS', u32 views, u16 left, u16 right, then per view the left then right strip, 240 rows each, as
// little-endian 1-5-5-5 as the camera views (red in the low bits; top bit = opaque, clear where the live sky shows)
// no-store: these files are tens of MB, and the browser's disk cache returns them far slower than the game's own server
async function loadSides(url){const response=await fetch(url,{cache:'no-store'});if(!response.ok)return null;const buffer=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),data=new DataView(buffer);
 if(String.fromCharCode(...new Uint8Array(buffer,0,4))!=='KIWS')throw Error('Invalid stage side pack');const count=data.getUint32(4,true),L=data.getUint16(8,true),R=data.getUint16(10,true);
 if(buffer.byteLength!==12+count*(L+R)*480)throw Error('Truncated stage side pack');return {count,L,R,data:new Uint16Array(buffer,12)};}
async function load(url){const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw Error('Cannot preload camera views '+url);return new Motion(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());}
globalThis.KINativeStageMotion=Object.freeze({decode,Motion,load,loadSides});
})();
