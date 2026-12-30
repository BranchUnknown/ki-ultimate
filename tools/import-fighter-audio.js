'use strict';

const fs = require('node:fs');
const path = require('node:path');

function importAudioCues(filename, animationMap) {
 const source = JSON.parse(fs.readFileSync(filename, 'utf8'));
 if (source?.version !== 1 || !Array.isArray(source.cues) || !source.cues.length) {
  throw Error('Audio cue data needs version 1 and a non-empty cues array.');
 }
 const clips = new Map();
 const cues = source.cues.map((cue, i) => {
  const fail = message => { throw Error('Audio cue ' + (i + 1) + ': ' + message); };
  // A standalone fighter's hit reaction: move "reaction:<index>" (its profile reaction) or "reaction:ko", frame cues counted
  // from the reaction's start.
  const reaction = typeof cue?.move === 'string' && /^reaction:(\d+|ko)$/.test(cue.move);
  // What a KI (2013) fighter's blow of a kind sounds like when it lands ("impact:<kind>") and his guard and body when he is hit
  // ("guard:<strength>"): contact cues; the attacks name their kind with "as" (js/engine/native-audio.js).
  const impact = typeof cue?.move === 'string' && /^(impact|guard):\w+$/.test(cue.move);
  // A standalone fighter's move is the number of the animation that the cue belongs to; he may have more than 256 of them.
  const own = cue?.event === 'frame' && cue.animation === 'main:' + cue.move + ':0';
  if (!reaction && !impact && (!Number.isInteger(cue?.move) || cue.move < 0 || cue.move > 255 && !own)) fail('move must be a KI2 base move ID (0–255), the number of its own animation or reaction:<n>');
  if (!['start', 'frame', 'contact'].includes(cue.event)) fail('event must be start, frame or contact');
  const result = { move: cue.move, event: cue.event };
  // pick: cues sharing it are takes of one sound, and one of them plays at random. weight: how often this one, next to the
  // others (1 without it).
  if (cue.pick !== undefined) { if (typeof cue.pick !== 'string' || !cue.pick) fail('pick must be a non-empty string'); result.pick = cue.pick; }
  if (cue.weight !== undefined) {
   if (cue.pick === undefined || !Number.isFinite(cue.weight) || cue.weight <= 0) fail('weight must be a number above 0 on a cue with a pick');
   result.weight = cue.weight;
  }
  if (reaction) {
   if (cue.event !== 'frame' || cue.animation !== 'reaction' || !Number.isInteger(cue.frame) || cue.frame < 1 || cue.frame > 255) fail('reaction cues are frame cues on animation "reaction" (frame 1–255)');
   result.animation = 'reaction';
   result.frame = cue.frame;
  } else if (cue.event === 'frame') {
   const entry = animationMap.entries.find(entry => entry.key === cue.animation && /^main:\d+:0$/.test(entry.key));
   if (!entry || !Number.isInteger(cue.frame) || cue.frame < 1 || cue.frame > 255) fail('frame cues need a main animation key and a one-based native frame (1–255)');
   result.animation = Number(entry.key.split(':')[1]);
   result.frame = cue.frame;
  }
  if (impact && cue.event !== 'contact') fail('impact and guard cues are contact cues');
  if (cue.event === 'contact') {
   result.contact = cue.contact ?? 'hit';
   if (!['hit', 'block', 'either'].includes(result.contact) && !(impact && result.contact === 'instinct')) fail('contact must be hit, block or either');
   if (cue.as !== undefined) { if (impact || !/^impact:\w+$/.test(cue.as)) fail('as must be impact:<kind>, on a move'); result.as = cue.as; }
   if (cue.delay !== undefined) { if (!Number.isInteger(cue.delay) || cue.delay < 1 || cue.delay > 255) fail('delay must be 1 to 255 frames'); result.delay = cue.delay; }
  } else if (cue.as !== undefined || cue.delay !== undefined) fail('only contact cues have as and delay');
  const file = cue.clip, ext = typeof file === 'string' && path.extname(file).toLowerCase();
  if (!['.wav', '.ogg', '.flac'].includes(ext) || file.split('/').some(part => !part || part === '.' || part === '..' || /[\\:<>|"?#*%\x00-\x1f]/.test(part))) {
   fail('clip must be a relative WAV, OGG or FLAC path next to or below the cue map');
  }
  if (!clips.has(file)) {
   const input = path.resolve(path.dirname(filename), file);
   const fd = fs.openSync(input, 'r');
   try {
    const header = Buffer.alloc(12);
    fs.readSync(fd, header, 0, header.length, 0);
    const signature = header.toString('ascii', 0, 4);
    if (ext !== '.wav' ? signature !== {'.ogg': 'OggS', '.flac': 'fLaC'}[ext] : !['RIFF', 'RF64'].includes(signature) || header.toString('ascii', 8, 12) !== 'WAVE') {
     fail('invalid audio header for ' + file);
    }
   } finally { fs.closeSync(fd); }
   clips.set(file, { input, output: 'audio/clip-' + (clips.size + 1) + ext });
  }
  return { ...result, clip: clips.get(file).output };
 });
 return { cues, clips: [...clips.values()] };
}
module.exports = { importAudioCues };
