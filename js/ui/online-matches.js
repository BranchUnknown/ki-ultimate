// Online Matches. Two lanes, so the projects don't step on each other:
//  * Arcade Netplay hands off to UltraCombo / UltraCombo 2 (thefixinhixon, MIT, github.com/thefixinhixon/UltraCombo):
//    the original arcade programs translated to C with rollback netplay, identical on both PCs. We never bundle or
//    change it: the player installs their own copy (with their own arcade files) and our local server (serve.ps1,
//    /api/ultracombo/*) starts it with --game ki1|ki2 and --host [port] / --join HOST[:PORT].
//  * Ultimate Online: our own engine's mixed-cast matches, meant as casual, unbalanced fun.
(function(){
'use strict';
const RELEASES='https://github.com/thefixinhixon/UltraCombo/releases',STORE='kiu.ultracombo';
// An invite link (from the host's Copy invite) opened on this PC's own KI Ultimate server: only its room, relay and input
// delay are kept, so the link works whatever address and port the host's server used. null when it is not an invite.
function inviteURL(text){
 let link;try{link=new URL(text.trim());}catch{return null;}
 const room=link.searchParams.get('room'),relay=link.searchParams.get('relay');
 if(!link.searchParams.has('netplay')||!/^[0-9a-f-]{36}$/i.test(room||''))return null;
 const q=new URLSearchParams({room});if(relay){try{if(new URL(relay).protocol!=='wss:')return null;}catch{return null;}q.set('relay',relay);}
 const delay=link.searchParams.get('inputDelay');if(delay!==null&&/^[0-8]$/.test(delay))q.set('inputDelay',delay);
 const teamSize=link.searchParams.get('teamSize');if(/^[345]$/.test(teamSize||''))q.set('teamSize',teamSize);
 return location.origin+'/?netplay&'+q;
}
const NAMES={1:'Killer Instinct',2:'Killer Instinct 2'};
const CREDIT='UltraCombo and UltraCombo 2 are a separate program by thefixinhixon (MIT licence): native PC ports of the arcade games. KI Ultimate only starts your own copy.';
function load(){try{const s=JSON.parse(localStorage.getItem(STORE)||'{}');return {game:s.game===1?1:2,addr:typeof s.addr==='string'?s.addr:'',port:typeof s.port==='string'?s.port:''};}catch{return {game:2,addr:'',port:''};}}
function save(s){try{localStorage.setItem(STORE,JSON.stringify(s));}catch{}}
async function api(op,params,post){
 const url='/api/ultracombo/'+op+(params?'?'+new URLSearchParams(params):'');
 const r=await fetch(url,post?{method:'POST',headers:{'X-KI-Ultimate':'1'}}:{cache:'no-store'});
 if(r.status===404&&!r.headers.get('content-type')?.includes('json'))throw Error('nolauncher');
 return r.json();
}
class Online{
 constructor(mm){this.mm=mm;this.s=load();this.status=null;this.message='';}
 // ONLINE MATCHES
 open(selection=0){const mm=this.mm;this.closeEdit();mm.menu?.close();mm.menu=new KIMenu(mm.root,'ONLINE MATCHES',[
   {label:'Arcade Netplay',act:()=>this.arcade(),info:'The original arcade Killer Instinct or Killer Instinct 2 over rollback netplay, the same on both PCs: for serious, arcade-accurate matches. Launches UltraCombo, a separate program.\n\n'+CREDIT},
   {label:'Via UltraCombo by thefixinhixon',cls:'mi-sub ultracombo-credit',skip:true},
   {label:'Rift Invasion',act:()=>KIRift.openInvadeMenu(this.mm),info:'Step into another player’s Ultimate Ladder run. Costs a stake of '+KIRift.STAKE+' banked Rift Shards; win it back with a reward and a share of their shards at risk. Players with the most at risk come first. They cannot decline. Needs Rift Invasions on.'},
   {label:'Public Lobby',act:()=>this.lobby(),info:'Find a public Ultimate match or host one for anyone in the lobby to join.'},
   {label:'Team Elimination · Private Room',act:()=>this.teamRoom(),info:'Host a team match for a friend. Each fighter has one health bar.'},
   {label:'Watch Live Matches',act:()=>this.live(),info:'Watch a public match being played now, or paste a watch link from a friend. You see the fight about two seconds behind the players. You need the same version of KI Ultimate as they do.'},
   {label:'Host Private Room',act:async()=>{const menu=mm.menu;const relay=await KINetplayVersus.selectRelay();if(mm.menu===menu)location.assign('/?netplay&relay='+encodeURIComponent(relay));},info:'Opens a room for a friend over the internet: copy the invite from the panel at the top and send it to them. You pick fighters together, the host picks the stage, then best of 3 with rematches.\n\nThe first room after a quiet spell can take about a minute while the shared server wakes up. Both players need the same version of KI Ultimate and the same game data.\n\nThe shared server is a free account with limited monthly use: it runs the rooms and is only a fallback for matches that cannot connect directly. Please report connection problems and desyncs so it keeps working for everyone.'},
   {label:'Join Private Room',act:()=>this.edit('Paste the invite link your friend sent','',v=>location.assign(inviteURL(v)),v=>!!inviteURL(v)),info:'Paste the invite link from the host (Ctrl+V), then Enter. The link works even if the host’s KI Ultimate uses a different port from yours.'},
   {label:'Leaderboards',act:()=>this.boards(),info:'Rift captures and defenses, fastest Ultimate Ladder clears and Survival records from players everywhere, read from kiultimate.com, with your own place on each board. This PC shows your own records, also offline.'},
   {label:'Online Settings',act:()=>this.settings(),info:'Set your online name and choose whether to try a direct connection.'},
   {label:'Back',act:()=>mm.play(3)}],
  {cls:'online-matches-menu',page:10,onCancel:()=>{this.closeEdit();mm.play(3);}});
  mm.menu.i=selection;mm.menu.paint();}
 teamRoom(){
  const mm=this.mm;mm.menu?.close();
  mm.menu=new KIMenu(mm.root,'ONLINE TEAM ELIMINATION',[3,4,5].map(teamSize=>({
   label:teamSize+' Fighters Per Team',act:async()=>{const menu=mm.menu,relay=await KINetplayVersus.selectRelay();if(mm.menu===menu)location.assign('/?netplay&teamSize='+teamSize+'&relay='+encodeURIComponent(relay));}
  })),{onCancel:()=>this.open(4)});
 }
 // the in-game boards (js/ui/leaderboards.js), a main-menu screen in place of the menu
 boards(){const mm=this.mm;this.closeEdit();mm.menu?.close();mm.menu=new KILeaderboards.Boards(mm,{onBack:()=>this.open(8)});}
 settings(){const mm=this.mm,back=()=>this.open(9);this.closeEdit();mm.menu?.close();
  mm.menu=new KIMenu(mm.root,'ONLINE SETTINGS',[
   {label:()=> 'Online Name · '+(KINetplayName.get()||'Not set'),act:()=>this.edit('Your online name (up to 16 letters, digits, spaces, . _ -)',KINetplayName.get(),v=>{KINetplayName.set(v);this.settings();},v=>KINetplayName.clean(v)===v&&v.length>0),info:'The name your opponent sees in online rooms: character select, the set score and who won. There are no accounts, so it is only a label.'},
   {label:()=> 'Direct Connection (Beta) · '+(KINetplayDirectSetting.get()?'On':'Off'),adjust:()=>{KINetplayDirectSetting.set(!KINetplayDirectSetting.get());this.mm.menu.paint();},act:()=>{KINetplayDirectSetting.set(!KINetplayDirectSetting.get());this.mm.menu.paint();},info:'Beta. Online rooms try to connect the two PCs directly (peer to peer): lower lag, and the shared server only runs the room. When no direct path exists (some routers and mobile networks) or it drops mid-match, the room carries on through the shared server, so it is safe to leave on.\n\nA direct connection shows each player the other’s IP address, as in any peer-to-peer game. Turn it off to always use the shared server. The panel under the room shows Direct or Relay.'},
   {label:()=> 'Rift Invasions · '+(KIRift.enabled()?'On':'Off')+(KIRift.wallet().owed?' · Locked for '+KIRift.wallet().owed+' fights':''),adjust:()=>{KIRift.setEnabled(!KIRift.enabled());this.mm.menu.paint();},act:()=>{KIRift.setEnabled(!KIRift.enabled());this.mm.menu.paint();},info:'On: while you play an Ultimate Ladder run, online players (or CPU shadows) may invade it, and you cannot decline. Never on your rival or boss fights. You need this on to invade others. Off: nobody invades your runs and you cannot invade. After you invade, it stays on for your next '+KIRift.OWED+' ladder fights.'},
   {label:()=> 'Post Scores to Leaderboards · '+(KIPlayerKey.posting()?'On':'Off'),adjust:()=>{KIPlayerKey.setPosting(!KIPlayerKey.posting());this.mm.menu.paint();},act:()=>{KIPlayerKey.setPosting(!KIPlayerKey.posting());this.mm.menu.paint();},info:'On: your Ultimate Ladder clears, Survival runs, banked Rift Shards and Rift Invasion results go to the leaderboards on kiultimate.com under your online name. Off: they stay on this PC only.\n\nOnly your online name, fighter, score and date are shown. This PC keeps a player key so nobody else can post scores as you.'},
   {label:()=> 'Spectators · '+(KISpectate.setting.get()?'On':'Off'),adjust:()=>{KISpectate.setting.set(!KISpectate.setting.get());this.mm.menu.paint();},act:()=>{KISpectate.setting.set(!KISpectate.setting.get());this.mm.menu.paint();},info:'On: public matches you host appear under Watch Live Matches with both online names, and up to 8 people can watch. Off: nobody can watch them. Private rooms never appear there: they can only be watched by people you send the watch link to.'},
   {label:'Back to Online Matches',act:back}],
  {cls:'online-matches-menu',onCancel:back});}
 // The relay lists waiting public hosts. Joining still goes through the room WebSocket, which assigns the guest slot.
 async lobby(relay,selection=0){
  const mm=this.mm;
  let selectedRelay;
  const play=room=>{
   const q=new URLSearchParams({netplay:'',relay:selectedRelay,public:'1'});
   if(room){q.set('room',room.id);q.set('inputDelay',room.inputDelay);}
   location.assign('/?'+q);
  };
  const show=(rooms,status)=>{
   const items=[
    {label:'Host Public Match',act:()=>play(),disabled:!rooms,info:'Your online name appears while you wait for an opponent.'},
    {label:'Refresh Matches',act:()=>this.lobby(relay,1),info:status},
    ...(rooms||[]).map(room=>({
     label:(room.name||'Host')+' · '+room.id.slice(0,4).toUpperCase(),
     act:()=>play(room),info:'Join this host and go to character select.'
    })),
    {label:'Back to Online Matches',act:()=>this.open(3)}
   ];
   mm.menu?.close();
   const menu=mm.menu=new KIMenu(mm.root,'PUBLIC LOBBY',items,
    {cls:'online-matches-menu public-lobby',page:7,onCancel:()=>this.open(3),subtitle:status});
   if(!items[selection].disabled){menu.i=selection;menu.paint();}
   return menu;
  };
  const loading=show(null,'Looking for public matches…');
  try{
   selectedRelay=await KINetplayVersus.selectRelay(relay);
   const url=KINetplayVersus.relayOrigin(selectedRelay);
   url.protocol=url.protocol==='wss:'?'https:':'http:';
   url.pathname='/api/netplay/rooms';
   const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(90000)});
   if(!response.ok)throw Error('Lobby unavailable');
   const rooms=await response.json();
   if(!Array.isArray(rooms)||!rooms.every(room=>room&&typeof room.name==='string'&&room.name.length<=16&&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(room.id)&&Number.isInteger(room.inputDelay)&&
    room.inputDelay>=0&&room.inputDelay<=8))throw Error('Invalid public room list');
   if(mm.menu===loading&&loading.el.isConnected)show(rooms,rooms.length?
    rooms.length+(rooms.length===1?' match available':' matches available'):'No public matches waiting.');
  }catch{
   if(mm.menu===loading&&loading.el.isConnected)show(null,'Could not load public matches. Choose Refresh Matches to try again.');
  }
 }
 // Public matches being played now (js/netplay/spectate.js)
 async live(selection=0){
  const mm=this.mm;this.closeEdit();
  const show=(matches,status)=>{
   mm.menu?.close();
   const menu=mm.menu=new KIMenu(mm.root,'WATCH LIVE MATCHES',[
    {label:'Refresh',act:()=>this.live(),info:status},
    ...(matches||[]).map(m=>({label:(m.names[0]||'P1')+' vs '+(m.names[1]||'P2'),disabled:m.full,
     act:()=>location.assign(KISpectate.link(m.id)),info:m.full?'This match has as many spectators as it can take.':m.watching?m.watching+' watching now.':'Nobody is watching yet.'})),
    {label:'Paste a Watch Link',act:()=>this.edit('Paste the watch link your friend sent','',v=>location.assign(KISpectate.linkFrom(v)),v=>!!KISpectate.linkFrom(v)),info:'Paste the link (Ctrl+V), then Enter. The host gets it from Copy watch link, in the panel at the bottom of an online room.'},
    {label:'Back to Online Matches',act:()=>this.open(4)}
   ],{cls:'online-matches-menu public-lobby',page:7,onCancel:()=>this.open(4),subtitle:status});
   menu.i=selection;menu.paint();return menu;
  };
  const loading=show(null,'Looking for live matches…');
  let matches=null,status='Could not load live matches. Choose Refresh to try again.';
  try{matches=await KISpectate.list();status=matches.length?matches.length+(matches.length===1?' live match':' live matches'):'No public matches are being played right now.';}catch{}
  if(mm.menu===loading&&loading.el.isConnected)show(matches,status);
 }
 // Arcade Netplay: game, host, join, plus finding / getting UltraCombo
 arcade(selection=0){const mm=this.mm,s=this.s;this.closeEdit();mm.menu?.close();
  const status=()=>this.status===null?'Looking for UltraCombo…':this.status.error==='nolauncher'?'The KI Ultimate server running this page is out of date or missing: choose Restart Server, or close its window and run "Play KI Ultimate.bat" again.':this.status.found?'UltraCombo found: '+this.status.path:'UltraCombo not found. Choose Get UltraCombo, then Find UltraCombo (or put its folder next to ki-ultimate).';
  const info=extra=>()=>[this.message,status(),extra].filter(Boolean).join('\n\n');
  const flip=()=>{s.game=3-s.game;save(s);};
  mm.menu=new KIMenu(mm.root,'ARCADE NETPLAY',[
   {label:()=> 'Game · < '+NAMES[s.game]+' >',adjust:flip,act:()=>{flip();mm.menu.paint();},info:info('Left / Right: Killer Instinct or Killer Instinct 2. Both players need the same game, version, ROMs and disk image: UltraCombo checks when you connect.')},
   {label:()=> 'Host a Game'+(s.port?' · Port '+s.port:''),act:()=>this.launch('host'),info:info('Starts UltraCombo hosting. Your UDP port (default 7845, set below or in UltraCombo’s ki1.ini / ki2.ini) must be reachable: forward it on your router, or both use a VPN such as Tailscale or ZeroTier. Then tell your opponent your address.')},
   {label:()=> 'Join · '+(s.addr||'Enter Address'),act:()=>this.edit('Host address (IP or name, optional :port)',s.addr,v=>{s.addr=v;save(s);this.launch('join');},v=>/^(\[[0-9A-Fa-f:.]{2,45}\]|[A-Za-z0-9][A-Za-z0-9.\-]{0,252})(:\d{1,5})?$/.test(v)),info:info('Type the host’s address and press Enter to connect. When the other player connects, both games restart at the title screen.')},
   {label:()=> 'Host Port · '+(s.port||'Default'),act:()=>this.edit('UDP port to host on (blank = UltraCombo’s setting, default 7845)',s.port,v=>{s.port=v;save(s);this.arcade(2);},v=>v===''||(/^\d{1,5}$/.test(v)&&+v>0&&+v<65536)),info:info('Only needed if you host on a port other than UltraCombo’s own setting.')},
   {label:'Open UltraCombo',act:()=>this.launch('open'),info:info('Starts UltraCombo on its title screen. Its own Menu > Netplay works too.')},
   {label:'Find UltraCombo',act:()=>this.browse(),info:info('Opens a Windows file window: go to your UltraCombo folder and pick UltraCombo.exe. Saved in ki-ultimate/ultracombo-path.txt.')},
   {label:'Restart Server',act:()=>this.restart(),info:info('If hosting, joining or Find UltraCombo stops working, this restarts the KI Ultimate server (its window closes and a new one opens). The game stays where it is.')},
   {label:'Get UltraCombo',act:()=>{window.open(RELEASES,'_blank','noopener');this.message='Opened the UltraCombo releases page in your browser. You need your own copies of the arcade game files (see its README).';},info:info(CREDIT+' Opens its GitHub releases page.')},
   {label:'Back',act:()=>this.open(0)}],{cls:'online-netplay',page:10,onCancel:()=>{this.message='';this.open(0);}});
  mm.menu.i=selection;mm.menu.paint();
  if(this.status===null)this.refresh();}
 async refresh(){try{this.status=await api('status');}catch(e){this.status={found:false,error:e.message==='nolauncher'?'nolauncher':'offline'};if(this.status.error==='offline')this.status.error='nolauncher';}this.mm.menu?.paint();}
 async launch(mode){const s=this.s;if(this.status&&!this.status.found&&this.status.error!=='nolauncher'){this.message='UltraCombo isn’t set up yet: use Get UltraCombo, then Find UltraCombo.';return;}
  const params={game:'ki'+s.game,mode};if(mode==='join')params.addr=s.addr;if(mode==='host'&&s.port)params.port=s.port;
  this.message='Starting UltraCombo…';this.mm.menu?.paint();
  try{const r=await api('launch',params,true);
   this.message=!r.ok?'Could not start UltraCombo: '+r.error+(r.error==='UltraCombo not found.'?'':' If this keeps happening, choose Restart Server.'):mode==='host'?'UltraCombo started, hosting '+NAMES[s.game]+' on UDP port '+(s.port||'7845 (or the port in its .ini)')+'. Tell your opponent your address.':mode==='join'?'UltraCombo started, joining '+s.addr+'.':'UltraCombo started.';
  }catch(e){this.message=e.message==='nolauncher'?'The KI Ultimate server running this page is out of date or missing: choose Restart Server, or close its window and run "Play KI Ultimate.bat" again.':'Could not reach the KI Ultimate server. Choose Restart Server, or run "Play KI Ultimate.bat".';}this.mm.menu?.paint();}
 // Restart Server (serve.ps1 /api/server/restart): the server opens a fresh copy of itself and exits; wait until it
 // answers again. A server from before 2026-11-12 has no restart and gets the manual instructions.
 async restart(){if(this.restarting)return;this.restarting=true;const paint=()=>this.mm.menu?.paint(),wait=ms=>new Promise(r=>setTimeout(r,ms));
  this.message='Restarting the KI Ultimate server…';paint();
  try{const r=await fetch('/api/server/restart',{method:'POST',headers:{'X-KI-Ultimate':'1'}});
   if(!r.headers.get('content-type')?.includes('json')||!(await r.json()).ok){this.message='This server is too old to restart itself: close its window and run "Play KI Ultimate.bat" again (only needed once).';this.restarting=false;paint();return;}
  }catch{this.message='Could not reach the KI Ultimate server: run "Play KI Ultimate.bat" to start it.';this.restarting=false;paint();return;}
  await wait(2000);
  for(let i=0;i<40;i++){try{this.status=await api('status');this.message='KI Ultimate server restarted.';this.restarting=false;paint();return;}catch{}await wait(500);}
  this.message='The server did not come back: run "Play KI Ultimate.bat" to start it.';this.restarting=false;paint();}
 // Windows' Open window, shown by the local server (serve.ps1 /api/ultracombo/browse); typed entry if that fails
 async browse(){this.message='A file window is open: pick UltraCombo.exe (it may be behind this window).';this.mm.menu?.paint();
  try{const r=await api('browse',null,true);if(r.ok){this.status=r;this.message='UltraCombo location saved.';}else this.message=r.cancelled?'':r.error||'Could not set the location.';this.mm.menu?.paint();}
  catch(e){if(e.message==='nolauncher'){this.message='The KI Ultimate server running this page is out of date or missing: choose Restart Server, or close its window and run "Play KI Ultimate.bat" again.';this.mm.menu?.paint();return;}
   this.message='';this.edit('Full path to UltraCombo.exe (or its folder)',this.status?.path||'',v=>this.setPath(v));}}
 async setPath(v){try{const r=await api('path',{p:v},true);if(r.ok){this.status=r;this.message='UltraCombo location saved.';}else this.message=r.error||'No UltraCombo.exe there.';}catch{this.message='Could not reach the KI Ultimate launcher.';}this.arcade(5);}
 // one-line text entry over the menu: Enter saves (if valid), Esc cancels. Game input ignores keys while it has focus.
 edit(label,value,done,valid=()=>true){this.closeEdit();const box=this.box=document.createElement('div');box.className='online-edit';
  box.innerHTML='<label><span></span><input type="text" spellcheck="false" autocomplete="off" maxlength="300"></label><p>Enter to save · Esc to cancel</p>';
  box.querySelector('span').textContent=label;const input=box.querySelector('input');input.value=value;this.mm.root.appendChild(box);input.focus();input.select();
  input.addEventListener('keydown',e=>{e.stopPropagation();
   if(e.key==='Escape'){e.preventDefault();this.closeEdit();}
   else if(e.key==='Enter'){e.preventDefault();const v=input.value.trim();if(!valid(v)){box.classList.remove('bad');void box.offsetWidth;box.classList.add('bad');return;}this.closeEdit();done(v);}});
  input.addEventListener('blur',()=>setTimeout(()=>{if(this.box===box&&document.activeElement!==input)this.closeEdit();},0));}
 closeEdit(){const b=this.box;this.box=null;b?.remove();if(this.mm.menu){this.mm.menu.prev=0xFFFF;this.mm.menu.paint();}}
}
globalThis.KIOnlineMatches={Online,RELEASES};
})();
