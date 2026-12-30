'use strict';
// Reproducible, resumable movie extraction with the original decoder (translated code). No GPU.
//   node tools/build-media-frames.js [game]                 gallery frames: assets/stills/ki<game>/media/NN/frame-NNN.png + manifests
//   node tools/build-media-frames.js --video <game> <n>...  entries of the game's media table (KI1 8803D560, KI2 8803C2A8):
//     ki-arcade/out/art/<kinst|kinst2>/video/NN_lba<LBA>/fNNN.png, and the gallery frames of the same movie, from one decode
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const {Machine}=require('../js/engine/cpu'),{png}=require('../../ki-arcade/tools/emu/kinst');
const arcade=path.resolve(__dirname,'../../ki-arcade'),OUT=0x700000,EMPTY=0xFFFF;   // EMPTY: bit 15 is never set in a decoded pixel
const GAMES={1:{name:'kinst',program:'kinst_l15d.bin',decoder:[0x88031170,0x88031250],table:0x3D560,manifest:'manifest.json',first:2},
 2:{name:'kinst2',program:'kinst2_l14.bin',decoder:[0x8802df10,0x8802dff0],table:0x3C2A8,manifest:'media-manifest.json',first:0}};   // first: the gallery inventory's number of table entry 0
const sha=b=>crypto.createHash('sha256').update(b).digest('hex'),pad=(n,w)=>String(n).padStart(w,'0'),stills=game=>path.resolve(__dirname,'../assets/stills/ki'+game);
const source=game=>({raw:fs.readFileSync(path.join(arcade,'out',GAMES[game].program)),fd:fs.openSync(path.join(arcade,'disk',GAMES[game].name+'.raw'),'r')});
function read(fd,lba,sectors){const bank=Buffer.alloc(sectors*512);if(fs.readSync(fd,bank,0,bank.length,lba*512)!==bank.length)throw Error('Short source bank');return bank;}
function rgba(pixels,W,H){const out=new Uint8Array(W*H*4);for(let y=0,o=0;y<H;y++)for(let x=0;x<W;x++,o+=4){const v=pixels[y*320+x];out[o]=(v&31)*255/31;out[o+1]=(v>>>5&31)*255/31;out[o+2]=(v>>>10&31)*255/31;out[o+3]=255;}return out;}
// calls onFrame(number, pixels of the 320x240 buffer, width, height drawn) for each frame; returns the frame count.
// The buffer keeps what a smaller frame leaves uncovered, as a player's screen does.
function decode(game,raw,bank,onFrame,expected){
 const [init,next]=GAMES[game].decoder,m=new Machine(require('../js/engine/gen/ki'+game),raw,{ki2:game===2});m.ram2.set(bank,0x180000);m.rl[29]=0x887ff000|0;m.rh[29]=-1;m.rl[4]=0;m.rl[5]=0x88180000|0;m.rh[5]=-1;m.call(init,10000000);
 const count=m.rl[2],pixels=new Uint16Array(76800),out=m.r2_16.subarray(OUT/2,OUT/2+76800);if(expected!==undefined&&count!==expected)throw Error('Source frame count changed');
 for(let frame=0;frame<count;frame++){out.fill(EMPTY);m.rl[26]=(0x88000000+OUT)|0;m.rh[26]=-1;m.call(next,20000000);let W=0,H=0;
  for(let y=0,i=0;y<240;y++)for(let x=0;x<320;x++,i++)if(out[i]!==EMPTY){pixels[i]=out[i];if(x>=W)W=x+1;H=y+1;}
  onFrame(frame,pixels,W,H);}
 return count;
}
// collects a movie's gallery frames; done() writes the record last, so a movie without one is decoded again
function gallery(game,e){const dir=path.join(stills(game),'media',pad(e.index,2));fs.mkdirSync(dir,{recursive:true});const record={...e,width:320,height:240,decoder:GAMES[game].decoder.map(n=>'0x'+n.toString(16)),frames:[]};
 return{frame(frame,pixels,image){const file='frame-'+pad(frame,3)+'.png';fs.writeFileSync(path.join(dir,file),image);record.frames.push({frame,file,pixelsSHA256:sha(Buffer.from(pixels.buffer))});},done(){record.complete=true;fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(record,null,2));}};}
