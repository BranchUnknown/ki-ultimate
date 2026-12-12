'use strict';
const fs=require('fs'),path=require('path'),A=require('./stage-actors-art'),{normalIndex}=require('./stage-actors-particles-ki2-art'),{decode:additive}=require('./build-native-additive'),{png}=require('../../ki-arcade/tools/emu/kinst');
const root=path.resolve(__dirname,'../../ki-arcade'),out=path.join(root,'out/art/kinst2/stage_particles'),stages=[0,3,4,11,12,15];
function build(){
 const manifest=JSON.parse(fs.readFileSync(path.join(out,'meta.json'))),fd=fs.openSync(path.join(root,'disk/kinst2.raw'),'r'),boot=Buffer.alloc(485*512);fs.readSync(fd,boot,0,boot.length,400*512);fs.closeSync(fd);
 const palettes=new Set([78]),inventory=[];let total=0;
 for(const stage of stages){
  const a=A.assets(stage),old=JSON.parse(fs.readFileSync(path.join(root,'out/art/kinst2/stage_actors',String(stage).padStart(2,'0'),'meta.json'))),missingChunks=[10,11].filter(id=>!a.chunks.some(c=>c.id===id));
  for(const f of old.frames)palettes.add(f.palette&127);
  const counts={normal:0,add:0};
  for(const blend of ['normal','add']){
   const bank='stage-'+String(stage).padStart(2,'0')+'-'+blend,folder=path.join(out,bank);if(fs.existsSync(folder))throw Error('Refusing to overwrite existing bank '+bank);
   fs.mkdirSync(folder,{recursive:true});const meta={bank,stage,blend,palette:78,missingImpactChunks:missingChunks,frames:[]};
   for(let j=0;j<a.chunks.length;j++){const c=a.chunks[j];if(old.chunks[j].blend!==blend)continue;
    for(let i=0;i<c.offsets.length;i++){const sourceOffset=c.at+c.offsets[i],empty=c.offsets[i]===c.length,w=empty?0:a.bytes.readUInt16LE(sourceOffset+4),h=empty?1:a.bytes.readUInt16LE(sourceOffset+6),f=empty?{x:0,y:0,w:1,h:1,sourceWidth:0,rgba:new Uint8Array(4)}:blend==='add'?{x:a.bytes.readInt16LE(sourceOffset),y:a.bytes.readInt16LE(sourceOffset+2),w,h,sourceWidth:w,rgba:additive(a.bytes,{offset:sourceOffset,w,h})}:normalIndex(a.bytes,sourceOffset,78);
     const file='a'+c.id+'_f'+(i+1)+'.index.png';if(fs.existsSync(path.join(folder,file)))throw Error('Duplicate frame '+file);fs.writeFileSync(path.join(folder,file),png(f.rgba,f.w,f.h));const{rgba,...geometry}=f;meta.frames.push({chunk:c.id,frame:i+1,file,...geometry,empty,sourceOffset,sourceChunkOffset:c.at,indexEncoding:blend==='add'?'red >> 3 = ramp entry':'red = palette byte offset'});counts[blend]++;total++;
    }
   }
   fs.writeFileSync(path.join(folder,'meta.json'),JSON.stringify(meta,null,2));manifest.banks.push({bank,frames:meta.frames.length});
  }
  inventory.push({stage,...counts,missingImpactChunks:missingChunks});console.log('PASS: stage '+stage+' companion art '+JSON.stringify(counts)+'; missing 10/11: '+missingChunks.join(','));
 }
 for(const p of [...palettes].sort((a,b)=>a-b))manifest.palettes[p]=Array.from({length:128},(_,i)=>boot.readUInt16LE(p*256+i*2));
 manifest.revision3={stages:inventory,newFrames:total,notes:'Complete companion chains; absent chunks 10/11 are explicit. This new file is the merged root meta.json replacement candidate; the original was preserved.'};
 const target=path.join(out,'meta.revision3.json');if(fs.existsSync(target))throw Error('Refusing to overwrite existing manifest');fs.writeFileSync(target,JSON.stringify(manifest,null,2));console.log('PASS: '+total+' new companion index PNGs; '+palettes.size+' source palettes');return manifest;
}
if(require.main===module)build();module.exports={build,stages};
