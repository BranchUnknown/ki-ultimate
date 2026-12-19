// Optional local texture directories. Paths retain the game's kinst/kinst2 folder hierarchy.
(function(){
'use strict';
// Bundled 4X fighter art was offloaded to D:\KI-Ultimate-4x-Art. Set upscale back to
// true after copying it back; a local 4X folder chosen in Options also makes 4X available.
const bundled={original:true,upscale:false};
const bundledName=kind=>kind==='original'?'Bundled original art':bundled.upscale?'Bundled 4X art':'4X art not installed';
const sources={original:new Map(),upscale:new Map()},names={original:bundledName('original'),upscale:bundledName('upscale')};
const paths={original:'/arcade/art/',upscale:'Choose a custom art folder'};
const mode=url=>/fighters(?:_c\d+)?_4x\//.test(url)?'upscale':'original';
function blob(url){return sources[mode(url)].get(String(url).replace(/^.*?arcade\/art\//,''))||null;}
function install(kind,files){if(!sources[kind])throw Error('Unknown texture mode');const next=new Map();for(const file of files){const rel=(file.webkitRelativePath||file.name).replace(/\\/g,'/'),match=rel.match(/(?:^|\/)(kinst2?\/fighters(?:_c\d+)?(?:_4x)?\/.+)$/);if(match&&mode(match[1])===kind)next.set(match[1],file);}if(!next.size)throw Error('Choose a folder containing kinst and/or kinst2 fighter texture folders.');sources[kind]=next;paths[kind]=(files[0]?.webkitRelativePath?.split('/')[0]||'Selected folder')+'/';names[kind]=(files[0]?.webkitRelativePath?.split('/')[0]||'Local folder')+' · '+next.size+' files';return next.size;}
// covers(dir): a fighter folder ('art/kinst/fighters_4x/01_jago', or a costume's) has 4X art. A chosen 4X folder may hold
// only some fighters: the rest draw their original art (main.js app.originalArt), not a fight that cannot load.
function covers(dir){if(bundled.upscale)return true;const key=String(dir).replace(/^.*?art\//,'')+'/';for(const rel of sources.upscale.keys())if(rel.startsWith(key))return true;return false;}
function clear(kind){sources[kind]=new Map();names[kind]=bundledName(kind);paths[kind]=kind==='original'?'/arcade/art/':'Choose a custom art folder';}
function available(kind){return !!bundled[kind]||sources[kind]?.size>0;}
globalThis.KITextureSource=Object.freeze({blob,install,clear,available,covers,name:kind=>names[kind],path:kind=>paths[kind]});
})();
