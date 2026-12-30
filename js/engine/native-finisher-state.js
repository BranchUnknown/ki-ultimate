// Finisher-entry state, KI1 88007D90..7E7C / KI2 8800C500..C5F4, and the end timer (KI1 op 4B / KI2 8800C660).
// Cinematic completion is separate.
(function(){
'use strict';
// KI1 type -> attacker line (KI1 announcer bank): Jago 153D / 153E, TJ Combo 1583, Cinder 1540, Orchid 1546.
// KI2 fighters use their own character's line (Jago, Combo, Orchid); Kim Wu borrows Cinder's input, not his voice.
const HUMILIATION_LINES={1:[0x153D,0x153E],2:0x1583,7:0x1540,9:0x1546},KI2_AS_KI1={1:1,2:2,9:9};
function begin(actor,opponent,kind,context,flags=0){
 if(!opponent||!context.sceneState)throw Error('Native finisher requires an opponent and scene state');
 if(kind!==5&&(context.teamRemaining?.[((context.side||0)^(flags&1))^1]||0)>1)return;
 // Ultimate custom finisher reactions (Finisher Reaction Editor) run a borrowed source reaction on the victim. Some of those
 // scripts begin a finisher themselves (KI2 reaction 50 on a KI1 Glacius No Mercy 79 victim, tick 236), which would hand the
 // victim the win and zero the real winner's health. The victim of a running finisher never begins another one.
 if(context.sceneState.finisher&&actor.finisherDeath?.started&&actor.finisherDeath.custom)return;
 globalThis.KINativeFinisherDeath?.arm(flags&1?opponent:actor,flags&1?actor:opponent,kind);
 // Ultimate unlocks (meta-profile.js): which finisher move the attacker ran (+1E, both games), read at match end
 if(!(flags&1))(context.sceneState.finisherMoves||=[]).push({side:context.side||0,kind,move:actor.read(0x1E)});
 // Ultimate (native only, never the arcade board): the attacker's own unused KI1 humiliation line, user-identified in the
 // Sound Test, about a second and a half after the "Humiliation" call. Matched by character in either game.
 if(kind===5){const line=HUMILIATION_LINES[actor.definition.game===2?KI2_AS_KI1[actor.definition.type]:actor.definition.type];
  if(line)context.sceneState.humiliationLine={side:context.side||0,id:Array.isArray(line)?line[(context.frameCounter|0)&1]:line,at:(context.frameCounter|0)+90};}
 if(actor.definition.game===2){
  // KI2: operand bit 0 names the opponent as the winner. End music 4, or 5 under a 3-hit combo (887F56FC/FF);
  // no Awesome flag or humiliation voice.
  const state=context.sceneState,side=(context.side||0)^(flags&1),winner=flags&1?opponent:actor,loser=flags&1?actor:opponent;
  state.finisher=kind;state.finisherWinner=side;state.endMusic=winner.read(0x8D)<3?5:4;state.finisherStartHits=winner.read(0x8D);state.finisherComboHits=winner.moveStartHits??winner.read(0x8D);
  loser.write(0x92,2,200);winner.write(0xA4,1,200);loser.write(0xF4,1,0);
  state.roundTransition=0;state.musicStop=255;if(!state.musicState)state.musicState=1;state.aiScores=side^17;return;
 }
 const state=context.sceneState;
 if(actor.definition.type===11&&actor.read(0x1E)===46)state.eyedolGolfHits=actor.moveStartHits??actor.read(0x8D);
 state.awesomeVictory=1;state.finisher=kind;
 state.finisherWinner=context.side||0;state.finisherStartHits=actor.read(0x8D);
 if(actor.read(0x8D)<3){
  if(kind===5){state.endMusic=100;actor.events.push(Object.freeze({kind:'sound',game:1,id:0x1590}));}
  actor.write(0x26,1,kind===5?250:100);
 }
 opponent.write(0x92,2,200);actor.write(0xA4,1,200);opponent.write(0xF4,1,0);
 state.roundTransition=0;state.musicStop=255;if(!state.musicState)state.musicState=1;state.aiScores=(context.side||0)^17;
}
function end(actor,parameter,context,flags=0){
 if(!context.sceneState)throw Error('Native finisher ending requires scene state');
 const state=context.sceneState;
 if(!state.finisher&&(context.teamRemaining?.[((context.side||0)^(flags&1))^1]||0)>1)return;
 state.finisherEndTimer=state.finisher===5?250:Math.max(30,parameter-90);
 if(state.finisher!==5)globalThis.KINativeFinisherDeath?.finish(flags&1?actor:context.opponent,flags&1?context.opponent:actor);
 if(state.finisherEnding&&actor.definition.game===2)return;   // KI2: only the first end sets the result (887F7A3A)
 state.finisherEnding=true;state.matchEndTimer=230;state.finisherEndFrame=context.frameCounter;
 if(actor.definition.game===2){state.finisherWinner=(context.side||0)^(flags&1);(flags&1?actor:context.opponent).write(0x54,2,0);return;}
 context.opponent.write(0x54,2,0);
}
// every frame: a queued attacker humiliation line plays at its time
function voice(world){const line=world.sceneState.humiliationLine;if(line&&world.t>=line.at){world.sceneState.humiliationLine=null;world.emit([Object.freeze({kind:'sound',game:1,id:line.id})]);}}
function advance(world){
 const state=world.sceneState;if(!state.finisherEnding)return false;
 if(!world.training)world.match.phase='finisher';
 if(state.finisherEndFrame===world.t)return false;
 // Original 8800228C: hold the result at C3 while the finisher timer runs,
 // then let that result timer expire while victim animation keeps running.
 if(state.finisherEndTimer){state.finisherEndTimer--;state.matchEndTimer=195;
  // KI1 88002318..2368: as the finisher timer runs out, a winner combo of 3+ hits is an Ultimate: ShowFinisherBonus
  // (88002F74) gets the count + 100, so the HUD (8800B63C) shows ULTIMATE and voices 4000 + 5F4 (1594) at timer 58.
  // Only a finisher begun inside a 3+ hit combo (finisherStartHits, the original's own begin-time check above): a No Mercy
  // whose own hits reach 3 (KI2 Glacius's) is a No Mercy, not an Ultimate.
  // KI2's Ultimate Combo gate (script op E2) only asks for a combo in progress (Glacius: 2 hits), so there it is the hits
  // landed before the finisher move began (finisherComboHits): a No Mercy starts outside a combo, though its own first hit
  // can land before it begins the finisher.
  if(!state.finisherEndTimer){const ki2=world.actors[state.finisherWinner]?.definition.game===2,raw=world.actors[state.finisherWinner]?.read(0x8D)||0,eyedolGolf=state.eyedolGolfHits>=2,count=eyedolGolf?Math.max(raw,state.eyedolGolfHits+1):ki2&&state.finisherComboHits&&raw<state.finisherComboHits?state.finisherComboHits+raw:raw;   // a KI1 victim stands up during a KI2 Ultimate's wind-up, so its hit restarts the count: the combo before it, plus that hit
 if(count>=3&&(world.actors[state.finisherWinner]?.definition.game===2?(state.finisherComboHits??count)>=1:(eyedolGolf||(state.finisherStartHits??count)>=3))){KINativeCombo.finisherBonus(world.actors[state.finisherWinner],world.actors[state.finisherWinner^1],state,state.finisherWinner);state.ultimateCombo={side:state.finisherWinner,count,frame:world.t};}}
 }
 if(state.finisherSkip)state.matchEndTimer=Math.min(state.matchEndTimer,1);
 if(--state.matchEndTimer>0)return false;
 state.finisherSkip=false;
 const winner=state.finisherWinner,kind=state.finisher;state.finisher=0;state.finisherEnding=false;
 if(world.training){world.resetMatch();return true;}
 if(kind!==5)world.actors[winner^1].write(0x54,2,0);
 const event=world.match.finish(winner,kind===5?'humiliation':'no-mercy');world.match.phase='over';world.match.wait=0;if(world.options.onMatchEvent)world.options.onMatchEvent(event);return true;
}
// Ultimate: the winner skips the result hold (native-test.js, Start). The finisher timer runs out on the next frame (the
// Ultimate-combo bonus still lands), then the result follows at once.
function skip(world){const state=world.sceneState;if(!state.finisherEnding)return false;if(state.finisherEndTimer>1)state.finisherEndTimer=1;state.finisherSkip=true;return true;}
globalThis.KINativeFinisherState=Object.freeze({voice,begin,end,advance,skip});
})();
