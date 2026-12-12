'use strict';
// Probe (Claude): the arcade's own walking limits on the 3D stages along the native line (z = 0). Both fighters are
// written far out (900 / 940 px, then mirrored) every frame on the board emulator; where the game puts them back is
// the wall. Results are the catalog's 'walls' (tools/build-native-stages.js).
//   node tools/probe-stage3d-walls.js 2:6 2:7 2:8 1:6 1:7 1:8
const path=require('path'),root=path.join(__dirname,'../../ki-arcade');
const {KInst}=require(path.join(root,'tools/emu/kinst.js'));
for(const spec of process.argv.slice(2)){const [g,st]=spec.split(':'),ki2=g==='2',P1=ki2?0x887FC0B0:0x8808BC00;const res=[];
 for(const side of [1,-1]){const k=new KInst(ki2?{rom:path.join(root,'roms/kinst2/ki2-l14.u98'),disk:path.join(root,'disk/kinst2.raw'),ki2:true}:{rom:path.join(root,'roms/kinst/ki-l15d.u98'),disk:path.join(root,'disk/kinst.raw'),ki2:false});
  k.load(path.join(root,'out/state/'+(ki2?'ki2':'ki')+'_fight_stage'+st+'.gz'));
  let a=[0,0];for(let f=0;f<120;f++){for(const i of [0,1]){k.wr32(P1+i*256+4,side*(900+i*40)*256);k.wr32(P1+i*256+8,0);}k.runFrame();a=[0,1].map(i=>k.rd32(P1+i*256+4)>>8);}
  res.push(a.join('/'));}
 console.log(spec,'right',res[0],'left',res[1]);}
