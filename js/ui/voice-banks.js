// Ultratech Labs › Character Customization › Voice & Sound Banks, for KI1 / KI2 fighters:
//  Voice: speak with another fighter's voice (same game only: the other game's fighters are greyed out, their samples
//   are in the other game's sound ROM). Saved in js/data/customization.js.
//  Custom sounds: every sound the fighter calls (its character sound table: voice, grunts, pain, its own hit sounds),
//   one row per variant the arcade picks from at random. Each variant can play the arcade sample or a file from the
//   fighter's folder, Custom Characters and Stages/Sounds/<fighter id>/; the editor writes that folder's sounds.json
//   (js/data/custom-sounds.js has the format). Open folder / Save need the game's local server (Play KI Ultimate.bat);
//   without it they are greyed out and Download sounds.json gives the file to put there by hand.
(function(){
 'use strict';
 const C=()=>KICustomization,S=()=>KICustomSounds;
 const fighters=()=>KIRoster.cast.filter(ch=>(ch.game===1||ch.game===2)&&!ch.ultimateOnly&&!ch.model&&ch.type);
 const TABLE={1:0x88033D70,2:0x8802FF54};
 const programs=new Map();
 function program(game){if(!programs.has(game))programs.set(game,fetch('arcade/'+(game===1?'kinst_l15d.bin':'kinst2_l14.bin')).then(r=>{if(!r.ok)throw Error('Program HTTP '+r.status);return r.arrayBuffer();})
  .then(raw=>new KINative.Image(game,game===1&&globalThis.KIEyedolFinishers?KIEyedolFinishers.build(new Uint8Array(raw)):game===2&&globalThis.KIGargosFinishers?KIGargosFinishers.build(new Uint8Array(raw)):new Uint8Array(raw))).catch(e=>{programs.delete(game);throw e;}));return programs.get(game);}
 // a fighter's sound table: [{group, samples}] in table order (KI2 Gargos's has no end marker: stop at the first entry
 // no real table has)
 function table(image,type){const out=[];let p=image.u32(TABLE[image.game]+type*4);
  for(let n=0;n<1024&&image.u16(p);n++){const group=image.u16(p),count=image.u16(p+2);if(!count||count>32||group>0x1000||out.some(e=>e.group===group))break;
   out.push({group,samples:Array.from({length:count},(_,i)=>image.u16(p+4+2*i))});p+=4+2*count;}
  return out;}
 // what each group is for, where the data says: hit records name the victim's pain cry (record +8) and the attacker's
 // hit sound (+0x12); a group whose samples most fighters of the game also have is a shared sound
 function labels(image,type){
  const pain=new Map(),hit=new Map(),uses=new Map();let others=0;
  for(let t=1;t<=11;t++){let d;try{d=image.fighter(t);}catch{continue;}
   for(let id=0;id<64;id++){let r;try{r=d.hitRecord(id);}catch{break;}pain.set(r[8],(pain.get(r[8])||0)+1);if(t===type)hit.set(r[0x12],(hit.get(r[0x12])||0)+1);}
   if(t!==type){others++;for(const s of new Set(table(image,t).flatMap(e=>e.samples)))uses.set(s,(uses.get(s)||0)+1);}}
  return e=>(pain.get(e.group)||0)>=3?'Pain cry when hit':(hit.get(e.group)||0)>=2?'Hit sound when an attack connects':e.samples.every(s=>(uses.get(s)||0)>=others/2)?'Shared sound (most fighters have it)':'Voice / effect from move scripts';}
 class Editor{
  constructor(app,back){
   this.app=app;this.back=back;this.sounds={};
   const root=this.root=document.createElement('section');root.className='cosmetic-editor voice-banks';root.dataset.liveControls='';
   root.innerHTML=`<header><h1>Voice &amp; Sound Banks</h1><button data-back>Back</button></header>
    <div class="cosmetic-editor-controls vb-controls">
     <label>Fighter<select data-fighter></select></label>
     <label>Voice<select data-voice></select></label>
     <p class="vb-note">Borrow a voice from a fighter of the same game (the other game’s fighters are greyed out: their sounds live in the other game’s sound ROM). Custom files below win over the borrowed voice.</p>
     <h2>Custom sounds</h2>
     <p class="vb-note">Put your audio files (wav, ogg, mp3, flac, m4a, webm; subfolders are fine) in <code data-folder></code> inside the KI Ultimate folder, then choose a file for any variant. When a sound has several variants the game picks one at random each time, so each gets its own file slot. Unset slots keep the arcade sound.</p>
     <div class="vb-bar"><button data-open>Open folder</button> <button data-rescan>Rescan files</button> <button data-download>Download sounds.json</button> <span data-community></span> <button data-clear>Clear custom sounds</button></div>
     <div class="vb-bar"><button data-save>Save</button> <button data-revert>Revert</button> <button data-stop>Stop sound</button> <output data-status aria-live="polite"></output></div>
     <div data-groups class="vb-groups"></div>
    </div>`;
   root.querySelector('[data-community]').replaceWith(KICommunity.link());
   app.ui.replaceChildren(root);
   if(!document.getElementById('voice-banks-style')){const s=document.createElement('style');s.id='voice-banks-style';s.textContent=`
    .voice-banks .vb-controls{max-width:1100px;margin:0 auto}.voice-banks h2{margin:.6rem 0 0;font:bold 26px var(--ui-font)}
    .voice-banks .vb-note{font-size:18px;color:#a8dcef;margin:.15rem 0}.voice-banks code{color:#ffcf5a}
    .voice-banks button:disabled,.voice-banks select:disabled{opacity:.4}.voice-banks option:disabled{color:#666}
    .voice-banks .vb-bar{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}
    .voice-banks .vb-groups{display:grid;gap:.35rem}
    .voice-banks .vb-group{border:1px solid #2a4a5a;border-radius:6px;padding:.3rem .5rem}
    .voice-banks .vb-group.custom{border-color:#68e8ff}
    .voice-banks .vb-group header{font:bold 19px var(--ui-font);display:flex;gap:.6rem;align-items:baseline}
    .voice-banks .vb-group header small{font-weight:normal;color:#a8dcef}
    .voice-banks .vb-slot{display:grid;grid-template-columns:7.5rem auto 1fr auto;gap:.4rem;align-items:center;font-size:18px;margin-top:.2rem}
    .voice-banks .vb-slot select{max-width:none;width:100%}
    .voice-banks .vb-slot button,.voice-banks .vb-slot select{font-size:17px;padding:2px 6px}`;document.head.appendChild(s);}
   this.field('fighter').replaceChildren(...fighters().map(ch=>new Option((ch.game===1?'KI1 ':'KI2 ')+ch.name,ch.id)));
   this.field('fighter').onchange=()=>this.load();
   this.field('voice').onchange=()=>{this.voice=this.field('voice').value===''?null:+this.field('voice').value;this.voiceChanged=true;this.dirty();this.render();};
   for(const [name,fn] of Object.entries({back:()=>this.leave(),stop:()=>this.stop(),save:()=>this.save(),revert:()=>this.load(),
    open:()=>this.openFolder(),rescan:()=>this.scan(true),download:()=>this.download(),clear:()=>{this.sounds={};this.soundsChanged=true;this.dirty();this.render();}}))this.field(name).onclick=fn;
   this.load();
  }
  field(name){return this.root.querySelector('[data-'+name+']');}
  status(m){this.field('status').textContent=m;}
  get ch(){return KIRoster.cast.find(ch=>ch.id===this.field('fighter').value);}
  dirty(){const on=!!(this.voiceChanged||this.soundsChanged);this.field('save').disabled=!on;this.field('revert').disabled=!on;if(on)this.status('Not saved yet.');}
  async load(){
   const ch=this.ch,serial=this.serial=(this.serial||0)+1;this.def=null;this.entries=[];this.voiceChanged=this.soundsChanged=false;
   this.voice=C().voiceType(ch.game,ch.type);
   const voices=this.field('voice');voices.replaceChildren(new Option('Own voice',''));
   for(const o of fighters()){if(o.id===ch.id||o.type===ch.type&&o.game===ch.game)continue;const opt=new Option((o.game===1?'KI1 ':'KI2 ')+o.name+(o.game!==ch.game?' · other game':''),o.game===ch.game?o.type:'x'+o.id);
    opt.disabled=o.game!==ch.game;voices.append(opt);}
   voices.value=this.voice??'';this.field('folder').textContent=S().folder(ch.id);this.field('groups').replaceChildren();this.dirty();this.status('Loading '+ch.name+'’s sounds…');
   try{
    const [image,data]=await Promise.all([program(ch.game),S().read(ch.id)]);if(serial!==this.serial||this.closed)return;
    this.def=image.fighter(ch.type);const label=labels(image,ch.type);this.entries=table(image,ch.type).map(e=>({...e,label:label(e)}));
    this.sounds=data.sounds;await this.scan(false);if(serial!==this.serial||this.closed)return;
    this.render();this.status(this.entries.length+' sounds. '+Object.keys(this.sounds).length+' with custom files.');
   }catch(e){if(serial===this.serial&&!this.closed)this.status(e.message);}
  }
  // the folder's files (and whether the local server can open / write it)
  async scan(report){
   const list=await S().list(this.ch.id);if(this.closed)return;this.files=list.ok?list.files:[];this.server=!!list.ok&&list.local!==false;
   this.field('open').disabled=!this.server;this.field('rescan').disabled=!list.ok;this.field('open').title=this.server?'':'Needs the game started with Play KI Ultimate.bat';
   if(report){S().forget(this.ch.id);this.render();this.status(this.files.length+' audio file'+(this.files.length===1?'':'s')+' in the folder.');}}
  render(){
   const box=this.field('groups');box.replaceChildren();this.field('clear').disabled=!Object.keys(this.sounds).length;this.field('stop').disabled=!this.def;
   const fileOptions=current=>{const opts=[new Option('Arcade sound','')];for(const f of this.files)opts.push(new Option(f,f));if(current&&!this.files.includes(current)){const o=new Option('Missing: '+current,current);opts.push(o);}return opts;};
   for(const e of this.entries){
    const files=this.sounds[e.group]||[],swap=this.voice==null?null:this.def.soundGroupFor(this.voice,e.group);
    const g=document.createElement('div');g.className='vb-group'+(files.some(Boolean)?' custom':'');
    g.innerHTML=`<header>Sound ${e.group}<small>${e.label} · ${e.samples.length} variant${e.samples.length>1?'s':''}${swap&&!swap.length?' · borrowed voice has none, keeps own':''}</small></header>`;
    e.samples.forEach((sample,i)=>{
     const row=document.createElement('div');row.className='vb-slot';
     const arcade=document.createElement('button');arcade.textContent='▶ Arcade';arcade.title='Arcade sample '+sample.toString(16).toUpperCase();arcade.onclick=()=>this.playArcade(swap?.length?swap[i%swap.length]:sample);
     const name=document.createElement('span');name.textContent='Variant '+(i+1);
     const pick=document.createElement('select');pick.append(...fileOptions(files[i]||''));pick.value=files[i]||'';pick.disabled=!this.files.length&&!files[i];
     const mine=document.createElement('button');mine.textContent='▶ File';mine.disabled=!files[i];mine.onclick=()=>this.playFile(files[i]);
     pick.onchange=()=>{const list=(this.sounds[e.group]||=Array(e.samples.length).fill(null));while(list.length<e.samples.length)list.push(null);list[i]=pick.value||null;
      if(!list.some(Boolean))delete this.sounds[e.group];this.soundsChanged=true;this.dirty();this.render();};
     row.append(name,arcade,pick,mine);g.append(row);});
    box.append(g);}
   if(!this.files.length&&this.entries.length){const p=document.createElement('p');p.className='vb-note';p.textContent=this.server?'No audio files in the folder yet. Open folder, add files, then Rescan files.':'No audio files found. The file lists need the game started with Play KI Ultimate.bat.';box.prepend(p);}
  }
  async player(){const p=await this.app.sfxReady?.(this.ch.game);if(!p||this.closed){this.status('Sound is not available.');return null;}return p;}
  async playArcade(sample){const p=await this.player();if(!p)return;this.stopFile();p.command(sample,'voice');this.status('Arcade sample '+sample.toString(16).toUpperCase());}
  async playFile(file){const p=await this.player();if(!p)return;const buf=await S().decode(p.ctx,S().url(this.ch.id,file));if(this.closed)return;
   if(!buf){this.status('Could not play '+file+' (missing, or a format this browser can’t decode).');return;}
   this.stopFile();const s=p.ctx.createBufferSource();s.buffer=buf;s.connect(p.bus?.voice||p.master);s.start();this.source=s;this.status('Playing '+file);}
  stopFile(){try{this.source?.stop();}catch{}this.source=null;}
  stop(){this.stopFile();for(const g of [1,2])this.app.sfx?.(g)?.stopAll?.();}
  openFolder(){S().open(this.ch.id).then(r=>{if(!this.closed)this.status(r.ok?'Opened '+S().folder(this.ch.id)+'. Add files, then Rescan files.':r.error||'Could not open the folder.');if(r.ok)this.scan(false);});}
  download(){const url=URL.createObjectURL(new Blob([S().json(this.ch.id,{sounds:this.sounds})],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sounds.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   this.status('Put sounds.json in '+S().folder(this.ch.id)+'.');}
  async save(){
   const ch=this.ch,notes=[];
   if(this.voiceChanged){if(!C().setVoice(ch.game,ch.type,this.voice)){this.status('Save failed: the browser refused to store the voice.');return;}this.voiceChanged=false;
    const other=this.voice==null?null:fighters().find(o=>o.game===ch.game&&o.type===this.voice);notes.push(other?ch.name+' speaks with '+other.name+'’s voice.':ch.name+' uses their own voice.');}
   if(this.soundsChanged){if(!this.server){this.dirty();this.status('Voice saved. Writing sounds.json needs the game started with Play KI Ultimate.bat: use Download sounds.json instead.');return;}
    const r=await S().save(ch.id,{sounds:this.sounds});if(this.closed)return;if(!r.ok){this.dirty();this.status('Could not write sounds.json: '+(r.error||'unknown error'));return;}
    this.soundsChanged=false;S().forget(ch.id);notes.push('sounds.json written to '+S().folder(ch.id)+'.');}
   this.dirty();this.status('Saved. '+notes.join(' '));}
  leave(){if((this.voiceChanged||this.soundsChanged)&&!confirm('Leave without saving?'))return;this.stop();this.back();}
  step(pads){const input=pads[0]|pads[1],pressed=input&~(this.held??0xFFFF);this.held=input;if(pressed&KIInput.BTN.B)this.leave();}
  draw(){const gl=this.app.gl;gl.begin([1920,1080]);gl.rect(240,0,1440,1080,[.025,.035,.055,1]);gl.end();}
  releaseTextures(){this.closed=true;this.stopFile();this.root.remove();}
 }
 globalThis.KIVoiceBanks=Editor;
})();
