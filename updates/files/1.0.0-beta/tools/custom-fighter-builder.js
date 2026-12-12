'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readClips, loadAnimationMap } = require('./import-fighter-animations');
const { convertMoveExport } = require('./convert-move-export');
const { importAudioCues } = require('./import-fighter-audio');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const write = (file,data) => fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'});

function main([action,...args]) {
 if(action==='clips') return readClips(args[0]).map(clip=>clip.name);
 if(action==='moves'){
  const [source,request,model,output]=args;
  const {animationMap,moveData}=convertMoveExport(read(source),read(request),readClips(model));
  write(path.join(output,'animations.json'),animationMap);
  write(path.join(output,'moves.json'),moveData);
  return moveData.moves.length;
 }
 if(action==='audio'){
  const [request,model,map,output]=args;
  const cues=read(request),copies=new Map();
  const animationMap=cues.some(cue=>cue.event==='frame')?loadAnimationMap(map,model):{entries:[]};
  const normalized=cues.map(({file,...cue})=>{
   if(!copies.has(file)){
    const ext=path.extname(file).toLowerCase();
    if(!['.wav','.ogg'].includes(ext))throw Error('Choose a WAV or OGG clip.');
    const clip='clip-'+(copies.size+1)+ext;
    fs.copyFileSync(file,path.join(output,clip),fs.constants.COPYFILE_EXCL);
    copies.set(file,clip);
   }
   return {...cue,clip:copies.get(file)};
  });
  const file=path.join(output,'audio-cues.json');
  write(file,{version:1,cues:normalized});
  importAudioCues(file,animationMap);
  return normalized.length;
 }
 throw Error('Unknown builder action.');
}
try { console.log(JSON.stringify(main(process.argv.slice(2)))); }
catch(error) { console.error(error.message); process.exitCode=1; }
