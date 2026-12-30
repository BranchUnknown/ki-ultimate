// Menu ambience. The project's own tracks ship in audio/ (loading ambience, post-fight ambience, the Training Dojo
// theme, the unlock fanfare); the optional KI 2013 tracks (user-supplied, audio/2013/) are used only where no own
// track exists (the "2013" select theme). Shared custom player supplies looping, mixer gain and cancellation.
(function(){'use strict';
const own={
  GameOver:'MX_Stats.ogg', Loading2013A:'MX_Loading.ogg', Loading2013B:'MX_Loading.ogg',
  Unlock:'MX_Award.ogg', Training:'MX_Dojo.ogg', Title:'MX_Menu.ogg',
  Select:'MX_Select.ogg', SelectEnd:'MX_SelectEnd.ogg', UltimateLadder:'MX_Ladder.ogg', RiftCollapse:'MX_RiftCollapse.ogg',
  MenuFX:'UI_Vertical.ogg', card4:'UI_Horizontal.ogg', MenuFX2:'UI_Select.ogg',
  BackButton:'UI_Leave.ogg', 'Lab Locked':'UI_Lab_Locked.ogg', 'Lab Unlocked':'UI_Lab_Unlocked.ogg',
  'Lab Door':'UI_Lab_Door.ogg', 'keycard acquired':'SFX_Get_Card.ogg', 'Power Off':'SFX_Power_Off.ogg',
};
// first-pass fade-in, seconds (the loading ambience starts at full level)
const fadeIn={GameOver:2,Training:2};
const files={StatsLand:'stats land.wav',Select2013:'880224539 - character select.ogg'};
function url(name){return own[name]?'audio/'+encodeURIComponent(own[name]):files[name]?'audio/2013/'+encodeURIComponent(files[name]):null;}
function install(app){
 const choices=['custom','2013',1,2,'file'];   // 'file': the player's own file (Ultratech Labs › UI Music)
 app.selectTheme='custom';try{const v=localStorage.getItem('kiu.selectTheme');if(v==='1'||v==='2')app.selectTheme=+v;else if(choices.includes(v))app.selectTheme=v;}catch{}
 app.setSelectTheme=value=>{if(!choices.includes(value))return;app.selectTheme=value;try{localStorage.setItem('kiu.selectTheme',String(value));}catch{}};
 const play=app.playCustom.bind(app),stop=app.stopCustom.bind(app);let active=false,pending=null,variant=0,track=null,checking=false;
 const visible=()=>[...app.ui.querySelectorAll('.loading,.arcade-loading,.nt-loadbar')].some(e=>!e.hidden&&!e.closest('[hidden]')&&(!e.classList.contains('arcade-loading')||/^Loading/i.test(e.textContent))&&getComputedStyle(e).display!=='none');
 function refresh(){if(checking)return;checking=true;try{const next=visible()&&!(app.loadingMusicOwner&&app.loadingMusicOwner===app.screen);if(next&&!active){active=true;pending=null;track=variant++%2?'Loading2013B':'Loading2013A';play(track);}else if(next&&active&&!app.customPlaying(track))play(track);else if(!next&&active){active=false;const resume=pending;pending=null;if(app.customPlaying(track))stop();track=null;if(resume)play(...resume);}}finally{checking=false;}}
 app.playCustom=(name,...args)=>{if(active&&!name.startsWith('Loading2013')){pending=[name,...args];return true;}return play(name,...args);};
 app.stopCustom=()=>{pending=null;stop();if(!checking)queueMicrotask(refresh);};
 const observer=new MutationObserver(refresh);observer.observe(app.ui,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class','style']});
 // app.loadingMusicOwner: a screen whose loading keeps the current music (Ultimate Ladder: its theme) instead of this ambience
 app.loadingAmbience={refresh,active:()=>active,track:()=>track};refresh();
}
globalThis.KI2013Audio=Object.freeze({url,install,files,own,fadeIn});
})();
