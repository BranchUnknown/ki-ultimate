// Ultratech Labs › Character Customization › Palette Studio: a KI1 / KI2 fighter's colour slots for the select
// screen's colour banks (js/data/customization.js):
//  Custom 1–30: pick a base colour from Default Colors (Color 1-6 or the alternate outfit), then recolour it with up
//   to eight swaps. A colour swap moves a hue band to a new hue (saturation and brightness scaled); a grey swap takes
//   the greys, blacks or whites in a brightness range and tints them. Empty slots don't show on the select screen.
//  Shadow, Silver, and Gold palettes can be copied to custom slots.
// The preview is drawn by the game's own sprite renderer (gl.js: finishes, Shadow effects and swaps exactly as in a
// fight) in the transparent box behind the DOM. The dropper samples the large sprite: hovering reads out the colour,
// clicking sets the selected swap to it (a grey pixel makes it a grey swap). Flash shows what the selected swap takes.
(function(){
 'use strict';
 const C=()=>KICustomization;
 const fighters=()=>KIRoster.cast.filter(ch=>(ch.game===1||ch.game===2)&&!ch.ultimateOnly&&!ch.model&&ch.dir&&KIRoster.colorCount(ch)>=8);
 const hueCss=h=>'hsl('+Math.round(h)+',90%,50%)';
 const EFFECT={purple:'Purple/Black Overlay',inverted:'Invert Overlay',base:'Base (no overlay)'};
 class Editor{
  constructor(app,back){
   this.app=app;this.back=back;this.images=new Map();this.t=0;
   const root=this.root=document.createElement('section');root.className='cosmetic-editor palette-studio';root.dataset.liveControls='';
   root.innerHTML=`<header><h1>Palette Studio</h1><button data-back>Back</button></header>
    <div class="cosmetic-editor-grid"><div><div class="ps-view" data-view><span class="ps-tag ps-l" data-ltag>Base colour</span><span class="ps-tag ps-r">Result</span></div>
      <p class="ps-note" data-note></p></div>
    <div class="cosmetic-editor-controls">
     <label>Fighter<select data-fighter></select></label>
     <label>Slot<select data-slot></select></label>
     <label>Name<input data-name maxlength="24"></label>
     <label>Base colour<select data-color></select></label>
     <label data-effect-row>Shadow effect<select data-effect>${Object.entries(EFFECT).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label>
     <label>Animation<select data-animation></select></label>
     <div class="ps-tools"><button data-pause aria-pressed="false">Pause Animation</button><button data-prev-frame disabled>Previous Frame</button><button data-next-frame disabled>Next Frame</button><span class="ps-frame" data-frame></span></div>
     <div class="ps-tools"><button data-dropper aria-pressed="false">Dropper</button><span class="ps-probe" data-probe><i data-probe-swatch></i><span data-probe-text>Turn on the dropper, then point at the fighter.</span></span></div>
     <label class="ps-check"><input type="checkbox" data-flash> Flash the pixels the selected swap changes</label>
     <div data-rules class="ps-rules"></div>
     <div><button data-add>Add swap</button> <button data-clear>Clear swaps</button> <span class="ps-count" data-count></span></div>
     <div><button data-save>Save</button> <button data-revert>Revert</button> <button data-delete></button> <button data-copy hidden>Copy to Custom</button> <button data-export>Export all</button> <button data-export-fighter>Export this fighter</button> <span data-community></span></div>
     <output data-status aria-live="polite"></output>
    </div></div>`;
   root.querySelector('[data-community]').replaceWith(KICommunity.link());
   app.ui.replaceChildren(root);this.style();
   this.field('fighter').replaceChildren(...fighters().map(ch=>new Option((ch.game===1?'KI1 ':'KI2 ')+ch.name,ch.id)));
   this.field('fighter').onchange=()=>this.loadFighter();
   this.field('slot').onchange=()=>{if(!this.confirmDiscard()){this.field('slot').value=this.slotKey;return;}this.loadSlot();};
   this.field('name').oninput=()=>{this.slot.name=this.field('name').value;this.dirty(true);};
   this.field('color').onchange=()=>{this.slot.color=+this.field('color').value;this.dirty(true);};
   this.field('effect').onchange=()=>{this.slot.skin=this.field('effect').value;this.dirty(true);};
   this.field('animation').onchange=()=>{this.frameAt=0;this.frameShow();};
   // Pause holds the preview on one frame (easier to aim the dropper); Previous / Next Frame step through it
   this.field('pause').onclick=()=>this.setPaused(!this.paused);
   this.field('prev-frame').onclick=()=>this.stepFrame(-1);this.field('next-frame').onclick=()=>this.stepFrame(1);
   for(const [name,fn] of Object.entries({back:()=>this.leave(),add:()=>this.addRule(),clear:()=>{this.slot.rules=[];this.rules();this.dirty(true);},
    save:()=>this.save(),export:()=>this.exportAll(),'export-fighter':()=>this.exportAll(this.ch?.id),revert:()=>this.loadSlot(),delete:()=>this.remove(),copy:()=>this.copyToCustom()}))this.field(name).onclick=fn;
   this.field('view').onclick=e=>this.click(e);
   this.field('view').onmousemove=e=>this.probe(e);this.field('view').onmouseleave=()=>this.probe(null);
   this.field('dropper').onclick=()=>this.setDropper(!this.dropper);
   this.selected=0;this.loadFighter();
  }
  style(){if(document.getElementById('palette-studio-style'))return;const s=document.createElement('style');s.id='palette-studio-style';s.textContent=`
   .palette-studio{background:transparent}
   .palette-studio .ps-view{position:relative;height:600px;border:1px solid #3a4250}
   .palette-studio .ps-view.dropper{cursor:crosshair}
   .ps-tools{display:flex;align-items:center;gap:.5rem}
   .ps-tools [data-dropper][aria-pressed=true],.ps-tools [data-pause][aria-pressed=true]{background:#1f6f8b;border-color:#68e8ff;color:#fff}
   .ps-frame{font-size:17px;color:#cfe8f2}
   .ps-wheels{display:flex;gap:1.2rem;flex-wrap:wrap;margin:.3rem 0}
   .ps-wheel{display:flex;flex-direction:column;align-items:center;gap:.2rem;font-size:16px;color:#cfe8f2}
   .ps-wheel canvas{width:110px;height:110px;cursor:crosshair;touch-action:none}
   .ps-probe{display:flex;align-items:center;gap:.4rem;font-size:17px;color:#cfe8f2}
   .ps-probe i{display:inline-block;width:30px;height:22px;border-radius:4px;border:1px solid #000;background:transparent;flex:none}
   .ps-check{font-size:18px}.ps-count{font-size:17px;color:#a8dcef}
   .palette-studio .ps-tag{position:absolute;top:6px;font:18px system-ui;color:#a8dcef;pointer-events:none}
   .palette-studio .ps-l{left:12px}.palette-studio .ps-r{left:calc(50% + 12px)}
   .palette-studio .ps-note{font-size:18px;color:#a8dcef;margin:.3rem 0}
   .palette-studio .cosmetic-editor-controls input:not([type]),.palette-studio [data-name]{font:20px system-ui;width:60%;color:#f2f4fa;background:#273144;border:1px solid #667794;border-radius:4px;padding:4px 8px}
   .ps-rules{display:grid;gap:.35rem;max-height:380px;overflow:auto}
   .ps-rule{border:1px solid #2a4a5a;border-radius:6px;padding:.3rem .45rem;display:grid;gap:.15rem;cursor:pointer}
   .ps-rule.on{border-color:#68e8ff;background:#0d2230}
   .ps-rule header{display:flex;align-items:center;gap:.4rem;font-weight:bold}
   .ps-rule header i{display:inline-block;width:26px;height:16px;border-radius:3px;border:1px solid #000}
   .ps-rule label{font-size:18px}
   .palette-studio button:disabled{opacity:.4}`;document.head.appendChild(s);}
  field(name){return this.root.querySelector('[data-'+name+']');}
  // Export all: download this browser's Palette Studio work (all fighters) as ki-palettes.json
  exportAll(fighterId){
   let filename='ki-palettes.json', content=C().exportText();
   if(fighterId){
    const palettes=JSON.parse(content).palettes;
    if(!palettes[fighterId]){this.status('Save a palette or Shadow Skin for this fighter before exporting.');return;}
    filename=fighterId+'-palettes.json';
    content=JSON.stringify({palettes:{[fighterId]:palettes[fighterId]}},null,2);
   }
   KICommunity.download(filename,new Blob([content],{type:'application/json'}));
   this.status(this.changed?'Exported saved palettes. Save your current edits to include them.':'Exported '+filename+'.');
  }
  status(m){this.field('status').textContent=m;}
  get ch(){return KIRoster.cast.find(ch=>ch.id===this.field('fighter').value);}
  get kind(){return this.slotKey?.split(':')[0]||'custom';}
  get readOnly(){return this.kind!=='custom';}
  get index(){return +this.slotKey.split(':')[1];}
  dirty(on){this.changed=on;this.field('save').disabled=this.readOnly||!on;this.field('revert').disabled=!on;if(on)this.status('Not saved yet.');}
  confirmDiscard(){return !this.changed||confirm('Discard the changes to this slot?');}
  // the fighter's art (1x metas and PNGs) and its slot list
  async loadFighter(){
   if(this.ch!==this.loadedCh&&this.changed&&!confirm('Discard the changes to this slot?')){this.field('fighter').value=this.loadedCh.id;return;}
   const ch=this.loadedCh=this.ch,serial=this.serial=(this.serial||0)+1;this.animations=null;
   this.field('color').replaceChildren(...Array.from({length:KIRoster.colorCount(ch)},(_,c)=>{const option=new Option(KIRoster.colorName(ch,c),c);option.disabled=(c===6||c===7)&&!this.app.metaProfile.has(c===6?'silver':'gold');return option;}));
   this.slots(this.slotKey||'custom:0');this.loadSlot();
   try{const r=await fetch('arcade/'+ch.dir.replace('_4x','')+'/meta.json');if(!r.ok)throw Error('Could not load '+ch.name+'’s art.');
    const meta=await r.json();if(serial!==this.serial||this.closed)return;
    this.animations=Array.from(KINativeFrames.map(meta,ch.game,ch.type),([id,frames])=>({id,frames})).filter(a=>a.frames?.some(f=>f?.file&&f.w));
    this.field('animation').replaceChildren(...this.animations.map((a,i)=>new Option('Animation '+a.id,i)));this.frameAt=0;
   }catch(e){if(serial===this.serial&&!this.closed)this.status(e.message);}
  }
  // Slot list: saved Custom colors, available empty slots, and protected palettes
  slots(keep){const ch=this.ch,custom=C().customSlots(ch.id),shadow=C().shadowSlots(ch),sel=this.field('slot');
   const g1=document.createElement('optgroup');g1.label='Custom Colors';
   const visible=Math.max(6,custom.findLastIndex(Boolean)+2,keep?.startsWith('custom:')?Number(keep.split(':')[1])+1:0);
   custom.slice(0,visible).forEach((v,i)=>g1.append(new Option('Custom '+(i+1)+(v?(v.name?' · '+v.name:''):' · Empty'),'custom:'+i)));
   const g2=document.createElement('optgroup');g2.label='Silver · Gold · Shadow';
   for(const i of [6,7])g2.append(new Option(KIRoster.colorName(ch,i),'finish:'+i));
   shadow.forEach((v,i)=>g2.append(new Option('Shadow Skin '+(i+1)+(v.name?' · '+v.name:''),'shadow:'+i)));
   sel.replaceChildren(g1,g2);sel.value=keep||'custom:0';}
  loadSlot(){
   const ch=this.ch;this.slotKey=this.field('slot').value;const shadow=this.kind==='shadow',i=this.index;
   const saved=shadow?C().shadowSlots(ch)[i]:this.kind==='finish'?{name:'',color:i,rules:[]}:C().customSlots(ch.id)[i];
   this.exists=!!saved;
   this.slot=saved?{name:saved.name||'',color:saved.color,skin:saved.skin||null,rules:saved.rules||[]}:{name:'',color:ch.defaultColor===8?8:ch.defaultColor||0,skin:null,rules:[]};
   this.field('name').value=this.slot.name;this.field('name').placeholder=(shadow?'Shadow Skin ':'Custom ')+(i+1);
   this.field('color').value=this.slot.color;this.field('effect').value=this.slot.skin||'base';this.field('effect-row').hidden=!shadow&&!this.slot.skin;
   this.field('ltag').textContent=shadow?'Pick a base colour and effect':'Base colour';
   this.field('delete').textContent='Delete';this.field('delete').disabled=this.readOnly||!this.exists;
   this.field('copy').hidden=!this.readOnly;
   this.field('copy').disabled=!C().customSlots(ch.id).includes(null)||(this.kind==='finish'&&!this.app.metaProfile.has(i===6?'silver':'gold'));
   for(const id of ['name','color','effect','dropper','flash'])this.field(id).disabled=this.readOnly;
   this.field('rules').inert=this.readOnly;
   if(this.readOnly)this.setDropper(false);
   const unlocked=this.app.metaProfile.shadowFor(ch);
   this.field('note').textContent=shadow?('Shadow Skins sit in the select screen’s second colour bank, after Silver and Gold.'+(unlocked?'':' '+ch.name+'’s Shadow skin is still locked, so they show greyed out there until it is unlocked.')):this.readOnly?'Read-only palette.':
    'Custom colours sit in the select screen’s third colour bank (press left / right on the colour list). '+(this.exists?'':'This slot is empty: save it to add it.');
   this.selected=0;this.rules();this.dirty(false);
   if(this.readOnly)this.status('Read-only palette.');
   else if(!this.exists)this.status('Pick a base colour, add swaps, then Save.');else this.status('');
  }
  copyToCustom(){
   if(!this.readOnly||this.field('copy').disabled)return;
   const index=C().customSlots(this.ch.id).indexOf(null);
   if(index<0)return;
   const copy=structuredClone(this.slot);copy.name='';
   this.slots('custom:'+index);this.loadSlot();this.slot=copy;
   this.field('color').value=copy.color;this.field('effect').value=copy.skin||'base';this.field('effect-row').hidden=!copy.skin;
   this.rules();this.dirty(true);
  }
  addRule(sample){if(this.slot.rules.length>=C().MAX_RULES){this.status('That’s the most swaps a slot can hold ('+C().MAX_RULES+').');return null;}
   const r=C().rule({from:0,width:40,minSat:.15,to:210,sat:1,light:1});this.slot.rules.push(r);this.selected=this.slot.rules.length-1;
   if(sample)this.fromSample(r,sample);this.rules();this.dirty(true);
   if(!sample){this.setDropper(true);this.status('Dropper on: click the colour on the fighter that this swap should change.');}return r;}
  // one swap card; only the selected one shows its sliders
  rules(){
   const box=this.field('rules'),list=this.slot.rules,max=C().MAX_RULES;box.replaceChildren();
   this.field('add').disabled=this.readOnly||list.length>=max;this.field('clear').disabled=this.readOnly||!list.length;this.field('count').textContent=list.length+' / '+max+' swaps';
   if(!list.length){const p=document.createElement('p');p.className='ps-note';p.textContent=this.readOnly?'No swaps.':'No swaps yet. Turn on the dropper and click the colour on the fighter you want to change.';box.append(p);return;}
   list.forEach((r,i)=>{
    const on=i===this.selected,grey=r.mode==='grey',el=document.createElement('div');el.className='ps-rule'+(on?' on':'');
    el.innerHTML=`<header><span>Swap ${i+1} · ${grey?'Grey':'Colour'}</span><i data-a></i>→<i data-b></i><button data-del style="margin-left:auto">Remove</button></header>`;
    const sw=()=>{const g=Math.round((r.lo+r.hi)/2*100);el.querySelector('[data-a]').style.background=grey?'hsl(0,0%,'+g+'%)':hueCss(r.from);
     el.querySelector('[data-b]').style.background=grey?'hsl('+Math.round(r.to)+','+Math.round(r.sat*100)+'%,'+Math.min(95,Math.round(g*r.light))+'%)':hueCss(r.to);};
    if(on){
     const type=document.createElement('label');type.textContent='Changes';const sel=document.createElement('select');
     sel.append(new Option('A colour (hue range)','hue'),new Option('Greys, black or white','grey'));sel.value=grey?'grey':'hue';
     sel.onchange=()=>{const v=sel.value==='grey'?{mode:'grey',lo:.25,hi:.75,maxSat:.15,to:r.to,sat:.7,light:r.light}:{mode:'hue',from:0,width:40,minSat:.15,to:r.to,sat:1,light:r.light};
      for(const k of Object.keys(r))delete r[k];Object.assign(r,C().rule(v));this.rules();this.dirty(true);};type.append(sel);el.append(type);
     const sliders=grey?[['lo','Darkest grey taken',0,1,.01],['hi','Lightest grey taken',0,1,.01],['maxSat','Counts as grey below saturation',0,.6,.01],['to','Tint hue',0,360,1],['sat','Tint strength (0 = stays grey)',0,1,.01],['light','Brightness',0,2,.01]]:
      [['from','From hue',0,360,1],['width','Hue range',4,180,1],['minSat','Ignore greys below',0,1,.01],['to','To hue',0,360,1],['sat','Saturation',0,2,.01],['light','Brightness',0,2,.01]];
     // hue wheels beside the sliders: click or drag a wheel to set that hue (the slider follows, and the other way round)
     const wheels=document.createElement('div');wheels.className='ps-wheels';el.append(wheels);const inputs={},redraw=[];
     for(const [key,label,min,max,step]of sliders){
      const l=document.createElement('label');l.textContent=label;const input=document.createElement('input');Object.assign(input,{type:'range',min,max,step,value:r[key]});inputs[key]=input;
      input.oninput=()=>{r[key]=+input.value;sw();this.dirty(true);redraw.forEach(f=>f());};l.append(input);el.append(l);
      if(max===360)redraw.push(this.hueWheel(wheels,label,r,key,()=>{input.value=r[key];sw();this.dirty(true);redraw.forEach(f=>f());}));}}
    el.querySelector('[data-del]').onclick=e=>{e.stopPropagation();list.splice(i,1);this.selected=Math.max(0,Math.min(this.selected,list.length-1));this.rules();this.dirty(true);};
    el.onclick=e=>{if(this.selected!==i&&!e.target.closest('input,select')){this.selected=i;this.rules();}};sw();box.append(el);});
  }
  // a hue wheel for r[key] (0-360, red at the top, clockwise); the From wheel also marks the hue range the swap takes
  hueWheel(host,label,r,key,changed){
   const box=document.createElement('div');box.className='ps-wheel';const cv=document.createElement('canvas'),S=cv.width=cv.height=220,mid=S/2,R=S/2-4,IN=R-34;
   const cap=document.createElement('span');cap.textContent=label;box.append(cv,cap);host.append(box);const g=cv.getContext('2d');
   const draw=()=>{g.clearRect(0,0,S,S);
    for(let a=0;a<360;a++){g.beginPath();g.moveTo(mid,mid);g.arc(mid,mid,R,(a-90.6)*Math.PI/180,(a-89)*Math.PI/180);g.closePath();g.fillStyle='hsl('+a+',90%,50%)';g.fill();}
    g.globalCompositeOperation='destination-out';g.beginPath();g.arc(mid,mid,IN,0,7);g.fill();g.globalCompositeOperation='source-over';
    if(key==='from'&&r.width){g.lineWidth=8;g.strokeStyle='#fff';g.beginPath();g.arc(mid,mid,IN-8,(r.from-r.width/2-90)*Math.PI/180,(r.from+r.width/2-90)*Math.PI/180);g.stroke();}
    g.fillStyle=hueCss(r[key]);g.beginPath();g.arc(mid,mid,IN-20,0,7);g.fill();
    const a=(r[key]-90)*Math.PI/180,x=mid+Math.cos(a)*(R+IN)/2,y=mid+Math.sin(a)*(R+IN)/2;
    g.lineWidth=6;g.strokeStyle='#000';g.beginPath();g.arc(x,y,13,0,7);g.stroke();g.lineWidth=3;g.strokeStyle='#fff';g.beginPath();g.arc(x,y,13,0,7);g.stroke();};
   const pick=e=>{const b=cv.getBoundingClientRect(),dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2;
    r[key]=Math.round((Math.atan2(dx,-dy)*180/Math.PI+360)%360);changed();};
   cv.addEventListener('pointerdown',e=>{e.stopPropagation();cv.setPointerCapture(e.pointerId);pick(e);});
   cv.addEventListener('pointermove',e=>{if(cv.hasPointerCapture(e.pointerId))pick(e);});
   cv.addEventListener('click',e=>e.stopPropagation());
   draw();return draw;}
  setPaused(on){this.paused=on;this.field('pause').setAttribute('aria-pressed',on);this.field('pause').textContent=on?'Play Animation':'Pause Animation';
   this.field('prev-frame').disabled=this.field('next-frame').disabled=!on;this.frameShow();}
  stepFrame(d){const a=this.animations?.[+this.field('animation').value||0];if(!a)return;const n=a.frames.length;this.frameAt=(((this.frameAt||0)+d)%n+n)%n;this.frameShow();}
  frameShow(){const a=this.animations?.[+this.field('animation').value||0],el=this.field('frame');if(!el)return;
   el.textContent=this.paused&&a?'Frame '+((this.frameAt||0)%a.frames.length+1)+' / '+a.frames.length:'';}
  // a dropper sample sets what a swap takes (keeping where it goes): a grey pixel makes it a grey swap around that brightness
  fromSample(r,s){const to=r.to,light=r.light,next=s.grey?{mode:'grey',lo:Math.max(0,s.v-.1),hi:Math.min(1,s.v+.1),maxSat:Math.min(.4,Math.max(.12,s.s+.06)),to,sat:r.mode==='grey'?r.sat:.7,light}:
    {mode:'hue',from:Math.round(s.h),width:r.mode==='hue'?r.width:40,minSat:Math.min(.15,Math.max(.04,s.s-.06)),to,sat:r.mode==='hue'?r.sat:1,light};
   for(const k of Object.keys(r))delete r[k];Object.assign(r,C().rule(next));}
  setDropper(on){this.dropper=on;this.field('dropper').setAttribute('aria-pressed',on);this.field('view').classList.toggle('dropper',on);
   if(!on){this.sample=null;this.probeShow();}}
  probe(e){this.hover=e&&this.dropper?{x:e.clientX,y:e.clientY}:null;if(!this.hover){this.sample=null;this.probeShow();}}
  probeShow(){const s=this.sample,sw=this.field('probe-swatch'),tx=this.field('probe-text');const key=s?s.css:'';if(key===this.probeKey)return;this.probeKey=key;
   sw.style.background=s?s.css:'transparent';
   tx.textContent=!s?(this.dropper?'Point at the fighter.':'Turn on the dropper, then point at the fighter.'):s.grey?'Grey · brightness '+Math.round(s.v*100)+'%':'Colour · hue '+Math.round(s.h)+'° · saturation '+Math.round(s.s*100)+'% · brightness '+Math.round(s.v*100)+'%';}
  save(){if(this.readOnly)return;const ch=this.ch,key=this.slotKey;
   const ok=C().setSlot(ch.id,this.kind,this.index,{...this.slot,name:this.field('name').value});
   this.changed=false;this.slots(key);this.loadSlot();
   this.status(ok?'Saved. '+'Custom '+(this.index+1)+' is on '+ch.name+'’s select screen colour list.':'Save failed: the browser refused to store it.');}
  remove(){if(this.readOnly)return;if(!confirm('Delete this custom colour?'))return;
   C().setSlot(this.ch.id,this.kind,this.index,null);this.changed=false;this.slots(this.slotKey);this.loadSlot();this.status('Deleted.');}
  leave(){if(this.changed&&!confirm('Leave without saving?'))return;this.back();}
  // ---- preview (gl.js) ----
  // the box's place in the 1920x1080 UI space the renderer draws in
  box(){const ui=this.app.ui.getBoundingClientRect(),k=ui.width/1920,r=this.field('view').getBoundingClientRect();
   return {x:(r.left-ui.left)/k,y:(r.top-ui.top)/k,w:r.width/k,h:r.height/k,k,ui};}
  frameArt(){const a=this.animations?.[+this.field('animation').value||0];if(!a)return null;const n=a.frames.length;
   for(let k=0;k<n;k++){const art=KINativeFrames.select(a.frames,((this.frameAt+k)%n)+1);if(art?.file&&art.w)return art;}return null;}
  texFor(art,color){const ch=this.ch,base='arcade/'+ch.dir.replace('_4x','')+'/',c=KIRoster.colorBase(ch,color);
   const url=(art.blend==='add'||!c?base:'arcade/'+ch.costumeDir(c).replace('_4x','')+'/')+art.file;
   let tex=this.app.tex.get(url);if(tex===false&&c){tex=this.app.tex.get(base+art.file);return tex?{tex,url:base+art.file}:null;}return tex?{tex,url}:null;}
  look(color,skin,rules){return KICosmetics.appearance({char:this.ch,finish:KIRoster.colorFinish(this.ch,color),skin:skin||null,recolor:rules?.length?rules:null,rival:!!skin},this.app.metaProfile);}
  sprite(art,color,skin,rules,fx,fy,scale,haze){const t=this.texFor(art,color);if(!t)return null;const gl=this.app.gl,{tex}=t;
   const w=tex.w*scale,h=tex.h*scale,left=fx-art.x*scale,top=fy-(tex.h-art.y)*scale,look=this.look(color,skin,rules);
   if(haze&&look.skin)KICosmetics.haze(gl,(this.aura||=KICosmetics.auraTexture(gl)),left,top,w,h,this.t,this.app.reduceFlashing);
   gl.draw(tex,left,top,w,h,{add:art.blend==='add',filter:true,...look});gl.mode(false);
   if(haze&&look.skin)KICosmetics.haze(gl,this.aura,left,top,w,h,this.t,this.app.reduceFlashing,true);
   return {left,top,scale,w:tex.w,h:tex.h,url:t.url,args:[art,color,skin,fx,fy,scale]};}
  bases(){return [...this.field('color').options].map(o=>+o.value);}
  // the swaps to draw: with Flash on, the selected swap blinks magenta so it shows exactly which pixels it changes
  shownRules(){const list=this.slot.rules,r=list[this.selected];if(!r||!this.field('flash').checked||(this.t>>3&1))return list;
   return list.map(x=>x===r?(r.mode==='grey'?{...r,to:300,sat:1,light:1.3}:{...r,to:300,sat:2,light:1.3}):x);}
  // Dropper: the colour the swaps see at the pointer, read back from the renderer (finish / alternate outfit / Shadow
  // effect applied, no swaps). The sprite is drawn bare under the panel, one pixel read, then the panel covers it.
  readSample(){
   this.sample=null;const h=this.hover,b=this.box();if(!h)return;
   const ux=(h.x-b.ui.left)/b.k,uy=(h.y-b.ui.top)/b.k,L=ux>=b.x+b.w/2?this.layout:this.kind==='shadow'?null:this.leftLayout;if(!L)return;
   const px=Math.floor((ux-L.left)/L.scale),py=Math.floor((uy-L.top)/L.scale);if(px<0||py<0||px>=L.w||py>=L.h)return;
   const img=this.image(L.url);if(!img)return;const t=this.alphaCanvas||=Object.assign(document.createElement('canvas'),{width:1,height:1});
   const x=t.getContext('2d',{willReadFrequently:true});x.clearRect(0,0,1,1);x.drawImage(img,px,py,1,1,0,0,1,1);if(x.getImageData(0,0,1,1).data[3]<200)return;   // see-through
   const [art,color,skin,fx,fy,scale]=L.args,G=this.app.gl;this.sprite(art,color,skin,null,fx,fy,scale,false);G.flush();
   const gl=G.gl,cv=gl.canvas,cr=cv.getBoundingClientRect(),cx=Math.floor((h.x-cr.left)*cv.width/cr.width),cy=cv.height-1-Math.floor((h.y-cr.top)*cv.height/cr.height);
   const out=new Uint8Array(4);gl.readPixels(cx,cy,1,1,gl.RGBA,gl.UNSIGNED_BYTE,out);
   const c=[out[0]/255,out[1]/255,out[2]/255],mx=Math.max(...c),mn=Math.min(...c),d=mx-mn,s=mx>0?d/mx:0;
   let hue=0;if(d>1e-6)hue=(mx===c[0]?((c[1]-c[2])/d+6)%6:mx===c[1]?(c[2]-c[0])/d+2:(c[0]-c[1])/d+4)*60;
   this.sample={h:hue,s,v:mx,grey:s<.15||mx<.08,css:'rgb('+out[0]+','+out[1]+','+out[2]+')'};}
  draw(){
   const gl=this.app.gl;gl.begin([1920,1080]);
   const ui=this.app.ui.getBoundingClientRect(),k=ui.width/1920,rr=this.root.getBoundingClientRect();
   gl.rect((rr.left-ui.left)/k,(rr.top-ui.top)/k,rr.width/k,rr.height/k,[.09,.1,.133,1]);
   const b=this.box(),art=this.frameArt();
   if(this.dropper&&this.slot)this.readSample();
   this.layout=null;this.leftLayout=null;this.cells=null;
   gl.rect(b.x,b.y,b.w,b.h,[.16,.176,.212,1]);gl.rect(b.x+b.w/2-1,b.y+30,2,b.h-40,[.23,.26,.31,1]);
   if(art&&this.slot){
    const s=this.slot,shadow=this.kind==='shadow',big=Math.min(3,(b.h-80)/150);
    if(shadow){   // gallery: a row per effect (Invert / Purple-Black / Base), a column per base colour
     const bases=this.bases(),cw=(b.w/2-20)/bases.length,rh=(b.h-60)/C().EFFECTS.length,sc=Math.min(cw/70,rh/150);this.cells=[];
     C().EFFECTS.forEach((skin,row)=>bases.forEach((color,col)=>{const x=b.x+10+col*cw,y=b.y+40+row*rh;
      if(color===s.color&&skin===s.skin)gl.rect(x,y,cw-4,rh-6,[.1,.35,.45,1]);
      this.sprite(art,color,skin,null,x+cw/2,y+rh-10,sc,false);this.cells.push({x,y,w:cw,h:rh,color,skin});}));
    }else this.leftLayout=this.sprite(art,s.color,null,null,b.x+b.w/4,b.y+b.h-30,big,false);
    this.layout=this.sprite(art,s.color,s.skin,this.shownRules(),b.x+b.w*3/4,b.y+b.h-30,big,true);
   }
   gl.end();this.probeShow();
  }
  // click: a gallery cell picks base colour + effect; with the dropper on, the large sprites set the selected swap
  // (or a new one when there is none) to the colour under the pointer
  click(e){
   if(this.readOnly)return;
   if(!this.dropper){this.status('Turn on the dropper to pick a colour from the fighter.');return;}
   const s=this.sample;if(!s){this.status('Point at a solid part of the fighter, then click.');return;}
   const r=this.slot.rules[this.selected];if(r){this.fromSample(r,s);this.rules();this.dirty(true);}else this.addRule(s);
   this.status('Swap '+(this.selected+1)+' now takes '+(s.grey?'greys around '+Math.round(s.v*100)+'% brightness':'hue '+Math.round(s.h)+'°')+'. Set where it goes with the sliders, or turn on Flash to check what it covers.');}
  image(url){if(!this.images.has(url)){const img=new Image();img.src=url;this.images.set(url,img);}const img=this.images.get(url);return img.naturalWidth?img:null;}
  step(pads){
   const input=pads[0]|pads[1],pressed=input&~(this.held||0);this.held=input;
   if(++this.t%5===0&&!this.paused)this.frameAt=(this.frameAt||0)+1;
   if(this.layout)this.image(this.layout.url);if(this.leftLayout)this.image(this.leftLayout.url);
   if(document.activeElement?.matches('input,select'))return;
   if(pressed&KIInput.BTN.B)this.leave();
  }
  releaseTextures(){this.closed=true;this.root.remove();}
 }
 globalThis.KIPaletteStudio=Editor;
})();
