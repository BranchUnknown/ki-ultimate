// In-game updates (docs/packaging/UPDATES.md). The version on the main menu; one automatic check per session (Options ›
// Updates › Check Automatically); the update notice (Install Update / Play Now — Update Later / View Patch Notes);
// download and install progress; manual check, channel (Stable / Beta), Repair Installation, Roll Back Update.
// The local server (serve.ps1 /api/update/*) runs tools/updater/updater.js, which checks signatures and does the work;
// this only asks it and shows what it reports. The only thing sent anywhere is the update check itself (no telemetry).
// Development copies (git checkouts, loose files) show "Development build" and never check.
(function(){'use strict';
const AUTO='kiu.updates.auto',CHANNEL='kiu.updates.channel',SEEN='kiu.updates.seen';
const CHECKED='kiu.updates.checked',LATER='kiu.updates.later';   // sessionStorage: once per session
const ls={get:k=>{try{return localStorage.getItem(k);}catch{return null;}},set:(k,v)=>{try{localStorage.setItem(k,v);}catch{}}};
const ss={get:k=>{try{return sessionStorage.getItem(k);}catch{return null;}},set:(k,v)=>{try{sessionStorage.setItem(k,v);}catch{}}};
const t=s=>globalThis.KILang?.t(s)??s;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const auto=()=>ls.get(AUTO)!=='0';
const channel=()=>ls.get(CHANNEL)==='beta'?'beta':'stable';
const size=b=>!(b>0)?'0 KB':b<1048576?Math.max(1,Math.round(b/1024))+' KB':(b/1048576).toFixed(b<10485760?1:0)+' MB';
let last=null;   // the server's last /api/update/status answer

async function status(){
 try{const r=await fetch('api/update/status',{cache:'no-store'});if(!r.ok)return null;return last=await r.json();}catch{return null;}
}
async function start(op){
 try{const r=await fetch('api/update/'+op+'?channel='+channel(),{method:'POST',headers:{'X-KI-Ultimate':'1'}});return await r.json();}
 catch{return {ok:false,error:'The game’s server did not answer.'};}
}
// runs one updater command and waits for it to finish; onStatus sees every poll of this run. The result counts only
// when it carries this run's id (status.json is shared: an older result, or another command's, is never taken as ours)
async function run(op,onStatus){
 const r=await start(op);
 if(r.error==='busy')return {ok:false,error:'Another update operation is already running. Try again in a moment.'};
 if(!r.ok)return {ok:false,error:r.error||'Could not start the updater.'};
 for(let i=0;i<3600;i++){await wait(400);const s=await status();if(!s)continue;
  const mine=!!r.opId&&s.status?.opId===r.opId;if(mine)onStatus?.(s);
  if(!s.running)return mine?{ok:true,status:s}:{ok:false,error:'The updater stopped without reporting a result.'};}
 return {ok:false,error:'The updater did not finish.'};
}
// a check result for the channel chosen now (switching channel makes an older result stale)
// and, given the server status, one made by the version installed now: right after an update, lastCheck is still the
// check the old version made (current 1.0.1, latest 1.0.2), which must not say an update is available
const ours=(c,s)=>!!c&&(!c.channel||c.channel===channel())&&(!s||!c.current||!s.version?.version||c.current===s.version.version);
// why this copy can't update itself (null: it can)
function blocked(s){
 if(!s)return 'Updates are not available: the game’s server did not answer.';
 // a public beta shipped as loose files (version.json, no packages): it does not update itself
 if(!s.devCheckout&&s.mode!=='release'&&s.version?.version)return 'This beta does not update itself: download new versions from the release page.';
 if(s.devCheckout||s.mode!=='release')return 'Development build: updates come from the project, not the updater.';
 if(!s.managed)return 'This copy was not set up by the installer, so it cannot update itself.';
 if(!s.available)return 'The updater needs Node.js, which was not found.';
 return null;
}
// a loose-file beta (version.json with channel beta) shows 'Beta 1.0.0'
const versionText=s=>!s?.devCheckout&&s?.mode!=='release'&&s?.version?.version&&s.version.channel==='beta'?'Beta '+String(s.version.version).replace(/-beta.*$/,''):!s||s.devCheckout||s.mode!=='release'||!s.version?.version?'Development build':'Version '+s.version.version+(channel()==='beta'?' · Beta':'');
const notesOf=c=>{const n=c?.changelog||{},l=globalThis.KILang?.lang||'en';return n[l]||n[l.split('-')[0]]||n.en||'No patch notes were published for this version.';};
function checkError(c){
 if(!c)return 'The check did not finish.';
 if(c.code==='offline')return 'Could not reach the update server. Check your connection and try again.';
 if(c.code==='config'||/No trusted update keys/.test(c.error||''))return 'Updates are not set up for this copy yet.';
 if(/signature|untrusted|signed/i.test(c.error||''))return 'The update information failed its security check and was ignored.';
 return c.error||'The check failed.';
}

// ---- main menu: version indicator, the once-per-session check, what happened after a restart
function badge(mm){
 let el=mm.root.querySelector(':scope > .mm-version');
 if(!el){el=document.createElement('div');el.className='mm-version';mm.root.appendChild(el);}
 const s=last,c=s?.status?.lastCheck,newer=!blocked(s)&&ours(c,s)&&c?.ok&&c.updateAvailable;
 el.textContent=t(versionText(s))+(newer?' · '+t('Update available'):'');
 el.classList.toggle('has-update',!!newer);
}
function note(mm,text){
 let el=mm.root.querySelector(':scope > .mm-update-note');
 if(!el){el=document.createElement('div');el.className='mm-update-note';el.setAttribute('role','status');el.setAttribute('aria-live','polite');mm.root.appendChild(el);}
 el.textContent=t(text);el.hidden=false;clearTimeout(note.timer);note.timer=setTimeout(()=>{el.hidden=true;},9000);
}
let pending=null,checking=false;
const atTop=mm=>mm.app.screen===mm&&!mm.section&&mm.menu?.el?.classList.contains('main-top');
async function onOpen(mm){
 const s=await status();badge(mm);
 // after an update / repair / rollback restarted the game: say what happened, once
 const st=s?.status;if(st&&(st.state==='done'||st.state==='failed')&&st.updatedAt&&ls.get(SEEN)!==st.updatedAt){ls.set(SEEN,st.updatedAt);
  note(mm,st.state==='failed'?(st.message||'The update did not finish. Nothing was changed.'):st.result==='updated'?'Updated to version '+st.version+'.':st.result==='repaired'?'Installation repaired.':st.result==='rolled-back'?'Rolled back to version '+(st.version||'')+'.':'Done.');}
 if(pending&&atTop(mm)){const c=pending;pending=null;if(ours(c))notice(mm,c);return;}
 if(blocked(s)||!auto()||ss.get(CHECKED)||checking)return;
 ss.set(CHECKED,'1');checking=true;
 const r=await run('check');checking=false;
 const c=r.status?.status?.lastCheck;badge(mm);
 if(!c?.ok||!c.updateAvailable||ss.get(LATER)===c.latest)return;   // offline / no update: quietly nothing
 if(atTop(mm))notice(mm,c);else pending=c;
}
function subtitle(c){
 return 'Version '+c.latest+' is available. You have version '+(c.current||'?')+'.\n'+'Download size: '+size(c.downloadSize)+'.'+(c.onlineCompatible===false?'\nOnline matches need this update.':'');
}
// the update notice (main menu)
function notice(mm,c,back){
 const later=()=>{ss.set(LATER,c.latest);(back||(()=>mm.open()))();};
 mm.menu?.close();
 mm.menu=new KIMenu(mm.root,'UPDATE AVAILABLE',[
  {label:'Install Update',act:()=>install(mm,c,()=>notice(mm,c,back))},
  {label:'Play Now — Update Later',act:later},
  {label:'View Patch Notes',act:()=>patchNotes(mm,c,()=>notice(mm,c,back))}
 ],{onCancel:later,subtitle:subtitle(c),cls:'update-menu'});
}
// long notes scroll with the right stick and mouse wheel (the main menu's info box does that already) and also with
// Up / Down (a line) and LT / RT or Page Up / Down (a page), so a keyboard or D-pad-only player can read all of them.
// The text shows in the main menu's info box when it is on screen, else in the menu's own subtitle.
function patchNotes(mm,c,back){
 mm.menu?.close();
 const B=KIInput.BTN;
 const target=()=>{const info=mm.infoBox;if(info&&!info.hidden&&info.offsetParent)return info;const s=mm.menu?.el?.querySelector('.menu-subtitle');return s&&s.offsetParent?s:null;};
 let box=null;
 const scroll=dy=>{box.scrollTop+=dy;if(box===mm.infoBox)mm.markInfo?.();};
 mm.menu=new KIMenu(mm.root,'PATCH NOTES · '+c.latest,[{label:'Back',act:back}],{onCancel:back,subtitle:notesOf(c),cls:'update-menu update-notes',
  onPress:nw=>{box=target();if(!box||box.scrollHeight<=box.clientHeight+1)return false;const page=box.clientHeight*.85;
   if(nw&B.Up){scroll(-48);return true;}if(nw&B.Down){scroll(48);return true;}
   // same buttons as paged menus (menu.js): R / Page Up back, L / Page Down forward
   if(nw&(B.R|B.PageUp)){scroll(-page);return true;}if(nw&(B.L|B.PageDown)){scroll(page);return true;}
   return false;}});
}
// a screen with one line of changing text and, when finished, one row
function progressScreen(mm,title){
 mm.menu?.close();
 const m=new KIMenu(mm.root,title,[{label:'Please wait',act:()=>{}}],{subtitle:'Starting',cls:'update-menu update-progress'});mm.menu=m;
 const sub=m.el.querySelector('.menu-subtitle');
 return {menu:m,text:s=>{if(mm.menu!==m)return;m.subtitle=s;if(sub)sub.textContent=t(s);mm.showInfo?.();},done:(text,label,act)=>{mm.menu?.close();mm.menu=new KIMenu(mm.root,title,[{label,act}],{onCancel:act,subtitle:text,cls:'update-menu'});}};
}
function progressText(s){
 const st=s?.status||{},p=st.progress;
 if(st.state==='downloading'&&p?.totalBytes)return 'Downloading · '+Math.floor(100*p.bytes/Math.max(1,p.totalBytes))+'% ('+size(p.bytes)+' of '+size(p.totalBytes)+')';
 if(st.state==='verifying'&&p?.totalFiles)return 'Checking files · '+Math.floor(100*p.files/Math.max(1,p.totalFiles))+'%';
 if(st.state==='checking')return 'Checking for updates';
 return st.message||'Working';
}
// the server stops while files change; wait for it to come back, then reload the game
async function restartAndReload(ui){
 ui.text('Installing. KI Ultimate restarts by itself; this takes a moment.');
 let down=false;
 for(let i=0;i<450;i++){await wait(400);const s=await status();
  if(!s){down=true;continue;}
  if(down&&!s.running){location.reload();return;}}
 ui.done('KI Ultimate did not restart. Start it again from its shortcut.','Back',()=>location.reload());
}
async function install(mm,c,back){
 const ui=progressScreen(mm,'UPDATING');
 const r=await run('download',s=>ui.text(progressText(s)));
 const st=r.status?.status;
 if(!r.ok||st?.state!=='ready'){ui.done(r.error||st?.message||'The download did not finish. Nothing was changed.','Back',back);return;}
 ui.text('Installing');
 const a=await start('apply');
 if(!a.ok){ui.done(a.error||'Could not start the installation.','Back',back);return;}
 restartAndReload(ui);
}

// ---- Options › Updates
function optionsScreen(opts,selection=0){
 const mm=opts.owner,s=last,why=blocked(s),c=s?.status?.lastCheck,back=()=>opts.open(opts.updatesRow??0);
 const toggleAuto=()=>{ls.set(AUTO,auto()?'0':'1');mm.menu.paint();};
 const cycleChannel=()=>{ls.set(CHANNEL,channel()==='beta'?'stable':'beta');ss.set(CHECKED,'');pending=null;mm.menu.paint();badge(mm);};
 const info=why||(ours(c,s)&&c?.ok?(c.updateAvailable?'Version '+c.latest+' is available.':'KI Ultimate is up to date.'):'');
 const items=[
  {label:()=>versionText(s),act:()=>{},desc:s?.version?.build?'Build '+s.version.build+(s.version.releaseDate?' · '+s.version.releaseDate:''):undefined},
  {label:'Check for Updates',disabled:!!why,act:()=>manualCheck(opts),desc:'Asks the KI Ultimate update server whether a newer version exists. Nothing about you or your games is sent.'},
  {label:()=>'Auto Check · < '+(auto()?'On':'Off')+' >',disabled:!!why,adjust:toggleAuto,act:toggleAuto,desc:'Checks once each time the game starts. Updates are never installed without asking.'},
  {label:()=>'Channel · < '+(channel()==='beta'?'Beta':'Stable')+' >',disabled:!!why,adjust:cycleChannel,act:cycleChannel,desc:'Beta gets new versions first, before they are finished. Stable is recommended.'},
  {label:'Repair Installation',disabled:!!why,act:()=>confirm(opts,'REPAIR INSTALLATION','Checks every game file against the official list and downloads any that are missing or damaged. Your settings, saves, mods and custom characters are not touched. KI Ultimate restarts afterwards.','Repair Now','repair'),desc:'Fixes missing or damaged game files.'},
  ...(s?.canRollback&&!why?[{label:'Roll Back Update',act:()=>confirm(opts,'ROLL BACK UPDATE','Returns KI Ultimate to the version installed before the last update. KI Ultimate restarts afterwards.','Roll Back','rollback'),desc:'Undoes the last update.'}]:[]),
  {label:'Back',act:back}
 ];
 opts.show('UPDATES',items,back,info||undefined);mm.menu.i=selection;mm.menu.paint();
}
async function manualCheck(opts){
 const mm=opts.owner,ui=progressScreen(mm,'UPDATES');ui.text('Checking for updates');
 const r=await run('check',s=>ui.text(progressText(s)));
 const c=r.status?.status?.lastCheck;const back=()=>optionsScreen(opts,1);
 if(!r.ok||!c?.ok){ui.done(r.error||checkError(c),'Back',back);return;}
 badge(mm);
 if(!c.updateAvailable){ui.done('KI Ultimate is up to date (version '+(c.current||'?')+').','Back',back);return;}
 notice(mm,c,back);
}
function confirm(opts,title,text,yes,op){
 const mm=opts.owner,back=()=>optionsScreen(opts,op==='repair'?4:5);
 opts.show(title,[{label:yes,act:async()=>{const ui=progressScreen(mm,title);const a=await start(op);if(!a.ok){ui.done(a.error||'Could not start.','Back',back);return;}restartAndReload(ui);}},{label:'Cancel',act:back}],back,text);
}

// hooks: every time the main menu's top level opens, and an Updates row in Options
function install_hooks(){
 const MM=globalThis.KIMainMenu,O=globalThis.KIOptions;
 if(MM&&!MM.prototype.open.kiUpdates){const open=MM.prototype.open;MM.prototype.open=function(...a){const r=open.apply(this,a);onOpen(this);return r;};MM.prototype.open.kiUpdates=true;}
 if(O&&!O.prototype.updates)O.prototype.updates=function(){status().then(()=>optionsScreen(this,0));};
}
install_hooks();
globalThis.KIUpdates=Object.freeze({status,run,blocked,channel,auto,versionText,hooks:install_hooks});
})();
