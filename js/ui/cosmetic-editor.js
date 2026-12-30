(function () {
  'use strict';
  const T = KICosmeticTracking;
  const fighters = {
    ki1_jago:['KI1 Jago','kinst','01_jago','1'],
    ki1_orchid:['KI1 Orchid','kinst','09_orchid','9'],
    ki1_cinder:['KI1 Cinder','kinst','07_cinder','7'],
    ki2_jago:['KI2 Jago','kinst2','01_jago'],
    ki2_maya:['KI2 Maya','kinst2','10_maya']
  };
  class Editor {
    constructor(app, back) {
      this.app=app;
      this.back=back;
      this.root=document.createElement('section');
      this.root.className='cosmetic-editor';
      this.root.dataset.liveControls='';
      this.root.innerHTML=`<header><h1>Cosmetic Tracking Editor</h1><button data-back>Back</button></header>
        <div class="cosmetic-editor-grid"><canvas width="640" height="480" aria-label="Sprite preview"></canvas>
        <div class="cosmetic-editor-controls">
          <label>Fighter<select data-fighter></select></label>
          <label>Cosmetic<select data-prop></select></label>
          <label>Animation<select data-animation></select></label>
          <label>Fighter frame<input data-frame type="range" min="1" value="1"><output data-count></output></label>
          <div><button data-prev>Previous</button> <button data-next>Next</button></div>
          <label data-hand-row>Hand<select data-hand><option value="0">Rear</option><option value="1">Front</option></select></label>
          <label>Prop frame<select data-cell></select></label><div class="cosmetic-prop-frames" data-tiles></div>
          <label>X<input data-x type="number" step="0.5"></label><label>Y<input data-y type="number" step="0.5"></label>
          <label>Angle<input data-angle type="number" step="1"></label><label>Size<input data-size type="number" min="1" max="200" step="0.5"></label>
          <label><input data-visible type="checkbox"> Visible</label>
          <label><input data-flip type="checkbox"> Mirror preview</label>
          <div><button data-save>Save frame</button> <button data-reset>Reset frame</button></div>
          <div><button data-copy>Copy pose</button> <button data-paste>Paste pose</button></div>
          <button data-equip>Equip selected cosmetic</button>
          <div><button data-export>Export tracking</button> <span data-community></span> <button data-import>Import tracking</button><input data-file type="file" accept=".json" hidden></div>
          <output data-status aria-live="polite"></output>
        </div></div>`;
   this.root.querySelector('[data-community]').replaceWith(KICommunity.link());
      app.ui.replaceChildren(this.root);
      this.images=new Map();
      this.field('fighter').replaceChildren(...Object.entries(fighters).map(([id,[name]])=>new Option(name,id)));
      for(const field of ['prop','animation','frame','hand'])this.field(field).onchange=()=>this.change(field);
      this.field('frame').oninput=()=>this.sync();
      for(const field of ['x','y','angle','size','cell','visible','flip'])this.field(field).oninput=()=>this.paint();
      this.field('fighter').onchange=()=>this.load();
      for(const [name,fn] of Object.entries({
        back:()=>this.back(), prev:()=>this.move(-1), next:()=>this.move(1),
        save:()=>this.save(false), reset:()=>this.save(true),
        copy:()=>{this.clipboard=this.values();this.status('Pose copied.');},
        paste:()=>{if(this.clipboard){this.fill(this.clipboard);this.status('Pose pasted. Save frame to keep it.');}},
        export:()=>this.exportTracking(), import:()=>this.field('file').click(),
        equip:()=>{const data=T.read();(data[this.char]??={}).equipped=this.prop;this.persist(data,'Cosmetic equipped.');}
      })) this.field(name).onclick=fn;
      this.field('file').onchange=e=>this.importTracking(e.target.files[0]);
      this.canvas=this.root.querySelector('canvas');
      this.canvas.onpointerdown=e=>{if(!this.frame)return;this.canvas.setPointerCapture(e.pointerId);this.drag(e);};
      this.canvas.onpointermove=e=>{if(this.canvas.hasPointerCapture(e.pointerId))this.drag(e);};
      this.load();
    }
    field(name){return this.root.querySelector('[data-'+name+']');}
    status(message){this.field('status').textContent=message;}
    get char(){return this.field('fighter').value;}
    get prop(){return this.field('prop').value;}
    get slot(){return this.prop==='turkey'?Number(this.field('hand').value):0;}
    get frame(){return this.animations?.[Number(this.field('animation').value)]?.frames[Number(this.field('frame').value)-1];}
    get track(){return this.animations?.[Number(this.field('animation').value)]?.key+'/'+this.field('frame').value;}
    async load(){
      const serial=this.serial=(this.serial||0)+1;
      const [name,game,folder,stream]=fighters[this.char];
      this.animations=null;
      this.status('Loading '+name+'…');
      this.field('prop').replaceChildren(...Object.entries(T.props).filter(([id])=>this.char==='ki2_maya'?id==='turkey':id!=='turkey').map(([id,p])=>new Option(p.label,id)));
      this.field('prop').value=T.selection(this.char);
      try{
        const get=async url=>{const response=await fetch(url);if(!response.ok)throw Error('Could not load '+url);return response.json();};
        const base='arcade/art/'+game+'/fighters/'+folder+'/';
        const main=await get(base+'meta.json');
        const animations=Array.from(KINativeFrames.map(main,game==='kinst'?1:2,this.char==='ki2_maya'?10:1),([id,frames])=>({key:String(id),label:'Animation '+id,frames,base}));
        if(stream){
          const url='arcade/art/'+game+'/finishers/'+stream+'/';
          const meta=await get(url+'meta.json');
          for(const a of meta.costumes['0'])if(!a.sectionIndex)animations.push({key:a.effect+':'+a.id,label:'Bank '+a.effect+' · Animation '+a.id,frames:a.frames,base:url});
        }
        if(serial!==this.serial||this.closed)return;
        this.animations=animations.map(a=>({...a,frames:a.frames.map((f,i)=>{const art=KINativeFrames.select(a.frames,i+1);return art?.file?{...art,url:art.asset||a.base+art.file}:null;})}));
        this.field('animation').replaceChildren(...this.animations.map((a,i)=>new Option(a.label,i)));
        this.change('animation');
        this.status('Drag a prop to place its pivot. Save each edited frame.');
      }catch(error){if(!this.closed&&serial===this.serial)this.status(error.message);}
    }
    change(field){
      if(field==='animation')this.field('frame').value=1;
      const count=T.spec(this.prop,this.char)?.count||0;
      this.field('cell').replaceChildren(...Array.from({length:count},(_,i)=>new Option(i+1,i)));
      const spec=T.spec(this.prop,this.char);
      this.field('tiles').replaceChildren(...Array.from({length:count},(_,i)=>{
        const button=document.createElement('button');
        button.type='button';
        button.title='Prop frame '+(i+1);
        button.setAttribute('aria-label',button.title);
        button.style.backgroundImage='url('+T.root+spec.file+')';
        button.style.backgroundSize=(count*100)+'% 100%';
        button.style.backgroundPosition=(count>1?i*100/(count-1):0)+'% 0';
        button.onclick=()=>{this.field('cell').value=i;this.paint();};
        return button;
      }));
      this.field('hand-row').hidden=this.prop!=='turkey';
      this.sync();
    }
    move(delta){const input=this.field('frame');input.value=Number(input.value)+delta;this.sync();}
    values(){
      const get=name=>Number(this.field(name).value);
      return {x:get('x'),y:get('y'),angle:get('angle'),size:Math.max(1,Math.min(200,get('size'))),
        cell:get('cell'),visible:this.field('visible').checked};
    }
    fill(value){
      for(const name of ['x','y','angle','size','cell'])this.field(name).value=value[name];
      this.field('visible').checked=value.visible;
      this.paint();
    }
    sync(){
      const input=this.field('frame');
      input.max=this.animations?.[Number(this.field('animation').value)]?.frames.length||1;
      this.field('count').value=input.value+' / '+input.max;
      const frame=this.frame;
      for(const name of ['save','reset','paste'])this.field(name).disabled=!frame;
      if(frame)this.fill(T.override(this.char,frame.file,this.prop,this.slot,this.track)||T.defaults(this.char,frame.file,this.prop,this.slot,frame.w,frame.h,this.image(frame.url)));
      else this.paint();
    }
    persist(data,message){
      this.status(T.update(data)?message:'Save failed: the browser refused to store it (storage full or blocked).');
    }
    save(reset){
      const frame=this.frame;
      if(!frame)return;
      const data=T.read(),char=data[this.char]??={},poses=char[this.prop]??={};
      const value=this.values(), item=this.track+'/'+frame.file+':'+this.slot;
      if(reset)delete poses[item];
      else poses[item]=value;
      if(!reset&&(this.char==='ki1_jago'||this.char==='ki1_orchid')&&frame.asset){
        for(let color=1;color<=5;color++)poses[this.track+'/'+frame.file.replace('-c0-','-c'+color+'-')+':'+this.slot]=value;
      }else if(reset&&(this.char==='ki1_jago'||this.char==='ki1_orchid')&&frame.asset){
        for(let color=1;color<=5;color++)delete poses[this.track+'/'+frame.file.replace('-c0-','-c'+color+'-')+':'+this.slot];
      }
      this.persist(data,reset?'Frame reset.':'Saved '+frame.file+'.');
      this.sync();
    }
    exportTracking(){
      const url=URL.createObjectURL(new Blob([JSON.stringify(T.read(),null,2)],{type:'application/json'}));
      const link=document.createElement('a');
      link.href=url;link.download='ki-ultimate-cosmetic-tracking.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    // Merges a file saved by Export. Only known fighters, props and the five pose fields are taken; keys that would
    // reach an object's prototype are refused, and the file is capped at 1 MB (a full export is a few hundred KB).
    async importTracking(file){
      if(!file)return;
      try{
        if(file.size>1048576)throw Error('File is larger than 1 MB');
        const incoming=JSON.parse(await file.text()),data=T.read();
        if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))throw Error('Not a tracking file');
        const unsafe=key=>/^(__proto__|constructor|prototype)$/.test(key);
        for(const [id, entry] of Object.entries(incoming)){
          if(!Object.hasOwn(fighters,id)||!entry||typeof entry!=='object')throw Error('Unknown fighter');
          const target=data[id]??={};
          for(const [prop, frames] of Object.entries(entry)){
            if(prop==='equipped'){
              if(typeof frames!=='string'||!Object.hasOwn(T.props,frames))throw Error('Unknown cosmetic');
              target.equipped=frames;
              continue;
            }
            if(!Object.hasOwn(T.props,prop)||!frames||typeof frames!=='object')throw Error('Invalid cosmetic track');
            const count=T.spec(prop,id).count,poses=target[prop]??={};
            for(const [key,value] of Object.entries(frames)){
              if(unsafe(key)||!/^[a-z0-9_:/.-]+$/i.test(key)||!value||!['x','y','angle','size','cell'].every(k=>Number.isFinite(value[k]))||
                value.size<1||value.size>200||!Number.isInteger(value.cell)||value.cell<0||value.cell>=count||
                typeof value.visible!=='boolean')throw Error('Invalid frame pose');
              poses[key]={x:value.x,y:value.y,angle:value.angle,size:value.size,cell:value.cell,visible:value.visible};
            }
          }
        }
        this.persist(data,'Tracking imported.');
        this.field('prop').value=T.selection(this.char);
        this.change('prop');
      }catch(error){this.status('Import failed: '+error.message);}
      finally{this.field('file').value='';}
    }
    image(url){
      if(!this.images.has(url)){
        const image=new Image();
        image.onload=()=>{if(!this.closed)this.paint();};
        image.onerror=()=>{if(!this.closed&&this.frame?.url===url)this.status('Could not load '+url);};
        image.src=url;
        this.images.set(url,image);
      }
      const image=this.images.get(url);
      return image.naturalWidth?image:null;
    }
    drag(e){
      const rect=this.canvas.getBoundingClientRect(),flip=this.field('flip').checked;
      if(!rect.width||!this.layout)return;
      const {x,y,k}=this.layout, frame=this.frame;
      const px=((e.clientX-rect.left)*this.canvas.width/rect.width-x)/k;
      const py=((e.clientY-rect.top)*this.canvas.height/rect.height-y)/k;
      this.field('x').value=Math.round((flip?frame.w-px:px)*2)/2;
      this.field('y').value=Math.round(py*2)/2;
      this.field('visible').checked=true;
      this.paint();
    }
    paint(){
      if(!this.canvas)return;
      Array.from(this.field('tiles').children).forEach((tile,i)=>tile.setAttribute('aria-pressed',String(i===Number(this.field('cell').value))));
      const ctx=this.canvas.getContext('2d'),frame=this.frame;
      ctx.fillStyle='#292d36';ctx.fillRect(0,0,640,480);
      this.layout=null;
      if(!frame)return;
      const flip=this.field('flip').checked,k=Math.min(4,420/frame.w,360/frame.h);
      const x=(640-frame.w*k)/2,y=420-frame.h*k;
      this.layout={x,y,k};
      ctx.imageSmoothingEnabled=false;
      ctx.save();ctx.translate(x+(flip?frame.w*k:0),y);ctx.scale(flip?-k:k,k);
      const mask=this.prop==='turkey'&&KIHolidayRig.mayaAnchors?.[frame.file];
      const body=this.image(mask?T.root+'maya-clean-0/'+frame.file:frame.url);
      if(body)ctx.drawImage(body,0,0,frame.w,frame.h);
      const spec=T.spec(this.prop,this.char);
      const prop=spec&&this.image(T.root+spec.file);
      for(const slot of this.prop==='turkey'?[0,1]:[0]){
        const value=slot===this.slot?this.values():T.override(this.char,frame.file,this.prop,slot,this.track)||T.defaults(this.char,frame.file,this.prop,slot,frame.w,frame.h,this.image(frame.url));
        if(prop&&value.visible){
          ctx.save();ctx.translate(value.x,value.y);ctx.rotate(value.angle*Math.PI/180);
          ctx.drawImage(prop,value.cell*spec.cell,0,spec.cell,spec.cell,-value.size*spec.pivot[0],-value.size*spec.pivot[1],value.size,value.size);
          ctx.restore();
        }
        if(slot===this.slot){ctx.strokeStyle='#68e8ff';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(value.x-3,value.y);ctx.lineTo(value.x+3,value.y);ctx.moveTo(value.x,value.y-3);ctx.lineTo(value.x,value.y+3);ctx.stroke();}
      }
      ctx.restore();
    }
    step(pads){
      const input=pads[0]|pads[1],pressed=input&~(this.held??0xFFFF);
      this.held=input;
      if(pressed&KIInput.BTN.B){this.back();return;}
      if(document.activeElement?.matches('input,select'))return;
      if(pressed&KIInput.BTN.Left)this.move(-1);
      if(pressed&KIInput.BTN.Right)this.move(1);
    }
    draw(){
      const gl=this.app.gl;
      gl.begin([1920,1080]);gl.rect(240,0,1440,1080,[.025,.035,.055,1]);gl.end();
    }
    releaseTextures(){this.closed=true;this.root.remove();}
  }
  globalThis.KICosmeticEditor=Editor;
})();
