// KI2 final-KO match clocks. Source gate 11B48, rates 11B08, restore op A1.
(function(){'use strict';
function create(actors){const normal=actors.slice(0,2).map(a=>a.definition.baseRates>>>0),ki2=actors.slice(0,2).findIndex(a=>a.definition.game===2),rate=normal[ki2<0?0:ki2];return {normal,half:normal.map(n=>n>>>1),globalRate:rate,normalRate:rate,halfRate:rate>>>1,slow:false};}
function rates(actors,words){for(let i=0;i<2;i++){actors[i].write(0x40,4,words[i]);actors[i].write(0x4c,4,words[i]);}}
function contact(state,attacker,victim,record,context={}){
 if(attacker.definition.game!==2||!victim.read(0x8f)||state.slow)return false;
 if(!context.depleted&&victim.read(0x54,2))return false;
 const selected=context.selectedVictim===undefined?!!(record[0x17]&128):context.selectedVictim===victim;
 if(!selected&&(record[6]<<24>>24)<4)return false;
 if(victim.definition.game===2&&victim.read(-0x1e0)===1)return false;
 if(context.depleted)victim.write(0x54,2,0);
 // KI2 Slow-Mo off (Options > Ultimate, offline only): the KO still locks the scene as usual, at full speed
 state.slow=true;if(!context.keepSpeed){state.globalRate>>>=1;rates(context.actors,state.half);}
 const scene=context.sceneState;if(scene){scene.koSlowMotion=true;scene.inputLock=1;scene.koLock=1;}return true;
}
// A1 restores fighter rates from immutable normal EA2C, not global EA28.
function restoreRates(state,actors){rates(actors,state.normal);}
function reset(state,actors,scene){state.globalRate=state.normalRate;state.slow=false;rates(actors,state.normal);if(scene){delete scene.koSlowMotion;scene.inputLock=0;scene.koLock=0;}}
const api=Object.freeze({create,contact,restoreRates,reset});globalThis.KINativeFinalKO=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
