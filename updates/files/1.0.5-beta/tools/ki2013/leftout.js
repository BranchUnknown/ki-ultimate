'use strict';
// What a description says beside the move itself: a jump out of it is built here, and what no field of the finished moves answers to is
// named, so that a move called playable does not promise more than it does.
const SAID = [
 [/\bcharged? (?:up )?by holding|\bhold \{\w+\} to charge|\bfull(?:y)? charge/i, move => move.charge || move.into || /charged|held|big/i.test(move.name), 'the charged version is not there'],
 [/\bhold(?:ing)? (?:a direction|down the|attack button|\{[BFUD]\})/i, move => move.homing || move.steer, 'holding a button or a direction changes nothing'],
 [/\btap \{/i, () => false, 'pressing again during the move does nothing'],
 [/\bpressing \{\w+\} releases\b|\bpressing \{P\}\/\{K\} (?:tosses|releases)/i, () => false, 'the button that lets go sooner is not there'],
 [/\bgenerates \d+ [A-Z]+ charge/i, move => move.gives, 'the charge it gives is not there'],
 [/\bif (?:a |the )?[A-Z]\w+(?: [A-Z]\w+)? is\b|\bif [^.]*\b(?:available|active|in play)\b|\bwith (?:a|an) [A-Z]\w+ [A-Z]\w+ in play/, move => move.needs || move.spends || move.mode, 'it does not change while something of its own is on the stage'],
 [/\bfor each\b/i, () => false, 'its damage does not grow with what the text counts'],
 [/\bnear (?:the corner|an opponent)|\bwhen nearby\b|\bwhen far away\b/i, move => move.near || move.maxDistance, 'it does not look at how far away the opponent is'],
 [/\breappears in the air\b/i, move => move.phases?.some(phase => phase.teleport), 'it ends on the ground, not in the air'],
 [/\bdash cancel(?:ed)?\b/i, () => false, 'the dash out of it is not there'],
 [/\bsummons an additional\b|\badditional explosion\b/i, () => false, 'what it adds under a condition is not there'],
 [/\bcan jump by pressing\b|\bjump by pressing\b|\bpress \{U\} to cancel into a jump/i, move => move.airJump, 'the jump out of it is not there'],
 [/\bfollow-?up with any normal\b/i, () => false, 'no other attacks follow while falling'],
 [/\bteleport directly to\b/i, () => false, 'where it goes is fixed'],
];

module.exports = function leftOut(list, status, movesOf, note, add = true) {   // add: false for a fighter whose moves are not ours to change
 for (const entry of list) {
  const about = entry.about || '';
  if (!about || status.get(entry)?.state !== 'playable' || /TRAIT|FINISH/.test(entry.group)) continue;
  const moves = movesOf(entry);
  if (add && /\bcan (?:also )?(?:be )?jump cancel(?:ed)?\b(?! if)/i.test(about)) for (const move of moves) if (!move.movement && move.stance !== 'air' && !move.airborne) move.jumpCancel = true;
  note(entry,SAID.filter(([words,there]) => words.test(about) && !moves.some(there)).map(([,,left]) => left));
 }
};
