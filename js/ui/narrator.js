// Screen reader (Options › Settings › Accessibility › Screen Reader), in the spirit of console fighting-game narration:
// every menu reads its title, the highlighted item, its setting, "unavailable" when greyed out, its place in the list and
// then its description; character select reads the fighter under each cursor, the colour list and who is ready; stage
// select the stage; the ladder screens their next opponent; fights the matchup, lost life bars and the result.
// Hotkeys (keyboard, anywhere): Ctrl+Alt+N turns the screen reader on / off, F2 repeats the last thing said, F3 reads the
// fight status (life bars, health, clock), F4 reads the whole screen's text, Shift+F4 stops speaking.
// Controller (any pad; X is the west face button, Square on PlayStation): LT + X stops the narrator and pressing it again
// restarts it (re-reading the screen); RT + X skips the line being read; LT + RT + X is the panic button: all sound muted,
// again to unmute. While a chord is held that player's buttons do not reach the game. The chords work only while the
// narrator is on (unmuting excepted).
//
// Output: 'voice' speaks with the browser's own text-to-speech (speechSynthesis; the voice, rate and volume are
// settings); 'reader' only writes each line to a hidden aria-live region, for players running their own screen reader
// (NVDA, Narrator, JAWS, VoiceOver), which then speaks it in its own voice.
//
// Custom narration (voice output): Custom Characters and Stages/Narration/narration.json maps phrases to recordings,
//   {"version":1, "clips":{"Main Menu":"menu/main menu.ogg", "Jago":"names/jago.wav", "On":"words/on.ogg", ...}}
// (files beside narration.json; wav, ogg, mp3, flac, m4a, webm). Every line is said in parts (a menu item is its label,
// its setting, "3 of 7", its description ...); each part plays its recording when one is mapped, matched ignoring case
// and punctuation, else the part's own comma-separated pieces are tried, else text-to-speech says it. Options › ... ›
// Screen Reader › Export Narration Phrases downloads a narration.json of every part said so far (recordings already
// mapped kept, the rest blank) to fill in.
(function(){
 'use strict';
 const KEY='kiu.narrator',DIR='Custom Characters and Stages/Narration/',TYPES=/\.(wav|ogg|mp3|flac|m4a|webm)$/i;
 const DEFAULTS={enabled:false,output:'voice',voice:'',rate:1,volume:1,descriptions:true,positions:true,prompts:true,duck:true,hits:'all'};
 const load=()=>{try{return {...DEFAULTS,...JSON.parse(localStorage.getItem(KEY)||'{}')};}catch{return {...DEFAULTS};}};
 const cfg=load();
 const store=()=>{try{localStorage.setItem(KEY,JSON.stringify(cfg));}catch{}};
 const synth=typeof speechSynthesis!=='undefined'?speechSynthesis:null;
 // text as it should be heard: menu arrows / bullets out, "·" as a pause, whitespace collapsed
 const clean=t=>String(t??'').replace(/[◀▶▲▼◄►←→↑↓≡•<>]/g,' ').replace(/\s*·\s*/g,', ').replace(/\s*[|/]\s*(?=\D)/g,', ').replace(/\s+/g,' ').replace(/^[\s,]+|[\s,]+$/g,'').replace(/(,\s*)+/g,', ');
 const keyOf=t=>clean(t).toLowerCase().replace(/[^a-z0-9%]+/g,' ').trim();
 // ---- custom recordings ----
 let clips=new Map(),clipsLoaded=null;const heard=new Map();   // key -> file; key -> phrase as first said
 function loadClips(){return clipsLoaded||=fetch(DIR+'narration.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
  const m=new Map();for(const [phrase,file]of Object.entries(j?.clips||{}))if(typeof file==='string'&&TYPES.test(file)&&!/^[\\/]|\.\.|:/.test(file))m.set(keyOf(phrase),file.replace(/\\/g,'/'));clips=m;}).catch(()=>{});}
 const clipFor=t=>clips.get(keyOf(t));
 // ---- output ----
 let live=null,queue=[],playing=null,last=[],timer=0;
 function region(){if(live?.isConnected)return live;live=document.createElement('div');live.id='kiu-narration';live.setAttribute('aria-live','assertive');live.setAttribute('role','status');
  live.style.cssText='position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden';document.body.appendChild(live);return live;}
 function voiceObj(){const list=synth?.getVoices()||[];return list.find(v=>v.name===cfg.voice)||list.find(v=>v.default)||list[0]||null;}
 // Narrator Ducks All Sounds: the game bus (main.js KIAudioBus) dips while the voice is talking and comes back a moment
 // after the last line, so a run of lines does not pump the music between them
 let ducked=false,unduckTimer=0;
 function duck(on){clearTimeout(unduckTimer);const bus=globalThis.KIAudioBus;if(!bus)return;
  if(on&&cfg.duck&&cfg.output==='voice'){if(!ducked){ducked=true;bus.duck(true);}return;}
  if(ducked)unduckTimer=setTimeout(()=>{ducked=false;bus.duck(false);},on?0:350);}
 function stop(){queue=[];clearTimeout(timer);if(playing?.audio){playing.audio.pause();playing.audio.onended=null;}playing=null;try{synth?.cancel();}catch{}duck(false);}
 // the parts of a line become output items: a recording, text, or a pause (ms)
 function items(parts){const out=[];for(const p of parts){if(typeof p==='number'){out.push({pause:p});continue;}const text=clean(p);if(!text)continue;for(const t of [text,...(text.includes(',')?text.split(/,\s*/):[])])heard.has(keyOf(t))||heard.set(keyOf(t),t);
   const file=clipFor(text);if(file){out.push({file});continue;}
   const pieces=text.split(/,\s*/);if(pieces.length>1&&pieces.some(clipFor)){for(const piece of pieces){heard.has(keyOf(piece))||heard.set(keyOf(piece),piece);const f=clipFor(piece);out.push(f?{file:f}:{text:piece});}continue;}
   const prev=out[out.length-1];if(prev?.text)prev.text+=', '+text;else out.push({text});}
  return out;}
 // text for the voice: button letters said as buttons ("Press A to fight" -> "Press the A button to fight"; a lone A is
 // otherwise the word "a"), ALL-CAPS words softened (some voices spell them out), KI1 / KI2 as letters
 const speakable=t=>t.replace(/\b([Pp]ress|[Hh]old|[Tt]ap|PRESS|HOLD|TAP)( the)? ([ABXY])\b(?! button)/g,(m,v,the,k)=>v+' the '+k+' button')   // a capital letter only: "hold a defeated..." stays as it is
  .replace(/\b[A-Z]{3,}\b/g,w=>/^(CPU|HUD|SNES|PSA|FBI|EPA|ATF)$/.test(w)?w:w[0]+w.slice(1).toLowerCase()).replace(/\bKI ?([12])\b/g,'K I $1')
  .replace(/\b(Fulgore|Jago|Glacius|Riptor|Eyedol|Gargos)\b/gi,w=>SAY_AS[w.toLowerCase()]);
 // fighters' names spelled the way they are said (voice only; the reader output keeps the real spelling). Eyedol is
 // "Idol" and Gargos "Gar-goes" every time (voices otherwise vary). Hyphenated, so the voice runs each
 // together as one word instead of separate stilted ones.
 const SAY_AS={fulgore:'Full-gore',jago:'Jay-go',glacius:'Glacious',riptor:'Rip-tore',eyedol:'Idol',gargos:'Gar-goes'};
 function next(){playing=null;const it=queue.shift();if(!it){duck(false);return;}duck(true);current=it.line;
  if(it.pause){timer=setTimeout(next,it.pause);playing={pause:true};return;}
  if(it.file){const audio=new Audio(DIR+it.file.split('/').map(encodeURIComponent).join('/')),bus=globalThis.KIAudioBus;
   try{if(bus)bus.ctx.createMediaElementSource(audio).connect(bus.narrator);}catch{}   // recordings play on the narrator bus
   audio.volume=Math.max(0,Math.min(1,cfg.volume));playing={audio};audio.onended=next;audio.onerror=next;audio.play().catch(next);return;}
  if(!synth){next();return;}
  const u=new SpeechSynthesisUtterance(speakable(it.text)),v=voiceObj();if(v){u.voice=v;u.lang=v.lang;}u.rate=cfg.rate;u.volume=cfg.volume;playing={u};
  u.onend=()=>{if(playing?.u===u)next();};u.onerror=()=>{if(playing?.u===u)next();};synth.speak(u);}
 // say(parts, {queue}): parts is a string or a list of strings and pause lengths (ms). A new line interrupts the old one
 // unless queue is set.
 // claim(tag): something that must be heard now (the Blitz code entry) holds the voice; other lines are dropped until
 // release(tag), except ones passed {owner: tag} or forced (the player asked: F3, F4, X for stats)
 let owner=null;function claim(tag){owner=tag;}function release(tag){if(owner===tag)owner=null;}
 let lineSeq=0,current=0,suspended=false,muted=false,lastMenu=null;
 function say(parts,{queue:add=false,force=false,owner:by=null,system=false}={}){
  if(suspended&&!system)return;if(!cfg.enabled&&!force&&!system)return;if(owner&&by!==owner&&!force)return;parts=(Array.isArray(parts)?parts:[parts]).filter(p=>p!==null&&p!==undefined&&p!=='');if(!parts.length)return;
  if(!add)last=parts;else last=last.concat(parts);
  parts=parts.map(p=>typeof p==='string'?KIInput.spokenCallouts(p):p);
  if(cfg.output==='reader'){const r=region(),text=parts.filter(p=>typeof p!=='number').map(clean).filter(Boolean).join('. ');parts.forEach(p=>typeof p!=='number'&&heard.set(keyOf(p),clean(p)));
   if(add&&r.textContent)r.textContent+=' '+text;else{r.textContent='';setTimeout(()=>{r.textContent=text;},30);}return;}
  if(!add)stop();const line=++lineSeq;queue.push(...items(parts).map(it=>({...it,line})));if(!playing)next();}
 // ---- menus (KIMenu calls onPaint after every paint) ----
 let screenAt=0;const screenSaid=()=>{screenAt=performance.now();};
 let menuState={menu:null,title:'',source:'',i:-1,label:'',at:0},lastHead='';
 const menuTitle=m=>clean(m.el?.querySelector('.mt')?.textContent||'');
 // the title in English (the source text under any translation): a menu rebuilt in another language is the same screen
 const menuSource=m=>{const el=m.el?.querySelector('.mt');return clean((el&&globalThis.KILang?.source?KILang.source(el):'')||el?.textContent||'');};
 function rowText(m,k){const r=m.rows?.[k];if(!r)return '';const it=m.items[k];if(typeof it.speak==='function')return clean(it.speak());   // a row's words for the voice (the Language row says its language in English)
  return clean(r.getAttribute('aria-label')||r.textContent||(typeof it.label==='function'?it.label():it.label));}
 function describeItem(m){const k=m.i,it=m.items[k];if(!it)return [];const parts=[];
  let head='';for(let j=k-1;j>=0;j--){if(m.items[j].skip&&m.items[j].cls?.includes('mi-head')){head=rowText(m,j);break;}if(!m.items[j].skip)continue;}
  if(head&&head!==lastHead)parts.push(head);lastHead=head;
  parts.push(rowText(m,k));if(it.disabled)parts.push('unavailable');
  if(cfg.positions){const live=m.items.filter(x=>!x.skip),n=live.indexOf(it);if(live.length>1&&n>=0)parts.push((n+1)+' of '+live.length);}
  if(cfg.descriptions){const d=typeof it.desc==='function'?it.desc():it.desc||it.info;if(d)parts.push(500,clean(typeof d==='function'?d():d));}
  return parts;}
 // paints are gathered for a moment: a menu built and then moved to its starting row is read once, at that row
 let pending=null;
 function onPaint(m){lastMenu=m;if(!cfg.enabled)return;if(!pending)setTimeout(()=>{const p=pending;pending=null;if(p?.el?.isConnected)readMenu(p);},40);pending=m;}
 function readMenu(m){const now=performance.now(),title=menuTitle(m),source=menuSource(m),label=rowText(m,m.i),s=menuState;
  if(m!==s.menu){const same=source===s.source&&now-s.at<1500&&m.i===s.i;   // a menu rebuilt in place (a setting toggled, the language changed) is not a new screen
   menuState={menu:m,title,source,i:m.i,label,at:now};if(same){if(label!==s.label)say(label);return;}
   lastHead='';const sub=clean(m.subtitle||m.el?.querySelector('.menu-subtitle')?.textContent||'');say([title,sub,...describeItem(m)],{queue:now-screenAt<800});return;}
  if(m.i!==s.i){s.i=m.i;s.label=label;s.at=now;say(describeItem(m));return;}
  if(label!==s.label){s.label=label;s.at=now;say(label);}}   // the item's setting changed (Left / Right)
 // ---- screens (polled each frame from main.js) ----
 let screen=null,watch=null;
 const gameTag=ch=>ch?.id?KIRoster.gameTag(ch):ch?(ch.game===1?'KI1':ch.game===2?'KI2':''):'';
 const nameOf=ch=>ch?ch.name+(ch.game===1||ch.game===2?', '+gameTag(ch):''):'';
 function selectWatch(sc){const snap=()=>sc.side.map((s,i)=>{const shown=s.active||(i===1&&sc.side[0].locked&&!sc.solo);if(!shown)return null;const ch=sc.charAt(s.cur);
   const banks=s.stage===1&&ch?sc.banks(i):null,bank=banks?.[s.bank||0],e=bank?.entries[s.slot];
   return {stage:s.stage,ch:ch?.id||null,name:ch?nameOf(ch):'Random',bank:bank?.name||'',banks:banks?.length||0,color:e?e.label:'',locked:!!e?.locked};});
  let prev=snap();const who=i=>sc.solo?'':'Player '+(i+1)+', ';
  say(['Character select',sc.solo?'Pick your fighter':'Player 1, pick your fighter',...(prev[0]?[prev[0].name]:[])]);
  return ()=>{if(sc.difficultyMenu||sc.textureMenu||sc.optionsMenu)return;const now=snap();
   now.forEach((n,i)=>{const p=prev[i];if(!n){return;}
    if(!p&&i===1&&!sc.side[1].active&&sc.side[0].stage!==2)return;
    if(!p){say(sc.side[i].active?['Player '+(i+1)+' joined',n.name]:['Pick the opponent',n.name],{queue:true});return;}
    if(n.stage===0&&p.stage===0&&n.ch!==p.ch)say(who(i)?[who(i)+n.name]:n.name);
    else if(n.stage===1&&p.stage!==1)say([who(i)+n.name,'Pick a colour',n.banks>1?n.bank+', left and right change bank':'',n.color,n.locked?'locked':'']);
    else if(n.stage===1&&(n.bank!==p.bank))say([n.bank+' bank',n.color,n.locked?'locked':'']);
    else if(n.stage===1&&n.color!==p.color)say([n.color,n.locked?'locked':'']);
    else if(n.stage===2&&p.stage!==2){n.color=p.color;say([who(i)+n.name+(n.color?', '+n.color:''),'ready'],{queue:true});}
    else if(n.stage===2)n.color=p.color;
    else if(n.stage===0&&p.stage===1)say([who(i)+'back to fighters',n.name]);});
   if(sc.vsAt&&!watch.vs){watch.vs=true;const a=sc.charAt(sc.side[0].cur),b=sc.charAt(sc.side[1].cur);if(a&&b)say([a.name+' versus '+b.name]);}
   prev=now;};}
 function stageWatch(sc){let i=-1;say(['Stage select']);
  return ()=>{if(sc.i===i)return;const first=i<0;i=sc.i;const s=sc.list[i];if(!s)return;say([s.name,cfg.positions?(i+1)+' of '+sc.list.length:''],{queue:first});};}
 // Ultimate Ladder: the tower (fight n of N, the matchup, the time stream and the Fracture story between fights) and the
 // results; text is read from the screen as drawn, so story lines and labels stay as the ladder writes them
 function ladderWatch(sc){let shown='';const q=c=>sc.root?.querySelector(c),txt=c=>clean(q(c)?.textContent||'');
  return ()=>{const r=sc.run,c=r?.current,key=(sc.view||'')+':'+(c?.id||'')+':'+(r?.rung??'')+':'+(sc.root?.dataset.view||'');if(key===shown)return;shown=key;
   if(q('.ul-results')){screenSaid();say(['Ladder cleared',...[...sc.root.querySelectorAll('.ul-sub,.ul-stats,.ul-rewards > div')].map(e=>clean(e.innerText||e.textContent))]);return;}
   const ch=c&&KIRoster.cast.find(x=>x.id===c.id),me=r?.player?.char;
   const story=q('.ul-story'),storyText=story?clean([...story.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ')):'';
   const rift=q('.ul-rift'),riftText=rift?clean([...rift.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ')):'';
   screenSaid();say(['Ultimate Ladder',txt('.ul-info b'),txt('.ul-kind'),me&&ch?me.name+' versus '+ch.name:'',txt('.ul-opp small'),txt('.ul-foot'),
    riftText?riftText.replace(/^time stream,?/i,'Time stream, '):'',400,storyText?'Story. '+storyText:'',400,story?'Press A to fight':'']);};}
 const REASON={ko:'K O','no-mercy':'No Mercy',humiliation:'Humiliation','ring-out':'Ring out','double-ko':'Double K O','boss-defeat':'Defeated'};
 // Announce Number Of Hits: a named combo's hit count, said once the announcer has called the combo (native-test.js).
 // '12 hits' for the only human player; with two humans, or for the CPU, the fighter is named first.
 function comboHits(sc,side,count,ultra){const mode=cfg.hits===true?'all':cfg.hits;   // 'all' | '12' (12 hits and up) | 'off' (old saves: true / false)
  if(!cfg.enabled||!mode||mode==='off'||!count||(mode==='12'&&count<12))return;const humans=(sc.pick||[]).filter(p=>p&&!p.cpu).length,mine=!sc.pick?.[side]?.cpu&&humans<2;
  setTimeout(()=>{if(globalThis.__app?.screen===sc)say((mine?'':fightName(sc,side)+', ')+count+' hits'+(ultra?', ultra':''),{queue:true});},1100);}
 function fightName(sc,i){const p=sc.pick?.[i],ch=p?.char;return ch?(p.rival?'Shadow '+ch.name:ch.name):'Player '+(i+1);}
 // the matchup waits a moment after the world exists: Versus starts the world in Training and switches to the match
 // End-of-match stats (the results cards under the post-match menu): once they show, the prompt; X (pad X / P1 J, the
 // SNES Y role) or F3 reads both players' cards from the same numbers the cards show
 const STATS=[['score','Score'],['damage','Damage'],['combos','Combos'],['bestHits','Best combo'],['bestDamage','Best damage'],['manual','Manual'],['auto','Auto'],['juggle','Juggle']];
 function statsShown(sc){return !!sc?.postFight&&!sc.postFight.hidden&&sc.world?.match?.phase==='over';}
 function matchStats(sc){if(globalThis.KINerdStats?.isOpen(sc)){say(KINerdStats.spoken(sc),{force:true});return;}const w=sc.world,stats=w.stats?.snapshot(w.actors)||[];
  say(stats.map((st,i)=>['Player '+(i+1)+', '+fightName(sc,i),...STATS.map(([k,label])=>{const v=k==='damage'||k==='bestDamage'?Math.round((st?.[k]||0)/256*10)/10:st?.[k]||0;return label+' '+v;})]).flat(),{force:true});}
 function fightWatch(sc){let intro=false,phase='',breaks=0,seen=0,training=null,statsPrompt=false,prevPad=0;
  return pads=>{const w=sc.world,m=w?.match;if(!m)return;
   const shown=statsShown(sc);if(shown&&!statsPrompt){statsPrompt=true;setTimeout(()=>{if(statsShown(sc))say('Press the X button to read your match stats',{queue:true});},1500);}   // after the post-match menu has been read
   if(!shown)statsPrompt=false;
   const pad=(pads?.[0]|pads?.[1])||0,X=globalThis.KIInput?.BTN.Y||0;if(shown&&X&&(pad&X)&&!(prevPad&X))matchStats(sc);prevPad=pad;
   // the Ultimate Ladder's rival challenge card on the post-match menu
   const card=sc.root?.querySelector('.ul-challenge:not([data-narrated])');if(card){card.dataset.narrated='1';say([...card.children].map(e=>clean(e.textContent)),{queue:true});}
   // Blitz codes in effect (entered on the VS screen): each one's name and what it does, after Match start
   const blitz=()=>(sc.blitzCodes||[]).flatMap(c=>[300,'Blitz code, '+c.name+'. '+c.info]);
   if(training===true&&!w.training&&intro)say(['Match start',...blitz()]);training=w.training;
   // a match warms up in training mode for a moment before it starts: only Training mode itself is announced as Training
   const trainingMode=sc.app?.mode==='training';
   // the fighters and stage were read on the select screens, so the opening only says Training or the Blitz codes in effect
   if(!intro&&sc.actors?.length===2&&++seen>20&&(trainingMode||!w.training)){intro=true;say(w.training?['Training']:blitz());}
   if(m.breaking?.length>breaks){for(const side of m.breaking.slice(breaks))say(fightName(sc,side)+' loses a life bar',{queue:true});}breaks=m.breaking?.length||0;
   if(m.phase!==phase){const was=phase;phase=m.phase;
    if((phase==='finish'||phase==='over')&&was!=='finish'&&was!=='over'&&!w.training){const r=REASON[m.reason]||'';
     say(m.winner===null?['Draw',r]:[fightName(sc,m.winner)+' wins',r],{queue:true});}}};}
 function fightStatus(){const sc=globalThis.__app?.screen,w=sc?.world,m=w?.match;if(statsShown(sc))return matchStats(sc);if(!m||!sc.actors?.length)return say('No fight in progress',{force:true});
  const label=key=>globalThis.KILang?.t(key)??key;
  const parts=sc.actors.slice(0,2).flatMap((a,i)=>{
   const hp=Math.max(0,Math.min(120,a.read(0x54,2)/256)),bars=a.read(0x8F)?1:2,game=a.definition.game,type=a.read(0xBC)||a.read(0);
   const status=[fightName(sc,i)+', '+bars+(bars===1?' bar, ':' bars, ')+Math.round(hp/120*100)+' percent'];
   if(game===2)status.push(label('Super')+' '+Math.round(Math.min(192,a.read(-0x1FB))/192*100)+'%');
   if(type===3)status.push(label('Skulls')+' '+a.read(game===1?0xBB:0xF3));
   else if(game===1&&type!==11&&(!a.noShadowMoves||sc.pick?.[i]?.char.breakerPips))status.push(label('Shadow Pips')+' '+a.read(0xBB));
   return status;
  });
  if(Number.isFinite(m.remaining)&&!w.training)parts.push('Time '+Math.ceil(m.remaining/60));say(parts,{force:true});}
 function readScreen(){const ui=globalThis.__app?.ui;if(!ui)return;const text=(ui.innerText||'').split('\n').map(clean).filter(Boolean);
  const canvas=[...ui.querySelectorAll('[aria-label]')].filter(e=>!e.textContent.trim()&&e.offsetParent!==null).map(e=>clean(e.getAttribute('aria-label')));
  say([...canvas,...text].slice(0,60).length?[...canvas,...text].slice(0,60):['Nothing to read'],{force:true});}
 // Button prompts: the on-screen button legends (KIMenu.footer: A Select, B Back ...) and hints with button badges (Press
 // (Y) for options), read once a screen has been announced; the title screen's Press A to Continue when it appears.
 const KEYNAME={a:'A button',b:'B button',x:'X button',y:'Y button',start:'Start',lb:'L B',rb:'R B'};
 const footerKey=k=>k?.dataset.uiButtonStyle&&k.dataset.uiButtonStyle!=='xbox'?k.getAttribute('aria-label'):KEYNAME[[...(k?.classList||[])][0]]||clean(k?.textContent||'');
 function promptText(el){let out='';for(const n of el.childNodes){if(n.nodeType===3)out+=n.textContent;else if(n.nodeType===1){if(n.classList.contains('xbox-button'))out+=' '+(n.dataset.uiButtonStyle==='xbox'?'the ':'')+(n.getAttribute('aria-label')||n.textContent).replace(/^xbox\s*/i,'')+(n.dataset.uiButtonStyle==='xbox'?' button ':' ');else if(n.tagName!=='SMALL')out+=' '+promptText(n)+' ';}}return clean(out.replace(/the the/g,'the'));}
 function prompts(root){if(!root)return [];const seen=new Set(),out=[];
  for(const b of root.querySelectorAll('.ui-foot:not(.fight-foot) button, .mm-foot button')){if(!b.offsetParent)continue;const k=b.querySelector('b'),key=footerKey(k);out.push(key+', '+clean([...b.childNodes].filter(n=>n!==k).map(n=>n.textContent).join('')));}
  for(const x of root.querySelectorAll('.xbox-button')){const host=x.parentElement;if(!host||seen.has(host)||!host.offsetParent||host.closest('.menu'))continue;seen.add(host);out.push(promptText(host));}
  return out.filter(Boolean);}
 let promptTimer=0;
 function readPrompts(app,sc){clearTimeout(promptTimer);if(!cfg.prompts)return;promptTimer=setTimeout(()=>{if(app.screen!==sc)return;const p=prompts(app.ui);if(p.length)say(['Buttons',...p],{queue:true});},900);}
 // ---- controller chords (main.js calls chords before the screen steps, so the chord's buttons can be held back) ----
 // skip: the line being read (one say: a menu item with its description, a story page ...) ends; the next line plays
 function skipLine(){if(!playing&&!queue.length)return;const l=current;queue=queue.filter(it=>it.line!==l);clearTimeout(timer);
  if(playing?.audio){playing.audio.onended=null;playing.audio.pause();}playing=null;try{synth?.cancel();}catch{}next();}
 // stop / restart: stopped, nothing is said (a screen reader stuck on something stops at once); restarted, every screen
 // watcher starts over and the current screen and menu are read again
 function restart(){suspended=false;owner=null;screen=null;watch=null;menuState={menu:null,title:'',i:-1,label:'',at:0};say('Narrator restarted',{system:true});
  setTimeout(()=>{if(lastMenu?.el?.isConnected){screenSaid();readMenu(lastMenu);}},60);}
 function toggleStop(){if(suspended){restart();return;}stop();say('Narrator stopped. L T and X again to restart',{system:true});suspended=true;}
 // panic: every sound off (the output stage after the game and narrator buses), the narrator stopped; again to undo
 function panic(){muted=!muted;const bus=globalThis.KIAudioBus;if(bus){const g=bus.out.gain,t=bus.ctx.currentTime;g.cancelScheduledValues(t);g.setValueAtTime(muted?0:1,t);}
  if(muted){stop();suspended=true;}else if(cfg.enabled)restart();else suspended=false;}
 const chordPrev=new Map();
 function chords(app,pads){const list=navigator.getGamepads?[...navigator.getGamepads()].filter(p=>p?.connected):[];if(!list.length)return;
  const on=(gp,i)=>{const b=gp.buttons[i];return !!b&&(b.pressed||b.value>.5);},players=app.input?.players?.()||[];
  for(const gp of list){const lt=on(gp,6),rt=on(gp,7),x=on(gp,2),was=chordPrev.get(gp.index);chordPrev.set(gp.index,x);
   // Only while the narrator is on (or to unmute after the panic button): with it off these are ordinary buttons. An arcade
   // stick or a custom layout can put attacks on LT / RT / X, and three at once used to mute the whole game silently.
   if(x&&(lt||rt)&&(cfg.enabled||muted)){const p=players.indexOf(gp);if(p===0||p===1)pads[p]=0;   // the chord stays out of the game
    if(!was){if(lt&&rt)panic();else if(!cfg.enabled)continue;else if(lt)toggleStop();else skipLine();}}}}
 function frame(app,pads){if(!cfg.enabled)return;const sc=app.screen;
  if(sc!==screen){screen=sc;watch=null;const G=globalThis;readPrompts(app,sc);
   if(G.KISelect&&sc instanceof G.KISelect)watch=selectWatch(sc);
   else if(G.KIStageSelect&&sc instanceof G.KIStageSelect)watch=stageWatch(sc);
   else if(G.KIUltimateLadderScreen&&sc instanceof G.KIUltimateLadderScreen)watch=ladderWatch(sc);
   else if(G.KINativeTest&&sc instanceof G.KINativeTest)watch=fightWatch(sc);
   else if(G.KISantaEnding&&sc instanceof G.KISantaEnding)say(clean(sc.root?.textContent||''));
   else if(G.KISplash&&sc instanceof G.KISplash){say('Killer Instinct Ultimate. Press Start');watch=()=>{const c=sc.root?.querySelector('.sp-continue:not([hidden])');if(c&&!c.dataset.narrated){c.dataset.narrated='1';say(promptText(c),{queue:true});}};}
   else if(G.KIArcade&&sc instanceof G.KIArcade)say('Classic arcade. The original arcade game runs here. Biographies and ending pages are read aloud; its menus and fights are not narrated.');
   else if(G.KIFight&&sc instanceof G.KIFight)say('Classic versus fight');}
  if(watch)try{watch(pads);}catch(e){console.warn('narrator',e);watch=null;}}
 // ---- HTML controls (Labs editors, Training panel) and status lines, voice output only ----
 function controlText(el){const lab=el.getAttribute('aria-label')||el.labels?.[0]?.textContent||el.closest('label')?.childNodes[0]?.textContent||el.title||'';
  const role=el.tagName==='SELECT'?'list':el.type==='checkbox'?(el.checked?'checked':'not checked'):el.tagName==='BUTTON'?'button':el.type==='range'?'slider':'';
  const value=el.tagName==='SELECT'?el.selectedOptions?.[0]?.textContent:el.type==='range'||el.type==='text'||el.type==='number'?el.value:'';
  return [clean(lab||el.textContent),role,value?clean(value):''];}
 if(typeof document!=='undefined'){
  document.addEventListener('focusin',e=>{const el=e.target;if(cfg.output!=='voice'||!el?.matches?.('button,select,input,textarea,[tabindex]'))return;say(controlText(el));});
  document.addEventListener('change',e=>{const el=e.target;if(cfg.output!=='voice'||!el?.matches?.('select,input'))return;const t=controlText(el);say(el.type==='checkbox'?t[1]:t[2]||t[0]);});
  new MutationObserver(list=>{if(!cfg.enabled||cfg.output!=='voice')return;for(const r of list){const el=r.target.nodeType===1?r.target:r.target.parentElement;const host=el?.closest?.('output,[role=alert],[data-narrate]');if(host&&host.textContent.trim()&&host.offsetParent!==null){say(host.textContent,{queue:true});break;}}})
   .observe(document.documentElement,{subtree:true,childList:true,characterData:true});
  window.addEventListener('keydown',e=>{
   if(e.ctrlKey&&e.altKey&&e.code==='KeyN'){e.preventDefault();set('enabled',!cfg.enabled);say(cfg.enabled?'Screen reader on. F2 repeats, F3 reads the fight status, F4 reads the screen.':'Screen reader off',{force:true});return;}
   if(!cfg.enabled||e.ctrlKey||e.altKey||e.metaKey)return;
   if(e.code==='F2'){e.preventDefault();say(last.length?last:'Nothing yet');}
   else if(e.code==='F3'){e.preventDefault();fightStatus();}
   else if(e.code==='F4'){e.preventDefault();if(e.shiftKey)stop();else readScreen();}},true);
  synth?.addEventListener?.('voiceschanged',()=>{});
  loadClips();}
 function set(k,v){cfg[k]=v;store();if(k==='enabled'&&!v)stop();if((k==='duck'||k==='output')&&ducked)duck(false);if(k==='enabled'&&v){screen=null;menuState={menu:null,title:'',i:-1,label:'',at:0};}}
 const voices=()=>(synth?.getVoices()||[]).map(v=>v.name);
 // narration.json for custom narration (Export Narration Phrases): every phrase the screen reader can say (its own
 // phrases, every menu and description, the cast, stages and counts: js/ui/narration-phrases.js), everything said so
 // far, and the full transcripts of the KI1 / KI2 endings, biographies and movie words, read from the player's own
 // arcade files as the narrator reads them. Recordings already mapped are kept. The phrases stay in English (they are
 // what the narrator matches); a recording can be in any language.
 async function exportPhrases(){const out={},seen=new Set(),byKey=new Map(clips);
  const put=t=>{const k=keyOf(t);if(!k||seen.has(k))return;seen.add(k);out[clean(t)]=byKey.get(k)||'';};
  let all={phrases:[],transcripts:[]};try{all=await globalThis.KINarrationPhrases?.all()||all;}catch{}
  for(const [,t]of heard)put(t);for(const t of all.phrases)put(t);for(const s of all.transcripts)s.lines.forEach(put);
  for(const [k,f]of byKey)if(!seen.has(k)){seen.add(k);out[k]=f;}
  const doc={version:1,folder:DIR,about:'Custom narration. Each phrase under clips is something the screen reader says; put the file name of your recording (wav, ogg, mp3) after it, in any language, and keep the English phrase as it is. A line with no recording of its own plays the recordings of its comma-separated parts, and the voice reads whatever has none. transcripts lists the story text of the KI1 and KI2 endings, biographies and ending movies, page by page, as the narrator reads it, so a whole ending can be recorded in order.',
   clips:out,transcripts:all.transcripts};
  const blob=new Blob([JSON.stringify(doc,null,1)],{type:'application/json'}),a=document.createElement('a'),url=URL.createObjectURL(blob);
  a.href=url;a.download='narration.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return seen.size;}
 if(globalThis.KIMenu)KIMenu.onPaint=onPaint;
 // Records / Stats › Cabinet Records (records-view.js): each page announces itself; X reads the table, a row at a time as
 // "column value" pairs; the first page also reads the page buttons
 function recordsPage(v){if(!cfg.enabled||!v.pages)return;const p=v.pages[v.i],first=!v.narrated;v.narrated=true;
  const buttons=first&&cfg.prompts?['Buttons',...[...v.el.querySelectorAll('.ui-foot button')].map(b=>{const k=b.querySelector('b');return footerKey(k)+', '+clean([...b.childNodes].filter(n=>n!==k).map(n=>n.textContent).join(''));}),'Left and right also change page']:[];
  say([first?clean(v.el.querySelector('h1')?.textContent||''):'',p.title,(v.i+1)+' of '+v.pages.length,p.rows.length?'Press the X button to read this page':'No records on this page',...buttons]);}
 function readRecords(v){const p=v.pages?.[v.i];if(!p)return;if(!p.rows.length)return say('No records on this page',{force:true});
  say([p.title,...p.rows.map((r,n)=>r.map((c,k)=>{let h=clean(p.cols[k]||''),val=clean(c);if(h==='#'||!h&&k===0)h='Number';if(/^[A-Z]{2,3}$/.test(val)&&/name|initial/i.test(h))val=val.split('').join(' ');   // initials, letter by letter
   return val?(h?h+' '+val:val):'';}).filter(Boolean).join(', '))],{force:true});}
 globalThis.KINarrator={get busy(){return cfg.enabled&&cfg.output==='voice'&&!suspended&&(!!playing||queue.length>0);},chords,skipLine,toggleStop,panic,get stopped(){return suspended;},get muted(){return muted;},claim,release,comboHits,recordsPage,readRecords,get settings(){return {...cfg};},set,say,stop,onPaint,frame,fightStatus,readScreen,voices,voiceName:()=>voiceObj()?.name||'Default',
  reloadClips(){clipsLoaded=null;return loadClips();},exportPhrases,clean,DIR};
})();
