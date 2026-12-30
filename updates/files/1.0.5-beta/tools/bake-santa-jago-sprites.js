'use strict';
// Bake Santa Jago's original-resolution sprites using the same animation, lighting and prop rig as the game.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const http = require('node:http'), crypto = require('node:crypto'), {spawn, spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = 'Custom Characters and Stages/Santa Jago';
const {packRoot, STAGE, clearLeftovers, moveFolder} = require('./character-packs');
const custom = process.argv[2] === '--custom';
// KI_BAKE=measure: the moves, their hitboxes and travel as the whole bake finds them, without a picture (tools/ki2013/parity.js)
const measuring = process.env.KI_BAKE === 'measure';
const files = new Map();
let vfs;
function bundledFile(relative) {
 const loose = path.join(root, relative);
 if (fs.existsSync(loose)) return fs.readFileSync(loose);
 vfs ||= require('./kipak/vfs').createVfs({gameRoot: root, arcadeOut: path.resolve(root,'../ki-arcade/out')});
 return vfs.read(relative);
}
function loadGameScript(relative) {
 require('node:vm').runInThisContext(bundledFile(relative).toString('utf8'), {filename: relative});
}
function loadProject() {
 if (!custom) {
  const original = JSON.parse(fs.readFileSync(path.join(root,source,'pack.json'),'utf8')).fighter;
  const model = structuredClone(original.model);
  for (const field of ['url','animations']) model[field] = source+'/'+model[field];
  for (const prop of model.props) prop.url = source+'/'+prop.url;
  return {original,model,output:path.join(packRoot,'Santa_Jago1')};
 }
 const [config,glb,animations,portrait,folder,...optional]=process.argv.slice(3);
 const moveFile=optional[0]&&!optional[0].startsWith('--')?optional.shift():null;
 const inputs=new Map();
 while(optional.length){
  const [flag,file]=optional.splice(0,2);
  if(!['--collision','--audio-cues','--colors','--name-call'].includes(flag)||!file||file.startsWith('--')||inputs.has(flag))throw Error('Expected --collision, --audio-cues, --colors or --name-call followed by a file.');
  inputs.set(flag,file);
 }
 const collisionFile=inputs.get('--collision'),audioFile=inputs.get('--audio-cues');
 if (!folder || !/^[a-z0-9][a-z0-9 _-]{0,63}$/i.test(folder)) throw Error('Choose a new pack folder name using letters, numbers, spaces, underscores or hyphens.');
 const output = path.join(packRoot,folder);
 if (fs.existsSync(output)) throw Error('The output folder already exists: '+output);
 for (const file of [config,glb,...(portrait==='--auto'?[]:[portrait]),...(animations==='--auto'?[]:[animations])]) if (!fs.statSync(file).isFile()) throw Error('Missing input file: '+file);
 if (path.extname(glb).toLowerCase()!=='.glb'||(portrait!=='--auto'&&!/\.(png|webp|jpe?g)$/i.test(portrait))) throw Error('Choose a GLB and a PNG, JPEG or WebP portrait.');
 let original;
 try {
  const data=JSON.parse(fs.readFileSync(config,'utf8').replace(/^\uFEFF/, ''));
  original=data?.fighter??(data?.id||data?.gameplayId?data:null);
 }
 catch(error) { throw Error('Could not read the fighter config JSON: '+error.message); }
 if(!original||typeof original!=='object')throw Error('The config needs name, id and gameplayId, either directly or inside a "fighter" object. In the converter, turn off Use config file to enter a name and KI2 base instead.');
 if(typeof original.name!=='string'||!original.name.trim())throw Error('Fighter config: "fighter.name" must be the character display name.');
 if(!/^ultimate_[a-z0-9_]+$/.test(original.id||''))throw Error('Fighter config: "fighter.id" must look like "ultimate_my_fighter".');
 loadGameScript('js/data/roster.js');
 const roster=globalThis.KIRoster.cast;
 const standalone=original.standalone===true;
 if(standalone&&original.gameplayId)throw Error('Fighter config: a standalone fighter has no "gameplayId".');
 if(!standalone&&!roster.some(fighter=>fighter.game===2&&!fighter.ultimateOnly&&fighter.id===original.gameplayId))throw Error('Fighter config: "fighter.gameplayId" must name a KI2 base, such as "ki2_jago".');
 if(standalone&&(!moveFile||collisionFile))throw Error('A standalone fighter needs a move file; its collision comes from the animation map hitboxes.');
 const existingIds=(fs.existsSync(packRoot)?fs.readdirSync(packRoot,{withFileTypes:true}):[]).filter(entry=>entry.isDirectory()).flatMap(entry=>{
  try { return [JSON.parse(fs.readFileSync(path.join(packRoot,entry.name,'pack.json'),'utf8').replace(/^\uFEFF/,'')).fighter?.id]; }
  catch { return []; }
 });
 if(roster.some(fighter=>fighter.id===original.id)||existingIds.includes(original.id))throw Error('Fighter ID "'+original.id+'" is already in use. Choose a different pack folder name or config ID.');
 const map=require('./import-fighter-animations.js').loadAnimationMap(animations,glb);
 if(animations==='--auto')console.log('Auto-mapped '+map.entries.length+' clips. Unmapped moves use the idle sprite preview.');
 const model={...structuredClone(original.model||{}),url:'/bake-input/model.glb',animations:'/bake-input/animations.json'};
 model.colors=Array.isArray(model.colors)&&model.colors.length?model.colors:[null];
 // --colors: [{name, textures: {texture name: image file}}, ...], the first one being the model as it is
 const colorsFile=inputs.get('--colors'),paletteNames=[];
 if(colorsFile){
  const list=JSON.parse(fs.readFileSync(colorsFile,'utf8'));
  if(!Array.isArray(list)||list.length<2||list.length>9||!list.every(color=>typeof color?.name==='string'&&color.name.trim()))throw Error('The colors file needs 2 to 9 named colors.');
  model.colors=list.map((color,i)=>{
   paletteNames.push(color.name);
   if(!color.textures)return null;
   return {textures:Object.fromEntries(Object.entries(color.textures).map(([name,file],n)=>{
    const url='/bake-input/color-'+i+'-'+n+'.png',image=path.resolve(path.dirname(colorsFile),file);
    if(!fs.statSync(image).isFile())throw Error('Missing color texture: '+file);
    files.set(url,image);return [name,url];
   }))};
  });
 }
 const nameCall=inputs.get('--name-call');
 if(nameCall&&!fs.statSync(nameCall).isFile())throw Error('Missing announcer call: '+nameCall);
 files.set(model.url,path.resolve(glb));files.set(model.animations,Buffer.from(JSON.stringify(map)));
 for (const [i,prop] of (model.props||[]).entries()) {
  if (typeof prop.url!=='string'||!/^[a-z0-9 _/-]+\.glb$/i.test(prop.url)) throw Error('Use a relative GLB path for each prop.');
  const file=path.resolve(path.dirname(config),prop.url);
  if (!fs.statSync(file).isFile()) throw Error('Missing prop: '+prop.url);
  prop.url='/bake-input/prop-'+i+'.glb';files.set(prop.url,file);
 }
 const moves=standalone?JSON.parse(fs.readFileSync(moveFile,'utf8').replace(/^ÃƒÂ¯Ã‚Â»Ã‚Â¿/,'')):moveFile?require('./import-fighter-moves.js').importMoves(JSON.parse(fs.readFileSync(moveFile,'utf8')),map):null;
 if(moves&&!standalone)console.log('Validated '+moves.moves.length+' custom move definitions');
 const collision=collisionFile?require('./import-fighter-collision.js').importCollision(JSON.parse(fs.readFileSync(collisionFile,'utf8')),map):null;
 if(collision)console.log('Validated '+Object.keys(collision.frames).length+' collision poses');
 const audio=audioFile?require('./import-fighter-audio.js').importAudioCues(audioFile,map):null;
 if(audio)console.log('Validated '+audio.cues.length+' audio cues across '+audio.clips.length+' clips');
 return {original,model,output,portrait,moves,collision,audio,standalone,paletteNames,nameCall};
}
// any installed Chrome or Edge can render the model (Edge comes with Windows)
const chrome = process.env.KI_CHROME || [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
 .flatMap(dir=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(file=>path.join(dir,file)))
 .sort((a,b)=>a.endsWith('msedge.exe')-b.endsWith('msedge.exe')).find(file=>fs.existsSync(file)) || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const types = {'.png':'image/png','.js':'text/javascript','.json':'application/json','.glb':'model/gltf-binary'};
let receive=null;   // what to do with the pictures a page sends (main)
const server = http.createServer((request, response) => {
 const url = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
 if (request.method === 'POST' && url === '/drawn' && receive) {
  const parts=[];
  request.on('data',part=>parts.push(part)).on('end',()=>receive(Buffer.concat(parts)).then(()=>response.end('ok'),error=>response.writeHead(500).end(error.message)));
  return;
 }
 if (url === '/') {
  response.setHeader('Content-Type','text/html');
  response.end('<!doctype html><script src="/js/render/model-fighter.js"></script>');
  return;
 }
 const input = files.get(url);
 if(Buffer.isBuffer(input)){response.setHeader('Content-Type','application/json');response.end(input);return;}
 const file = input || path.resolve(root, '.'+url);
 if (!input && /^\/js\/[a-z0-9_/-]+\.js$/i.test(url) && !fs.existsSync(file)) {
  try { response.setHeader('Content-Type',types['.js']); response.end(bundledFile(url.slice(1))); }
  catch { response.writeHead(404).end(); }
  return;
 }
 if ((!input && (!url.startsWith('/js/') && !url.startsWith('/'+source+'/') || !file.startsWith(root+path.sep))) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
  response.writeHead(404).end();return;
 }
 response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
 fs.createReadStream(file).pipe(response);
});
const writeJSON = (file,value) => fs.writeFileSync(file,JSON.stringify(value)+'\n');
// A browser of its own with the fighter loaded. Several draw at the same time: one of them uses one core.
async function openBrowser(address) {
 if(!fs.existsSync(chrome))throw Error('Google Chrome or Microsoft Edge is needed to draw the fighter, and neither was found. Install one of them and try again.');
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ki-fighter-draw-')),log=path.join(profile,'DevToolsActivePort'),temp=path.join(profile,'temp');
 fs.mkdirSync(temp);   // both browsers leave files of their own in the temp folder: these go with the profile
 const browser=spawn(chrome,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--enable-unsafe-swiftshader','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','about:blank'],{windowsHide:true,stdio:'ignore',env:{...process.env,TEMP:temp,TMP:temp}});
 const gone=new Promise(resolve=>{browser.once('exit',resolve);browser.once('error',resolve);}),pending=new Map();
 let ws,id=0,ended=null;
 // (a browser that closes in the middle must end the import, not leave it waiting for an answer)
 const lost=()=>{ended||=Error('The browser that draws the fighter closed too early. Try again with fewer programs open.');for(const {reject} of pending.values())reject(ended);pending.clear();};
 gone.then(lost);
 const call=(method,params={})=>new Promise((resolve,reject)=>{if(ended)return reject(ended);pending.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{
  const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.error||r.result.exceptionDetails)throw Error(r.error?.message||r.result.exceptionDetails.exception?.description||r.result.exceptionDetails.text);
  return r.result.result.value;
 };
 const close=async()=>{
  ended||=Error('closed');ws?.close();browser.kill();await gone;
  // its folder: free once the last of its processes has noticed (what is still held then goes with the next bake)
  for(let i=0;i<60&&fs.existsSync(profile);i++){if(i)await wait(100);await fs.promises.rm(profile,{recursive:true,force:true}).catch(()=>{});}
 };
 try{
  for(let i=0;i<200&&!ended&&!fs.existsSync(log);i++)await wait(100);
  if(ended)throw ended;
  const port=fs.readFileSync(log,'utf8').split('\n')[0].trim();
  const pages=await fetch('http://127.0.0.1:'+port+'/json').then(r=>r.json());
  ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=()=>reject(Error('The browser that draws the fighter does not answer.'));});
  ws.onclose=lost;
  ws.onmessage=e=>{const msg=JSON.parse(e.data),asked=pending.get(msg.id);if(asked){pending.delete(msg.id);asked.resolve(msg);}};
  await call('Page.navigate',{url:address});
  let ready=false;
  for(let i=0;i<300&&!(ready=await evaluate('typeof KIModelFighter==="function"'));i++)await wait(100);
  if(!ready)throw Error('The page that draws the fighter did not load.');
  return {evaluate,close};
 }catch(error){await close();throw error;}
}
// The final pictures (lossless WebP in the arcade's 15-bit colors), made by tools/pack-baked-fighter.py beside the drawing.
function openEncoders(count) {
 const failed=detail=>Error('Could not compress the pictures: '+detail);
 const workers=Array.from({length:count},()=>{
  const child=spawn(process.env.KI_PYTHON||'python',[path.join(__dirname,'pack-baked-fighter.py')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const worker={child,asked:[],bytes:0,said:'',data:[],have:0};
  const stop=error=>{worker.error||=error;for(const {reject} of worker.asked.splice(0))reject(worker.error);worker.bytes=0;};
  child.on('error',error=>stop(failed(error.code==='ENOENT'?'Python was not found.':error.message)));
  child.stdin.on('error',()=>{});
  child.stderr.on('data',text=>{worker.said=(worker.said+text).slice(-2000);});
  child.on('close',()=>stop(failed(worker.said.trim().split(/\r?\n/).pop()||'the program ended.')));
  child.stdout.on('data',part=>{
   worker.data.push(part);worker.have+=part.length;
   while(worker.have>=4){
    if(worker.data[0].length<4)worker.data=[Buffer.concat(worker.data)];
    const length=worker.data[0].readUInt32LE(0);
    if(worker.have<4+length)break;
    const all=worker.data.length>1?Buffer.concat(worker.data):worker.data[0],{resolve,size}=worker.asked.shift();
    worker.data=[all.subarray(4+length)];worker.have-=4+length;worker.bytes-=size;
    resolve(Buffer.from(all.subarray(4,4+length)));
   }
  });
  return worker;
 });
 return {
  encode(w,h,pixels){
   const worker=workers.reduce((a,b)=>b.bytes<a.bytes?b:a);
   if(worker.error)return Promise.reject(worker.error);
   return new Promise((resolve,reject)=>{
    worker.asked.push({resolve,reject,size:pixels.length});worker.bytes+=pixels.length;
    const head=Buffer.alloc(8);head.writeUInt32LE(w,0);head.writeUInt32LE(h,4);worker.child.stdin.write(head);worker.child.stdin.write(pixels);
   });
  },
  waiting:()=>workers.reduce((sum,worker)=>sum+worker.bytes,0),
  close(){for(const {child} of workers){child.stdin.end();child.kill();}},
 };
}
function writePack(dir, images) {
 const index = {}, payloads = []; let offset = 0;
 for (const [name, bytes] of images) {
  index[name] = [offset,bytes.length,'image/webp']; payloads.push(bytes); offset += bytes.length;
 }
 const header = Buffer.from(JSON.stringify(index)), prefix = Buffer.alloc(8);
 prefix.write('KITP');prefix.writeUInt32LE(header.length,4);
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'textures.kipack'),Buffer.concat([prefix,header,...payloads]));
 return offset;
}
// Standalone packs: per-tick collision from the measured hitboxes, and "auto" phase velocities from the stripped
// root motion (net horizontal travel over the phase, in arcade pixels per tick). Checked with the game's loader.
let standaloneResult=null;
// (native-ki2013.js first: it checks what only the 2013 fighters have)
function loadRules(){for(const name of ['native-ki2013','native-custom-fighter'])loadGameScript('js/engine/'+name+'.js');}
// The same check before the drawing, without the travel and the boxes: a wrong move should not cost half an hour.
function checkMoves(entries,moves){
 const trial=structuredClone(moves);
 for(const move of trial.moves)for(const phase of move.phases||[]){delete phase.lunge;delete phase.stride;if(phase.velocityX==='auto')delete phase.velocityX;}
 if(trial.blends)delete trial.blends;
 loadRules();
 globalThis.KINativeCustomFighter.load(trial,{entries:new Map(entries.map(entry=>[entry.key,{frames:entry.frames,airAction:entry.airAction}])),collision:{}});
}
// A move that has to reach as far as the game's own table says (tools/ki2013/travel.js): far, the pixels from his middle to the front of the
// blow; box: with a longer hit box, not with steps. A blow that only touches somebody closer than two bodies stand (BODIES, pixels
// between their middles) takes him that close.
const BODIES=50;
function reachOut(move,{far,box},entryOf,measured,collision){
 const {blowsOf,reached,carry,stretch,BODY}=require('./ki2013/travel'),blows=blowsOf(move.active||[]),steps=[],fronts=[],keys=[];
 if(!blows.length)return;
 // (a move may name its clip alone)
 const phases=move.phases||[{action:move.action,...(move.state===undefined?{}:{state:move.state})}];
 for(const phase of phases){
  const entry=entryOf(phase.action);
  for(let frame=1;frame<=entry.frames.length;frame++){
   const key=entry.key+'/'+frame,hit=measured[key]?.hit||[];
   steps.push(phase.path?phase.path[frame-1][0]:frame<=(phase.travelFrames??Infinity)?phase.velocityX||0:0);
   fronts.push(hit.length?Math.max(...hit.map(([x,,width])=>x+width)):null);keys.push(key);
  }
 }
 if(box){
  const more=stretch(steps,fronts,blows,far);
  if(more)for(const [from,to] of blows)for(let i=from-1;i<to;i++)if(fronts[i]!==null){
   // (two moves of one clip: the one that reaches farther counts)
   const own=measured[keys[i]],ahead=own.hit.findIndex(([x,,width])=>x+width===fronts[i]),width=Math.round((own.hit[ahead][2]+more)*10)/10;
   if(width>collision[keys[i]].hit[ahead][2])collision[keys[i]]={...own,hit:own.hit.map((each,at)=>at===ahead?[each[0],each[1],width,each[3]]:each)};
  }
  return;
 }
 const changed=carry(steps,fronts,blows,far);
 if(!changed)return;
 changed.forEach((step,i)=>{steps[i]=step;});
 const touch=Math.round(Math.max(...fronts.slice(blows[0][0]-1,blows[0][1]).filter(front=>front!==null))+BODY*64)-3;
 let start=0;
 move.phases=phases;
 for(const phase of phases){
  const count=entryOf(phase.action).frames.length;
  if(start>=changed.length)break;
  phase.path=Array.from({length:count},(_,i)=>[steps[start+i],phase.path?.[i][1]??0]);
  Object.assign(phase,{slide:true,homing:touch<BODIES?Math.max(0,touch):true});
  for(const key of ['velocityX','travelFrames','stopOnHit'])delete phase[key];
  start+=count;
 }
}
function finishStandalone(entries,measured,moves){
 const collision={},motion=new Map();
 for(const entry of entries){
  const samples=entry.frames.map(job=>measured[job]);
  samples.forEach((sample,i)=>{if(sample&&(sample.boxes.hit.length||sample.boxes.hurt.length))collision[entry.key+'/'+(i+1)]=sample.boxes;});
  motion.set(entry.airAction,samples.map(sample=>sample?.motion??0));
 }
 const asMeasured={...collision},result=structuredClone(moves),drawn=new Map(entries.map(entry=>[entry.airAction,entry]));
 // reach: how far in front of him a move has to hit (tools/ki2013/travel.js)
 const told=result.moves.map(move=>{const {reach}=move;delete move.reach;return reach;});
 for(const move of result.moves)for(const phase of move.phases||[]){
  const {lunge:guess,stride}=phase,lunge=told[result.moves.indexOf(move)]===undefined&&guess;delete phase.lunge;delete phase.stride;
  if(phase.velocityX!=='auto')continue;
  const travel=motion.get(phase.action)||[0];
  phase.velocityX=Math.max(-64,Math.min(64,Math.round((travel.at(-1)-travel[0])/Math.max(1,travel.length-1)*100)/100));
  if(!phase.velocityX)delete phase.velocityX;
  // lunge {speed, frames}: used when the clip itself stays on the spot (KI 2013 keeps some moves' travel in its scripts)
  // stride (a dash): how far it goes when the clip itself does not say
  if(stride&&Math.abs(travel.at(-1)-travel[0])<32)phase.velocityX=Math.round(stride/travel.length*100)/100;
  if(lunge&&travel.at(-1)-travel[0]<32)Object.assign(phase,{velocityX:lunge.speed,travelFrames:lunge.frames,stopOnHit:true});
 }
 result.moves.forEach((move,index)=>{if(told[index])reachOut(move,told[index],action=>drawn.get(action),asMeasured,collision);});
 if(result.blends){const drawn=new Set(entries.map(entry=>entry.airAction));result.blends=result.blends.filter(blend=>drawn.has(blend.action));}
 loadRules();
 const map=new Map(entries.map(entry=>[entry.key,{frames:entry.frames,airAction:entry.airAction}]));
 const loaded=globalThis.KINativeCustomFighter.load(result,{entries:map,collision});
 console.log('Validated '+loaded.moves.length+' standalone moves and '+Object.keys(collision).length+' collision frames');
 standaloneResult={moves:result,collision:{version:1,frames:collision}};
}
async function main() {
 console.log('Validating fighter inputs');
 const {original,model,output,portrait,moves,collision,audio,standalone,paletteNames,nameCall}=loadProject();
 if(measuring&&(!standalone||!process.env.KI_PACK_ROOT))throw Error('KI_BAKE=measure is for standalone fighters, and needs a folder of its own in KI_PACK_ROOT.');
 console.log('Loading model and animation clips');
 clearLeftovers();
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address='http://127.0.0.1:'+server.address().port+'/',browsers=[];
 let staging,encoders;
 try {
  const prepare=`(async()=>{
   const rig=globalThis.rig=new KIModelFighter({}, {model:${JSON.stringify(model)}});
   await rig.ready;
   if(rig.props.length!==(rig.character.model.props||[]).length)throw Error('Missing baked prop');
   const size=307;
   rig.renderer.setSize(size,size,false);
   const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   // Standalone packs: export hitboxes are bone attachments in metres (character space, X forward, Y up).
   // Project them like the sprite (feet at 153.6,217.6) to get arcade-pixel rectangles, and record the
   // horizontal root motion stripped from the sprite so the moves can carry it as velocity.
   const THREE=rig.THREE,point=new THREE.Vector3();
   const project=p=>{point.copy(p).project(rig.camera);return [(point.x+1)/2*size-153.6,(1-point.y)/2*size-217.6];};
   const zero=project(new THREE.Vector3(0,0,0)),unit=project(new THREE.Vector3(1,0,0)),pixelsPerMetre=Math.hypot(unit[0]-zero[0],unit[1]-zero[1]);
   // Character forward is the model's local +z (KI 2013 rigs; presentation.forwardAxis "x" for +x), turned by
   // presentation.rotationY. Hitbox X offsets and root-motion travel are measured along it.
   const forwardAxis=rig.character.model.presentation?.forwardAxis==='x'?new THREE.Vector3(1,0,0):new THREE.Vector3(0,0,1);
   const measure=(key,frame,travel)=>{
    const entry=rig.entries.get(key),scale=rig.model.scale.x;
    rig.model.updateMatrixWorld(true);
    const forward=forwardAxis.clone().applyQuaternion(rig.model.quaternion);
    const boxes={hit:[],hurt:[]};
    for(const box of entry.hitboxes||[]){
     if(frame<box.from||frame>box.to)continue;
     const points=[[box.bone,box.offset],...(box.bone2?[[box.bone2,box.offset2]]:[])].map(([name,[x,y]])=>{
      const bone=rig.model.getObjectByName(name);
      if(!bone)throw Error('Hitbox bone '+name+' is not in the model ('+key+')');
      const p=bone.getWorldPosition(new THREE.Vector3());
      p.addScaledVector(forward,x*scale);p.y+=y*scale;
      return project(p);
     });
     const w=box.size[0]*scale*pixelsPerMetre/2,h=box.size[1]*scale*pixelsPerMetre/2;
     const left=Math.min(...points.map(p=>p[0]))-w,right=Math.max(...points.map(p=>p[0]))+w;
     const top=Math.min(...points.map(p=>p[1]))-h,bottom=Math.max(...points.map(p=>p[1]))+h;
     boxes[box.kind].push([left,top,right-left,bottom-top].map(v=>Math.round(v*10)/10));
    }
    return {boxes,motion:(travel??-(rig.model.position.x*forward.x+rig.model.position.z*forward.z))*pixelsPerMetre};
   };
   // Standalone projectiles with no mesh (entry.synthetic {shape kunai|web|energy, angle, length, color}): drawn here, pointing
   // along the flight angle (degrees below forward), centred on the origin, with one fixed hit box.
   const drawSynthetic=(entry,frame)=>{
    const {shape,angle=0,length=28,color='#5ab4ff'}=entry.synthetic,a=angle*Math.PI/180;
    ctx.clearRect(0,0,size,size);ctx.save();ctx.translate(153.6,217.6);ctx.rotate(a);
    if(shape==='kunai'){
     ctx.fillStyle='#c9ced6';ctx.strokeStyle='#30343a';ctx.lineWidth=1;
     ctx.beginPath();ctx.moveTo(length/2,0);ctx.lineTo(0,-3.5);ctx.lineTo(-2,0);ctx.lineTo(0,3.5);ctx.closePath();ctx.fill();ctx.stroke();
     ctx.fillStyle='#5a2a2a';ctx.fillRect(-length/2,-1.5,length/2-2,3);
     ctx.strokeStyle='#c9ced6';ctx.beginPath();ctx.arc(-length/2-2,0,2.5,0,Math.PI*2);ctx.stroke();
    }else if(shape==='vanish'){
     // a teleport: the body's cloud closes to nothing, then opens again where the fighter comes back
     const n=entry.pose_times.length,open=Math.max(1-(frame-1)/5,1-(n-frame)/5);
     if(open>0)for(const [size,inner,alpha] of [[1.5,'#1c0a33','99'],[1,color,'66'],[.55,'#d9a8ff','55']])for(let i=0;i<22;i++){
      // upright, wider at the chest, thinning as it closes
      const t=i/21,x=Math.sin(i*2.4)*(5+9*Math.sin(t*Math.PI))*open,y=-4-t*82,r=size*(5+11*Math.sin(.4+t*2.3))*(.35+.65*open);
      const smoke=ctx.createRadialGradient(x,y,0,x,y,r);smoke.addColorStop(0,inner+alpha);smoke.addColorStop(1,inner+'00');
      ctx.globalAlpha=Math.min(1,open+.15);ctx.fillStyle=smoke;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
     }
     ctx.restore();return {boxes:{hit:[],hurt:[]},motion:0};
    }else if(shape==='trap'){
     // Sadira's Instinct web, as tall as she is: it spins open over its first frames, then hangs there
     const open=Math.min(1,frame/Math.max(1,entry.pose_times.length-4)),r=46*open,rim=i=>r*(i%2?.92:1);
     const glow=ctx.createRadialGradient(0,0,2,0,0,r+6);glow.addColorStop(0,color+'66');glow.addColorStop(1,color+'00');ctx.fillStyle=glow;ctx.beginPath();ctx.arc(0,0,r+6,0,Math.PI*2);ctx.fill();
     ctx.strokeStyle='#ffffff';ctx.shadowColor=color;ctx.shadowBlur=5;ctx.lineWidth=1.3;ctx.beginPath();
     for(let i=0;i<12;i++){const t=i*Math.PI/6;ctx.moveTo(0,0);ctx.lineTo(Math.cos(t)*rim(i),Math.sin(t)*rim(i));}
     for(const ring of [.22,.42,.63,.84])for(let i=0;i<12;i++){const t=i*Math.PI/6,u=t+Math.PI/6,m=t+Math.PI/12,a0=rim(i)*ring,a1=rim(i+1)*ring;
      ctx.moveTo(Math.cos(t)*a0,Math.sin(t)*a0);ctx.quadraticCurveTo(Math.cos(m)*a0*.86,Math.sin(m)*a0*.86,Math.cos(u)*a1,Math.sin(u)*a1);}
     ctx.stroke();ctx.restore();
     return {boxes:{hit:[[-34*open,-40*open,68*open,80*open].map(v=>Math.round(v*10)/10)],hurt:[]},motion:0};
    }else if(shape==='energy'){
     const glow=ctx.createRadialGradient(0,0,2,0,0,17);
     glow.addColorStop(0,'#ffffff');glow.addColorStop(.3,color);glow.addColorStop(1,color+'00');
     ctx.fillStyle=glow;
     ctx.beginPath();ctx.moveTo(-length*1.5,0);ctx.quadraticCurveTo(-6,-20,14,-9);ctx.arc(4,0,15,-.9,.9);ctx.quadraticCurveTo(-6,20,-length*1.5,0);ctx.fill();
     ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(4,0,5,0,Math.PI*2);ctx.fill();
    }else{
     const wobble=Math.sin(frame*1.3)*1.5;
     ctx.strokeStyle='rgba(245,245,255,0.95)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-length*1.6,wobble);ctx.quadraticCurveTo(-length*0.6,-wobble,length/2-6,0);ctx.stroke();
     ctx.lineWidth=1.2;ctx.beginPath();
     for(let i=0;i<6;i++){const t=i*Math.PI/3+frame*0.2;ctx.moveTo(length/2-6,0);ctx.lineTo(length/2-6+Math.cos(t)*7,Math.sin(t)*7);}
     ctx.stroke();ctx.beginPath();ctx.arc(length/2-6,0,4,0,Math.PI*2);ctx.stroke();
    }
    ctx.restore();
    const tip=[Math.cos(a)*(length/2-6),Math.sin(a)*(length/2-6)];
    return {boxes:{hit:[[tip[0]-8,tip[1]-8,16,16].map(v=>Math.round(v*10)/10)],hurt:[]},motion:0};
   };
   // model.parts: things a KI (2013) fighter pulls out of nowhere (Rash's boot, horns, tongue, ball and bike), meshes on his own
   // skeleton. {mesh, bones: any of these above the floor shows it, clips: or these clips, hides: a mesh it stands in for, wide:
   // needs a bigger picture}. His animations keep them
   // four metres down until they are needed; his unfinished "placeholder" clips leave them lying at his feet.
   const parts=(rig.character.model.parts||[]).map(part=>{
    const named=name=>{const meshes=[];rig.model.traverse(node=>{if(node.name===name+'_mesh'||node.name===name)meshes.push(node);});if(!meshes.length)throw Error('Missing part '+name);return meshes;};
    const bones=(part.bones||[]).map(name=>rig.model.getObjectByName(name));
    if(bones.some(bone=>!bone))throw Error('Missing part '+part.mesh);
    return {...part,meshes:named(part.mesh),bones,covers:part.hides?named(part.hides):[]};
   });
   const partsOut=key=>{
    if(!parts.length)return [];
    rig.model.updateMatrixWorld(true);
    return /placeholder/.test(rig.entries.get(key)?.action)?[]:parts.filter(part=>part.clips?part.clips.includes(rig.entries.get(key)?.action):part.bones.some(bone=>(bone.getWorldPosition(new THREE.Vector3()).y-rig.model.position.y)/rig.model.scale.x>-1.2));
   };
   const residual=new Map(),travelNow=()=>{rig.model.updateMatrixWorld(true);const forward=forwardAxis.clone().applyQuaternion(rig.model.quaternion);
    return {forward,t:-(rig.model.position.x*forward.x+rig.model.position.z*forward.z)};};
   // Pose a frame as its sprite shows it: a move (entry.residualMotion) keeps the clip's root motion except its net
   // travel, which the move carries as velocity. Lunges that step out and back keep their reach; a steady dash is still
   // stripped.
   // "falls": in the air the engine brings him down, so a clip whose root goes below where it began must not do that once more.
   // "lift": a follow-up on the ground that begins up where the move before it has taken him (metres).
   const settle=(state)=>{
    const way=stand(state),entry=${standalone}&&rig.entries.get(state.key);
    if(entry&&entry.falls&&rig.motionBone&&rig.idleMotion){rig.model.updateMatrixWorld(true);rig.model.position.y-=Math.min(0,rig.motionBone.getWorldPosition(new THREE.Vector3()).y-rig.idleMotion.y);}
    if(entry&&entry.lift)rig.model.position.y+=entry.lift*rig.model.scale.y;
    return way;
   };
   const stand=(state)=>{
    rig.pose(state);
    if(state.time!=null||!${standalone}||!rig.entries.get(state.key)?.residualMotion)return undefined;
    const {key,frame}=state,n=rig.entries.get(key).pose_times.length;
    // centered: the hips stay over the fighter's spot (a cinematic that walks the body around the stage)
    if(rig.entries.get(key).centered){
     rig.model.updateMatrixWorld(true);
     let hips;rig.model.traverse(node=>{if(node.isBone&&(node.name==='bind_root'||!hips&&/hips$/i.test(node.name)))hips=node;});
     if(hips){const at=hips.getWorldPosition(new THREE.Vector3());rig.model.position.x-=at.x;rig.model.position.z-=at.z;
      // (the game's camera follows him up; here he stays at most about 100 pixels off the ground)
      rig.model.position.y-=Math.max(0,at.y-1.1-100/pixelsPerMetre);}
     return 0;
    }
    if(!residual.has(key)){rig.pose({...state,frame:1});const first=travelNow().t;rig.pose({...state,frame:n});const last=travelNow().t;residual.set(key,[first,last]);rig.pose(state);}
    const [first,last]=residual.get(key),now=travelNow();
    rig.model.position.addScaledVector(now.forward,(now.t-first)-(last-first)*(n>1?(frame-1)/(n-1):0));
    return now.t;
   };
   const poseOf=([key,frame])=>({key,animation:+key.split(':')[1],frame,height:rig.entries.get(key).airborne?1:0});
   const keep=()=>{const kept=[];rig.model.traverse(node=>{if(node===rig.model||node.isBone||!node.isMesh)kept.push([node,node.position.clone(),node.quaternion.clone(),node.scale.clone()]);});return kept;};
   const put=kept=>{for(const [node,position,quaternion,scale] of kept){node.position.copy(position);node.quaternion.copy(quaternion);node.scale.copy(scale);}rig.model.updateMatrixWorld(true);};
   const mix=(from,to,share)=>{for(let i=0;i<to.length;i++){const [node,position,quaternion,scale]=to[i],[,p,q,s]=from[i];node.position.lerpVectors(p,position,share);node.quaternion.slerpQuaternions(q,quaternion,share);node.scale.lerpVectors(s,scale,share);}rig.model.updateMatrixWorld(true);};
   const smoothstep=t=>t*t*(3-2*t);
   // How far the farthest bone jumps between two poses, in arcade pixels. Changes too small to see get no blend.
   const joints=()=>{const all=[];rig.model.updateMatrixWorld(true);rig.model.traverse(node=>{if(node.isBone&&/^bind_/.test(node.name))all.push(node.getWorldPosition(new THREE.Vector3()));});return all;};
   const apart=(from,to)=>{settle(poseOf(from));const a=joints();settle(poseOf(to));const b=joints();return Math.max(0,...a.map((p,i)=>p.distanceTo(b[i])))*pixelsPerMetre;};
   globalThis.blendReport={drawn:0,same:0,eased:0,worst:0};
   for(const [key,entry] of [...rig.entries]){
    if(entry.blend){const far=apart(entry.blend.from,entry.blend.to);blendReport.worst=Math.max(blendReport.worst,far);if(far<5){rig.entries.delete(key);blendReport.same++;}else blendReport.drawn++;}
    if(entry.ease){if(apart(entry.ease.from,[key,1])<5)delete entry.ease;else blendReport.eased++;}
   }
   // the picture, with room to the sides and above for a wide part (the feet stay where they are)
   // The picture on the select screen when none is supplied: head and shoulders, turned halfway to the camera.
   globalThis.faceShot=()=>{
    rig.pose({key:'main:0:0',animation:0,frame:1,height:0});
    const turn=rig.model.quaternion.clone(),{left,right,top,bottom}=rig.camera,edge=512;
    rig.model.rotateY(-1.1);rig.model.updateMatrixWorld(true);
    let head;rig.model.traverse(node=>{if(node.isBone&&/head$/i.test(node.name)&&!head)head=node;});
    let shot=null;
    if(head&&rig.camera.isOrthographicCamera){
     rig.camera.updateMatrixWorld(true);
     const at=head.getWorldPosition(new THREE.Vector3()).applyMatrix4(rig.camera.matrixWorldInverse),wide=.56*rig.model.scale.x;
     Object.assign(rig.camera,{left:at.x-wide/2,right:at.x+wide/2,top:at.y+wide*.5,bottom:at.y-wide*.5});rig.camera.updateProjectionMatrix();
     // brighter than in a fight, on a backdrop: it is shown an inch wide on a dark screen
     const exposure=rig.renderer.toneMappingExposure;rig.renderer.toneMappingExposure=exposure*1.8;
     rig.renderer.setSize(edge,edge,false);rig.renderer.render(rig.scene,rig.camera);rig.renderer.toneMappingExposure=exposure;
     const face=document.createElement('canvas');face.width=face.height=edge;
     const paint=face.getContext('2d'),glow=paint.createRadialGradient(edge*.5,edge*.4,0,edge*.5,edge*.4,edge*.75);
     glow.addColorStop(0,'#5a6ea0');glow.addColorStop(1,'#141a30');paint.fillStyle=glow;paint.fillRect(0,0,edge,edge);
     paint.drawImage(rig.renderer.domElement,0,0);
     shot=face.toDataURL('image/png').split(',')[1];
     Object.assign(rig.camera,{left,right,top,bottom});rig.camera.updateProjectionMatrix();rig.renderer.setSize(size,size,false);
    }
    rig.model.quaternion.copy(turn);rig.model.updateMatrixWorld(true);
    return shot;
   };
   const {left:sideL,right:sideR,top:roof}=rig.camera;let room=0;
   const frameSize=extra=>{
    if(extra===room)return;room=extra;
    const metre=(sideR-sideL)/size;
    rig.camera.left=sideL-extra*metre;rig.camera.right=sideR+extra*metre;rig.camera.top=roof+extra*metre;rig.camera.updateProjectionMatrix();
   };
   // Every color as a set of materials of its own: a pose is set up once and drawn in all of them.
   const meshes=[];rig.model.traverse(node=>{if(node.isMesh)meshes.push(node);});
   const plain=meshes.map(mesh=>mesh.material),clothes=[],skeletons=new Set(meshes.map(mesh=>mesh.skeleton).filter(Boolean));
   const dress=color=>{
    if(!clothes[color]){
     rig.setColor(color);
     // (in the order they were made: the renderer draws them in that order)
     const copies=new Map([...new Set(plain.flat())].sort((a,b)=>a.id-b.id).map(material=>{
      const {userData}=material;material.userData={};const copy=material.clone();material.userData=userData;return [material,copy];
     }));
     clothes[color]=plain.map(material=>Array.isArray(material)?material.map(one=>copies.get(one)):copies.get(material));
    }
    meshes.forEach((mesh,i)=>{mesh.material=clothes[color][i];});
   };
   // The pictures are drawn side by side on a sheet that is read back in one go: waiting for the graphics card after every
   // single one took four times as long as the drawing itself.
   // Each starts at an even place: the card works in blocks of 2 x 2 pixels, and an odd place gives slightly other colors.
   const even=n=>n+n%2,SHEET=[6*even(size),4*even(size)],gl=rig.renderer.getContext(),sheet=new Uint8Array(SHEET[0]*SHEET[1]*4),dots=new Uint32Array(sheet.buffer);
   globalThis.startSheets=()=>{rig.renderer.setSize(SHEET[0],SHEET[1],false);rig.renderer.setScissorTest(true);};
   const place={x:0,y:0,row:0},waiting=[];
   let bag=new Uint8Array(1<<22),bagDots=new Uint32Array(bag.buffer),filled=0,keepPixels=true;
   const onSheet=(shot,color,across,down)=>{
    if(place.x+across>SHEET[0]){place.x=0;place.y+=place.row;place.row=0;}
    if(place.y+down>SHEET[1])readSheet();
    const {x,y}=place;place.x+=even(across);place.row=Math.max(place.row,even(down));
    rig.renderer.setViewport(x,y,across,down);rig.renderer.setScissor(x,y,across,down);
    rig.renderer.render(rig.scene,rig.camera);
    waiting.push({shot,color,x,y,across,down});
   };
   // Cuts the drawn part out of a picture. Its pixel x, y is dots[at + y * line + x]; "shaded" ones come darkened by how clear
   // they are (what the graphics card gives).
   const cut=(shot,dots,at,line,across,down,shaded)=>{
    const empty=y=>{for(let i=at+y*line,end=i+across;i<end;i++)if(dots[i]>>>24)return false;return true;};
    let left=across,top=0,right=-1,bottom=down-1;
    while(top<down&&empty(top))top++;
    if(top<down){
     while(empty(bottom))bottom--;
     for(let y=top;y<=bottom;y++){
      const row=at+y*line;
      for(let x=0;x<left;x++)if(dots[row+x]>>>24)left=x;
      for(let x=across-1;x>right;x--)if(dots[row+x]>>>24)right=x;
     }
    }else{
     // A move may leave the picture for some frames (a high leap, a vanish): those are one clear pixel. An idle that
     // draws nothing means the model itself is not showing.
     if(shot.key==='main:0:0'||!${standalone})throw Error('Empty sprite '+shot.key+' frame '+shot.frame);
     (globalThis.emptyFrames||={})[shot.key]=(globalThis.emptyFrames[shot.key]||0)+1;
     left=right=153+shot.wide;top=bottom=217+shot.wide;
    }
    const w=right-left+1,h=bottom-top+1,look={left:left-shot.wide,top:top-shot.wide,w,h};
    if(!keepPixels)return look;
    look.offset=filled;filled+=w*h*4;
    if(filled>bag.length){const more=new Uint8Array(Math.max(bag.length*2,filled));more.set(bag);bag=more;bagDots=new Uint32Array(bag.buffer);}
    for(let y=0,to=look.offset/4;y<h;y++)for(let x=0,from=at+(top+y)*line+left;x<w;x++,from++,to++){
     const dot=dots[from],alpha=dot>>>24;
     if(!shaded||alpha===255||!alpha)bagDots[to]=alpha?dot:0;
     else{const full=shift=>Math.min(255,Math.round((dot>>>shift&255)*255/alpha))<<shift;bagDots[to]=(alpha<<24|full(16)|full(8)|full(0))>>>0;}
    }
    return look;
   };
   // autoHurt: the body box of a move without one of its own is what is drawn of him (in his first color)
   const body=(shot,{left,top,w,h},wide)=>{
    const boxes=shot.sampled?.boxes;
    if(!boxes||!rig.entries.get(shot.key)?.autoHurt)return;
    const insetX=w*.14,insetY=h*.05,far=wide?Math.max(-34,left-153.6+insetX):left-153.6+insetX,near=wide?Math.min(34,left-153.6+w-insetX):left-153.6+w-insetX;
    boxes.hurt.push([far,top-217.6+insetY,Math.max(8,near-far),h-2*insetY]);
   };
   const readSheet=()=>{
    const [wide,high]=SHEET;
    if(waiting.length)gl.readPixels(0,0,wide,Math.min(high,place.y+place.row),gl.RGBA,gl.UNSIGNED_BYTE,sheet);
    for(const {shot,color,x,y,across,down} of waiting){
     shot.looks[color]=cut(shot,dots,(y+down-1)*wide+x,-wide,across,down,true);   // (the sheet is read from the bottom up)
     if(color===0)for(const one of [shot,...shot.repeats])body(one,shot.looks[0],shot.wide);
    }
    waiting.length=0;Object.assign(place,{x:0,y:0,row:0});
   };
   // A pose that was drawn before (a held frame, the same clip in two moves) is not drawn again.
   const nodes=[];rig.model.traverse(node=>{if(node===rig.model||node.isBone||!node.isMesh)nodes.push(node);});
   const posed=wide=>{
    let a=2166136261,b=wide|0;
    const add=n=>{const v=Math.round(n*1e5)|0;a=Math.imul(a^v,16777619);b=Math.imul(b+v|0,1597334677)^b>>>15;};
    for(const {position:p,quaternion:q,scale:s} of nodes){add(p.x);add(p.y);add(p.z);add(q.x);add(q.y);add(q.z);add(q.w);add(s.x);add(s.y);add(s.z);}
    for(const part of parts)add(part.out?1:0);
    return (a>>>0).toString(36)+'.'+(b>>>0).toString(36);
   };
   const known=new Map();
   const capture=(job,colors,[key,time,frame,air,gulp])=>{
    const synthetic=rig.entries.get(key)?.synthetic,shot={job,key,frame,wide:0,looks:[],repeats:[]};
    if(synthetic){
     shot.sampled=drawSynthetic(rig.entries.get(key),frame);
     shot.looks=Array(colors).fill(cut(shot,new Uint32Array(ctx.getImageData(0,0,size,size).data.buffer),0,size,size,size,false));
     return shot;
    }
    let travel,restore=null,wide=0;
    const animation=+key.split(':')[1];
    const state={key,animation,frame,height:air?1:0,gulp};
    if(time!==null){state.time=time;state.clamp=true;}
    const {blend,ease}=rig.entries.get(key)||{};
    let target;
    if(blend||ease&&frame<=ease.frames){
     settle(poseOf((blend||ease).from));const from=keep(),before=partsOut((blend||ease).from[0]);
     travel=settle(blend?poseOf(blend.to):state);target=keep();
     // (a part that is only out at one end would fly in from under the floor)
     const now=partsOut(blend?blend.to[0]:key).filter(part=>before.includes(part));for(const part of parts)part.out=now.includes(part);
     mix(from,target,smoothstep(frame/((blend?rig.entries.get(key).pose_times.length:ease.frames)+1)));
     restore=target;
    }else{travel=settle(state);const now=partsOut(key);for(const part of parts)part.out=now.includes(part);}
    // only: one of the parts by itself (Rash's bike before he is on it)
    const only=rig.entries.get(key)?.only,alone=only&&parts.find(part=>part.mesh===only);
    if(only&&!alone)throw Error('Missing part '+only);
    if(only)for(const part of parts)part.out=part===alone;
    for(const part of parts){for(const mesh of part.meshes)mesh.visible=part.out;for(const mesh of part.covers)mesh.visible=!part.out;}
    const hidden=[];if(only)rig.model.traverse(node=>{if(node.isMesh&&node.visible&&!alone.meshes.some(mesh=>mesh===node||mesh.getObjectById(node.id))){hidden.push(node);node.visible=false;}});
    if(parts.some(part=>part.out&&part.wide))wide=154;
    shot.wide=wide;
    if(${standalone}&&time===null){
     frameSize(0);shot.sampled=measure(key,frame,travel);
     if(!only)shot.like=posed(wide);
    }
    const before=shot.like&&known.get(shot.like);
    if(before){
     shot.same=before.job;
     if(before.looks[0])body(shot,before.looks[0],before.wide);else before.repeats.push(shot);
    }else{
     if(shot.like)known.set(shot.like,shot);
     frameSize(wide);
     for(let color=0;color<colors;color++){
      dress(color);onSheet(shot,color,size+2*wide,size+wide);
      // the other colors are of the same pose: nothing of it is worked out again
      if(!color&&colors>1){rig.scene.matrixWorldAutoUpdate=false;for(const skeleton of skeletons)skeleton.update=()=>{};}
     }
     rig.scene.matrixWorldAutoUpdate=true;for(const skeleton of skeletons)delete skeleton.update;
    }
    for(const node of hidden)node.visible=true;
    if(restore)put(restore);   // the mixer only writes what changed: give it its own pose back
    return shot;
   };
   // A run of poses in all colors. The pictures go to the bake as plain pixels, one packet behind the drawing.
   let sending=Promise.resolve();
   globalThis.drawPoses=async(first,jobs,colors,pixels)=>{
    filled=0;keepPixels=pixels;
    const shots=jobs.map((job,i)=>capture(first+i,colors,job));readSheet();
    if(gl.isContextLost())throw Error('The graphics card stopped drawing, perhaps for lack of memory. Close other programs that use it and try again.');
    const list=new TextEncoder().encode(JSON.stringify(shots.map(({job,like,same,looks,sampled})=>same===undefined?{job,like,looks,sampled}:{job,same,sampled})));
    const body=new Blob([new Uint32Array([list.length]),list,bag.subarray(0,filled)]);
    await sending;
    sending=fetch('/drawn',{method:'POST',body}).then(async answer=>{if(!answer.ok)throw Error(await answer.text());});
   };
   globalThis.allSent=()=>sending;
   // The select-screen picture of a fighter on a KI2 base, or of one whose face was not found: his idle pose as it is.
   globalThis.idlePicture=()=>{
    filled=0;keepPixels=true;known.clear();   // (drawn before, but those pixels are gone)
    const shot=capture(0,1,['main:0:0',null,1,false,null]);readSheet();
    const {w,h,offset}=shot.looks[0],face=document.createElement('canvas');face.width=w;face.height=h;
    face.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bag.slice(offset,offset+w*h*4)),w,h),0,0);
    return face.toDataURL('image/png').split(',')[1];
   };
   return {nativeFrames:rig.shared.meta.nativeFrames, entries:[...rig.entries.values()].map(e=>({...e,duration:(rig.derivedClips.get(e.key)||rig.clips.get(e.action)).duration}))};
  })()`;
  const page=async()=>{const browser=await openBrowser(address);browsers.push(browser);return {...browser,meta:await browser.evaluate(prepare)};};
  // Two draw at the same time where the computer has room for it: each needs about 1.5 GB, and a graphics card that has to
  // swap the pictures of more of them in and out comes to a standstill.
  const helpers=Math.max(0,Math.min(+process.env.KI_BAKE_BROWSERS||2,Math.floor(os.cpus().length/3),Math.floor(os.freemem()/1.5e9))-1);
  const first=await page(),{evaluate,meta}=first,others=Array.from({length:helpers},()=>page().catch(()=>null));   // (one that does not start leaves its work to the rest)
  if(moves?.blends)console.log(await evaluate('blendReport.drawn+" changes of pose get drawn in-between frames, "+blendReport.eased+" move starts are eased, "+blendReport.same+" changes were too small to need it"'));
  const jobs=[], entries=[];
  function job(key,time,frame,air=false,gulp=null) {
   jobs.push([key,time,frame,air,gulp]);return jobs.length-1;
  }
  for(const e of meta.entries){
   const id=+e.key.split(':')[1], times=e.pose_times||[];
   const air=custom?!!e.airborne:[13,29,30,44,46,47,67,68,73,74,79,94,97,103].includes(id);
   const frames=Array.from({length:Math.max(1,times.length)},(_,i)=>job(e.key,null,i+1,air&&id!==97));
   const airborne=!custom&&id===97?frames.map((_,i)=>job(e.key,null,i+1,true)):undefined;
   const sampled=e.loop||e.normalizedNativeFrames||e.timeline||e.key.startsWith('custom:');
   const steps=sampled?Math.ceil(e.duration*30):0;
   const timed=sampled?Array.from({length:steps+1},(_,i)=>job(e.key,Math.min(i/30,e.duration),1,air&&id!==97)):undefined;
   const gulp=!custom&&e.key==='custom:901:0'?Array.from({length:34},(_,i)=>job(e.key,20/60,1,false,i)):undefined;
   entries.push({key:e.key,...(standalone?{airAction:e.airAction}:{}),pose_times:times,duration:e.duration,frames,airborne,timed,gulp,loop:e.loop,normalizedNativeFrames:e.normalizedNativeFrames,timeline:e.timeline});
  }
  if(standalone)checkMoves(entries,moves);
  if(custom)fs.mkdirSync(packRoot,{recursive:true});
  staging=custom?fs.mkdtempSync(path.join(packRoot,'.fighter-bake-')):output;
  fs.mkdirSync(staging,{recursive:true});
  writeJSON(path.join(staging,'frames.json'),{version:1,nativeFrames:meta.nativeFrames,entries});
  const count=measuring?1:model.colors.length;
  let automaticPortrait;
  if(standalone&&portrait==='--auto'&&!measuring){
   await evaluate('rig.setColor(0)');
   const face=await evaluate('faceShot()');
   if(face)automaticPortrait=Buffer.from(face,'base64');
   if(process.env.KI_PORTRAIT_ONLY){if(face)fs.writeFileSync(process.env.KI_PORTRAIT_ONLY,automaticPortrait);fs.rmSync(staging,{recursive:true,force:true});staging=null;return;}
  }
  if(!measuring)encoders=openEncoders(Math.max(1,Math.min(8,os.cpus().length-2)));
  // drawn[job]: {same: a job with the same pose} or {like: its pose in short, looks: for each color {file (its key in pictures), left, top, w, h}}
  const drawn=[],pictures=new Map(),measured=[];
  receive=async packet=>{
   const length=packet.readUInt32LE(0),pixels=packet.subarray(4+length);
   for(const {job,like,same,looks,sampled} of JSON.parse(packet.toString('utf8',4,4+length))){
    measured[job]=sampled??null;drawn[job]={same,like,looks};
    if(same===undefined&&!measuring)for(const look of looks){
     const {w,h,offset}=look,bytes=pixels.subarray(offset,offset+w*h*4);
     look.file=crypto.createHash('sha1').update(w+'x'+h+' ').update(bytes).digest('hex');
     if(!pictures.has(look.file)){const made=encoders.encode(w,h,bytes);made.catch(()=>{});pictures.set(look.file,made);}
    }
   }
   // the drawing waits for the encoders before it fills the memory
   while(encoders?.waiting()>2e8)await wait(20);
  };
  // The work in runs of some poses: one browser takes them from the start, the others from the end.
  const RUN=48,runs=Array.from({length:Math.ceil(jobs.length/RUN)},(_,i)=>i*RUN);
  let finished=0,said=-1;
  const say=()=>{
   const step=Math.floor(finished*100/jobs.length);
   if(step!==said)console.log('Rendering '+finished+' / '+jobs.length+' poses in '+count+(count===1?' color':' colors'));said=step;
  };
  const draw=async(browser,next)=>{
   if(!browser)return;
   await browser.evaluate('startSheets()');
   while(runs.length){
    const start=next();
    await browser.evaluate('drawPoses('+start+','+JSON.stringify(jobs.slice(start,start+RUN))+','+count+','+!measuring+')');
    finished+=Math.min(RUN,jobs.length-start);say();
   }
   await browser.evaluate('allSent()');
  };
  say();
  await Promise.all([draw(first,()=>runs.shift()),...others.map(other=>other.then(browser=>draw(browser,()=>runs.pop())).catch(()=>{}))]);
  // what a helper that closed early (too little memory) left open
  for(let start=0;start<jobs.length;start+=RUN)if(Array.from({length:Math.min(RUN,jobs.length-start)},(_,i)=>drawn[start+i]).includes(undefined))runs.push(start);
  if(runs.length){finished=jobs.length-RUN*runs.length;await draw(first,()=>runs.shift());}
  if(!measuring){
   // (two browsers may both have drawn a pose: the first job's pictures count)
   const poses=new Map(),shots=jobs.map((_,job)=>{
    let shot=drawn[job];while(shot?.same!==undefined)shot=drawn[shot.same];
    if(!shot)throw Error('The picture of pose '+job+' is missing.');
    if(shot.like&&!poses.has(shot.like))poses.set(shot.like,shot);
    return shot.like?poses.get(shot.like):shot;
   });
   for(let color=0;color<count;color++){
    const images=new Map(),names=new Map(),anchors=[];
    for(const {looks} of shots){
     const {file,left,top,w,h}=looks[color];
     if(!names.has(file)){names.set(file,names.size+'.webp');images.set(names.get(file),await pictures.get(file));}
     anchors.push([names.get(file),153.6-left,217.6-top,w,h]);
    }
    const dir=path.join(staging,'color-'+color),bytes=writePack(dir,images);writeJSON(path.join(dir,'anchors.json'),anchors);
    console.log('Color '+(color+1)+': '+jobs.length+' poses, '+images.size+' unique images, '+(bytes/1048576).toFixed(2)+' MiB');
   }
   if(!automaticPortrait&&custom&&portrait==='--auto')automaticPortrait=Buffer.from(await evaluate('idlePicture()'),'base64');
  }
  if(standalone)finishStandalone(entries,measured,moves);
  if(custom){
   console.log('Writing playable pack');
   const {sackSound, ...supported}=original;
   const fighter={...supported,portraitUrl:'portrait'+(portrait==='--auto'?'.png':path.extname(portrait).toLowerCase()),model:{sprites:'frames.json',colors:model.colors.map(color=>color?.textures?null:color),...(paletteNames?.length?{paletteNames}:{})}};
   if(nameCall){fighter.nameCall='name-call'+path.extname(nameCall).toLowerCase();fs.copyFileSync(nameCall,path.join(staging,fighter.nameCall));}
   const portraitFile=path.join(staging,fighter.portraitUrl);
   if(measuring)delete fighter.portraitUrl;
   else if(portrait==='--auto')fs.writeFileSync(portraitFile,automaticPortrait);
   else fs.copyFileSync(portrait,portraitFile);
   if(moves){fighter.moveData='moves.json';writeJSON(path.join(staging,fighter.moveData),standaloneResult?.moves||moves);}
   const boxes=standaloneResult?.collision||collision;
   if(boxes){fighter.collisionData='collision.json';writeJSON(path.join(staging,fighter.collisionData),boxes);}
   if(audio){
    fighter.audioCues=audio.cues;
    fs.mkdirSync(path.join(staging,'audio'));
    if(!measuring)for(const clip of audio.clips)fs.copyFileSync(clip.input,path.join(staging,clip.output));
   }
   writeJSON(path.join(staging,'pack.json'),{version:1,fighter});
   moveFolder(staging,output);
  }else{
   const fighter={...original,id:'ultimate_santa_jago1',name:'Santa_Jago1',model:{sprites:'frames.json',colors:model.colors,
    hitEffect:original.model.hitEffect,sweets:original.model.sweets}};
   fs.mkdirSync(path.join(output,'Audio'),{recursive:true});fs.mkdirSync(path.join(output,'props'),{recursive:true});
   for(const file of [fighter.portraitUrl,fighter.sackSound,fighter.model.sweets,'Credits & Disclosure.txt']){
    fs.copyFileSync(path.join(root,source,file),path.join(output,file));
   }
   fs.writeFileSync(path.join(output,'pack.json'),JSON.stringify({version:1,order:2,fighter},null,2)+'\n');
  }
  // (an import moves the pack into place itself, and says so then)
  if(!path.basename(packRoot).startsWith(STAGE))console.log('Finished: '+output);
 }finally{
  encoders?.close();await Promise.all(browsers.map(browser=>browser.close()));
  server.closeAllConnections();server.close();vfs?.close();
  if(custom&&staging&&path.dirname(staging)===packRoot&&path.basename(staging).startsWith('.fighter-bake-'))fs.rmSync(staging,{recursive:true,force:true});
 }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
