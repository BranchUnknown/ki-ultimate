// The Announcer: a joke secret "fighter" on the character select screen (the original KI announcer voice). He has no
// fighter, model or moves: picking him only plays the games' own announcer "ULTRA" call (KI1 / KI2 track 14EA, the
// combo announcer's Ultra line, native-audio.js COMBO_VOICES[10]), one clip per press.
// Unlock, in one go: a human player wins a fight with an Ultra, takes Character Select straight from the end-of-fight
// menu (native-test.js matchOptions / voteMenus arm it), then on that select screen holds Select (View) on KI1 Spinal
// for 13 seconds. Letting go early, moving off Spinal or leaving the end screen any other way spends the chance: it
// takes another Ultra. The unlock is saved with the other unlocks (meta-profile.js, kiu.meta.v1 'secret:announcer').
(function(){
'use strict';
const ID='secret:announcer';
const HOLD=13*60;                 // steps: the screens step at a fixed 60 a second (main.js loop)
const SPINAL='ki1_spinal';
const PORTRAIT='img/ui/announcer.webp';
const ULTRA=[{game:1,id:0x14EA},{game:2,id:0x14EA}];
let armed=false;
// The fight that just ended (a NativeTest screen): a human won it with an Ultra (sceneState.ultra, the same flag the
// win records use). Training, replays, online rooms and CPU-vs-CPU never count.
function earned(screen){
 const w=screen?.world,s=w?.sceneState,m=w?.match;
 if(!w||w.training||screen.replay||screen.netplay||!s||!m||m.phase!=='over')return false;
 if(!s.ultra||m.winner===null||m.winner===undefined)return false;
 return !w.players?.[m.winner]?.cpu;
}
// End-of-fight menu → Character Select: arm only from there (any other way out of the end screen leaves it unarmed)
function arm(on){armed=!!on;}
// The new select screen takes the arm (once: a later select screen starts unarmed)
function take(){const a=armed;armed=false;return a;}
function unlocked(meta){return meta?.state?.unlocks?.[ID]===true;}   // the real unlock only (Developer "all unlocks" leaves him hidden)
function unlock(meta){meta?.unlock?.(ID);}
// The 13-second hold. step(holding): holding = Select is down with the cursor on KI1 Spinal this step.
// Returns 'unlock' once, 'reset' when the hold breaks early, else null. Unarmed, it never counts.
class Hold {
 constructor(armed){this.armed=!!armed;this.held=0;}
 step(holding){
  if(!this.armed)return null;
  if(holding){if(++this.held>=HOLD){this.armed=false;return 'unlock';}return null;}
  if(this.held>0){this.armed=false;this.held=0;return 'reset';}
  return null;
 }
}
// His select-screen entry: the bottom row, after any custom fighters. Not a fighter: select.js checks .announcer.
const character=()=>({id:'secret_announcer',name:'The Announcer',announcer:true,portraitUrl:PORTRAIT,game:0,type:0,row:2,col:0});
// one "ULTRA" clip per press, either game's
const clip=(random=Math.random)=>ULTRA[Math.floor(random()*ULTRA.length)%ULTRA.length];
globalThis.KIAnnouncerSecret={ID,HOLD,SPINAL,PORTRAIT,ULTRA,earned,arm,take,unlocked,unlock,Hold,character,clip};
})();
