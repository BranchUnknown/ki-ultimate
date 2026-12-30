(function(){'use strict';
class Editor{
 constructor(app){
  this.app=app;this.held=KIInput.BTN.B;this.drafts=new Map();this.elapsed=0;this.playing=false;this.frame=1;this.token=0;app.ui.replaceChildren();app.perf.el.hidden=true;
  this.root=document.createElement('section');this.root.className='humiliation-editor';this.root.dataset.liveControls='';
  this.root.innerHTML=`<header><div><small>ULTIMATE / ANIMATION TOOLS</small><h1>Move / Animation Editor</h1></div><div><button data-action="reactions">Finisher reactions</button> <button data-action="back">Back</button></div></header>
   <div class="he-layout"><aside><label>Fighter<select data-field="fighter"></select></label><label>Move<select data-field="move"></select></label><label>Animation<select data-field="animation"></select></label><p data-info></p>
   <datalist id="move-command-names"></datalist><label>Animation name<input data-field="name" list="move-command-names" maxlength="80" placeholder="Optional name"></label><label>Startup start <input data-field="startupStart" type="number" min="1" step="1"></label><label>Startup end <input data-field="startupEnd" type="number" min="0" step="1"></label><small>Startup plays once before the loop. End 0 means no startup.</small><label>Loop start <input data-field="start" type="number" min="1" step="1"></label><button data-action="start">Set current frame as start</button>
   <label>Loop end <input data-field="end" type="number" min="1" step="1"></label><button data-action="end">Set current frame as end</button>
   <label>Ticks per frame <input data-field="ticks" type="number" min="1" max="30" step="1"></label><small>60 game ticks per second. Default: 2 (30 fps).</small>
   <label class="he-check"><input data-field="intro" type="checkbox"> Play startup once</label>
   <p>Start and end are inclusive. Saved loops change the selected move's artwork timing in Ultimate. Source hitboxes and scripts keep their timing.</p>
   <div class="he-actions"><button data-action="save">Save loop</button><button data-action="reset">Default loop</button></div>
   <div class="he-actions"><button data-action="export">Export saved loops</button> <span data-community></span><button data-action="import">Import loops</button><input data-field="file" type="file" accept="application/json,.json" hidden></div>
   <p role="status" aria-live="polite" data-status>Loading…</p></aside>
   <main><canvas class="he-preview" width="840" height="480" aria-label="Humiliation animation preview"></canvas>
   <div class="he-transport"><button data-action="restart">Restart</button><button data-action="skip">Skip current frame</button><button data-action="prev" aria-label="Previous frame">◀</button><button data-action="play">Play</button><button data-action="next" aria-label="Next frame">▶</button><label class="he-check"><input data-field="flip" type="checkbox"> Face left</label><label class="he-check"><input data-field="onion" type="checkbox"> Previous frame</label></div>
   <label class="he-scrub">Current frame <input data-field="scrub" type="range" min="1" max="1" value="1"><output data-current>1</output></label>
   <p class="he-hint">Click a thumbnail to inspect a frame. Purple frames are inside the loop; S / E mark its boundaries.</p>
   <div class="he-film" aria-label="Animation frames"></div></main></div>`;
   this.root.querySelector('[data-community]').replaceWith(KICommunity.link());
  app.ui.appendChild(this.root);this.$=q=>this.root.querySelector(q);this.controls=Object.fromEntries([...this.root.querySelectorAll('[data-field]')].map(e=>[e.dataset.field,e]));
  this.cast=KIRoster.cast.slice().sort((a,b)=>a.game-b.game||a.type-b.type);
  this.controls.fighter.replaceChildren(...this.cast.map(c=>{const o=document.createElement('option');o.value=c.game+':'+c.type;o.textContent='KI'+c.game+' '+c.name;return o;}));
  this.controls.fighter.onchange=()=>{this.ready=this.load(this.controls.fighter.value);};
  this.controls.move.onchange=()=>{this.ready=this.selectMove();};this.controls.animation.onchange=()=>{this.ready=this.showFrames(this.catalog.entries.get(this.controls.animation.value));};
  for(const name of ['name','start','end','ticks','intro','startupStart','startupEnd'])this.controls[name].onchange=()=>this.edit();
  this.controls.scrub.oninput=()=>this.seek(+this.controls.scrub.value);
  this.controls.flip.onchange=this.controls.onion.onchange=()=>this.paint();
  this.root.onclick=e=>{const action=e.target.closest('[data-action]')?.dataset.action;if(action)this.action(action);};
  this.controls.file.onchange=async()=>{const file=this.controls.file.files[0];if(!file)return;try{KIAnimationEdits.import(await file.text());this.drafts.clear();await this.load(this.controls.fighter.value);this.message('Imported and saved animation edits.');}catch(e){this.message(e.message,true);}this.controls.file.value='';};
  this.ready=this.load('2:1');
 }
 message(text,error=false){this.$('[data-status]').textContent=text;this.$('[data-status]').classList.toggle('he-error',error);}
 async load(id){
  if(typeof id==='number')id='2:'+id;const token=++this.token;this.playing=false;this.busy=true;this.frames=[];this.paint();this.message('Loading move and animation catalog...');
  try{this.ch=this.cast.find(c=>c.game+':'+c.type===id);this.type=this.ch.type;this.controls.fighter.value=id;const catalog=await KIAnimationCatalog.load(this.ch);if(this.disposed||token!==this.token)return;this.catalog=catalog;
   this.$('#move-command-names').replaceChildren(...KIAnimationCatalog.commandNames(this.ch).map(m=>{const o=new Option(m.input,m.name);return o;}));const options=[];if(catalog.dance)options.push(['dance','Humiliation victim dance']);for(let n=0;n<catalog.definition.moveCount;n++){const m=catalog.definition.move(n);options.push([String(n),(KIAnimationEdits.get('loops',this.ch.game+':'+this.type+':'+n)?.name||'Move '+n)+' / '+KIAnimationCatalog.inputLabel(catalog.definition,n)+' / animation '+m.animation]);}
   this.controls.move.replaceChildren(...options.map(([id,label])=>new Option(label,id)));this.controls.animation.replaceChildren(...[...catalog.entries.values()].filter(e=>e.section===0).map(e=>new Option(e.label,e.key)));await this.selectMove();
  }catch(e){this.busy=false;this.message(e.message,true);}
 }
 selectionKey(){return this.ch.game+':'+this.type+':'+this.controls.move.value;}
 async selectMove(){
  const move=this.controls.move.value,saved=KIAnimationEdits.get('loops',this.selectionKey());let entry=this.catalog.entries.get(saved?.entry);
  if(!entry)entry=move==='dance'?this.catalog.dance:[...this.catalog.entries.values()].find(e=>e.id===this.catalog.definition.move(+move).animation&&e.section===0);
  if(!entry){this.frames=[];this.paint();this.message('This move has no standalone main animation. Select a streamed animation to inspect it.',true);return;}
  await this.showFrames(entry);
 }
 async showFrames(entry){
  if(!entry)return;const token=++this.token;this.entry=entry;this.controls.animation.value=entry.key;this.playing=false;this.busy=true;this.lease?.release();this.lease=null;this.frames=[];this.timeline?.dispose();this.timeline=null;this.paint();this.$('.he-film').replaceChildren();
  try{const active=entry.frames,urls=active.map(f=>f?.asset||null),lease=await this.app.tex.preload(urls.filter(Boolean));if(this.disposed||token!==this.token){lease.release();return;}
   this.lease=lease;this.frames=active;this.urls=urls;const draftKey=this.selectionKey()+'|'+entry.key,saved=KIAnimationEdits.get('loops',this.selectionKey()),legacy=this.ch.game===2&&this.controls.move.value==='dance'?KIHumiliationLoops.get(this.type,active.length):null;
   this.settings={...(this.drafts.get(draftKey)||(saved?.entry===entry.key?saved:legacy)||{start:1,end:active.length,ticks:2,intro:true})};this.settings.end=Math.min(this.settings.order?.length||active.length,this.settings.end);this.settings.start=Math.min(this.settings.end,this.settings.start);this.elapsed=0;this.frame=1;
   this.$('[data-info]').textContent=this.ch.name+' / '+entry.label;
   this.timeline=new KIFrameOrder(this.$('.he-film'),{frames:active,bitmap:n=>this.app.tex.map.get(urls[n-1])?.bitmap,settings:()=>this.settings,change:(order,map,selected)=>this.changeOrder(order,map,selected),seek:n=>this.seek(n),skip:n=>this.toggleSkip(n)});
   this.busy=false;this.sync();const missing=active.filter(f=>!f).length;this.message(missing?missing+' missing frame slots. Inspect their frame numbers.':'Loaded actual artwork. Save to apply the selected move and animation.',!!missing);
  }catch(e){if(token===this.token){this.busy=false;this.message(e.message,true);}}
 }
 sync(){this.controls.name.value=this.settings.name||'';this.controls.startupStart.value=this.settings.startupStart??1;this.controls.startupEnd.value=this.settings.startupEnd??Math.max(0,this.settings.start-1);for(const k of ['start','end','ticks'])this.controls[k].value=this.settings[k];this.controls.intro.checked=this.settings.intro;for(const k of ['start','end','scrub','startupStart','startupEnd'])this.controls[k].max=this.settings.order?.length||this.frames.length;this.paint();}
 edit(markDirty=true){
  if(!this.frames.length)return false;const p={name:this.controls.name.value,start:+this.controls.start.value,end:+this.controls.end.value,ticks:+this.controls.ticks.value,intro:this.controls.intro.checked,startupStart:+this.controls.startupStart.value,startupEnd:+this.controls.startupEnd.value,skips:this.settings.skips||[],...(this.settings.order?{order:this.settings.order}:{} )};
  try{KIAnimationEdits.spec({...p,entry:this.entry.key,frames:this.frames.length});KIHumiliationLoops.extras(p,this.frames.length);if(p.end>(p.order?.length||this.frames.length))throw Error('Loop end must be within the animation.');this.settings=p;if(markDirty){this.drafts.set(this.selectionKey()+'|'+this.entry.key,{...p});this.message('Unsaved changes. Save loop to use them in Ultimate.');this.elapsed=0;}this.paint();return true;}catch(e){this.playing=false;this.paint();this.message(e.message,true);return false;}
 }
 changeOrder(order,map,selected){const previous=this.settings,next=KIFrameOrder.remap(previous,order,map,previous.order?.length||this.frames.length);try{KIAnimationEdits.spec({...next,entry:this.entry.key,frames:this.frames.length});this.settings=next;this.playing=false;this.elapsed=0;this.frame=selected;this.drafts.set(this.selectionKey()+'|'+this.entry.key,{...next});this.sync();this.message('Unsaved timeline edit. Copies reference original artwork; review startup / loop slots, then Save loop.');return true;}catch(e){this.message(e.message,true);return false;}}
 toggleSkip(frame){if(!this.frames.length)return;const previous=this.settings.skips||[],skips=previous.includes(frame)?previous.filter(n=>n!==frame):[...previous,frame].sort((a,b)=>a-b),next={...this.settings,skips};try{KIHumiliationLoops.extras(next,this.frames.length);this.settings=next;this.drafts.set(this.selectionKey()+'|'+this.entry.key,{...next});this.playing=false;this.elapsed=0;this.paint();this.message('Unsaved frame skips. Stream data is unchanged. Save loop to apply.');}catch(e){this.message(e.message,true);}}
 seek(frame){if(!this.frames.length)return;this.playing=false;this.frame=Math.max(1,Math.min(this.settings.order?.length||this.frames.length,frame));this.paint();}
 action(action){
  if(action==='reactions'){this.releaseTextures();this.app.screen=new KIFinisherReactionEditor(this.app);return;}
  if(action==='back'){this.releaseTextures();this.app.screen=new KIMainMenu(this.app,{preserveMusic:true});this.app.screen.labCharacter(0);return;}
  if(action==='import'){this.controls.file.click();return;}
  if(action==='export'){const url=URL.createObjectURL(new Blob([KIAnimationEdits.export()],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='ultimate-animation-edits.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
  if(!this.frames.length)return;
  if(action==='skip')this.toggleSkip(this.frame);
  if(action==='prev')this.seek(this.frame-1);if(action==='next')this.seek(this.frame+1);
  if(action==='start'||action==='end'){this.controls[action].value=this.frame;this.edit();}
  if(action==='restart'){this.elapsed=0;this.frame=KIHumiliationLoops.position(this.settings,0);this.paint();}
  if(action==='play'){if(this.playing){this.playing=false;}else if(this.edit(false)){const p=this.settings;const seq=KIHumiliationLoops.sequence(p),startup=seq.startupPositions.indexOf(this.frame),loop=seq.loopPositions.indexOf(this.frame);this.elapsed=(startup>=0?startup:seq.startupPositions.length+Math.max(0,loop))*p.ticks;this.playing=true;}this.paint();}
  if(action==='save'&&this.edit(false))try{const spec={...this.settings,entry:this.entry.key,frames:this.frames.length};KIAnimationEdits.set('loops',this.selectionKey(),spec);if(this.ch.game===2&&this.controls.move.value==='dance')KIHumiliationLoops.set(this.type,this.settings);this.drafts.delete(this.selectionKey()+'|'+this.entry.key);this.message('Saved for '+this.ch.name+' / '+this.controls.move.selectedOptions[0].textContent+'.');}catch(e){this.message('Could not save: '+e.message,true);}
  if(action==='reset'){const preset=KIAnimationEdits.bundled('loops',this.selectionKey());this.settings=preset?.entry===this.entry.key?{...preset}:{start:1,end:this.frames.length,ticks:2,intro:true,startupStart:1,startupEnd:0,skips:[]};this.drafts.set(this.selectionKey()+'|'+this.entry.key,{...this.settings});this.elapsed=0;this.frame=1;this.sync();this.timeline?.render();this.message('Default loop restored in preview. Save loop to apply it.');}
 }
 paint(){
  this.$('[data-action="play"]').textContent=this.playing?'Pause':'Play';this.$('[data-action="skip"]').textContent=this.settings?.skips?.includes(this.frame)?'Restore frame':'Skip frame';if(this.timeline)this.timeline.selected=this.frame;this.controls.scrub.value=this.frame;this.$('[data-current]').textContent=this.frame+' / '+(this.settings?.order?.length||this.frames.length||0)+' / source '+(this.settings?.order?.[this.frame-1]??this.frame);
  for(const b of this.root.querySelectorAll('[data-frame]')){const n=+b.dataset.frame,p=this.settings;const skipped=p?.skips?.includes(n);b.classList.toggle('skipped',!!skipped);b.classList.toggle('in-startup',!!p?.intro&&n>=(p.startupStart||1)&&n<=(p.startupEnd??0));const skip=this.root.querySelector('[data-skip="'+n+'"]');if(skip){skip.textContent=skipped?'+':'x';skip.setAttribute('aria-pressed',String(!!skipped));}b.classList.toggle('selected',n===this.frame);b.classList.toggle('in-loop',!!p&&n>=p.start&&n<=p.end);b.querySelector('span').textContent=n+' / src '+(p?.order?.[n-1]??n)+(p&&n===p.start?' · S':'')+(p&&n===p.end?' · E':'');b.setAttribute('aria-pressed',String(n===this.frame));}
  const canvas=this.$('.he-preview'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.strokeStyle='#67717a';ctx.beginPath();ctx.moveTo(0,415);ctx.lineTo(840,415);ctx.stroke();if(!this.frames.length)return;
  const draw=(n,alpha)=>{const source=this.settings.order?.[n-1]??n,f=this.frames[source-1],bitmap=this.app.tex.map.get(this.urls[source-1])?.bitmap;if(!f||!bitmap){ctx.fillStyle='#ff8888';ctx.font='24px sans-serif';ctx.fillText('Missing frame '+n,280,230);return;}const scale=2.8;ctx.save();ctx.translate(420,415);if(this.controls.flip.checked)ctx.scale(-1,1);ctx.globalAlpha=alpha;ctx.drawImage(bitmap,-f.x*scale,-(bitmap.height-f.y)*scale,bitmap.width*scale,bitmap.height*scale);ctx.restore();};
  if(this.controls.onion.checked&&this.frame>1)draw(this.frame-1,.25);draw(this.frame,1);
 }
 step(pads){
  const input=pads[0]|pads[1],pressed=input&~this.held;this.held=input;
  if(pressed&KIInput.BTN.B){this.action('back');return;}
  if(this.playing&&!this.busy){this.frame=KIHumiliationLoops.position(this.settings,this.elapsed++);this.paint();}}
 draw(){const gl=this.app.gl;gl.begin([1920,1080]);gl.rect(240,0,1440,1080,[.025,.035,.055,1]);gl.end();}
 releaseTextures(){if(this.disposed)return;this.disposed=true;this.token++;this.playing=false;this.lease?.release();this.lease=null;this.timeline?.dispose();this.root.remove();}
}
globalThis.KIHumiliationEditor=Editor;
})();
