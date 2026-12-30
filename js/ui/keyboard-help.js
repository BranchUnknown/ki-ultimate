(function(){'use strict';
const ACTIONS=[['Up','Up'],['Down','Down'],['Left','Left'],['Right','Right'],['R','Light Punch'],['Y','Medium Punch'],['X','Fierce Punch'],['L','Light Kick'],['B','Medium Kick'],['A','Fierce Kick'],['Start','Start / Pause'],['Select','Select'],['Taunt','Taunt']];
function keyName(code){return ({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',NumpadEnter:'Pad Enter',NumpadSubtract:'Pad −',NumpadDecimal:'Pad .',NumpadAdd:'Pad +',ShiftRight:'Right Shift',Backspace:'Backspace'})[code]||code.replace(/^Numpad/,'Pad ').replace(/^Key/,'').replace(/^Digit/,'');}
class KeyboardHelp {
 constructor(app){this.app=app;this.open=[false,false];this.seen=[0,0];this.inactive=!document.hasFocus();this.layer=document.createElement('div');this.layer.className='keyboard-help';
  this.notice=document.createElement('div');this.notice.className='game-focus-warning';this.notice.setAttribute('role','status');this.notice.textContent='Controls are inactive because the game window is inactive.\nClick the game window to use your buttons again.';this.notice.hidden=true;
  if(this.notice.showPopover)this.notice.setAttribute('popover','manual');
  document.body.appendChild(this.notice);
  window.addEventListener('blur',()=>{this.inactive=true;this.update();});window.addEventListener('focus',()=>{this.inactive=document.hidden;this.update();});document.addEventListener('visibilitychange',()=>{this.inactive=document.hidden||!document.hasFocus();this.update();});
  this.parts=[0,1].map(i=>{
  const prompt=document.createElement('div'),panel=document.createElement('section');prompt.className='keyboard-help-prompt p'+i;prompt.textContent=i?'Press * To View Controls':'Press Tab To View Controls';panel.className='keyboard-help-panel p'+i;panel.setAttribute('aria-label','Player '+(i+1)+' controls');this.layer.append(prompt,panel);return {prompt,panel};});document.getElementById('stage').appendChild(this.layer);this.update();
  // resync with the window's real focus (no 'focus' event comes when the window was focused before the page loaded)
  setInterval(()=>{const inactive=document.hidden||!document.hasFocus();if(inactive!==this.inactive){this.inactive=inactive;this.update();}},500);
  document.addEventListener('ki-button-prompts-changed',()=>this.open.forEach((open,i)=>{if(open)this.paint(i);}));
 }
 active(screen){
  if(screen?.side)return screen.side.map(s=>!!s.active);
  if(screen?.pick)return screen.pick.map(p=>!p.cpu);
  if(screen?.board&&screen.loaded&&screen.g){const m=screen.board.m;return screen.g.P.map((P,i)=>m.rd8(P)>=1&&m.rd8(P)<=11&&!m.rd8(screen.g.cpu[i]));}
  return [false,false];
 }
 paint(i){const input=this.app.input,panel=this.parts[i].panel;panel.replaceChildren();const title=document.createElement('h2');title.textContent='PLAYER '+(i+1)+' · CONTROLS';panel.appendChild(title);const table=document.createElement('table'),head=table.createTHead().insertRow(),style=input.promptStyle==='keyboard'?(input.connectedPromptStyle||'xbox'):input.promptStyle;
  for(const text of ['Action','Keyboard',KIInput.BUTTON_STYLES[style]]){const th=document.createElement('th');th.textContent=text;head.appendChild(th);}const body=table.createTBody();
  for(const [action,label]of ACTIONS){const keys=input.keys[i][action]||[];if(!keys.length)continue;const row=body.insertRow(),buttons=(input.padFor(i)[action]||[]).map(n=>KIInput.padLabel(n,style));for(const text of [label,keys.map(keyName).join(' / '),buttons.join(' / ')||'Unmapped'])row.insertCell().textContent=text;}
  panel.appendChild(table);const hint=document.createElement('p');hint.textContent=i?'Press * To Close':'Press Tab To Close';panel.appendChild(hint);
 }
 update(){const input=this.app.input,screen=this.app.screen,active=this.active(screen);if(this.screen!==screen){this.screen=screen;this.open=[false,false];}
  if(this.notice.hidden===this.inactive){
   this.notice.hidden=!this.inactive;
   if(this.inactive)this.notice.showPopover?.();
   else this.notice.hidePopover?.();
  }
  this.parts.forEach(({prompt,panel},i)=>{const available=!this.inactive&&active[i]&&input.lastDevice[i]==='keyboard';if(!available)this.open[i]=false;else if(this.seen[i]!==input.helpPress[i]){this.open[i]=!this.open[i];if(this.open[i])this.paint(i);}this.seen[i]=input.helpPress[i];prompt.hidden=!available||this.open[i];panel.hidden=!available||!this.open[i];});
 }
}
globalThis.KIKeyboardHelp=KeyboardHelp;
})();
