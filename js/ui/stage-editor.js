// Custom stage editor (Developer Options). Stages live in Stages/<Stage Name>/ with Audio, Background Video,
// Layers and Destructibles folders; the shared manifest rules are js/engine/custom-stages.js.
// Three stage types: a looping background video, image layers only (e.g. the Training Dojo), or a 3D cube rooftop
// seen through a KI1 3D stage's camera rig (js/render/cube-stage.js). Every type takes image layers (skybox,
// background, prop, foreground), each with its own zoom / parallax / offset, and the video, fighters and props each
// have their own zoom. The preview runs the real stage renderer (KIVideoStage / KICubeStage) into a 2D canvas.
(function(){'use strict';
const groups={main:'Main (required)',red:'Red health (required)',ending:'Ending (required)',redBoth:'Both flashing red',greenOne:'One flashing green',greenBoth:'Both flashing green',secondOne:'One fighter on second bar',secondBoth:'Both fighters on second bar',idle:'Idle'};
const LAYER_TYPES={skybox:'Skybox (behind everything)',background:'Background (behind fighters)',prop:'Prop (stands in the arena)',foreground:'Foreground (in front of fighters)'};
const FACES={top:'Top (fighters stand here)',front:'Front (camera side)',back:'Back',left:'Left',right:'Right',bottom:'Bottom'};
const PREVIEW_SCALE=960/1440;
// KI2 stage objects available to custom stages (docs/stage-actors.md); type -> what it does
const DONORS=[0,1,3,4,11,12,15];
const OBJECT_TYPES={0x17:'Breakable crate',0x22:'Flickering decoration',0x23:'Scripted prop / crew',0x24:'Smoke emitter',0x26:'Child emitter',0x28:'Multi-state breakable',0x2b:'Stepwise breakable',0x2c:'Swinging lamp',0x2d:'Multi-state breakable',0x32:'Swinging candelabra',0x33:'Breakable wall / barrel',0x34:'Particle emitter',0x35:'Swinging prop',0x36:'Swinging prop'};
let donorData=null;
async function donorActors(n){
 donorData||=fetch('arcade/kinst2_l14.bin').then(r=>{if(!r.ok)throw Error('KI2 program HTTP '+r.status);return r.arrayBuffer();}).then(b=>KINativeStageActorsKI2.decode(new KINative.Image(2,new Uint8Array(b)))).catch(e=>{donorData=null;throw e;});
 const P=KINativeStageActorsKI2,state=P.create(n,{data:await donorData}),d=KINativeStageCatalog.find(s=>s.game===2&&s.n===n),origin=KINativeCamera.origin(d.camera)/256;
 return state.actors.filter(a=>a.slot<40&&P.read(a,0)).map(a=>({slot:a.slot,type:P.read(a,0),x:(P.read(a,4,4)|0)/256-origin,z:(P.read(a,8,4)|0)/256-0x10C,y:(P.read(a,12,4)|0)/256}));
}
const el=(tag,props={},...children)=>{const e=Object.assign(document.createElement(tag),props);e.append(...children);return e;};
const field=(label,input,hint)=>{const l=el('label',{},label,input);if(hint)l.append(el('small',{textContent:hint}));return l;};
const number=(data,value,min,max,step)=>{const i=el('input',{type:'number',value,min,max,step:step??'any'});i.dataset[data]='';return i;};
const hex=c=>'#'+(c||[1,1,1]).map(v=>Math.round(Math.max(0,Math.min(1,v))*255).toString(16).padStart(2,'0')).join('');
const rgb=h=>[1,3,5].map(i=>+(parseInt(h.slice(i,i+2),16)/255).toFixed(4));
const ext=name=>name.split('.').pop().toLowerCase();

// 2D-canvas stand-in for KIGL, as the stage select preview uses: the 1440x1080 game viewport mapped onto the canvas.
function previewGL(ctx){
 const surface=image=>{if(image instanceof ImageData){const c=document.createElement('canvas');c.width=image.width;c.height=image.height;c.getContext('2d').putImageData(image,0,0);return c;}return image;};
 const box=(x,y,w,h)=>[(x-240)*PREVIEW_SCALE,y*PREVIEW_SCALE,w*PREVIEW_SCALE,h*PREVIEW_SCALE];
 const gl={texture:image=>({image:surface(image)}),updateTexture:(tex,image)=>{tex.image=surface(image);},free:tex=>{if(tex)tex.image=null;},
  draw:(tex,x,y,w,h,o={})=>{const im=tex?.image;if(!im)return;ctx.save();ctx.globalAlpha=o.tint?.[3]??1;ctx.drawImage(im,o.sx||0,o.sy||0,o.sw||im.videoWidth||im.width,o.sh||im.videoHeight||im.height,...box(x,y,w,h));ctx.restore();},
  rect:(x,y,w,h,c)=>{ctx.save();ctx.fillStyle='rgba('+c.slice(0,3).map(v=>Math.round(v*255)).join(',')+','+(c[3]??1)+')';ctx.fillRect(...box(x,y,w,h));ctx.restore();}};
 gl.darkenDraw=(...args)=>{ctx.save();ctx.globalCompositeOperation='multiply';gl.draw(...args);ctx.restore();};
 return gl;
}

class StageEditor{
 constructor(app){
  this.app=app;this.held=KIInput.BTN.B;this.urls=new Map();this.layers=[];this.faces={};app.ui.replaceChildren();app.perf.el.hidden=true;
  const $=this.$=q=>this.root.querySelector(q);
  this.root=el('section',{className:'stage-editor'});this.root.dataset.liveControls='';
  // --- settings column
  const stageSelect=el('select');stageSelect.dataset.stage='';
  const kind=el('select');kind.dataset.kind='';for(const [v,t]of [['video','Background video'],['image','Image layers only'],['cube','3D cube rooftop']])kind.append(new Option(t,v));
  const name=el('input',{maxLength:80});name.dataset.name='';
  const video=el('input',{type:'file',accept:'.mp4,.webm'});video.dataset.video='';
  const layerType=el('select');for(const [v,t]of Object.entries(LAYER_TYPES))layerType.append(new Option(t,v));layerType.dataset.newLayerType='';
  const layerFiles=el('input',{type:'file',accept:'.png,.jpg,.jpeg,.webp',multiple:true});layerFiles.dataset.newLayer='';
  const preset=el('select');preset.dataset.cubePreset='';for(const id of KICustomStages.PRESETS){const d=KINativeStageCatalog.find(s=>s.id===id);preset.append(new Option('KI1 · '+(d?.name||id),id));}
  const sky=el('input',{type:'color',value:'#3a4c70'});sky.dataset.cubeSky='';
  const resolution=el('select');for(const [v,t]of [[240,'240p (arcade)'],[480,'480p'],[720,'720p'],[1080,'1080p']])resolution.append(new Option(t,v));resolution.value=480;resolution.dataset.cubeResolution='';
  const faces=el('div',{className:'se-faces'});
  for(const [key,label]of Object.entries(FACES)){
   const file=el('input',{type:'file',accept:'.png,.jpg,.jpeg,.webp'}),color=el('input',{type:'color',value:'#ffffff'}),ru=number('repeatU',1,.05,64,.05),rv=number('repeatV',1,.05,64,.05),rotate=el('select'),clear=el('button',{type:'button',textContent:'No texture'}),info=el('small');
   for(const r of [0,90,180,270])rotate.append(new Option(r+'°',r));const box=el('fieldset',{className:'se-face'},el('legend',{textContent:label}),field('Texture',file),info,field('Colour',color),field('Repeat across',ru),field('Repeat down',rv),field('Rotate',rotate),clear);box.dataset.face=key;
   file.onchange=()=>{const f=file.files[0];if(f){this.faces[key].newFile=f;this.refreshFaces();this.changed(true);}};clear.onclick=()=>{this.faces[key].file=undefined;this.faces[key].newFile=null;file.value='';this.refreshFaces();this.changed(true);};
   for(const i of [color,ru,rv,rotate])i.oninput=()=>{Object.assign(this.faces[key],{color:rgb(color.value),repeat:[+ru.value||1,+rv.value||1],rotate:+rotate.value});this.changed();};
   faces.append(box);}
  const settings=el('aside',{},
   el('p',{textContent:'Choose your KI Ultimate folder to save playable stages. Existing media is retained unless you select replacements. Audio files must be WAV or OGG; images PNG, JPEG or WebP.'}),
   el('button',{textContent:'Choose KI Ultimate folder',onclick:()=>this.chooseFolder()}),
   field('Stage',stageSelect),field('Stage name / folder',name),field('Stage type',kind,'Video: a looping MP4 / WebM backdrop. Image layers: pictures only. 3D cube: a textured box the fighters stand on, filmed by a KI1 3D stage camera.'),
   el('fieldset',{className:'se-section'},el('legend',{textContent:'Background video'}),field('Video file (MP4 / WebM)',video)),
   el('fieldset',{className:'se-section'},el('legend',{textContent:'3D cube'}),field('Camera (KI1 3D stage rig)',preset,'The camera follows the fighters exactly as on that arcade stage.'),
    field('Width (arena units)',number('cubeWidth',1120,128,4096,1)),field('Depth',number('cubeDepth',480,32,4096,1)),field('Height (drop below the roof)',number('cubeHeight',1400,16,8192,1)),field('Depth offset',number('cubeZ',0,-2048,2048,1),'Moves the box toward (negative) or away from (positive) the camera.'),field('Sky colour',sky,'Shown where no skybox layer covers.'),field('Render resolution',resolution),faces),
   el('fieldset',{className:'se-section se-weather'},el('legend',{textContent:'Weather'}),field('Default weather',el('select')),field('Intensity',el('select')),field('Chance each match (%)',number('weatherChance',100,1,100,1)),field('Wind',el('select')),field('Wind direction',el('select')),el('small',{textContent:'Rolled once per match; players can still change it from the pause menu.'})),
   el('fieldset',{className:'se-section'},el('legend',{textContent:'Destructibles (KI2 objects)'}),el('small',{textContent:"Objects keep their KI2 behaviour: contact, breaking, debris, sounds and shakes. The KI2 stage's camera, wall-opening and weather are not used. An alternative sprite replaces the object while it is intact; the KI2 destruction takes over once it breaks. Play the stage to see the KI2 art; the preview marks each object."}),field('Objects from',el('select')),el('div',{className:'se-objects'})),
   el('fieldset',{className:'se-section'},el('legend',{textContent:'Image layers'}),el('small',{textContent:'Drawn bottom to top in this order within each type: skyboxes, the video or cube, backgrounds and props behind the fighters, then props in front and foregrounds. Click a layer to outline it in the preview.'}),el('div',{className:'se-layers'}),field('New layer type',layerType),field('Add image layers',layerFiles)),
   el('fieldset',{className:'se-section'},el('legend',{textContent:'Music'}),el('div'),
    el('label',{},el('input',{type:'checkbox'}),' Play Main 01 once, then cycle the remaining Main tracks'),field('Variation order',el('select')),el('p',{textContent:'Optional states fall back to the main playlist. Files are copied into Stages / Stage Name; your import files stay in place.'})),
   el('button',{textContent:'Save stage'}));
  {const [type,level,wind,dir]=settings.querySelectorAll('.se-weather select');type.dataset.weather='';level.dataset.weatherLevel='';wind.dataset.weatherWind='';dir.dataset.weatherDir='';type.append(new Option('None (clear)',''),...[['snow','Snow'],['rain','Rain'],['smoke','Smoke & embers'],['heat','Heat wave']].map(([v,t])=>new Option(t,v)));level.append(...['Light','Moderate','Heavy','Severe'].map((t,i)=>new Option(t,i)));wind.append(new Option('Auto','auto'),...['Calm','Light','Moderate','Strong','Gale'].map((t,i)=>new Option(t,i)));dir.append(...[['auto','Auto'],['left','Left'],['right','Right']].map(([v,t])=>new Option(t,v)));}
  const [sVideo,sCube,sDestructibles,sLayers,sMusic]=[...settings.querySelectorAll('.se-section')].filter(f=>!f.classList.contains('se-weather'));sVideo.dataset.section='video';sDestructibles.dataset.section='destructibles';{const donor=sDestructibles.querySelector('select');donor.dataset.donor='';donor.append(new Option('None',''),...DONORS.map(n=>new Option('KI2 · '+(KINativeStageCatalog.find(s=>s.game===2&&s.n===n)?.name||n),n)));donor.onchange=()=>{this.objects=[];this.loadDonor();this.changed();};}sCube.dataset.section='cube';sLayers.dataset.section='layers';
  sMusic.querySelector('div').dataset.audio='';sMusic.querySelector('input[type=checkbox]').dataset.intro='';const cycle=sMusic.querySelector('select');cycle.dataset.cycle='';cycle.append(new Option('In sequence','sequence'),new Option('Random','random'));
  settings.lastChild.dataset.save='';
  settings.append(el('button',{type:'button',textContent:'Export stage ZIP',onclick:()=>this.exportStage()}));
  settings.lastChild.dataset.export='';settings.append(KICommunity.link());settings.querySelector('.se-layers').dataset.layers='';
  // --- preview column
  const canvas=el('canvas',{width:960,height:720});canvas.dataset.layout='';canvas.setAttribute('aria-label','Stage preview with fighter and boundary guides');
  const media=el('video',{controls:true,muted:true,playsInline:true,preload:'auto'});
  const guides=el('div',{className:'se-guides'},
   field('Left boundary',number('left',-208,-576,-32,1)),field('Right boundary',number('right',208,32,576,1)),
   field('Video zoom',number('zoom',1,.25,4,.05)),field('Video parallax',number('vparallax',1,0,3,.05)),
   field('Video vertical offset',number('vy',0,-540,540,1)),field('Fighter zoom',number('fzoom',1,.3,3,.05)),
   field('Prop zoom',number('pzoom',1,.1,6,.05)),field('Fighter ground line',number('floor',915,300,1080,1)),
   field('Preview camera',el('input',{type:'range',min:-80,max:80,value:0})));
  guides.querySelector('input[type=range]').dataset.pan='';
  const play=el('button',{textContent:'Play / pause video',onclick:()=>{const v=this.preview?.video||media;if(v.paused)v.play().catch(e=>this.status(e.message));else v.pause();}});
  const preview=el('main',{},play,canvas,guides,el('small',{textContent:'Guides show P1 / P2 starting positions and standing height, the ground line and the arena boundaries. Each zoom only scales its own layer: video zoom the video, fighter zoom the fighters (and their camera), prop zoom the prop layers. Pan to inspect either edge.'}),el('details',{},el('summary',{textContent:'Source video playback'}),media));
  this.root.append(el('header',{},el('h1',{textContent:'Custom Stage Editor'}),el('button',{textContent:'Back'})),el('div',{className:'se-layout'},settings,preview),el('p',{role:'status'}));
  this.root.querySelector('header button').dataset.back='';this.root.querySelector('[role=status]').dataset.status='';this.root.querySelector('[role=status]').setAttribute('aria-live','polite');
  app.ui.append(this.root);this.ctx=canvas.getContext('2d');this.gl=previewGL(this.ctx);
  $('[data-back]').onclick=()=>this.back();
  $('[data-save]').onclick=()=>this.save();stageSelect.onchange=()=>this.select();kind.onchange=()=>{this.showSections();this.changed(true);};
  video.onchange=()=>{const f=video.files[0];if(f){this.previewMedia(f);this.changed(true);}};
  layerFiles.onchange=()=>{for(const f of layerFiles.files)this.layers.push({type:layerType.value,name:f.name.replace(/\.[^.]+$/,''),newFile:f,zoom:1,parallax:layerType.value==='skybox'?.2:1,x:0,y:0,opacity:1});layerFiles.value='';this.renderLayers();this.changed(true);};
  for(const i of [preset,resolution])i.onchange=()=>this.changed(true);
  for(const i of guides.querySelectorAll('input'))i.addEventListener('input',()=>this.changed());
  for(const i of sCube.querySelectorAll('[data-cube-width],[data-cube-depth],[data-cube-height],[data-cube-z],[data-cube-sky]'))i.addEventListener('input',()=>this.changed());
  for(const [key,label]of Object.entries(groups)){const input=el('input',{type:'file',multiple:true,accept:'.wav,.ogg'});input.dataset.audio=key;const info=el('ol',{className:'se-tracks'});info.dataset.tracks=key;input.onchange=()=>{(this.tracks[key]||=[]).push(...[...input.files].map(file=>({file})));input.value='';this.renderTracks(key);};$('[data-audio]').append(el('label',{},label,el('small',{textContent:'Adds to the end of the list.'}),input,info));}
  this.ready=Promise.resolve(KICustomStages.ready).then(()=>this.populate()).catch(e=>this.status(e.message));
 }
 status(text){this.$('[data-status]').textContent=text;}
 url(file){if(!this.urls.has(file))this.urls.set(file,URL.createObjectURL(file));return this.urls.get(file);}
 stageRoot(s){return KICustomStages.packRoots.get(s.id)||'Stages/'+s.folder+'/';}
 populate(selected=''){const select=this.$('[data-stage]');select.replaceChildren(new Option('New stage',''),...KICustomStages.stages.map(s=>new Option(s.name,s.id)));select.value=selected;this.select();}
 select(){
  const s=KICustomStages.stages.find(s=>s.id===this.$('[data-stage]').value),$=q=>this.$(q),set=(q,v)=>{$(q).value=v;};this.current=s?structuredClone(s):null;
  set('[data-name]',s?.name||'');$('[data-name]').disabled=!!s;$('[data-intro]').checked=!!s?.introOnce;set('[data-cycle]',s?.cycle||'sequence');set('[data-kind]',s?.kind||'video');
  set('[data-left]',s?.bounds?.[0]??-(s?.wall||208));set('[data-right]',s?.bounds?.[1]??s?.wall??208);set('[data-zoom]',s?.zoom??1);set('[data-fzoom]',s?.fighterZoom??s?.zoom??1);set('[data-pzoom]',s?.propZoom??1);set('[data-vparallax]',s?.videoParallax??1);set('[data-vy]',s?.videoY??0);set('[data-floor]',s?.floor??915);set('[data-pan]',0);set('[data-video]','');
  const c=s?.cube;set('[data-cube-preset]',c?.preset||'ki1:6');for(const [k,d]of [['width',1120],['depth',480],['height',1400],['z',0]])set('[data-cube-'+k+']',c?.[k]??d);set('[data-cube-sky]',hex(c?.sky||[.23,.3,.44]));set('[data-cube-resolution]',c?.resolution||480);
  this.faces=Object.fromEntries(Object.keys(FACES).map(k=>[k,{...(c?.faces?.[k]||{}),repeat:[...(c?.faces?.[k]?.repeat||[1,1])]}]));this.refreshFaces();
  this.layers=(s?.layers||[]).map(l=>({...l}));this.selectedLayer=-1;this.renderLayers();
  {const w=s?.weather;set('[data-weather]',w&&w.type!=='clear'?w.type:'');set('[data-weather-level]',w?.level??0);set('[data-weather-chance]',w?.chance??100);set('[data-weather-wind]',w?.wind??'auto');set('[data-weather-dir]',w?.windDir??'auto');}
  $('[data-donor]').value=s?.destructibles?.sourceStage??'';this.objects=(s?.destructibles?.items||[]).map(i=>({...i,sprite:i.sprite?{...i.sprite}:undefined}));this.loadDonor();
  this.tracks={};for(const key of Object.keys(groups)){set('[data-audio="'+key+'"]','');this.tracks[key]=(s?.audio[key]||[]).map(path=>({path}));this.renderTracks(key);}
  this.clearPreview();if(s?.video){const v=$('video');v.src=encodeURI(this.stageRoot(s)+s.video);v.load();}
  this.showSections();this.changed(true);this.status(s?'Editing '+s.name:'Choose a name, stage type, media, and Main, Red and Ending tracks.');
 }
 showSections(){const kind=this.$('[data-kind]').value,model=kind==='image'&&this.current?.model,scene=model&&/\.glb$/i.test(model);this.$('[data-kind]').querySelector('option[value=image]').textContent=model?'Live 3D model':'Image layers only';this.$('[data-section=video]').hidden=kind!=='video';this.$('[data-section=cube]').hidden=kind!=='cube';
  for(const [q,show]of [['[data-zoom]',kind==='video'||!!model],['[data-vparallax]',kind==='video'],['[data-vy]',kind==='video'||!!model],['[data-fzoom]',kind!=='cube'&&!scene],['[data-floor]',kind!=='cube'&&!scene]])this.$(q).closest('label').hidden=!show;}
 refreshFaces(){for(const [key,f]of Object.entries(this.faces)){const box=this.$('[data-face="'+key+'"]');box.querySelector('small').textContent=f.newFile?'New: '+f.newFile.name:f.file||'No texture (colour only)';box.querySelector('input[type=color]').value=hex(f.color);box.querySelector('[data-repeat-u]').value=f.repeat?.[0]??1;box.querySelector('[data-repeat-v]').value=f.repeat?.[1]??1;box.querySelector('select').value=f.rotate||0;if(!f.newFile)box.querySelector('input[type=file]').value='';}}
 renderLayers(){
  const list=this.$('[data-layers]');list.replaceChildren();
  this.layers.forEach((l,i)=>{
   const type=el('select');for(const [v,t]of Object.entries(LAYER_TYPES))type.append(new Option(t.replace(/ \(.*/,''),v));type.value=l.type;
   const name=el('input',{value:l.name||'',placeholder:'Layer name',maxLength:60}),replace=el('input',{type:'file',accept:'.png,.jpg,.jpeg,.webp'}),
    zoom=number('lzoom',l.zoom,.05,8,.01),parallax=number('lparallax',l.parallax,-1,3,.01),x=number('lx',l.x,-8192,8192,1),y=number('ly',l.y,-8192,8192,1),
    opacity=el('input',{type:'range',min:0,max:1,step:.01,value:l.opacity}),tile=el('input',{type:'checkbox',checked:!!l.tile}),front=el('input',{type:'checkbox',checked:!!l.front}),hidden=el('input',{type:'checkbox',checked:!!l.hidden});
   const move=(d,label)=>el('button',{type:'button',textContent:label,disabled:i+d<0||i+d>=this.layers.length,onclick:e=>{e.stopPropagation();[this.layers[i],this.layers[i+d]]=[this.layers[i+d],this.layers[i]];this.selectedLayer=i+d;this.renderLayers();this.changed(true);}});
   const row=el('fieldset',{className:'se-layer'+(i===this.selectedLayer?' on':'')},el('legend',{textContent:(i+1)+'. '+(l.name||'Layer')}),
    el('small',{textContent:l.newFile?'New: '+l.newFile.name:l.file}),field('Name',name),field('Type',type),field('Replace image',replace),
    field('Zoom',zoom),field('Parallax',parallax,l.type==='prop'?'1 = moves with the fighters':'0 = fixed, 1 = moves with the fighters'),field(l.type==='prop'?'World X':'Offset X',x),field(l.type==='prop'?'Height above ground':'Offset Y',y),field('Opacity',opacity),
    el('label',{},tile,' Repeat horizontally'),...(l.type==='prop'?[el('label',{},front,' In front of the fighters')]:[]),el('label',{},hidden,' Hidden'),
    el('div',{className:'se-row'},move(-1,'Move up'),move(1,'Move down'),el('button',{type:'button',textContent:'Remove',onclick:e=>{e.stopPropagation();this.layers.splice(i,1);this.selectedLayer=-1;this.renderLayers();this.changed(true);}})));
   row.dataset.layer=i;row.onclick=()=>{if(this.selectedLayer!==i){this.selectedLayer=i;for(const r of list.children)r.classList.toggle('on',+r.dataset.layer===i);}};
   const live=()=>{Object.assign(l,{name:name.value,zoom:+zoom.value,parallax:+parallax.value,x:+x.value,y:+y.value,opacity:+opacity.value,tile:tile.checked,front:front.checked,hidden:hidden.checked});row.querySelector('legend').textContent=(i+1)+'. '+(l.name||'Layer');this.changed();};
   for(const input of [name,zoom,parallax,x,y,opacity,tile,front,hidden])input.addEventListener('input',live);
   type.onchange=()=>{l.type=type.value;if(l.type!=='prop')delete l.front;this.renderLayers();this.changed();};
   replace.onchange=()=>{const f=replace.files[0];if(f){l.newFile=f;this.renderLayers();this.changed(true);}};
   list.append(row);});
  if(!this.layers.length)list.append(el('small',{textContent:'No image layers.'}));
 }
 async loadDonor(){
  const list=this.$('.se-objects'),n=this.$('[data-donor]').value;list.replaceChildren();this.donor=null;if(n==='')return;const serial=this.donorSerial=(this.donorSerial||0)+1;list.append(el('small',{textContent:'Reading KI2 objects…'}));
  try{const actors=await donorActors(+n);if(serial!==this.donorSerial)return;this.donor=actors;this.renderObjects();}catch(e){if(serial===this.donorSerial)list.replaceChildren(el('small',{textContent:'Could not read the KI2 objects: '+e.message}));}
 }
 renderObjects(){
  const list=this.$('.se-objects');list.replaceChildren();
  for(const a of this.donor||[]){
   const item=this.objects.find(i=>i.slot===a.slot),use=el('input',{type:'checkbox',checked:!!item}),x=number('ox',Math.round(a.x+(item?.x||0)),-4096,4096,1),z=number('oz',item?.z||0,-4096,4096,1),y=number('oy',item?.y||0,-4096,4096,1),sprite=el('input',{type:'file',accept:'.png,.webp'}),scale=number('os',item?.sprite?.scale??1,.05,16,.05),clear=el('button',{type:'button',textContent:'Remove sprite'});
   const row=el('fieldset',{className:'se-object'},el('legend',{textContent:'Slot '+a.slot+' · '+(OBJECT_TYPES[a.type]||'Type '+a.type.toString(16).toUpperCase())}),el('label',{},use,' Use this object'),field('Arena X',x,'KI2 position '+Math.round(a.x)+'; 0 = arena centre'),field('Depth offset',z,'Negative = toward the camera'),field('Height offset',y),field('Alternative sprite',sprite),el('small',{textContent:item?.sprite?.newFile?'New: '+item.sprite.newFile.name:item?.sprite?.file||'Original KI2 art'}),field('Sprite scale',scale),clear);
   row.dataset.slot=a.slot;
   const sync=()=>{let it=this.objects.find(i=>i.slot===a.slot);if(!use.checked){this.objects=this.objects.filter(i=>i!==it);this.changed();return;}if(!it)this.objects.push(it={slot:a.slot});Object.assign(it,{x:+x.value-Math.round(a.x),z:+z.value,y:+y.value});if(it.sprite)it.sprite.scale=+scale.value;this.objects.sort((p,q)=>p.slot-q.slot);this.changed();};
   for(const i of [use,x,z,y,scale])i.addEventListener('input',sync);
   sprite.onchange=()=>{const f=sprite.files[0];if(!f)return;use.checked=true;sync();const it=this.objects.find(i=>i.slot===a.slot);it.sprite={...(it.sprite||{}),newFile:f,scale:+scale.value};delete it.sprite.file;it.preview=null;this.renderObjects();this.changed();};
   clear.onclick=()=>{const it=this.objects.find(i=>i.slot===a.slot);if(it){delete it.sprite;it.preview=null;}this.renderObjects();this.changed();};
   list.append(row);}
 }
 // Each music group: existing files and newly chosen ones, in play order; removing keeps the file on disk.
 renderTracks(key){
  const list=this.$('[data-tracks="'+key+'"]'),tracks=this.tracks[key]||[];list.replaceChildren();
  tracks.forEach((t,i)=>{const move=(d,label)=>el('button',{type:'button',textContent:label,disabled:i+d<0||i+d>=tracks.length,onclick:()=>{[tracks[i],tracks[i+d]]=[tracks[i+d],tracks[i]];this.renderTracks(key);}});
   list.append(el('li',{},el('span',{textContent:t.file?'New: '+t.file.name:t.path.split('/').pop()}),move(-1,'Up'),move(1,'Down'),el('button',{type:'button',textContent:'Remove',onclick:()=>{tracks.splice(i,1);this.renderTracks(key);}})));});
  if(!tracks.length)list.append(el('li',{className:'empty',textContent:'No tracks'}));
 }
 clearPreview(){const video=this.$('video');video.pause();video.removeAttribute('src');video.load();this.previewVideoFile=null;}
 previewMedia(file){this.clearPreview();this.previewVideoFile=file;this.$('video').src=this.url(file);}
 // The manifest the form describes. Media chosen but not saved yet gets a placeholder path; preview maps it to a blob URL.
 manifest(cst=this.current?.cst||999){
  const v=q=>+this.$(q).value,kind=this.$('[data-kind]').value,old=this.current,s=old?structuredClone(old):{version:1,cst,id:'custom:'+cst,name:this.$('[data-name]').value.trim()||'Preview',folder:this.$('[data-name]').value.trim()||'Preview',audio:{}};
  Object.assign(s,{kind,introOnce:this.$('[data-intro]').checked,cycle:this.$('[data-cycle]').value,bounds:[v('[data-left]'),v('[data-right]')],zoom:v('[data-zoom]'),fighterZoom:v('[data-fzoom]'),propZoom:v('[data-pzoom]'),videoParallax:v('[data-vparallax]'),videoY:v('[data-vy]'),floor:v('[data-floor]')});
  s.wall=Math.max(-s.bounds[0],s.bounds[1]);if(kind==='video'&&this.$('[data-video]').files[0])s.video='Background Video/new.'+ext(this.$('[data-video]').files[0].name);if(kind!=='video'&&!old?.video)delete s.video;
  s.layers=this.layers.map((l,i)=>{const o={...l,file:l.newFile?'Layers/new_'+i+'.'+ext(l.newFile.name):l.file};delete o.newFile;if(!o.name)delete o.name;for(const k of ['tile','front','hidden'])if(!o[k])delete o[k];return o;});if(!s.layers.length)delete s.layers;
  {const type=this.$('[data-weather]').value;if(type){const wind=this.$('[data-weather-wind]').value;s.weather={type,level:+this.$('[data-weather-level]').value,chance:+this.$('[data-weather-chance]').value||100,wind:wind==='auto'?'auto':+wind,windDir:this.$('[data-weather-dir]').value};}else delete s.weather;}
  const donor=this.$('[data-donor]').value;if(donor!==''&&this.objects?.length)s.destructibles={sourceStage:+donor,items:this.objects.map((o,i)=>{const it={slot:o.slot,x:o.x||0,y:o.y||0,z:o.z||0};if(o.sprite){it.sprite={file:o.sprite.newFile?'Destructibles/new_'+i+'.'+ext(o.sprite.newFile.name):o.sprite.file};if(o.sprite.scale!==undefined&&o.sprite.scale!==1)it.sprite.scale=o.sprite.scale;}return it;})};else delete s.destructibles;
  if(kind==='cube'){s.cube={preset:this.$('[data-cube-preset]').value,width:v('[data-cube-width]'),depth:v('[data-cube-depth]'),height:v('[data-cube-height]'),z:v('[data-cube-z]'),resolution:v('[data-cube-resolution]'),sky:rgb(this.$('[data-cube-sky]').value),faces:{}};
   for(const [k,f]of Object.entries(this.faces)){const face={repeat:f.repeat||[1,1]};if(f.newFile)face.file='Layers/face_'+k+'.'+ext(f.newFile.name);else if(f.file)face.file=f.file;if(f.color&&f.color.some(c=>c!==1))face.color=f.color;if(f.rotate)face.rotate=f.rotate;s.cube.faces[k]=face;}}
  else delete s.cube;
  if(kind!=='image'){delete s.model;delete s.scene;}
  return s;
 }
 // Preview definition: the runtime definition with blob URLs for unsaved media; missing music is irrelevant here.
 previewDefinition(){
  const s=this.manifest();for(const key of ['main','red','ending'])if(!s.audio[key]?.length)s.audio[key]=['Audio/Main/preview.ogg'];if(s.kind==='video'&&!s.video&&!this.previewVideoFile)return null;if(s.kind==='video'&&!s.video)s.video='Background Video/new.mp4';
  if(s.kind==='image'&&!s.layers?.length)return null;
  const d=KICustomStages.definition(s,this.current?this.stageRoot(this.current):undefined);if(this.previewVideoFile)d.video=this.url(this.previewVideoFile);
  d.layers.forEach((l,i)=>{if(this.layers[i]?.newFile)l.url=this.url(this.layers[i].newFile);});
  if(d.cube)for(const [k,f]of Object.entries(this.faces))if(f.newFile)d.cube.faces[k].url=this.url(f.newFile);
  return d;
 }
 // structural changes rebuild the preview stage; numbers update it in place
 changed(rebuild=false){this.dirtyPreview=true;if(rebuild)this.rebuildAt=performance.now()+150;}
 signature(d){return d?JSON.stringify([d.kind,d.video,d.model,d.layers.map(l=>l.url),d.cube&&[d.cube.preset,d.cube.resolution,Object.values(d.cube.faces).map(f=>f.url)]]):'';}
 updatePreview(){
  if(!this.dirtyPreview&&!(this.rebuildAt&&performance.now()>=this.rebuildAt))return;
  let d;try{d=this.previewDefinition();this.previewError=null;}catch(e){this.previewError=e.message;this.dirtyPreview=false;return;}
  const signature=this.signature(d);
  if(signature!==this.previewSignature){if(this.rebuildAt&&performance.now()<this.rebuildAt)return;this.rebuildAt=0;this.previewSignature=signature;this.preview?.release();this.preview=null;this.dirtyPreview=false;if(!d)return;
   const serial=this.previewSerial=(this.previewSerial||0)+1,stage=d.cube?new KICubeStage(null,d):d.model?new (KIModelStageClass(d.model))(null,d):new KIVideoStage(null,d);this.previewLoading=stage;
   stage.load().then(()=>{if(serial!==this.previewSerial||this.left){stage.release();return;}this.preview=stage;this.previewLoading=null;this.previewFrame=0;stage.reset(this.actors(),0);}).catch(e=>{stage.release();if(serial===this.previewSerial){this.previewLoading=null;this.previewError='Preview: '+e.message;}});return;}
  this.rebuildAt=0;this.dirtyPreview=false;const p=this.preview;if(!p||!d)return;
  // numbers only: copy into the running stage (layer images / face textures stay loaded)
  const layers=p.layers;Object.assign(p.definition,{...d,layers:p.definition.layers,cube:p.definition.cube});p.definition.layers=d.layers;
  if(layers)p.layers=layers.map(l=>{const i=d.layers.findIndex(n=>n.url===l.url);return i<0?l:{...d.layers[i],image:l.image,texture:l.texture};});
  if(d.cube&&p.definition.cube){Object.assign(p.definition.cube,{...d.cube,faces:p.definition.cube.faces});for(const [k,f]of Object.entries(d.cube.faces))p.definition.cube.faces[k]={...f};p.dirty=true;}
  p.definition.camera=d.camera;p.definition.walls=d.walls;
 }
 actors(){const pan=+this.$('[data-pan]').value||0;return [-48,48].map(x=>({read:offset=>offset===4?Math.round((x+pan)*256):offset===0x70?4096:0}));}
 async chooseFolder(){try{if(!window.showDirectoryPicker)throw Error('Saving requires a Chromium browser with folder access.');const dir=await window.showDirectoryPicker({mode:'readwrite'});await dir.getFileHandle('index.html');await dir.getDirectoryHandle('js');this.directory=dir;this.status('Saving to '+dir.name+' / Stages');}catch(e){if(e.name!=='AbortError')this.status(e.message);}}
 async subdir(root,path){let dir=root;for(const part of path.split('/'))dir=await dir.getDirectoryHandle(part,{create:true});return dir;}
 async write(dir,path,data){const parts=path.split('/'),file=parts.pop(),parent=parts.length?await this.subdir(dir,parts.join('/')):dir;const handle=await parent.getFileHandle(file,{create:true}),stream=await handle.createWritable();try{await stream.write(data);await stream.close();}catch(e){await stream.abort().catch(()=>{});throw e;}}
 stageFiles(cst,stageName){
   const old=this.current;
   const s=this.manifest(cst);if(!old){s.name=s.folder=stageName;s.id='custom:'+cst;}
   const writes=[],stamp=Date.now().toString(36),video=this.$('[data-video]').files[0];
   if(s.kind==='video'){if(video){if(!/\.(mp4|webm)$/i.test(video.name))throw Error('Background must be MP4 or WebM');s.video='Background Video/CST'+cst+'_Background_'+stamp+'.'+ext(video.name);writes.push([s.video,video]);}else if(!s.video)throw Error('Choose a background video, or pick the image or cube stage type.');}
   const image=f=>{if(!/\.(png|jpe?g|webp)$/i.test(f.name))throw Error('Images must be PNG, JPEG or WebP: '+f.name);};
   (s.layers||[]).forEach((l,i)=>{const f=this.layers[i].newFile;if(f){image(f);l.file='Layers/CST'+cst+'_Layer_'+stamp+'_'+String(i+1).padStart(2,'0')+'.'+ext(f.name);writes.push([l.file,f]);}});
   (s.destructibles?.items||[]).forEach((it,i)=>{const f=this.objects[i].sprite?.newFile;if(f){if(!/\.(png|webp)$/i.test(f.name))throw Error('Object sprites must be PNG or WebP: '+f.name);it.sprite.file='Destructibles/CST'+cst+'_Object_'+String(it.slot).padStart(2,'0')+'_'+stamp+'.'+ext(f.name);writes.push([it.sprite.file,f]);}});
   if(s.cube)for(const [k,f]of Object.entries(this.faces))if(f.newFile){image(f.newFile);s.cube.faces[k].file='Layers/CST'+cst+'_Face_'+k[0].toUpperCase()+k.slice(1)+'_'+stamp+'.'+ext(f.newFile.name);writes.push([s.cube.faces[k].file,f.newFile]);}
   const counters={};for(const [key,paths]of Object.entries(s.audio)){const group=KICustomStages.GROUPS[key];for(const path of paths){const n=Number(path.match(/_(\d+)\.(ogg|wav)$/i)?.[1]||0);counters[group]=Math.max(counters[group]||0,n);}}
   for(const key of Object.keys(groups)){const tracks=[...(this.tracks?.[key]||[]),...[...this.$('[data-audio="'+key+'"]').files].map(file=>({file}))];if(!tracks.length){delete s.audio[key];continue;}const group=KICustomStages.GROUPS[key],base=group.split('/').at(-1);s.audio[key]=tracks.map(({file,path:kept})=>{if(kept)return kept;if(!/\.(ogg|wav)$/i.test(file.name))throw Error('Audio must be WAV or OGG: '+file.name);const n=counters[group]=(counters[group]||0)+1,path='Audio/'+group+'/CST'+cst+'_'+base+'_'+String(n).padStart(2,'0')+'.'+ext(file.name);writes.push([path,file]);return path;});}
   KICustomStages.validate(s);
   return {s,writes};
 }
 async exportStage(){
  if(this.saving||this.exporting)return;
  const button=this.$('[data-export]');this.exporting=true;button.disabled=true;
  try{
   const old=this.current,stageName=KICustomStages.name(this.$('[data-name]').value);
   const cst=old?.cst||Math.max(0,...KICustomStages.stages.map(stage=>stage.cst))+1;
   const {s,writes}=this.stageFiles(cst,stageName);
   if(/[#%]/.test(s.folder))throw Error('A custom pack name cannot contain # or %.');
   const root=old&&(KICustomStages.packRoots.get(old.id)||'Stages/'+old.folder+'/');
   const files=new Map(writes);
   const assets=[s.video,s.model,s.thumb,...Object.values(s.audio).flat(),
    ...(s.layers||[]).map(layer=>layer.file),
    ...Object.values(s.cube?.faces||{}).map(face=>face.file),
    ...(s.destructibles?.items||[]).map(item=>item.sprite?.file),
    s.music?.intro,...Object.values(s.music?.states||{}).flatMap(state=>state.segments),
    ...(s.music?.transitions||[]).map(transition=>transition.via)];
   this.status('Packing '+s.name+'…');
   for(const asset of new Set(assets.filter(Boolean))){
    const path=KICustomStages.relative(asset);
    if(files.has(path))continue;
    if(!root)throw Error('Missing stage asset: '+path);
    const response=await fetch((root+path).split('/').map(encodeURIComponent).join('/'),{cache:'no-store'});
    if(!response.ok||response.headers.get('content-type')?.includes('text/html'))throw Error('Could not read '+path);
    files.set(path,await response.blob());
   }
   files.set('stage.json',new Blob([JSON.stringify(s,null,2)+'\n']));
   files.set('pack.json',new Blob([JSON.stringify({version:1,stage:'stage.json'},null,2)+'\n']));
   const pack=new Map([...files].map(([path,blob])=>[s.folder+'/'+path,blob]));
   const zip=await KICommunity.zip(pack);
   if(this.root.isConnected){KICommunity.download(s.folder+'.zip',zip);this.status('Stage exported. Share the ZIP on KIUltimate.com.');}
  }catch(e){this.status('Export failed: '+e.message);}
  finally{this.exporting=false;button.disabled=false;}
 }
 async save(){if(this.saving||this.exporting)return;this.saving=true;this.$('[data-save]').disabled=true;try{
   if(!this.directory)throw Error('Choose the KI Ultimate folder first.');const stages=await this.subdir(this.directory,'Stages');let index={version:1,stages:[]};try{index=JSON.parse(await(await(await stages.getFileHandle('index.json')).getFile()).text());}catch(e){if(e.name!=='NotFoundError')throw e;}if(index.version!==1||!Array.isArray(index.stages))throw Error('Invalid stage index on disk');index.stages=index.stages.map(KICustomStages.validate);
   const old=this.current,stageName=KICustomStages.name(this.$('[data-name]').value),cst=old?.cst||Math.max(0,...index.stages.concat(KICustomStages.stages).map(s=>s.cst))+1;
   if(!old&&index.stages.concat(KICustomStages.stages).some(s=>s.folder.toLowerCase()===stageName.toLowerCase()))throw Error('This stage folder already exists; select the existing stage.');
   const {s,writes}=this.stageFiles(cst,stageName);
   const packRoot=old?KICustomStages.packRoots.get(s.id):'Custom Characters and Stages/'+s.folder+'/';
   if(!old){
    if (/[#%]/.test(s.folder)) throw Error('A custom pack name cannot contain # or %.');
    try{
     const parent=await this.directory.getDirectoryHandle('Custom Characters and Stages');
     await parent.getDirectoryHandle(s.folder);
     throw Error('A custom pack folder already uses this name.');
    }catch(error){if(error.name!=='NotFoundError')throw error;}
   }
   const dir=packRoot?await this.subdir(this.directory,packRoot.slice(0,-1)):await this.subdir(stages,s.folder);for(const folder of ['Background Video','Layers','Destructibles',...new Set(Object.values(KICustomStages.GROUPS).map(v=>'Audio/'+v))])await this.subdir(dir,folder);
   this.status('Copying '+writes.length+' files…');for(const [path,file]of writes)await this.write(dir,path,file);await this.write(dir,'stage.json',JSON.stringify(s,null,2)+'\n');
   if(packRoot){
    if(!old)await this.write(dir,'pack.json',JSON.stringify({version:1,stage:'stage.json'},null,2)+'\n');
    KICustomStages.packRoots.set(s.id,packRoot);
   }else{
    const next={version:1,stages:index.stages.filter(x=>x.id!==s.id).concat(s)};
    await this.write(stages,'index.json',JSON.stringify(next,null,2)+'\n');
   }
   KICustomStages.stages=KICustomStages.stages.filter(stage=>stage.id!==s.id).concat(s);
   KICustomStages.register(s,packRoot);this.populate(s.id);this.status('Saved '+s.name+'. Available in Ultimate stage select.');
  }catch(e){this.status('Save failed: '+e.message);}finally{this.saving=false;this.$('[data-save]').disabled=false;}}
 back(){if(this.saving){this.status('Wait for the stage save to finish.');return;}this.app.toMainMenu({preserveMusic:true});this.app.screen.lab(1);}
 step(pads){
  const input=pads[0]|pads[1],pressed=input&~this.held;this.held=input;
  if(pressed&KIInput.BTN.B)this.back();
 }
 draw(){
  const $=q=>this.$(q),left=+$('[data-left]').value,right=+$('[data-right]').value,kind=$('[data-kind]').value,fzoom=+$('[data-fzoom]').value||1,edge=Math.min(128,(right-left)/2,720/(4.7*fzoom));$('[data-pan]').min=left+edge;$('[data-pan]').max=right-edge;
  this.updatePreview();const x=this.ctx;x.fillStyle='#080e18';x.fillRect(0,0,960,720);
  const p=this.preview,actors=this.actors();let view=null;
  if(p){try{view=p.advance(actors,++this.previewFrame);p.draw(this.gl,actors,this.previewFrame);p.drawFront?.(this.gl);}catch(e){this.previewError='Preview: '+e.message;}}
  else if(kind==='video'&&$('video').readyState>=2){const v=$('video'),crop=KIVideoStage.crop(v,+$('[data-pan]').value||0,{zoom:+$('[data-zoom]').value||1,videoParallax:+$('[data-vparallax]').value,videoY:+$('[data-vy]').value});x.drawImage(v,crop.sx,crop.sy,crop.sw,crop.sh,0,0,960,720);}
  // guides, in 1440x1080 viewport coordinates
  x.save();x.scale(PREVIEW_SCALE,PREVIEW_SCALE);x.translate(-240,0);x.lineWidth=3;x.font='22px system-ui';
  const S=4.7*fzoom,center=view?.center??(+$('[data-pan]').value||0),floor=view?.floor??(+$('[data-floor]').value||915);
  const at=(wx,i)=>{if(view?.point){const q=view.point(Math.round(wx*256),0,0);return {x:q.x,y:q.y,scale:q.scale};}return {x:960+(wx-center)*S,y:floor,scale:S};};
  for(const [n,label]of [[left,'LEFT'],[right,'RIGHT']]){const q=at(n);x.strokeStyle=x.fillStyle='#ffbe55';x.beginPath();x.moveTo(q.x,0);x.lineTo(q.x,1080);x.stroke();x.fillText(label+' '+n,Math.max(248,Math.min(1540,q.x+8)),60);}
  [-48,48].forEach((n,i)=>{const pr=view?.project?.(i),q=pr?{x:pr.x,y:pr.floor??pr.y,scale:pr.scale}:at(n+(+$('[data-pan]').value||0)),h=100*q.scale,w=32*q.scale,color=i?'#66bcff':'#ff8a55';x.strokeStyle=x.fillStyle=color;x.globalAlpha=.25;x.fillRect(q.x-w/2,q.y-h,w,h);x.globalAlpha=1;x.strokeRect(q.x-w/2,q.y-h,w,h);x.fillText(i?'P2':'P1',q.x-18,q.y-h-12);});
  if(kind!=='cube'){x.strokeStyle=x.fillStyle='#8cf7c6';x.beginPath();x.moveTo(240,floor);x.lineTo(1680,floor);x.stroke();x.fillText('Fighter ground line',258,floor-10);}
  for(const o of this.objects||[]){const a=this.donor?.find(d=>d.slot===o.slot);if(!a)continue;const wx=a.x+(o.x||0),wy=a.y+(o.y||0),q=view?.point?view.point(Math.round(wx*256),Math.round(wy*256),Math.round(((a.z||0)+(o.z||0))*256)):{x:960+(wx-center)*S,y:floor-wy*S,scale:S},k=q.scale*(+$('[data-pzoom]').value||1);
   const file=o.sprite?.newFile;if(file&&!o.preview){o.preview=new Image();o.preview.src=this.url(file);}else if(o.sprite?.file&&!o.preview&&this.current){o.preview=new Image();o.preview.src=encodeURI(this.stageRoot(this.current)+o.sprite.file);}
   if(o.sprite&&o.preview?.complete&&o.preview.naturalWidth){const w=o.preview.naturalWidth*k*(o.sprite.scale??1),h=o.preview.naturalHeight*k*(o.sprite.scale??1);x.drawImage(o.preview,q.x-w/2,q.y-h,w,h);}
   x.strokeStyle=x.fillStyle='#ffd23f';x.beginPath();x.moveTo(q.x-14,q.y);x.lineTo(q.x+14,q.y);x.moveTo(q.x,q.y);x.lineTo(q.x,q.y-40);x.stroke();x.fillText('#'+o.slot+' '+(OBJECT_TYPES[a.type]||''),q.x+6,q.y-44);}
  const l=p?.layers?.[this.selectedLayer];if(l?.image){const b=KIVideoStage.layerBox(l,l.image.width,l.image.height,p.center,p.definition);x.strokeStyle='#f0f';x.setLineDash([12,8]);x.strokeRect(b.x,b.y,b.w,b.h);x.setLineDash([]);x.fillStyle='#f0f';x.fillText(l.name||'Layer',Math.max(248,b.x+6),Math.max(28,b.y+26));}
  x.restore();
  if(this.previewError||this.previewLoading){x.fillStyle='#000a';x.fillRect(0,690,960,30);x.fillStyle=this.previewError?'#ff9a8a':'#cde';x.font='18px system-ui';x.fillText(this.previewError||'Loading preview…',10,711);}
 }
 leave(){this.left=true;this.clearPreview();this.preview?.release();this.previewLoading?.release();for(const u of this.urls.values())URL.revokeObjectURL(u);this.urls.clear();this.root.remove();}
}
globalThis.KIStageEditor=StageEditor;
})();
