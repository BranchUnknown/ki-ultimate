'use strict';
// Stage packs for the real-time 3D stages (KI2 6-10, KI1 6-8; KI1 5, the canyon, is a layered 2D renderer), drawn in
// native mode by the original renderer (js/render/native-stage3d.js). A pack is the 8 MB RAM of a fight snapshot on
// that stage with the fighter art / program copy area cleared (KI2 880A0000..88602000, KI1 880A0000..88600000; frames
// stay identical with the camera swung both ways) and every actor slot past the two fighters emptied.
//   node tools/build-stage3d-packs.js [kinst|kinst2] [stage ...]   -> ki-arcade/out/art/<game>/stages3d/NN/ram.bin.gz
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const root=path.join(__dirname,'../../ki-arcade/out');
const args=process.argv.slice(2),game=args[0]==='kinst'?'kinst':'kinst2',nums=args.filter(a=>/^\d+$/.test(a)).map(Number);
const G={kinst:{state:'ki_fight_stage',stages:[6,7,8],clear:[0x000A0000,0x00600000],actors:0x08BC00,slots:0x20,particles:[0x08A620,0x08BC00]},
 kinst2:{state:'ki2_fight_stage',stages:[6,7,8],clear:[0x000A0000,0x00602000],actors:0x7FC0B0,slots:0x26}}[game];
for(const stage of nums.length?nums:G.stages){
 const b=zlib.gunzipSync(fs.readFileSync(path.join(root,'state',G.state+stage+'.gz'))),n=b.readUInt32LE(0);
 const ram=Buffer.from(b.subarray(4+n+0x80000,4+n+0x880000));
 ram.fill(0,...G.clear);
 for(let slot=2;slot<G.slots;slot++)ram.fill(0,G.actors+slot*0x100,G.actors+slot*0x100+0x100);   // other actors: not projected
 if(G.particles)ram.fill(0,...G.particles);
 const dir=path.join(root,'art',game,'stages3d',String(stage).padStart(2,'0'));fs.mkdirSync(dir,{recursive:true});
 const gz=zlib.gzipSync(ram,{level:9});fs.writeFileSync(path.join(dir,'ram.bin.gz'),gz);
 console.log(game+' stage '+stage+': '+(gz.length/1048576).toFixed(2)+' MB');
}
