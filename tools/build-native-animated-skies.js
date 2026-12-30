'use strict';
// Lossless source-rendered skyline phases, with shared 16x8 RGB555 tiles.
// KI2 8802DBB4/DCB8: Orchid has 98 half-rate phases; Tusk has 100.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const {fixture,tracedFixture}=require('./probe-stage-sky');require('../js/data/native-stages');
// KI_BUILD_CHECKS=sample (set by tools/release/build-data.js for installs): check a sample of the camera views
// against the source renderer instead of every one (the extraction itself is unchanged)
const FULL=process.env.KI_BUILD_CHECKS!=='sample';
for(const n of(process.argv.slice(2).length?process.argv.slice(2).map(Number):[4,11])){
 const stage=KINativeStageCatalog.find(s=>s.game===2&&s.n===n),period=n===4?98:100,{render}=tracedFixture(n),emulated=fixture(n).render,tiles=[],known=new Map(),frames=[];let samples=0;
 for(const f of stage.frames){const ids=new Uint32Array(period/2*600);
  for(let phase=0;phase<period;phase+=2){const pixels=render(f.index*8,phase);
   for(let y=0,t=phase/2*600;y<240;y+=8)for(let x=0;x<320;x+=16,t++){
    const tile=Buffer.allocUnsafe(256);for(let dy=0;dy<8;dy++)for(let dx=0;dx<16;dx++)tile.writeUInt16LE(pixels[(y+dy)*320+x+dx],(dy*16+dx)*2);
    const key=tile.toString('base64');let id=known.get(key);if(id===undefined){id=tiles.length;known.set(key,id);tiles.push(tile);}ids[t]=id;
   }
   samples++;
  }
  frames.push({index:f.index,map:Buffer.from(ids.buffer).toString('base64')});
  // Check odd phases, cycle wrap and reconstruction independently of extraction.
  if(FULL||frames.length%8===1||f===stage.frames.at(-1))for(const time of[1,35,period-1,period+35,360]){const expected=emulated(f.index*8,time),actual=new Uint16Array(76800),phase=Math.floor((time%period)/2);
   for(let y=0,t=phase*600;y<240;y+=8)for(let x=0;x<320;x+=16,t++){const tile=tiles[ids[t]];for(let dy=0;dy<8;dy++)for(let dx=0;dx<16;dx++)actual[(y+dy)*320+x+dx]=tile.readUInt16LE((dy*16+dx)*2);}
   assert.deepEqual(actual,expected,'Animated skyline '+n+'/'+f.index+'/'+time);samples++;
  }
  if(frames.length%10===0)console.log('Sky '+n+': '+frames.length+'/'+stage.frames.length+' cameras, '+tiles.length+' unique tiles');
 }
 const data={version:4,period,tiles:Buffer.concat(tiles).toString('base64'),frames},out=path.resolve(__dirname,'../../ki-arcade/out',stage.dir,'sky.json.gz');fs.writeFileSync(out,zlib.gzipSync(JSON.stringify(data),{level:9}));
 console.log('PASS: KI2 '+n+' '+samples+' source frames / independent reconstructions; '+tiles.length+' tiles; '+fs.statSync(out).size+' compressed bytes');
}
