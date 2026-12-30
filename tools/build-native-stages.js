'use strict';
// Inventory actual dumped camera frames; never synthesize filenames for missing frames.
const fs=require('node:fs'),path=require('node:path');
require('../js/data/roster.js');
require('../js/engine/native.js');require('../js/engine/native-camera.js');
const root=path.join(__dirname,'../../ki-arcade/out'),stages=[];let bundleBytes=0;
const images=[null,...['kinst_l15d.bin','kinst2_l14.bin'].map((file,i)=>new KINative.Image(i+1,new Uint8Array(fs.readFileSync(path.join(root,file)))))];
// KI1 13 (skull room): no camera limit (8800E450 holds 10000) and the background loops through its 20 frames
// (88030AC0: camera step modulo 160); centred on the arcade's start camera 2152 px, pan divisor 350 (8800E424)
const SKULL_ROOM={min:0,max:2*2152,depth:0xE400,edge:128,step:4,shift:3,panDivisor:350,wrap:20};
for(const game of [1,2])for(const stage of KIRoster.stages[game]){
 if((game===1?[5,6,7,8,9]:[5,6,7,8,9]).includes(stage.n))continue;
 const dir='art/'+(game===1?'kinst':'kinst2')+'/stages/'+String(stage.n).padStart(2,'0'),folder=path.join(root,dir);
 if(!fs.existsSync(folder))continue;
 const frames=fs.readdirSync(folder).filter(f=>/^bg_\d+\.png$/.test(f)).map(file=>({index:Number(file.slice(3,-4)),file})).sort((a,b)=>a.index-b.index);
 if(!frames.length)continue;
 const index={},payloads=[];let offset=0;
 for(const frame of frames){const image=fs.readFileSync(path.join(folder,frame.file));if(image.readUInt32BE(16)!==320||image.readUInt32BE(20)!==240)throw Error('Invalid stage frame '+frame.file);index[frame.file]=[offset,image.length,'image/png'];offset+=image.length;payloads.push(image);}
 const header=Buffer.from(JSON.stringify(index)),prefix=Buffer.alloc(8);prefix.write('KITP');prefix.writeUInt32LE(header.length,4);
 if(!process.argv.includes('--catalog-only'))fs.writeFileSync(path.join(folder,'textures.kipack'),Buffer.concat([prefix,header,...payloads]));bundleBytes+=8+header.length+offset;
 stages.push({id:'ki'+game+':'+stage.n,game,n:stage.n,name:stage.name,dir,frames,camera:game===1&&stage.n===13?SKULL_ROOM:KINativeCamera.profile(images[game],stage.n),...(fs.existsSync(path.join(folder,'sky-symbolic.json.gz'))?{sky:'sky-symbolic.json.gz'}:fs.existsSync(path.join(folder,'sky.json.gz'))?{sky:'sky.json.gz'}:{}),...(fs.existsSync(path.join(folder,'motion.bin.gz'))?{motion:'motion.bin.gz'}:{}),...(fs.existsSync(path.join(folder,'sides.bin.gz'))?{wideSides:'sides.bin.gz'}:{})});
}
// Real-time 3D stages: drawn by the original renderer from a RAM pack (tools/build-stage3d-packs.js,
// js/render/native-stage3d.js). Their floor is a square of half-extent E px (fighters past it fall: KI1 FloorHeight
// 8800861C, table 880085E0 by variant; KI2 8800F828, table 8800F8EC by stage; KI2 6 drops only at z <= -3000).
// The arcade keeps fighters well inside that edge (its wall / camera clamp; the camera also turns, so the limits are
// lopsided): measured by tools/probe-stage3d-walls.js on the board, both fighters pushed out along z = 0. The world
// clamps the fighters to these 'walls' (native-world.js).
// (KI2 9's right-hand push ends in a ring-out reset on the board: its right wall is the arcade's own bound, 880101FC
// +168, plus the 2 px 8801011C adds. The platform is off-centre, so the left limit does not fit the right side)
const WALLS={'ki2:5':[-432,430],'ki1:5':[-580,579],'ki1:20':[-580,579],'ki1:6':[-560,560],'ki1:7':[-512,512],'ki1:8':[-400,403],'ki1:9':[-276,275],'ki2:6':[-644,643],'ki2:7':[-282,306],'ki2:8':[-226,306],'ki2:9':[-266,170],'ki2:10':[-392,467]};
// KI1 FighterLanding 880087D0/8914 -> 88008B2C indexes the stage-5
// bounds at 88008BD8/8BDC. Do not use the old measured walk overshoot.
const BRIDGE_WALLS=[images[1].u32(0x88008BD8)|0,images[1].u32(0x88008BDC)|0].map(v=>v/256);
WALLS['ki1:5']=WALLS['ki1:20']=BRIDGE_WALLS;
const floorExtent=(game,n)=>game===1?(n===5||n===20?0:images[1].u16(0x880085E0+n*2)):n===6?0:images[2].u16(0x8800F8EC+n*2);
// The bridges are not 3D: their own native ports, same interface (KI1 5 canyon: native-stage3d-port-ki1-bridge.js;
// KI2 5 Tiger Shrine: native-stage3d-port-ki2-bridge.js, 2D panorama + spring bridge + mist drawn over the actors;
// KI1 20 = $14, Eyedol's lava Warehouse Basement: the canyon renderer with variant $88034F3A = 1 from its own pack)
for(const game of [1,2])for(const stage of KIRoster.stages[game].filter(s=>(s.n>=5&&s.n<=10)||(game===1&&s.n===20))){
 const dir='art/'+(game===1?'kinst':'kinst2')+'/stages3d/'+String(stage.n).padStart(2,'0');if(!fs.existsSync(path.join(root,dir,'ram.bin.gz')))continue;
 const bridge=game===1&&(stage.n===5||stage.n===20),separation=BRIDGE_WALLS[1]-BRIDGE_WALLS[0];
 stages.push({id:'ki'+game+':'+stage.n,game,n:stage.n,name:stage.name,dir,stage3d:'ram.bin.gz',...(stage.n===5||stage.n===20?{port:'ki'+game+'-bridge'}:{}),frames:[],floorExtent:floorExtent(game,stage.n),walls:WALLS['ki'+game+':'+stage.n],camera:{min:0,max:1024,depth:0xE400,edge:bridge?separation/2:128,step:4,shift:3,panDivisor:1,...(bridge?{bridge:true,separation}:{})}});
}
for(const stage of stages)if(stage.sky)delete stage.motion;
// KI_KEEP_CATALOG=1 (tools/release/build-data.js): leave the shipped catalog alone, it has fields added later
if(!process.env.KI_KEEP_CATALOG)fs.writeFileSync(path.join(__dirname,'../js/data/native-stages.js'),'// Generated by tools/build-native-stages.js from existing 320x240 camera frames.\n'+'globalThis.KINativeStageCatalog='+JSON.stringify(stages)+';\n');
console.log('Indexed '+stages.length+' pre-rendered stages / '+stages.reduce((n,s)=>n+s.frames.length,0)+' camera frames; '+(bundleBytes/1048576).toFixed(1)+' MB in single-request stage bundles');

