// Live training controls: opening a dropdown or starting a move never pauses the world.
(function(){
'use strict';
class TrainingTools {
 constructor(screen){this.screen=screen;this.previews=[null,null];const root=screen.root;
  this.openButton=document.createElement('button');this.openButton.className='nt-tools-open';this.openButton.textContent='Animation Tools';this.openButton.onclick=()=>this.show();root.appendChild(this.openButton);
  this.el=document.createElement('section');this.el.className='nt-live-tools';this.el.dataset.liveControls='';this.el.hidden=true;this.el.innerHTML='<button class="nt-tools-close" aria-label="Close animation tools">×</button><h2>Training · Animation Tools</h2><p>Live controls · the fight keeps running. Animation previews change artwork only.</p>';root.appendChild(this.el);this.el.querySelector('button').onclick=()=>this.close();
  screen.panels.forEach((panel,i)=>{const field=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='P'+(i+1)+' · '+screen.pick[i].char.name.toUpperCase();field.appendChild(legend);
   const addSelect=(text,key)=>{const label=document.createElement('label');label.textContent=text;const select=document.createElement('select');select.dataset.tool=key;select.dataset.player=i;label.appendChild(select);field.appendChild(label);return select;},move=addSelect('Move','move');
   for(let id=0;id<screen.world.definitions[i].moveCount;id++){const record=screen.world.definitions[i].move(id),option=document.createElement('option');option.value=id;option.textContent='Move '+id+' · animation '+record.animation;move.appendChild(option);}
   const button=(text,key,act)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.dataset.tool=key;b.dataset.player=i;b.onclick=act;field.appendChild(b);};
   button('Run Move','run',()=>{this.clear(i);if(screen.world.match.paused)screen.resume();screen.runMove(i,Number(move.value));});
   button('Recover / Idle','recover',()=>{this.clear(i);if(screen.world.match.paused)screen.resume();screen.reset(i);});
   // KI2 table entries of 0 share chunk 0's frames (KINativeFrames.map): unassigned ids, shown as the stance.
   const main=screen.data[i].main,definition=screen.world.definitions[i],placeholder=definition.game===2?main.get(0):null,users=new Map();
   for(let id=0;id<definition.moveCount;id++){const a=definition.move(id).animation;if(!users.has(a))users.set(a,[]);users.get(a).push(id);}
   // Streamed banks end in padding slots that point at the chunk end (no art). A move's script plays the
   // authored frame order (Jago's bow, move 93, runs bank 130 down then back up), so name the moves to run.
   const animation=addSelect('Animation','animation');for(const [id,frames]of [...main].sort((a,b)=>a[0]-b[0])){const art=frames.filter(f=>f?.file).length;if(!art)continue;const moves=users.get(id)||[],option=document.createElement('option');option.value=id;option.textContent='Animation '+id+' · '+(id&&frames===placeholder?'empty slot':art+' frames'+(moves.length?' · move'+(moves.length>1?'s ':' ')+moves.slice(0,3).join(', ')+(moves.length>3?'…':''):''));animation.appendChild(option);}
   button('Preview Animation · 15 fps','preview',()=>{if(screen.world.match.paused)screen.resume();const id=Number(animation.value);this.previews[i]={animation:id,frames:(main.get(id)||[]).filter(f=>f?.file),start:screen.t};});button('Clear Preview','clear',()=>this.clear(i));this.el.appendChild(field);
  });this.sync();
 }
 sync(){const training=this.screen.world.training;this.openButton.hidden=!training||this.screen.app.arcadeProfile?.state.animationTools===false;if(!training)this.close();}
 show(){if(!this.screen.world.training)return;if(this.screen.world.match.paused)this.screen.resume();this.el.hidden=false;}
 close(){this.el.hidden=true;}
 clear(i){if(i===undefined)this.previews=[null,null];else this.previews[i]=null;}
 frame(i,actor){const p=this.previews[i];if(!p?.frames.length)return null;return p.frames[Math.floor(Math.max(0,this.screen.t-p.start)/4)%p.frames.length];}
}
globalThis.KITrainingTools=TrainingTools;
})();
