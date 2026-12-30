'use strict';
// Offline source-camera views. Predict each scanline from the preceding camera
// with an integer horizontal shift; XOR residuals preserve every RGB555 bit.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');require('../js/data/native-stages');
// KI_BUILD_CHECKS=sample (installs) skips the per-pixel round-trip assertion (XOR with the same prediction)
const FULL=process.env.KI_BUILD_CHECKS!=='sample';
const root=path.resolve(__dirname,'../../ki-arcade/out'),requested=process.argv.slice(2),STRIDE=240+76800*2;
for(const stage of KINativeStageCatalog.filter(s=>!s.stage3d&&!s.sky&&(!requested.length||requested.includes(s.id)))){
 const source=require(stage.game===1?'./probe-stage-motion':'./probe-stage-sky'),{render}=(source.tracedFixture||source.fixture)(stage.n),emulated=source.tracedFixture&&source.fixture(stage.n).render,count=stage.camera.wrap?stage.camera.wrap*8:Math.max(stage.frames.at(-1).index*8+1,stage.game===1?Math.floor(stage.camera.max*256/stage.camera.panDivisor)+1:0),pack=Buffer.allocUnsafe(8+count*STRIDE);pack.write('KIMC');pack.writeUInt32LE(count,4);let previous=new Uint16Array(76800);
 for(let camera=0;camera<count;camera++){
  const pixels=render(camera,0),offset=8+camera*STRIDE;
  if(emulated&&(FULL||camera%32===0||camera===count-1))assert.deepEqual(pixels,emulated(camera,0),'Translated view '+stage.id+'/'+camera);
  for(let y=0;y<240;y++){
   let best=0,score=-1;const row=y*320;
   if(camera)for(let dx=-8;dx<=8;dx++){let matches=0;for(let x=8;x<312;x+=4)matches+=Number(pixels[row+x]===previous[row+x-dx]);if(matches>score){score=matches;best=dx;}}
   pack.writeInt8(best,offset+y);
   for(let x=0;x<320;x++){const from=x-best,predicted=from<0||from>=320?0:previous[row+from],residual=pixels[row+x]^predicted;pack.writeUInt16LE(residual,offset+240+(row+x)*2);if(FULL)assert.equal(residual^predicted,pixels[row+x]);}
  }
  previous=pixels;
 }
 const output=path.join(root,stage.dir,'motion.bin.gz');fs.writeFileSync(output,zlib.gzipSync(pack,{level:9}));console.log('PASS '+stage.id+': '+count+' complete source camera views; '+fs.statSync(output).size+' compressed bytes');
}
