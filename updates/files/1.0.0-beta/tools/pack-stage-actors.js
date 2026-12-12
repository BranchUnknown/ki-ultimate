'use strict';
// Bundles each KI2 stage-prop art folder (tools/stage-actors-art.js) into textures.kipack (js/render/texture-packs.js),
// so a stage's few hundred small frames load in one request.   node tools/pack-stage-actors.js
const fs=require('fs'),path=require('path');
for(const game of ['kinst','kinst2'])for(const dir of fs.readdirSync(path.join(__dirname,'../../ki-arcade/out/art',game,'stage_actors')).filter(d=>/^\d+$/.test(d))){
 const root=path.join(__dirname,'../../ki-arcade/out/art',game,'stage_actors');
 const folder=path.join(root,dir),files=fs.readdirSync(folder).filter(f=>f.endsWith('.png')&&!f.endsWith('.index.png')).sort(),index={},payloads=[];let offset=0;
 for(const f of files){const b=fs.readFileSync(path.join(folder,f));index[f]=[offset,b.length,'image/png'];offset+=b.length;payloads.push(b);}
 const header=Buffer.from(JSON.stringify(index)),prefix=Buffer.alloc(8);prefix.write('KITP');prefix.writeUInt32LE(header.length,4);
 fs.writeFileSync(path.join(folder,'textures.kipack'),Buffer.concat([prefix,header,...payloads]));
 console.log(game+' stage '+dir+': '+files.length+' frames, '+((8+header.length+offset)/1048576).toFixed(2)+' MB');
}