const movies=(game,list)=>list.entries.filter(e=>game===2||e.kind==='movie');
// a video frame appears under its name only when it is whole: an interrupted install takes a movie with all its files as done
function writeWhole(file,data){fs.writeFileSync(file+'.tmp',data);fs.renameSync(file+'.tmp',file);}
function video(game,numbers){const G=GAMES[game],{raw,fd}=source(game),listFile=path.join(stills(game),G.manifest),list=fs.existsSync(listFile)?movies(game,JSON.parse(fs.readFileSync(listFile))):[];
 try{for(const n of numbers){const lba=raw.readUInt32LE(G.table+16*n),bank=read(fd,lba,raw.readUInt32LE(G.table+16*n+4));if(bank[0]!==3){console.log('entry',n,'lba',lba,'not format 3');continue;}
  const dir=path.join(arcade,'out/art',G.name,'video',pad(n,2)+'_lba'+lba),e=list.find(e=>e.index===n+G.first);if(e&&(e.lba!==lba||e.bankSHA256!==sha(bank)))throw Error('Source bank changed');const pictures=e&&gallery(game,e);fs.mkdirSync(dir,{recursive:true});
  const count=decode(game,raw,bank,(frame,pixels,W,H)=>{const full=W===320&&H===240?png(rgba(pixels,W,H),W,H):null;if(W&&H)writeWhole(path.join(dir,'f'+pad(frame,3)+'.png'),full||png(rgba(pixels,W,H),W,H));pictures?.frame(frame,pixels,full||png(rgba(pixels,320,240),320,240));},e?.frames);
  pictures?.done();console.log('entry',n,'lba',lba,'frames',count);
 }}finally{fs.closeSync(fd);}}
function build(game){const G=GAMES[game],out=stills(game),list=JSON.parse(fs.readFileSync(path.join(out,G.manifest))),{raw,fd}=source(game),manifest={game,decoder:G.decoder.map(n=>'0x'+n.toString(16)),sourceTable:list.table,entries:[]},save=()=>fs.writeFileSync(path.join(out,'decoded-media-manifest.json'),JSON.stringify(manifest,null,2));
 try{for(const e of movies(game,list)){const dir=path.join(out,'media',pad(e.index,2)),entry={index:e.index,lba:e.lba,sectors:e.sectors,count:e.frames,manifest:'media/'+pad(e.index,2)+'/manifest.json'};let prior;try{prior=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));}catch{}
  if(prior?.complete&&prior.bankSHA256===e.bankSHA256&&prior.frames.length===e.frames&&prior.frames.every(f=>fs.existsSync(path.join(dir,f.file)))){manifest.entries.push(entry);console.log('RESUME',game,e.index,prior.frames.length);continue;}
  const bank=read(fd,e.lba,e.sectors);if(sha(bank)!==e.bankSHA256)throw Error('Source bank changed');const pictures=gallery(game,e);
  decode(game,raw,bank,(frame,pixels)=>pictures.frame(frame,pixels,png(rgba(pixels,320,240),320,240)),e.frames);
  pictures.done();manifest.entries.push(entry);save();console.log('PASS original movie',game,e.index,e.frames);
 }}finally{fs.closeSync(fd);}manifest.complete=true;manifest.totalFrames=manifest.entries.reduce((n,e)=>n+e.count,0);save();console.log('PASS complete original movie export',game,manifest.entries.length,manifest.totalFrames);return manifest;}
if(require.main===module){const args=process.argv.slice(2);if(args[0]==='--video')video(Number(args[1]),args.slice(2).map(Number));else for(const game of args[0]?[Number(args[0])]:[1,2])build(game);}module.exports={build,video};
