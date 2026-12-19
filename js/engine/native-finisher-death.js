// Ultimate cross-game death art. Source match control remains in the incoming dialect.
(function(){'use strict';
// KI2 move scripts: E2-gated impaling endings use bank 173; Kim Wu 111 instead
// requests reaction 54 (dragon/fire). Her 104 is the grounded stomp sequence.
const kinds={1:{87:'burn',134:'impale'},2:{109:'gun',110:'impale'},3:{120:'burn',123:'impale'},4:{81:'burn',93:'impale'},5:{76:'burn',80:'impale'},6:{124:'burn',126:'impale'},7:{104:'stomp',111:'burn'},8:{100:'burn',56:'impale'},9:{100:'burn',70:'impale'},10:{100:'burn',41:'impale'}};
// Orchid's fire-cat hit 104 -> 43, Fulgore (type 6) gun hit 69 -> 38,
// Riptor (type 10) tail-stab hit 86 -> 45. Reaction 45 hides the body;
// the original tail-stab's later body picture is part of Riptor's composite art.
// impale: KI1's own 45 hides the victim (its script sets +95 = 7; a KI1 impaler's art draws the body), and a KI2 attacker
// has no such art, so the opponent vanished. 37 is a visible KI1 death (the source most custom impale reactions use).
const reactions={burn:43,impale:37,gun:38,stomp:36};
const banks={burn:7,gun:3};
function target(victim,kind){const id=reactions[kind];return victim.definition.game===2||id>=victim.definition.reactionCount?36:id;}
function stream(victim,death,context){if(victim.definition.game===1&&banks[death.kind]!==undefined)KINativeArtStream.request(victim,banks[death.kind],context);}
function arm(winner,victim,kind){
 const custom=globalThis.KIAnimationEdits?.reaction(winner,victim);
 if(custom&&kind!==5){if(!victim.finisherDeath?.custom)victim.finisherDeath={kind:'custom',reaction:custom.reaction,custom,started:false};return;}
 if(kind===5||winner.definition.game===victim.definition.game)return;
 if(victim.finisherDeath)return;
 const name=winner.definition.game===2?kinds[winner.definition.type]?.[winner.read(-0x180)]: 'knockdown';
 if(name)victim.finisherDeath={kind:name,reaction:target(victim,name),started:false};
}
function prepare(actor,id,context){
 // Kim Wu 104 knocks the opponent down before its delayed FINISHER opcode.
 // Claim its local death on the recognized move entry, before that prelude.
 if(actor.definition.game!==2||context.opponent?.definition.game!==1||!kinds[actor.definition.type]?.[id])return;
 arm(actor,context.opponent,1);
}
function mapping(attacker,victim,id,context){
 const gargos=globalThis.KIGargosFinishers?.contact(attacker,victim,id,context);if(gargos)return gargos;   // Ultimate Gargos No Mercies
 const configuration=!context.ultra?globalThis.KIAnimationEdits?.reaction(attacker,victim,context):null,custom=configuration?.states?.[id]||((id>=36||context.finisher)?configuration:null);
 if(custom){const death=victim.finisherDeath?.custom?victim.finisherDeath:(victim.finisherDeath={kind:'custom',reaction:custom.reaction,custom,started:false});death.configuration=configuration;death.custom=custom;death.reaction=custom.reaction;death.elapsed=0;death.pendingSource=id;death.started=true;return {id:death.reaction,death:true};}
 if(attacker.definition.game===victim.definition.game||context.ultra)return null;
 let death=victim.finisherDeath;
 // These terminal source reactions can start match control in the victim, before
 // FINISHER has run on either fighter (e.g. Jago's fire projectile).
 if(!death&&attacker.definition.game===2&&[48,49,50,51,53,54,55].includes(id)){
  const kind=id===48?'impale':attacker.definition.type===2&&id===51?'gun':'burn';
  death=victim.finisherDeath={kind,reaction:target(victim,kind),started:false};
 }
 if(!death||id<36)return null;
 if(!death.started)stream(victim,death,context);death.started=true;
 return {id:death.reaction,death:true};
}
function finish(victim,winner){
 const death=victim.finisherDeath;if(!death||death.started)return;
 stream(victim,death,{});death.started=true;KINativeReactions.start(victim,death.reaction,winner);
}
globalThis.KINativeFinisherDeath=Object.freeze({kinds,reactions,arm,prepare,mapping,finish});
})();
