// Stage select: framed live stage loop with a two-row thumbnail carousel.
(function(){
'use strict';
const B=KIInput.BTN,OK=B.B|B.Start,BACK=B.A|B.Select,COLS=9,PAGE_SIZE=2*COLS;
// Stages whose preview also runs their stage props (the Ship's rowing skeleton crew: their upper bodies are props).
const PREVIEW_PROPS=new Set(['ki2:12']);let ki2Image=null;
const programKI2=()=>ki2Image||=fetch('arcade/kinst2_l14.bin').then(r=>{if(!r.ok)throw Error('KI2 program HTTP '+r.status);return r.arrayBuffer();}).then(b=>new KINative.Image(2,new Uint8Array(b))).catch(e=>{ki2Image=null;throw e;});
// KI2 2D stage previews as exported GIF loops (assets/stage-previews/ki2-previews.json): a few hundred KB each instead of
// a 60-90 MB sky / motion download unpacked to about 200 MB. Other stages keep the live preview.
let gifs=null;const gifsLoaded=fetch('assets/stage-previews/ki2-previews.json').then(r=>r.ok?r.json():{}).catch(()=>({})).then(m=>{gifs=new Map(Object.entries(m).filter(([,v])=>v?.gif).map(([id,v])=>[id,v.gif]));return gifs;});
const gifFor=id=>gifs?.get(id)||null;
const view={ctx:null,w:960,h:540};   // the open stage select's preview canvas (the GIF export draws at 320 x 240)
const surface=image=>{if(image instanceof ImageData){const c=document.createElement('canvas');c.width=image.width;c.height=image.height;c.getContext('2d').putImageData(image,0,0);return c;}return image;};
const previewGL={texture:image=>({image:surface(image)}),updateTexture:(tex,image)=>{if(image instanceof ImageData&&tex.image instanceof HTMLCanvasElement)tex.image.getContext('2d').putImageData(image,0,0);else tex.image=surface(image);},free:tex=>{tex.image=null;},draw:(tex,x,y,w,h,o={})=>{if(tex?.image&&!o.palette){const im=tex.image;view.ctx.save();view.ctx.globalAlpha=o.tint?.[3]??1;if(o.add)view.ctx.globalCompositeOperation='lighter';if(o.flip){view.ctx.translate(((x-240)/1440*view.w)*2+w/1440*view.w,0);view.ctx.scale(-1,1);}view.ctx.drawImage(im,o.sx||0,o.sy||0,o.sw||im.videoWidth||im.width,o.sh||im.videoHeight||im.height,(x-240)/1440*view.w,y/1080*view.h,w/1440*view.w,h/1080*view.h);view.ctx.restore();}}};
previewGL.darkenDraw=(...args)=>{view.ctx.save();view.ctx.globalCompositeOperation='multiply';previewGL.draw(...args);view.ctx.restore();};
// The preview's stage definition (the Ship previews its smaller sky plan, at its source camera origin)
function previewDefinition(original){return original.id==='ki2:12'?{...original,previewSkyUrl:'assets/stage-previews/ki2-ship-sky.json.gz',previewCamera:Math.trunc(KINativeCamera.origin(original.camera)/original.camera.panDivisor)}:original;}
// Load one stage preview (its own image shim, never the fight texture cache) -> {stage, props}; released on failure
async function buildPreview(d,onDone=()=>{},onStage=()=>{}){
 const images=new Map();const textures={preload:async urls=>{await Promise.all(urls.map(async url=>{const r=await fetch(url);if(!r.ok)throw Error('Stage image unavailable');images.set(url,{image:await createImageBitmap(await r.blob())});}));return{release:()=>{images.forEach(t=>t.image?.close?.());images.clear();}};},get:url=>images.get(url)};
 const stage=d.cube?new KICubeStage(textures,d):d.model?new (KIModelStageClass(d.model))(textures,d):(d.video||d.customStage)?new KIVideoStage(textures,d):d.stage3d?new KINativeStage3D(textures,d):new KINativeStage(textures,d);onStage(stage);
 const image=PREVIEW_PROPS.has(d.id)&&globalThis.KINativeStageProps?.has(d)?await programKI2().catch(()=>null):null;let props=null;try{props=image?new KINativeStageProps({tex:textures,gl:previewGL},d,image):null;}catch(e){console.warn('Stage preview props',e);}
 try{await Promise.all([stage.load(),props?.load()]);onDone();return {stage,props};}catch(e){stage.release();props?.release();onDone();throw e;}
}
// Character select warm-up: the preview the stage select opens on (the second fighter's home stage, as the constructor
// picks it) loads in the background while fighters are chosen, and the stage select adopts it. One at a time: the
// heavy ones (KI2 2D skies, about 200 MB unpacked; the Ship's props) are too large to keep several.
const warmSlot={id:null,promise:null,taken:false};
function homeStage(app,pick){
 const opp=pick[1]?.char;if(!opp)return null;
 if(app.versusEngine==='ultimate'&&app.mode==='versus')return KINativeStageCatalog.find(d=>{const r=KIRoster.stages[d.game]?.find(s=>s.n===d.n);return r?.home===opp.type&&d.game===opp.game;})||KINativeStageCatalog[0]||null;
 const game=pick.every(p=>!p?.char||p.char.game===1)?1:2,s=KIRoster.stages[game].find(s=>s.home===opp.type&&s.game===opp.game)||KIRoster.stages[game][0];
 return s?KINativeStageCatalog.find(d=>d.game===s.game&&d.n===s.n)||null:null;
}
function releaseWarm(){const p=warmSlot.promise;if(p&&!warmSlot.taken&&!warmSlot.gif)p.then(b=>{b.stage.release();b.props?.release();},()=>{});warmSlot.gif=null;warmSlot.id=warmSlot.promise=null;warmSlot.taken=false;}
globalThis.KIStagePreviewWarm=Object.freeze({
 homeStage,
 // pick: [{char}, {char}] as far as chosen; only Versus opens the stage select
 warm(app,pick){if(app.mode!=='versus')return;const home=homeStage(app,pick);if(!home||home.id===warmSlot.id)return;releaseWarm();
  const gif=gifFor(home.id);if(gif){warmSlot.id=home.id;warmSlot.gif=new Image();warmSlot.gif.src=gif;warmSlot.promise=warmSlot.gif.decode().then(()=>null);warmSlot.promise.catch(()=>{});return;}   // GIF loop: just fetch it
 const d=previewDefinition(home);warmSlot.id=d.id;warmSlot.promise=buildPreview(d);warmSlot.promise.catch(()=>{});},
 // the stage select's preview for this stage, if it was warmed (handed over once)
 take(id){if(id!==warmSlot.id||warmSlot.taken||!warmSlot.promise||warmSlot.gif)return null;warmSlot.taken=true;const p=warmSlot.promise;warmSlot.id=warmSlot.promise=null;warmSlot.taken=false;return p;},
 release:releaseWarm,
 get pending(){return warmSlot.id;},
 view,gl:previewGL,build:buildPreview,definition:previewDefinition,gifFor,gifsLoaded,   // GIF export (tools/export-ki2-stage-preview-gifs.js)
 settled(){return (warmSlot.promise||Promise.resolve()).then(()=>true,()=>false);},   // tests
});
class StageSelect{
 constructor(app,pick){
  this.app=app;this.pick=pick;this.prev=0xFFFF;this.t=0;this.serial=0;
  this.native=app.versusEngine==='ultimate'&&app.mode==='versus';
  // online room (js/netplay/versus.js): the host chooses from the built-in stages (both PCs have them); the guest's
  // carousel follows the host's cursor
  this.net=app.netplay||null;this.follower=!!this.net&&this.net.side!==0;
  this.game=pick.every(p=>p.char.game===1)?1:2;
  this.list=[{n:-1,name:'Random'}].concat(this.native?KINativeStageCatalog.filter(d=>!this.net||!d.customStage).map(d=>({...d,name:'KI'+(d.displayGame||d.game)+' · '+d.name,thumb:KIRoster.stages[d.game].find(s=>s.n===d.n)?.thumb,home:KIRoster.stages[d.game].find(s=>s.n===d.n)?.home})):KIRoster.stages[this.game]);
  if(this.native&&!this.net){
   const variants=KIUltimateLadder.stageVariants(app.metaProfile,this.list.slice(1));
   this.list.push(...variants);
  }
  const opp=pick[1].char,home=this.list.findIndex(s=>s.home===opp.type&&s.game===opp.game);this.i=home>0?home:1;
  this.build();
 }
 build(){
  this.app.ui.innerHTML='';const r=this.root=document.createElement('div');r.className='stsel st-cinema';this.app.ui.appendChild(r);
  r.innerHTML='<header class="st-heading"><span>SELECT STAGE</span><strong></strong><span class="st-game"></span></header><div class="st-theater"><div class="st-poster"></div><canvas class="st-loop" width="960" height="540"></canvas><img class="st-gif" alt="" decoding="async"><div class="st-shade"></div><div class="st-random-mark">?</div><div class="st-caption"><span class="st-theme">DEFAULT THEME</span><h1></h1><span class="st-preview-status" aria-live="polite"></span></div></div><div class="st-browser"><button class="st-arrow st-left" aria-label="Previous stages">❮</button><div class="st-grid" role="listbox" aria-label="Stages"></div><button class="st-arrow st-right" aria-label="Next stages">❯</button></div><footer class="st-controls"><span>'+KIInput.prompt('a','hint')+' Select</span><span>'+KIInput.prompt('b','hint')+' Back</span><span><kbd>← →</kbd> Browse stages</span><span><kbd>↑ ↓</kbd> Switch row</span><small></small></footer>';
  const grid=r.querySelector('.st-grid');
  this.cards=this.list.map((s,k)=>{const c=document.createElement('button');c.className='st-card';c.dataset.k=k;c.classList.toggle('st-astral',!!s.toneStage);c.setAttribute('role','option');c.title=s.name;c.innerHTML=((s.thumbUrl||s.thumb)?'<div class="st-img" style="background-image:url('+encodeURI(s.thumbUrl||'arcade/'+s.thumb)+')"></div>':'<div class="st-img st-rand">? ? ?</div>')+'<div class="st-name"></div>';c.querySelector('.st-name').textContent=s.name;c.addEventListener('mouseenter',()=>this.select(k));c.addEventListener('focus',()=>this.select(k));c.addEventListener('click',()=>{this.select(k);this.choose();});grid.appendChild(c);return c;});
  // the cards take clicks already (select and choose); the A / B buttons stand in for the pad
  KIMenu.footer(r,[{key:'a',label:'Select',act:()=>{this.inject|=OK;}},{key:'b',label:'Back',act:()=>{this.inject|=BACK;}}]);
  this.pageArrows=[r.querySelector('.st-left'),r.querySelector('.st-right')];
  this.pageArrows.forEach((button,index)=>{button.onclick=()=>this.select(Math.min(this.list.length-1,this.i+(index===0?-PAGE_SIZE:PAGE_SIZE)));});
  this.gif=r.querySelector('.st-gif');this.canvas=r.querySelector('canvas');this.ctx=view.ctx=this.canvas.getContext('2d');this.previewGL=previewGL;
  this.actors=[-48,48].map(x=>({definition:{game:2},read:offset=>offset===4?Math.round((x+(this.pan||0))*256):offset===0x70?4096:0}));
  if(this.follower){const h=r.querySelector('.st-heading span');if(h)h.textContent='YOUR OPPONENT IS CHOOSING THE STAGE';}
  this.paint();
 }
 select(k,mirrored){if(this.follower&&!mirrored)return;if(k===this.i)return;this.i=k;this.paint();if(this.net&&!this.follower)this.net.lobby({t:'stagecur',id:this.list[k].id??'random'});}
 netMirror(id){const k=this.list.findIndex(s=>(s.id??'random')===id);if(k>=0)this.select(k,true);}
 netPeerJoined(){}
 paint(){
  const s=this.list[this.i],start=Math.floor(this.i/PAGE_SIZE)*PAGE_SIZE;
  this.pageArrows[0].disabled=this.follower||start===0;
  this.pageArrows[1].disabled=this.follower||start+PAGE_SIZE>=this.list.length;
  this.cards.forEach((c,k)=>{c.hidden=k<start||k>=start+PAGE_SIZE;c.classList.toggle('on',k===this.i);c.setAttribute('aria-selected',String(k===this.i));});
  this.root.querySelector('.st-heading strong').textContent=s.name;
  this.root.querySelector('.st-game').textContent=s.n<0?'ALL STAGES':'KILLER INSTINCT '+(s.displayGame||s.game);
  this.root.querySelector('h1').textContent=s.name;
  this.root.querySelector('footer small').textContent=(this.i+1)+' / '+this.list.length;
  this.root.classList.toggle('is-random',s.n<0);
  const display=s.n<0?this.list[1+(Math.floor(this.t/240)%(this.list.length-1))]:s;
  this.root.querySelector('.st-theater').classList.toggle('st-astral',!!display.toneStage);
  this.root.querySelector('.st-poster').style.backgroundImage=(display.thumbUrl||display.thumb)?'url("'+(display.thumbUrl||'arcade/'+display.thumb)+'")':'';
  this.root.querySelector('.st-preview-status').textContent=s.n<0?'A SURPRISE EVERY MATCH':'LOADING STAGE PREVIEW';
  this.canvas.style.opacity='0';this.gif.style.opacity='0';this.serial++;clearTimeout(this.loadTimer);this.preview?.release();this.preview=null;this.previewProps?.release();this.previewProps=null;
  const serial=this.serial;this.loadTimer=setTimeout(()=>this.loadPreview(display,serial),150);
 }
 async loadPreview(s,serial){
  const original=KINativeStageCatalog.find(d=>d.id===(s.sourceId||s.id))||KINativeStageCatalog.find(d=>d.game===s.game&&d.n===s.n);if(!original)return;
  await gifsLoaded;if(this.dead||serial!==this.serial)return;
  const gif=gifFor(original.id);
  if(gif){try{this.gif.src=gif;await this.gif.decode();}catch(e){console.warn('Stage preview GIF',gif,e);}
   if(this.dead||serial!==this.serial)return;
   if(this.gif.naturalWidth){this.gif.style.opacity='1';this.root.querySelector('.st-preview-status').textContent=this.i===0?'A SURPRISE EVERY MATCH':' ';return;}}   // a missing GIF falls back to the live preview
  const d=previewDefinition(original),warmed=KIStagePreviewWarm.take(d.id);let built;
  try{built=await (warmed||buildPreview(d,()=>this.pending=null,stage=>this.pending=stage));}catch(e){if(serial===this.serial&&!this.dead)this.root.querySelector('.st-preview-status').textContent='STAGE PREVIEW UNAVAILABLE';console.warn('Stage select preview',e);return;}
  const {stage,props}=built;
  try{if(this.dead||serial!==this.serial){stage.release();props?.release();return;}this.pending=null;this.preview=stage;this.previewProps=props;this.previewFrame=0;this.pan=0;stage.reset(this.actors,0);this.root.querySelector('.st-preview-status').textContent=this.i===0?'A SURPRISE EVERY MATCH':' ';this.canvas.style.opacity='1';}
  catch(e){stage.release();props?.release();if(serial===this.serial&&!this.dead)this.root.querySelector('.st-preview-status').textContent='STAGE PREVIEW UNAVAILABLE';console.warn('Stage select preview',e);}
 }
 releaseTextures(){KIStagePreviewWarm.release();this.dead=true;this.serial++;clearTimeout(this.loadTimer);this.preview?.release();this.previewProps?.release();this.previewProps=null;this.pending?.release();this.preview=this.pending=null;}
 choose(){if(this.follower)return;const s=this.list[this.i],real=this.list.slice(1),chosen=s.n>=0?s:real[Math.floor(Math.random()*real.length)];if(this.native){this.pick.nativeStage=chosen.sourceId||chosen.id;this.pick.toneStage=!!chosen.toneStage;this.pick.weather=chosen.weather;}else this.pick.stage=chosen.n;this.releaseTextures();this.app.onPicked(this.pick);}
 step(pads){this.t++;if(this.follower){this.inject=0;if(this.i===0&&this.t%240===0)this.paint();return;}if(this.net)pads=[pads[0]&~BACK,0];const w=pads[0]|pads[1]|(this.inject||0)&~(this.net?BACK:0),nw=w&~this.prev;this.prev=w;this.inject=0;let i=this.i,n=this.list.length;if(nw&B.Left)i=(i+n-1)%n;if(nw&B.Right)i=(i+1)%n;if(nw&B.Up)i=Math.max(0,i-COLS);if(nw&B.Down)i=Math.min(n-1,i+COLS);if(i!==this.i)this.select(i);if(nw&OK){this.choose();return;}if(nw&BACK){const team=this.app.teamElimination;if(team)this.app.startMode('versus',{engine:'ultimate',teamSize:team.size});else this.app.toSelect();return;}if(this.i===0&&this.t%240===0)this.paint();}
 draw(){const gl=this.app.gl;gl.begin([1920,1080]);gl.end();if(!this.preview||this.dead)return;const s=this.preview,f=++this.previewFrame;this.pan=s.definition.previewCamera===undefined?Math.sin(f*Math.PI/720)*48:0;try{s.advance(this.actors,f);this.ctx.clearRect(0,0,960,540);const view=s.draw(this.previewGL,this.actors,f);const props=this.previewProps;if(props&&view){props.step(this.actors,{view,count:f*33333,soundBlocked:true});for(const layer of ['before0','before1','front'])props.draw(this.previewGL,view,layer);}s.drawFront?.(this.previewGL);}catch(e){this.preview.release();this.preview=null;this.canvas.style.opacity='0';this.root.querySelector('.st-preview-status').textContent='STAGE PREVIEW UNAVAILABLE';console.warn('Stage preview draw',e);}}
}
globalThis.KIStageSelect=StageSelect;
})();
