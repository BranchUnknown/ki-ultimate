'use strict';
// The game's own rules in the import tools: js/engine/native-ki2013.js and native-custom-fighter.js check a standalone fighter's moves here
// just as they do when the game loads him. What they refuse should not cost the minutes the drawing takes.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
let vfs;
// a file of the game: loose in the project, or inside the packages of a release
function gameFile(relative) {
 const loose = path.join(root, relative);
 if (fs.existsSync(loose)) return fs.readFileSync(loose);
 vfs ||= require('../kipak/vfs').createVfs({gameRoot: root, arcadeOut: path.resolve(root, '../ki-arcade/out')});
 return vfs.read(relative);
}
const loadScript = relative => vm.runInThisContext(gameFile(relative).toString('utf8'), {filename: path.join(root, relative)});
// (the KI (2013) rules first: the loader asks them about what only those fighters have)
function rules() {
 for (const [name, file] of [['KINative2013', 'native-ki2013'], ['KINativeCustomFighter', 'native-custom-fighter']])
  if (!globalThis[name]) loadScript('js/engine/' + file + '.js');
 return globalThis.KINativeCustomFighter;
}
// entries: the animation map's, with "frames" (pictures) once there are any
const load = (moves, entries, collision) => rules().load(moves, {collision,
 entries: new Map(entries.map(entry => [entry.key, {frames: entry.frames || entry.pose_times, airAction: entry.airAction}]))});

// The check before anything is drawn or measured: the travel and the boxes are not known yet.
function checkMoves(moves, entries) {
 const trial = structuredClone(moves);
 for (const move of trial.moves) for (const phase of move.phases || []) {
  delete phase.lunge;
  delete phase.stride;
  if (phase.velocityX === 'auto') delete phase.velocityX;
 }
 delete trial.blends;
 return load(trial, entries, {});
}

module.exports = {root, gameFile, loadScript, rules, load, checkMoves};
