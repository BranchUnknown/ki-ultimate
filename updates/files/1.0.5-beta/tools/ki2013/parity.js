'use strict';
// How close an imported KI (2013) fighter comes to the numbers of the player's own copy of that game.
//  node tools/ki2013/parity.js <export folder> <fighter> [--pack <pack folder>] [--json <file>] [--list]
//  node tools/ki2013/parity.js --all <folder of exports> [--packs <folder of packs>] [--json <file>]
// Export folder: what tools/ki2013/game/export_fighter.py wrote. Without a pack the fighter is converted (nothing is drawn) and his moves are
// compared with the game's tables. With a pack his moves are also played in the engine against a dummy from that game, standing and guarding,
// and so are the combos the game's own CPU fighters know. --measure <folder> makes the pack first, without its pictures (about a minute). --list names
// everything that is off, --training adds the combos of the game's own training lists.
// A combo counts when the opponent never gets free from its first blow to its last, with what a player can press (but for a throw, which only takes
// somebody free, and where the list itself waits until he is out of the last reaction by its own row's numbers). The reasons are those of the step
// that went furthest: "no move", "stale row" (the game's own table has no such row), "does not come out" (and what the engine says about it),
// "does not touch", "comes too late" (he is free or lies on the ground before it lands; "by the game's own numbers too" when its rows say the same).
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const {readDamage, readComboStun, readShadowMeter, shadowMeterFile, filesIn} = require('./tables'), {toldOf, framesOf, rangesOf} = require('./rows'), {spans} = require('./hits');

const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const first = value => { const n = parseInt(String(value ?? '').split(',')[0], 10); return Number.isFinite(n) ? n : undefined; };
const modelOf = (folder, fighter) => [path.join(folder, 'gltf', fighter + '.glb'), path.join(folder, fighter, 'gltf', fighter + '.glb')].find(file => fs.existsSync(file));

// ---- The converter's work against the tables ----

// The fighter converted into a folder of its own, without his sounds.
function convert(folder, fighter, workspace) {
 const model = modelOf(folder, fighter);
 if (!model) throw Error('There is no export of ' + fighter + ' in ' + folder + '.');
 const {prepareFighter, fighters} = require('../import-character'), {build} = require('../import-ki2013-standalone'), {id, exported, profile} = prepareFighter(model);
 exported.sounds = [];
 const built = build(exported, profile, workspace), props = path.join(path.dirname(model), path.basename(model, path.extname(model)) + '_props.glb'), parts = fighters[id]?.parts;
 // (what he pulls out of nowhere is in a second model, as in tools/import-character.js)
 const drawn = parts && fs.existsSync(props);
 if (drawn) { built.config.fighter.model.parts = parts; fs.writeFileSync(path.join(workspace, 'fighter.json'), JSON.stringify(built.config, null, 1)); }
 return {exported, profile, model: drawn ? props : model, ...built, pack: readJSON(path.join(workspace, 'moves.json')), map: readJSON(path.join(workspace, 'animations.json'))};
}

// What each move should have by the rows it is made of, beside what it has: [{name, kind, row, game, ours}] of everything that was compared.
function compare({exported, profile, pack, map, origins, damageScale}) {
 const {hitboxes} = require('../import-ki2013-standalone'), struck = row => hitboxes(row).some(box => box.kind === 'hit');
 const rows = new Map(), told = [], gameinfo = exported.gameinfo || path.join(path.dirname(exported.exportFile), 'gameinfo');
 for (const row of readJSON(exported.exportFile)) { const name = row.move.toLowerCase(); if (!rows.has(name) || struck(row) || !struck(rows.get(name))) rows.set(name, row); }
 const tables = readDamage(gameinfo, exported.name), stuns = readComboStun(gameinfo), shadow = profile.meter && readShadowMeter(shadowMeterFile(gameinfo)), units = percent => Math.round(percent * profile.meter.bars * profile.meter.size / 10) / 10;
 const seen = new Set(), lengthOf = phase => map.entries[phase.action].pose_times.length;
 // (damage -> what a guard takes of it, in all the lines that have it)
 const guarded = new Map(), takesOf = move => nth => move.versus?.damages?.[nth] ?? move.versus?.damage ?? move.strikes?.[nth]?.damage ?? move.damage;
 for (const [line, value] of tables.damage) { const key = Math.round(value * damageScale); guarded.set(key, (guarded.get(key) || new Set()).add(tables.chip.get(line))); }
 // (a blow that landed can go on into another move: he catches them. The numbers of its rows are those of both together)
 const onto = move => move.phases.map(phase => phase.ride?.bounce).find(Boolean), caught = new Set(pack.moves.map(onto).filter(Boolean));
 for (const move of pack.moves) {
  const made = origins.get(move.name);
  if (!made || seen.has(move.name) || move.movement || move.finish) continue;
  seen.add(move.name);
  const say = (kind, row, game, ours) => told.push({name: move.name, kind, row, game, ours}), active = move.active || [], takes = takesOf(move);
  // (a grab whose touch starts a scene, tools/ki2013/scenes.js: what the row tells is told of both together)
  // (its recovery is told from the touch, but not where the scene has blows of its own, nor in a row that only knows the miss)
  const sceneAt = made.findIndex(phase => phase.scene), sceneOf = row => sceneAt > 0 && !(struck(rows.get(made[sceneAt].row.toLowerCase())) || !toldOf(row).damages.length && first(row.frame_data?.['Frame Advantage on Hit']) === undefined), lengthTo = index => move.phases.slice(0, index).reduce((sum, phase) => sum + lengthOf(phase), 0), touchAt = sceneAt > 0 ? active.findLastIndex(([at]) => at <= lengthTo(sceneAt)) : -1;
  let start = 0, before = 0;
  const lined = map => ({line}) => map.get(line) ?? map.get('(' + line + ')'), sure = part => part.line.replace(/[()]/g, '') === part.row.toLowerCase() || toldOf(rows.get(part.row.toLowerCase())).damages.includes(lined(tables.damage)(part));
  const lines = [], leaves = move.phases.flatMap(phase => { const from = before; before += lengthOf(phase); return (phase.projectiles || []).map(shot => from + shot.tick); });
  move.phases.forEach((phase, index) => {
   const {row: rowName, from, clipped} = made[index] || {}, row = rows.get(String(rowName).toLowerCase()), length = lengthOf(phase), offset = start;
   start += length;
   if (!row) return;
   lines.push(rowName.toLowerCase());
   const data = row.frame_data || {}, impact = first(data['Impact Frame']) - from, own = active.filter(([at]) => at > offset && at <= offset + length).map(([at, to]) => [at - offset, to - offset]);
   const windows = joined(hitboxes(row).filter(box => box.kind === 'hit').map(box => [box.from - from, Math.min(box.to, row.frames) - from]).filter(([, to]) => to >= 1 && !(clipped && from)));
   if (!own.length || !windows.length) return;
   // (the written frame data of many rows, enders and shadow moves above all, is not about the boxes the row has: the boxes are what is played)
   if (impact > 0) say(Math.abs(impact - windows[0][0]) <= 1 ? 'startup' : 'stale', rowName, impact, own[0][0]);
   if (!clipped) say('windows', rowName, bridged(spans(windows), spans(own)).map(String).join(' '), spans(own).map(String).join(' '));
   if (!clipped && !move.hold) say('length', rowName, row.frames, length);
   const rest = first(data['Recovery after Impact Frame']), last = (touchAt >= 0 ? active[touchAt] : active.at(-1))[0] <= offset + length && Math.max(0, ...leaves) <= own[0][0] + offset;
   // Here: when he can act again after a hit on the first frame. There: the recovery after the blow, or the reaction less the advantage, which some
   // rows have as another number. The blow is that of the boxes, or the written impact where that is about the same or adds up to the row's length.
   const {settle} = move, wait = settle?.hit, whole = move.phases.reduce((sum, one) => sum + lengthOf(one), 0) - offset;
   const touched = own.length && own[0][0] + (phase.endOnHit ? whole - length : wait ?? 0), over = phase.endOnHit ? touched : !settle || settle.rush && wait === undefined ? whole : wait === undefined ? settle.at - offset : settle.soon ? Math.min(settle.at - offset, touched) : touched;
   const waits = [rest, first(data['Hit Reaction Frames']) - first(data['Frame Advantage on Hit'])].filter(frames => frames > 0);
   const ends = [windows[0][0], ...(Math.abs(impact - windows[0][0]) <= 2 || Math.abs(impact + rest - 1 - (row.frames - from)) <= 1 ? [impact] : [])].flatMap(blow => waits.map(frames => blow + frames));
   if (impact > 0 && rest > 0 && last && own.length === 1 && move.stance !== 'air' && (touchAt < 0 || sceneOf(row))) say('over', rowName, ends.sort((a, b) => Math.abs(a - over) - Math.abs(b - over))[0], over);
   // (a hit box can name a row of its own in the damage table. A row that strikes without one: made[].line, which the converter found. It is that line
   // where it is called like the row, or where the frame data has the same number, and nobody can say anything where neither is so)
   const {line: found} = made[index];
   if (found && !sure(made[index])) return;
   const named = found ?? hitboxes(row).filter(box => box.kind === 'hit').sort((a, b) => a.from - b.from)[0]?.blow;
   const damage = tables.damage.get(named) ?? tables.damage.get('(' + named + ')') ?? tables.damage.get(rowName.toLowerCase());
   const nth = active.findIndex(([at]) => at === own[0][0] + offset), ours = nth === touchAt && takes(nth) === 1 ? active.slice(nth).reduce((sum, range, later) => sum + takes(nth + later), 0) : takes(nth);
   if (damage && !made[index].scaled) say('damage', rowName, Math.round(damage * damageScale), ours === Math.round(damage * damageScale) ? ours : takes(nth));
   // How long each blow stops the two, and what it adds to the combo meter: by the line its box names, or that of its row where it is the only one.
   for (const [at] of own) {
    const strike = move.strikes?.[active.findIndex(([first]) => first === at + offset)] || {}, boxes = hitboxes(row).filter(box => box.kind === 'hit'), {blow} = boxes.find(box => box.from - from === at) || boxes.find(box => box.from - from <= at && box.to - from >= at) || {};
    const line = [found, blow, own.length === 1 && rowName.toLowerCase()].filter(Boolean).flatMap(name => [name, '(' + name + ')']).find(name => tables.hitStop.has(name)), pair = kv => kv ? kv.ground + '/' + kv.air : '0/0';
    if (!line) continue;
    say('freeze', rowName, tables.hitStop.get(line), strike.hitStop ?? move.hitStop ?? null);
    if (stuns) say('combo meter', rowName, pair(stuns.get(tables.comboStun.get(line))), pair(move.versus?.kv ?? strike.kv ?? move.kv));
   }
  });
  // The frame data lists a number for each hit (five at most, rows of the same move often the same ones): what the hit takes, or what a guard
  // does where the attack table has both. (Of a row that is only the second blow of an auto-double, the second number. Where the rows of a move
  // have different lists, it may be the hits of one of them, or of all together.)
  const listOf = line => { const {damages} = toldOf(rows.get(line)), nth = +/_atk([2-9])$/.exec(line)?.[1]; return nth && !lines.includes(line.replace(/_atk\d$/, '')) ? damages.slice(0, nth).slice(-1) : damages; };
  const lists = [...new Set(lines.map(line => listOf(line).join()).filter(Boolean))], numbers = lists.flatMap(list => list.split(',').map(Number));
  const struck_ = active.map((range, nth) => takes(nth)), whole = touchAt >= 0 && struck_.length !== numbers.length ? [...struck_.slice(0, touchAt), struck_.slice(touchAt).reduce((sum, value) => sum + value, 0)] : struck_;
  const thrown = one => one.phases.flatMap(phase => phase.projectiles || []).map(shot => shot.versus?.damage ?? shot.damage), second = pack.moves.find(one => one.name === onto(move));
  const hits = [...whole, ...thrown(move), ...(second ? [...(second.active || []).map((range, nth) => takesOf(second)(nth)), ...thrown(second)] : [])];
  if (numbers.length && hits.length && !caught.has(move.name)) {
   const counts = [numbers.length, ...lists.map(list => list.split(',').length)];
   say('hits', lines[0], counts.includes(hits.length) || hits.length > numbers.length && counts.includes(5) ? hits.length : numbers.length, hits.length);
   const left = [...numbers], fits = value => number => number === value || !!guarded.get(value)?.has(number);
   if (!made.some(phase => phase.scaled)) for (const value of hits) {
    const at = left.findIndex(fits(value)), number = at >= 0 ? left.splice(at, 1)[0] : numbers.find(fits(value));
    say('each hit', lines[0], number ?? numbers.join(), number ?? value);
   }
  }
  if (!lines.length || !shadow) continue;
  const cost = lines.map(line => shadow.costs.get(tables.shadowCost.get(line)?.toLowerCase())).find(Boolean) || 0, earned = entries => entries.map(entry => shadow.gains.get(entry?.toLowerCase())).find(Boolean);
  // (the row that strikes earns it, not its start. A line nobody can be sure of counts where it earns the same)
  const looked = made.filter(part => part.line), own = earned([...lines.filter(line => struck(rows.get(line))), ...lines].map(line => tables.shadowEntry.get(line))), found = earned(looked.map(lined(tables.shadowEntry))) || own, gain = (looked.every(sure) || found === own) && found;
  // (a shadow counter is paid where MP and MK are pressed, not where it strikes)
  const guard = pack.moves.find(one => one.role === 'shadowCounter' && one.into === move.name);
  say('meter cost', lines[0], units(cost), (move.meterCost || 0) + (guard?.meterCost || 0));
  if (gain && active.length) say('meter gain', lines[0], units(gain.hit) + '/' + units(gain.block), (move.meterGain?.hit ?? 0) + '/' + (move.meterGain?.block ?? 0));
 }
 return told;
}
const joined = windows => { const out = []; for (const [from, to] of [...windows].sort((a, b) => a[0] - b[0])) if (out.length && from <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], to); else out.push([from, to]); return out; };
// The game's windows, where one of ours goes from the start of one to the end of a later one: one blow with several boxes. Between them nothing strikes
// here either (a hit needs a box on that very frame).
const bridged = (windows, ours) => ours.reduce((out, [from, to]) => { const a = out.findIndex(one => one[0] === from), b = out.findIndex(one => one[1] === to); return a >= 0 && b > a ? [...out.slice(0, a), [from, to], ...out.slice(b + 1)] : out; }, windows);

// ---- The fighter in the engine ----

function engine() {
 if (!globalThis.KINativeWorld) for (const file of fs.readdirSync(path.join(root, 'js/engine')).filter(name => /^native.*\.js$/.test(name))) require(path.join(root, 'js/engine', file));
 const rom = path.resolve(root, '../ki-arcade/out/kinst2_l14.bin');
 if (!fs.existsSync(rom)) throw Error('Playing his moves needs the arcade data the game itself uses (' + rom + ').');
 return engine.fighter ||= new KINative.Image(2, new Uint8Array(fs.readFileSync(rom))).fighter(1);
}
function loadPack(folder) {
 engine();
 const read = name => readJSON(path.join(folder, name)), moves = read('moves.json');
 return {data: moves, loaded: KINativeCustomFighter.load(moves, {entries: new Map(read('frames.json').entries.map(entry => [entry.key, {frames: entry.frames, airAction: entry.airAction}])), collision: read('collision.json').frames})};
}
const UP = 64, DOWN = 128, LEFT = 256, RIGHT = 512, BUTTON = {QP: 1, MP: 2, FP: 4, QK: 8, MK: 16, FK: 32, PP: 3, KK: 24, PPP: 7, KKK: 56, QPQK: 9, MPMK: 18, FPFK: 36};
const flipped = ({actors}, side) => !!(actors[side].read(0x24) & 128), comboOf = world => world.actors[0].read(0x8D), attackOf = (world, side = 0) => world.actors[side].customAttack;
// (whoever can act turns to the other one before he does anything)
// (a jump goes where the stick points, whichever way he faces: after a throw backward the other one is behind him until he can act)
const behind = ({actors}) => { const apart = (actors[1].read(4, 4) | 0) - (actors[0].read(4, 4) | 0); return apart ? apart < 0 : flipped({actors}, 0); };
const facing = world => canAct(world, 0) && !(world.actors[0].read(0x98, 4) | 0) ? behind(world) : flipped(world, 0);
// a direction as it is written (F toward the opponent) for the side he faces
const stick = (token, flip) => [...token].reduce((word, one) => word | {U: UP, D: DOWN, F: flip ? LEFT : RIGHT, B: flip ? RIGHT : LEFT}[one], 0);
// What the pad does for a move, a word for each frame. The button stays down for the last ones.
function wordsFor(move, flip) {
 const word = token => stick(token, flip), tokens = [...move.input], last = tokens.pop();
 if (!BUTTON[last]) return move.dash ? [word(last), 0, word(last)] : [0, word(last)];
 if (!tokens.length && move.stance === 'crouch') tokens.push('D');
 const words = tokens.map(word);
 return [...words.slice(0, -1), (words.at(-1) || 0) | BUTTON[last]];
}
function meet(pack, distance) {
 const fighter = engine(), world = new KINativeWorld([fighter, fighter], {training: true, customFighters: [pack.loaded, pack.loaded]});
 world.actors.forEach((actor, side) => { actor.write(4, 4, (side ? 1 : -1) * Math.round(distance * 128)); actor.write(0x68, 4, actor.read(4, 4)); });
 // (a snapshot passes over what a getter gives: the fighter's own data never changes, and is most of what there is)
 for (const [owner, key] of [[world.options, 'customFighters'], ...world.actors.map(actor => [actor, 'customFighter'])]) { const kept = owner[key]; Object.defineProperty(owner, key, {get: () => kept, enumerable: true, configurable: false}); }
 for (let i = 0; i < 10; i++) world.step([0, 0]);
 KINativeCustomFighter.addMeter(world.actors[0], 1e6);
 return world;
}
// The mode, the things and the Instinct these moves ask for: he has them from the start, and nothing that would bring out another move.
function equip(world, pack, moves, instinct) {
 const actor = world.actors[0], wanted = moves.flatMap(move => move.mode || []), all = pack.loaded.moves, start = pack.loaded.startMode || '';
 const others = [...new Set(all.map(move => move.setMode).filter(name => name !== undefined && name !== start)), ''], named = wanted.find(name => name[0] !== '!' && name !== 'instinct');
 const beside = mode => moves.length === 1 && all.some(move => move !== moves[0] && move.mode?.includes(mode) && move.stance === moves[0].stance && String(move.input) === String(moves[0].input));
 if (named) actor.customMode = named;
 else if (start && (wanted.includes('!' + start) || !wanted.length && beside(start))) actor.customMode = others.find(mode => !wanted.includes('!' + mode) && !beside(mode)) ?? '';
 for (const [name, {max = 1}] of Object.entries(pack.loaded.stock || {})) {
  const asked = moves.some(move => move.needs?.[name] || move.spends?.[name]);
  if (asked || moves.length === 1) (actor.customStock ||= {})[name] = asked ? max : 0;
 }
 if (instinct || wanted.includes('instinct')) actor.customInstinctOn = pack.loaded.instinct?.frames || 0;
}
// (4: something of his own is still under way, the last part of the KI2 get-up for one; of a move of the pack the engine knows when it is over)
const canAct = (world, side) => { const actor = world.actors[side], attack = actor.customAttack; return !((actor.read(0x98, 4) | 0) > 0) && !(actor.read(0x2C) & (attack ? 24 : 28)) && (!attack || KINativeCustomFighter.settled(actor)); };
const hitsOf = move => (move.active?.length || 0) + move.phases.reduce((sum, phase) => sum + (phase.projectiles?.length || 0), 0);

// The frames its hit windows open and its shots leave on.
const opensOf = move => [...(move.active || []).map(([from]) => from), ...move.phases.flatMap(phase => (phase.projectiles || []).map(shot => phase.start + shot.tick))];
// One move from a distance: {landed (how many of its hits touched), free: frames from the last touch until he can act, him: until the opponent can}.
// (counted in the frames that run: while a hit stands still neither of the two can act. Below 0: he was free before a shot of his touched)
// (ahead: so many frames before it the opponent jumped, for a throw that only takes somebody out of the air)
function touch(pack, move, distance, guard, ahead = 0) {
 const world = meet(pack, distance);
 equip(world, pack, [move]);
 const start = KINativeSnapshot.save(world), away = () => stick(move.hit?.level === 'low' ? 'DB' : 'B', flipped(world, 1)), opens = Math.min(...opensOf(move));
 const run = () => {
  KINativeSnapshot.restore(world, start);
  const words = wordsFor(move, flipped(world, 0));
  let landed = 0, last = 0, began = false, guards = false, live0, at, health = world.actors[1].read(0x54, 2), flown = 0, free, him, attack, late;
  for (let i = 0; i < 420; i++) {
   // (he guards just before the first blow: who holds away from the start has walked out of reach by then. Away from where the other one is now: he
   // may have gone past him)
   world.step([words[i - ahead] || 0, i < 2 && ahead ? UP : guard && (last || flown || attackOf(world) && attackOf(world).frame >= opens - 5 || attack && !attackOf(world)) ? away() : 0]);
   const now = attackOf(world), shots = world.customShots?.filter?.(shot => shot.side === 0).length;
   if (now?.move.name === move.name) { attack ||= now; began = true; live0 ??= world.sceneState.live2013; }
   else if (now && began && now !== attack) attack = now;   // a follow-up of his own (a throw's hold, a shot that calls him along)
   // (a shot touches him without the move knowing: in the combo count, or in what a guarded one costs him)
   const now54 = world.actors[1].read(0x54, 2), own = attack?.landed.size || 0;
   if (own <= landed - flown && now54 < health) flown++;
   health = now54;
   const count = own + flown, live = world.sceneState.live2013;
   if (count > landed || !count && !last && world.actors[1].read(0x2C) & 24) { landed = Math.max(landed, count, 1); last = live; at = now?.move.name === move.name ? now.frame + (now.rested || 0) : live - live0 + (move.flash || 1); him = undefined;   // (rested: he waits in his last pose)
    // (a blow of the move he went on into: late by that one's own windows)
    const windows = now && now.move.name !== move.name && now.landed.size ? opensOf(now.move).filter(from => from <= now.frame) : [];
    late = windows.length ? now.frame - Math.max(...windows) : undefined;
   }
   // (the first frame a button brings something out: for a move given back before its clip is over, and for a guard, that is the one after)
   if (began) { if (!canAct(world, 0)) free = undefined; else free ??= now ? live + 1 : live; }
   if (last && him === undefined && canAct(world, 1)) him = guards ? live + 1 : live;
   guards = !!(world.actors[1].read(0x2C) & 8);
   if (!last && i > 40 + ahead && !now && !shots && began) break;
   if (i > 20 + ahead && !began) break;
   if (last && free !== undefined && him !== undefined) break;
  }
  return {began, landed, last, at, late, free: free - last, him: him - last};
 };
 return run();
}
// The distance where most of its hits touch, the nearest of those. (288: as far apart as two fighters get)
function best(pack, move, guard) {
 let found;
 const jumps = move.throw?.against === 'air' ? [2, 8, 14, 20, 26, 32] : [0];
 for (const distance of [44, 52, 60, 68, 76, 84, 92, 104, 120, 140, 170, 200, 230, 260, 288]) for (const ahead of jumps) {
  if (found?.landed && found.landed >= hitsOf(move)) return found;
  const one = touch(pack, move, distance, guard, ahead);
  // (his close one comes out instead where he stands too near)
  if (!one.began) one.landed = 0;
  if (!found || one.landed > found.landed) found = {...one, distance};
 }
 return found;
}
const CLOSER = {hit: 3, block: 2};
// Every move from a standstill on the ground: its advantage beside the frame data's. The game writes the frames of the reaction less the
// frames from the impact to the end of the row. A blow that touches n frames after its window opened, or a shot that flew for n frames, leaves him n
// frames less to wait, in that game as here: those n are taken off before the two are compared ("late"). A throw or a grab is met the same way, with
// the scene it goes on into: how much sooner he can act than the one he threw stands.
function advantages(pack, made, rows) {
 const out = [], seen = new Set();
 for (const move of pack.loaded.moves) {
  if (seen.has(move.name) || move.cancel || move.followUp || move.movement || move.finish || move.role || move.dash || move.after || move.stance === 'air') continue;
  seen.add(move.name);
  if (!move.throw && !move.active.length && !move.phases.some(phase => phase.projectiles?.length)) continue;
  const data = [...made.get(move.name) || []].reverse().map(({row}) => rows.get(String(row).toLowerCase())?.frame_data).filter(Boolean);
  const opens = opensOf(move);
  const told = kind => data.map(one => first(one['Frame Advantage on ' + kind])).find(value => value !== undefined), one = {name: move.name, hit: told('Hit'), block: move.throw ? undefined : told('Block')};
  if (one.hit === undefined && one.block === undefined) continue;
  // (where the row's own reaction less its recovery is another number, nobody can say which of the two is meant: told apart, not compared)
  for (const [kind, close] of Object.entries(CLOSER)) {
   const row = data.find(each => first(each['Frame Advantage on ' + kind[0].toUpperCase() + kind.slice(1)]) !== undefined), least = row && first(row[(kind === 'hit' ? 'Hit' : 'Block') + ' Reaction Frames']) - first(row['Recovery after Impact Frame']);
   if (Math.abs(least - one[kind]) > close) one[kind + 'Apart'] = least;
  }
  for (const kind of ['hit', 'block']) if (one[kind] !== undefined) {
   const played = best(pack, move, kind === 'block');
   const late = played.late ?? (played.landed && opens.length ? played.at - Math.max(...opens.filter(frame => frame <= played.at)) : 0);
   Object.assign(one, {[kind + 'Got']: played.landed ? played.him - played.free - late : null, [kind + 'Late']: late, [kind + 'Landed']: played.landed + '/' + hitsOf(move), [kind + 'At']: played.distance});
  }
  out.push(one);
 }
 return out;
}

// ---- The game's own combos ----

// [{name, instinct, air, down, steps: [{rows, input, near, far, whiff, wait}]}] from <fighter>precannedcombolist.xml and its training one.
// (wait: the frames the CPU lets go by before a step; buttons pressed at once are one step, "away+use+jump")
function readCombos(gameinfo) {
 const attributes = text => Object.fromEntries([...text.matchAll(/(\w+)\s*=\s*"([^"]*)"/g)].map(([, key, value]) => [key.toLowerCase(), value.trim()])), out = [];
 for (const file of filesIn(gameinfo, /precannedcombolist\.xml$/i)) for (const [, head, body] of fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '').matchAll(/<Combo\b([^>]*)>([\s\S]*?)<\/Combo>/gi)) {
  const own = attributes(head), steps = [];
  for (const [, action, inner] of body.matchAll(/<Action\b([^>]*)>([\s\S]*?)<\/Action>/gi)) {
   const {distmin, distmax, allowwhiff, waitframes, concurrentinput} = attributes(action), text = tag => inner.match(RegExp('<' + tag + '>([^<]*)<', 'i'))?.[1].trim();
   const rows = (text('Sequence') || '').toLowerCase().split('|').map(row => row.trim()).filter(Boolean), input = text('Input')?.toLowerCase().replace(/^command_/, '');
   // (a step with nothing in it only waits)
   if (input && steps.at(-1)?.more) { steps.at(-1).input += '+' + input; steps.at(-1).more = /true/i.test(concurrentinput); }
   else if (rows.length || input) steps.push({rows, input, near: parseFloat(distmin) || 0, far: parseFloat(distmax) || 1, whiff: /true/i.test(allowwhiff), wait: parseInt(waitframes) || 0, more: !!input && /true/i.test(concurrentinput)});
  }
  for (const step of steps) delete step.more;
  if (steps.length) out.push({name: own.name, training: /training/i.test(path.basename(file)), instinct: /true/i.test(own.instinctrequired), air: !(+own.vsstand > 0) && +own.vsinair > 0, down: !(+own.vsstand > 0 || +own.vsinair > 0 || +own.vscrouch > 0), steps});
 }
 return out;
}
// The CPU lists name rows that a move of ours stands for: the other strengths of it, a higher level of an ender, a variant in Instinct, the button
// kept down and let go.
const familyOf = row => row.replace(/^[a-z0-9]+?_(?=(?:stnd|crch|jmp|cmd|spc|shdw|lnk|end\d?|autodbl|dsh|nomercy|ult)_)/, '').replace(/_(?:hold|release)(?:_lvl_?\d|_unblockable)?$/, '').replace(/(^|_)end\d_/, '$1end_').replace(/_(lt|med|hvy|light|medium|heavy)(?=_|$)/g, '').replace(/_(surge|begin|start|instinct)$/, '');
const strengthOf = row => ({lt: 'Q', light: 'Q', med: 'M', medium: 'M', hvy: 'F', heavy: 'F'})[/_(lt|med|hvy|light|medium|heavy)(?=_|$)/.exec(row)?.[1]];
const JUMP = {up: 'U', up_towards: 'UF', up_forward: 'UF', up_away: 'UB', up_backward: 'UB', towards: 'F', away: 'B', down: 'D', dash_towards: 'F', dash_away: 'B'};
// (a jump out of a launcher and a dash are rows as well, brought out with the stick alone)
// (three kicks at once, alone or with a direction)
const kicks = input => { const names = (input || '').split('+'), kick = name => /^(?:jump|use|inventory)$/.test(name), way = names.filter(name => !kick(name)); return new Set(names.filter(kick)).size === 3 && way.length < 2 && (!way.length || JUMP[way[0]]) ? [...way.map(name => JUMP[name]), 'KKK'] : null; };
const steer = row => { const [, kind, way] = /_(launcherjmp|dsh)_(fwd|bck)$/.exec(row || '') || []; return kind && (kind === 'dsh' ? 'dash_' : 'up_') + (way === 'fwd' ? 'towards' : 'away'); };
// row -> [{move (one he can press), names (what counts as having it)}]
// (rows: the game's own, by their names in small letters)
function reachers(pack, made, rows) {
 const parents = new Map(), lead = (from, to) => { if (to) (parents.get(to) || parents.set(to, new Set()).get(to)).add(from); }, byName = new Map(pack.data.moves.map(move => [move.name, move]));
 for (const move of pack.data.moves) {
  for (const name of [move.into, ...(move.levels || []), move.charge?.into, ...move.phases.flatMap(phase => (phase.projectiles || []).map(shot => shot.onHit))]) lead(move.name, name);
 }
 // (Instinct's buttons once more, while it lasts)
 for (const name of [pack.data.instinct?.again, pack.data.instinct?.againAir]) lead(pack.data.moves.find(move => move.role === 'instinct')?.name, name);
 const pressed = (name, seen = new Set()) => { if (seen.has(name)) return []; seen.add(name); return pack.data.moves.some(move => move.name === name && !move.followUp) ? [name] : [...parents.get(name) || []].flatMap(one => pressed(one, seen)); };
 // what he goes on into by himself: a throw's hold (but a blow that leaves him in hand has been that blow, whatever comes later)
 const goesOn = (name, out = new Set()) => { if (!name || out.has(name)) return out; out.add(name); const {into, hold} = byName.get(name) || {}; return goesOn(hold?.keep ? undefined : into, out); };
 const surges = new Set(pack.data.moves.map(move => move.surge?.move).filter(Boolean));
 const table = new Map();
 for (const [name, list] of made) if (byName.has(name)) list.forEach(({row}, index) => {
  if (!row) return;
  const key = row.toLowerCase(), all = table.get(key) || table.set(key, []).get(key);
  // a surge: the button once more while the move it belongs to is under way
  if (surges.has(name)) { if (!all.some(entry => entry.again)) all.push({input: 'again ' + name, move: byName.get(name), names: new Set([name]), index, again: true}); return; }
  for (const one of pressed(name)) for (const move of pack.data.moves.filter(move => move.name === one && !move.followUp)) {
   const input = JSON.stringify([move.input, move.stance]);
   // (with something in stock, or in a mode, the same input is the stronger kind of the same move. And the lists have a shadow special and the shadow
   // linker of it in the same places, behind auto-doubles and behind linkers: one press brings either)
   const base = name.replace(/ \(.*/, ''), plain = one => one.name.replace(/ Linker$/, ''), kinds = pack.data.moves.filter(other => other !== move && other.name.startsWith(base) && (other.spends || other.needs || other.mode || other.meterCost > 0 && move.meterCost > 0 && plain(other) === plain(move)) && other.stance === move.stance && String(other.input) === String(move.input) && !other.followUp).map(other => other.name);
   // (which level of an ender comes out is up to the hits before it, there as here)
   const levels = move.levels || [];
   const known = all.find(entry => entry.input === input);
   if (known) known.names.add(name).add(one); else all.push({input, move, names: new Set([name, ...goesOn(one), ...levels, ...kinds]), index});
  }
 });
 for (const list of table.values()) list.sort((a, b) => a.index - b.index);
 const families = new Map();
 for (const [row, list] of table) (families.get(familyOf(row)) || families.set(familyOf(row), []).get(familyOf(row))).push(...list.filter(entry => entry.index === list[0].index));
 // A normal or an auto-double in the list is a button in a combo: which of the two comes out (the close one, the crouching one) is up to the
 // distance and to what went before, there as here.
 const buttonOf = row => /_(?:stnd|crch|cl|autodbl)_(?:cl_)?([pk])_(lt|med|hvy)(?:_|$)/.exec(row), known = new Map();
 const plain = button => pack.data.moves.filter(move => !move.followUp && !move.movement && move.stance !== 'air' && move.input.at(-1) === button && move.input.length < 3 && !move.phases.some(phase => phase.state === 3));
 const instinct = pack.data.moves.find(move => move.role === 'instinct');
 const get = row => {
  if (/activate_instinct/.test(row)) return instinct ? [{move: instinct, names: new Set([instinct.name]), index: 0, input: 'instinct'}] : [];
  const [, limb, weight] = buttonOf(row) || [], own = table.get(row) || related(row);
  if (!limb) return own;
  const moves = plain({lt: 'Q', med: 'M', hvy: 'F'}[weight] + limb.toUpperCase()), names = new Set(moves.map(move => move.name)), bare = moves.find(move => move.input.length === 1 && move.stance !== 'crouch');
  return [...own.map(entry => ({...entry, names: new Set([...entry.names, ...names])})), ...(bare && !own.some(({move}) => move.input.length === 1 && move.stance !== 'crouch') ? [{move: bare, names, index: 0}] : [])];
 };
 function related(row) {
  const strength = strengthOf(row), core = familyOf(row).replace(/^[a-z]+_/, ''), all = [...families.get(familyOf(row)) || (/^end/.test(familyOf(row)) ? [...families].filter(([name]) => name.replace(/^[a-z]+_/, '') === core).flatMap(([, list]) => list).filter(({move}) => move.phases.some(phase => phase.state === 5)) : [])], fits = ({move}) => !strength || move.input.at(-1)[0] === strength;
  return all.filter((entry, i) => all.findIndex(other => other.input === entry.input) === i).sort((a, b) => fits(b) - fits(a)).slice(0, 4);
 }
 // Does the reaction to one row end before the blow of the next by what the game's tables say? (falls: the first one sends him up or down: he is out
 // of reach once he lies there, the 51 frames of getting up before its end. free: the next one only comes once the first is over)
 const short = (before, after, {falls, free} = {}) => {
  const number = (names, key, last) => { const all = (names || []).flatMap(name => last ? [name + '_atk2', name] : [name]).map(name => first(rows?.get(name)?.frame_data?.[key])).filter(n => n > 0); return all.length ? last ? Math.max(...all) : Math.min(...all) : undefined; };
  return number(after, 'Impact Frame') + (free ? number(before, 'Recovery after Impact Frame') : 0) > number(before, 'Hit Reaction Frames', true) - (falls ? GETUP : 0) + 1;
 };
 // And is he out of it when the next one strikes that many frames after the first began? (counted from its last blow, with a little to spare)
 const apart = (before, after, wait) => {
  const row = (before || []).map(name => rows?.get(name)).find(row => row?.frame_data), told = row?.frame_data || {}, struck = rangesOf(framesOf(rows?.get(before?.[0]?.replace(/_begin$/, '')) || row || {}, 'hit'));
  const reel = first(told['Hit Reaction Frames']) || first(told['Recovery after Impact Frame']) + first(told['Frame Advantage on Hit']), strikes = Math.min(...(after || []).map(name => first(rows?.get(name)?.frame_data?.['Impact Frame'])).filter(n => n > 0));
  return wait > 0 && reel > 0 && wait + (Number.isFinite(strikes) ? strikes : 0) > (first(told['Impact Frame']) || 0) + (struck.length ? struck.at(-1)[0] - struck[0][0] : 0) + reel + 3;
 };
 // what an input brings out, whatever the list calls it
 const press = input => pack.data.moves.filter(move => !move.followUp && move.stance !== 'air' && String(move.input) === String(input)).map(move => ({input: String(input), move, names: new Set([move.name]), index: 0}));
 return {short, apart, press, get: row => known.get(row) || known.set(row, get(row)).get(row), exists: row => !rows || rows.has(row) || /activate_instinct/.test(row)};
}
// Why a move he pressed did not come out, by what the engine asks of it at that moment. (other: the move that came out instead)
function whyNot(pack, world, move, other) {
 const {allowed, reaches, price} = globalThis.KINative2013, [actor, opponent] = world.actors, attack = actor.customAttack, phase = attack?.move.phases.find(phase => attack.frame <= phase.end);
 if (other) return 'read as ' + other;
 if (KINativeCustomFighter.meterUnits(actor) < price(actor, move)) return 'not enough meter';
 if (!allowed(actor, move)) return 'not in the mode or without the stock it needs';
 const same = pack.loaded.moves.filter(one => one.name === move.name && !one.followUp);
 if (!same.some(one => reaches(opponent, one))) return 'opponent off the ground';
 if (!(opponent.read(0x2C) & 24)) return 'opponent already free';
 const air = height(actor) > 0;
 if (!same.some(one => one.stance === 'any' ? !air : (one.stance === 'air') === air)) return air ? 'he is in the air' : 'he is on the ground';
 if (attack && !same.some(one => one.cancel?.state === phase?.state)) return 'nothing leads there from ' + (KIND[phase?.state] || 'this move');
 if (attack && move.after && !move.after.includes(attack.move.name)) return 'only follows other moves';
 if (attack && !attack.landed.size) return 'the move before has not touched';
 if (!attack && same.every(one => one.cancel)) return 'only comes out of a move';
 return 'timing';
}
const GETUP = 51;   // frames that game's fighters need to get up, the end of every reaction that sends them down (js/engine/native-ki2013.js)
const KIND = {1: 'a normal', 2: 'an opener', 3: 'a linker', 4: 'an auto-double', 5: 'an ender', 6: 'a move in the air'}, height = actor => actor.read(0x98, 4) | 0;
// Can the combo be played from start to end? A player with good timing: each step is tried at several moments after the one before touched.
// {ok, at: the step that did not work, why, because, row, before: the row of the step before}. stale: a row the game's own table has not (any more).
// watch(world, index, move): called on every frame of every try, for whoever wants to look.
function playCombo(pack, table, made, combo, limit = 400, watch) {
 if (combo.down) return {ok: false, at: 0, why: 'starts on somebody lying down'};
 const steps = combo.steps.map(step => { const held = kicks(step.input), ways = held ? table.press(held) : step.rows.flatMap(row => table.get(row) || []); return {...step, ways, told: step.input, input: ways.length || held ? undefined : step.input || steer(step.rows[0])}; });
 // A light or medium linker whose button stays down goes on into the fierce one, and a held blow has a row of its own while
 // the button is down (and one for letting go): the list has them one after the other.
 for (let i = steps.length - 1; i > 0; i--) {
  const [row, before] = [steps[i].rows[0], steps[i - 1].rows[0]], plain = row => row.replace(/_(?:hold|release)(?:_lvl_?\d)?$/, '');
  if (!row || !before) continue;
  const kept = row !== before && plain(row) === plain(before);
  const ways = steps[i - 1].ways.length || !kept ? steps[i - 1].ways : steps[i].ways;
  if (!ways.length) continue;
  if (!kept && (!/_lnk_.*_hvy/.test(row) || !/_lnk_/.test(before) || familyOf(row) !== familyOf(before))) continue;
  const held = ways.filter(({move}) => move.charge && (kept || move.charge.into)).map(way => ({...way, hold: way.move.charge.from + way.move.charge.max + 6, names: new Set([way.move.charge.into || way.move.name])}));
  // (let go before its time is up it is still the blow it began as)
  if (kept) held.push(...held.map(way => ({...way, hold: way.move.charge.from + 6, names: new Set([way.move.name])})));
  steps.splice(i - 1, 2, {...steps[i - 1], rows: [...steps[i - 1].rows, row], ways: held.length ? held : ways});
 }
 // (an ender that may start with something of its own is written twice, first with that part beside it: a combo has one ender, and one press brings it)
 for (let i = steps.length - 1; i > 0; i--) if (steps[i].rows.length && steps[i].rows.length < steps[i - 1].rows.length && steps[i].rows.every(row => /_end\d?_/.test(row) && steps[i - 1].rows.includes(row))) steps.splice(i - 1, 1);
 const missing = steps.findIndex(step => !step.input && !step.ways.length);
 const named = step => step.rows.join('|') || step.told;
 if (missing >= 0) return {ok: false, at: missing, why: steps[missing].rows.length && !steps[missing].rows.some(row => table.exists(row)) ? 'stale row' : 'no move', row: named(steps[missing]), before: missing ? named(steps[missing - 1]) : undefined};
 const all = steps.flatMap(step => step.ways.map(({move}) => move)), scale = 64 * (pack.scale || 1);
 // Where the opponent need not reel: a throw takes only somebody who is free (what comes before it was another combo; one against the air also takes
 // somebody in a juggle), nothing hangs on what only moves our fighter before one or after the last blow, and where the list waits longer than the
 // reaction to the last blow he is met getting up.
 const walks = step => !!step.input || step.ways.length > 0 && step.ways.every(({move}) => move.dash || move.movement && !move.throw), takes = move => !!move.throw && move.throw.against !== 'air', grabs = step => step.ways.length > 0 && step.ways.every(({move}) => takes(move));
 const apart = steps.map((step, i) => {
  if (walks(step)) { const next = steps.slice(i).find(one => !walks(one)); return !next || grabs(next); }
  let from = i - 1, wait = step.wait || 0;
  while (from > 0 && walks(steps[from])) wait += steps[from--].wait || 0;
  return grabs(step) || i > 0 && table.apart(steps[from].rows, step.rows, wait);
 });
 const starts = all.some(move => move.role === 'instinct');   // (then the meter for it is full, and it is not on yet)
 let budget = limit, cut = false, short = false, deepest = {at: -1};
  // (the step that went furthest counts, with the reason most of its tries gave)
 const fail = (at, why, because) => {
  if (at > deepest.at || at === deepest.at && why !== 'does not come out' && deepest.why === 'does not come out') deepest = {at, why, row: named(steps[at]), before: at ? named(steps[at - 1]) : undefined, reasons: {}};
  if (because && at === deepest.at && why === deepest.why) deepest.reasons[because] = (deepest.reasons[because] || 0) + 1;
  return false;
 };
 // (the number of hits stays on the screen after a combo has ended, so what says that it goes on is the opponent: he must reel from the first blow to
 // the last, and one struck as he gets up takes it like somebody who stands)
 const tick = (world, word) => { const him = world.actors[1], down = him.customFloored; world.step([word, combo.air && world.up-- > 0 ? UP : 0]); if (world.linked && (!(him.read(0x2C) & 16) || down && !him.customFloored)) world.lost = true; };
 // (while there is time he walks up to him, as near as the list wants the two for what comes next)
 const between = ([me, him]) => Math.hypot((him.read(4, 4) | 0) - (me.read(4, 4) | 0), (him.read(8, 4) | 0) - (me.read(8, 4) | 0)) / 256;
 const walk = (world, far) => canAct(world, 0) && !height(world.actors[0]) && between(world.actors) > far * scale ? stick('F', facing(world)) : 0;
 // (where a try has led to nothing before, another way to the same place leads to nothing either: what matters of it, rounded)
 const nowhere = [new Set(), new Set()];
 let dead;
 const placeOf = (world, index, touched) => {
  const [me, him] = world.actors, now = world.sceneState.live2013 || 0, attack = attackOf(world), left = until => Number.isFinite(until) ? Math.round((until - now) / 3) : '';
  return [index, touched, attack?.move.name, attack && attack.frame >> 1, attack?.landed.size, height(me) >> 10, Math.round(between(world.actors) / 3), height(him) >> 10, Math.round((him.read(0x10, 4) | 0) / 256), Math.round((him.read(0x84, 2) << 16 >> 16) / 256),
   him.read(0x2C) & 24, left(him.customReel), left(him.customDown), me.customMode, JSON.stringify(me.customStock)].join();
 };
 const play = (world, index, touched) => {
  if (index === steps.length) return true;
  const place = placeOf(world, index, touched);
  if (dead.has(place)) return false;
  const works = goOn(world, index, touched);
  if (!works && !cut) dead.add(place);
  return works;
 };
 const goOn = (world, index, touched) => {
  const step = steps[index], count = comboOf(world), before = attackOf(world);
  // (a row that is a later part of the move already under way comes by itself)
  const under = before && made.get(before.move.name)?.findIndex(({row}) => row && step.rows.includes(row.toLowerCase()));
  if (index && under > 0 && !steps[index - 1].rows.some(row => step.rows.includes(row)) && play(world, index + 1, touched)) return true;
  let here = KINativeSnapshot.save(world);
  if (step.input) {
   const token = JUMP[step.input];
   if (!token) return fail(index, 'unknown input ' + step.input);
   // at once (what may be cancelled into a jump), or as soon as he can act
   for (const patience of index && before ? [0, 120] : [120]) {
    KINativeSnapshot.restore(world, here);
    for (let i = 0; i < patience && !canAct(world, 0); i++) tick(world, 0);
    const word = stick(token, step.input.startsWith('up') ? behind(world) : facing(world));
    world.pressed = world.sceneState.live2013;
    if (step.input.startsWith('dash')) for (const held of [word, word, 0, 0, word, word]) tick(world, held);
    else for (let i = 0; i < 16 && !(i > 3 && (height(world.actors[0]) > 0 || world.actors[0].customLeap)); i++) tick(world, word);   // (the frames of a hit that stand still too)
    if (play(world, index + 1, touched)) return true;
   }
   KINativeSnapshot.restore(world, here);
   return false;
  }
  const late = !index ? combo.air ? 48 : 0 : 64, due = step.wait >= 20 ? (world.pressed || 0) + step.wait - 4 : 0;
  // (a dash nothing hangs on needs no luck: it comes once he can act, if it does not come out of moves)
  const loose = apart[index] && walks(step) && step.ways.every(({move}) => !move.cancel);
  for (let delay = 0, more = index ? 5 : 0, busy = false; delay <= late || more > 0 && delay <= 300; delay += 4) {
   if (delay) { KINativeSnapshot.restore(world, here); for (let i = 0; i < 4; i++) tick(world, walk(world, step.far)); if (!apart[index] && (world.lost || touched && comboOf(world) < count)) break; here = KINativeSnapshot.save(world); }
   // (later than that: when the list does it, or as soon as he can act after all)
   if (delay <= late) busy = !canAct(world, 0);
   else if (!due && !busy) break;
   else if (due ? world.sceneState.live2013 < due : !canAct(world, 0)) continue;
   else more--;
   if (loose && !canAct(world, 0)) continue;
   for (const way of step.ways) {
    if (budget-- <= 0) { cut = true; return false; }
    KINativeSnapshot.restore(world, here);
    const was = attackOf(world), words = way.again ? was?.move.surge ? [0, BUTTON[was.move.input.at(-1)]] : null : wordsFor(way.move, facing(world));
    if (!words) { fail(index, 'nothing to go on from'); continue; }
    if (apart[index] || takes(way.move)) world.linked = world.lost = false;
    world.pressed = world.sceneState.live2013;
    let began = 0, hit = false, had = count, other,   // (had: with the last blow of the move before, which may still land on that frame)
      because, high = false, past = false, free = false, down = false;
    const him = world.actors[1], falls = him.customDown !== undefined;
    for (let i = 0; i < 160 || i < 400 && world.actors[1].customHeld; i++) {   // (a throw's blow comes when its scene has it)
     watch?.(world, index, way.move);
     const able = canAct(world, 0), off = (him.read(0x2C) & 16) > 0 && (height(him) > 0 || him.customDown !== undefined);
     tick(world, i < words.length ? words[i] : way.hold && i < words.length + way.hold ? words.at(-1) & 63 : 0);
     const now = attackOf(world);
     // (Instinct is no move: it comes on, and touches nobody)
     if (way.move.role === 'instinct' && world.actors[0].customInstinctOn > 0) { began = i + 1; hit = true; break; }
     if (now && now !== was && way.names.has(now.move.name)) { if (!began) { had = Math.max(count, comboOf(world)); free = able; } began ||= i + 1; } else if (now && now !== was && !began) other ||= now.move.name;
     if (i === words.length && !began) because = whyNot(pack, world, way.move, other);
     if (!began && i > words.length + 16 + (way.hold ? way.hold + 18 : 0)) break;
     const total = comboOf(world);
     // (his blow was out while the opponent still reeled, and did not lie there yet: it went past him)
     down ||= began && !past && !!him.customFloored;
     past ||= began && !down && now && opensOf(now.move).some(open => now.frame > open);
     if (world.lost || !apart[index] && total < count) break;
     high ||= began && height(world.actors[1]) > 0;
     const own = now && now !== was && way.names.has(now.move.name);
     // (a grab that keeps him has him in hand: what comes next is pressed out of that, and strikes him there)
     if (began && (total > had || !touched && total > 0 || own && (now.landed.size || now.move.hold && !now.move.active.length && him.customHeld))) { hit = true; world.juggled = off; break; }
     if (began && (step.whiff || way.move.movement && !way.move.throw) && i > began + 6) { hit = true; break; }
     if (began && !now && !world.customShots?.length && i > began + 12 && !way.move.phases.some(phase => phase.projectiles)) break;
    }
    if (!hit) {
     const late = began && !past && (world.lost || down), told = late && index && !world.juggled && table.short(steps[index - 1].rows, step.rows, {falls, free});   // (what is done to somebody in the air no row says)
     fail(index, began ? late ? 'comes too late' : 'does not touch' : 'does not come out', !began ? because : late ? told ? 'by the game\'s own numbers too' : undefined : high ? 'opponent off the ground' : undefined);
     continue;
    }
    if (world.actors[1].read(0x2C) & 16) world.linked = true;
    if (play(world, index + 1, true)) return true;
   }
  }
  return false;
 };
 const [{near, far}] = steps, far0 = Math.min(far, near + 1.5);
 for (const distance of new Set([far0 * .6 + near * .4, near, far0, .5].map(metres => Math.max(25, Math.round(metres * scale))))) for (const equipped of [all.slice(0, 0), all]) {
  if (equipped.length && !all.some(move => move.mode || move.needs || move.spends)) continue;
  dead = nowhere[equipped.length ? 1 : 0];
  cut = false;
  const world = meet(pack, distance);
  equip(world, pack, equipped, combo.instinct && !starts);
  if (starts) world.actors[0].customInstinct = globalThis.KINative2013.GAUGE;
  if (combo.air) { world.up = 6; for (let i = 0; i < 6; i++) tick(world, 0); }
  budget = limit;
  if (play(world, 0, false)) return {ok: true};
  short ||= cut;
 }
 const {reasons = {}, ...stop} = deepest, because = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0]?.[0];
 return {ok: false, ...stop, ...(because ? {because} : {}), ...(short ? {cut: true} : {})};
}

// ---- The report ----

function measure(converted, workspace, target, fighter) {
 const {repairShiftedClips} = require('../import-fighter-animations'), fixed = path.join(workspace, 'model.glb');
 const model = repairShiftedClips(converted.model, fixed, () => {}).length ? fixed : converted.model;
 fs.mkdirSync(target, {recursive: true});
 const run = spawnSync(process.execPath, [path.join(root, 'tools/bake-santa-jago-sprites.js'), '--custom', path.join(workspace, 'fighter.json'), model, path.join(workspace, 'animations.json'), '--auto', fighter, path.join(workspace, 'moves.json')],
  {encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1048576, env: {...process.env, KI_PACK_ROOT: path.resolve(target), KI_BAKE: 'measure'}});
 if (run.status) throw Error(String(run.stderr || run.stdout).trim().split(/\r?\n/).slice(-3).join(' '));
 return path.join(target, fighter);
}
// (the frame data counts from the frame the clip starts on or from the one after it, so a frame is no difference there)
const CLOSE = {startup: 1, over: 1, 'meter cost': .2};
const near = ({kind, game, ours}) => typeof game === 'number' ? Math.abs(game - ours) <= (CLOSE[kind] ?? .5) : game === ours;
function parity(folder, fighter, {pack: packFolder, measureTo, combos = true, training = false} = {}) {
 const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-parity-'));
 try {
  const converted = convert(folder, fighter, workspace), all = compare(converted), told = all.filter(one => one.kind !== 'stale'), result = {fighter, stale: all.length - told.length, moves: converted.pack.moves.length, dropped: converted.dropped, compared: {}, off: told.filter(one => !near(one))};
  for (const one of told) { const sum = result.compared[one.kind] ||= {same: 0, all: 0}; sum.all++; if (near(one)) sum.same++; }
  if (measureTo) packFolder = measure(converted, workspace, measureTo, fighter);
  if (!packFolder) return result;
  const pack = {...loadPack(packFolder), scale: converted.profile.scale}, rows = new Map();
  for (const row of readJSON(converted.exported.exportFile)) if (!rows.has(row.move.toLowerCase()) || first(row.frame_data?.['Frame Advantage on Hit']) !== undefined) rows.set(row.move.toLowerCase(), row);
  const list = advantages(pack, converted.origins, rows);
  for (const kind of ['hit', 'block']) {
   const told = list.filter(one => one[kind] !== undefined), asked = told.filter(one => one[kind + 'Apart'] === undefined), good = asked.filter(one => Number.isFinite(one[kind + 'Got']) && Math.abs(one[kind + 'Got'] - one[kind]) <= CLOSER[kind]);
   result.apart = (result.apart || 0) + told.length - asked.length;
   result.compared['advantage on ' + kind] = {same: good.length, all: asked.length};
   for (const one of asked) if (!good.includes(one)) result.off.push({name: one.name, kind: 'advantage on ' + kind, game: one[kind], ours: one[kind + 'Got'], landed: one[kind + 'Landed'], at: one[kind + 'At']});
  }
  if (combos) {
   const table = reachers(pack, converted.origins, rows), all = readCombos(converted.exported.gameinfo || path.join(path.dirname(converted.exported.exportFile), 'gameinfo')).filter(combo => training || !combo.training).map(combo => ({name: combo.name, training: combo.training, steps: combo.steps.length, ...playCombo(pack, table, converted.origins, combo)}));
   for (const [kind, list] of [['combos', all.filter(one => !one.training)], ['training combos', all.filter(one => one.training)]]) if (list.length) result.compared[kind] = {same: list.filter(one => one.ok).length, all: list.length};
   // (those that have a move for every step: the others cannot be played, however good the fight is)
   const own = all.filter(one => !one.training);
   result.playable = own.filter(one => one.ok || !/^(no move|stale row|starts on|unknown input)/.test(one.why)).length;
   for (const one of all) if (!one.ok) result.off.push({name: one.name, kind: one.training ? 'training combos' : 'combos', row: one.row, game: one.steps + ' steps', ours: 'stops at ' + (one.at + 1) + ': ' + one.why + (one.because ? ' (' + one.because + ')' : '')});
  }
  return result;
 } finally { fs.rmSync(workspace, {recursive: true, force: true}); }
}
const KINDS = ['startup', 'windows', 'hits', 'length', 'over', 'damage', 'each hit', 'freeze', 'combo meter', 'meter cost', 'meter gain', 'advantage on hit', 'advantage on block', 'combos', 'training combos'];
const line = ({fighter, compared, stale, apart, playable}) => fighter.padEnd(10) + ' ' + KINDS.filter(kind => compared[kind]).map(kind => kind + ' ' + compared[kind].same + '/' + compared[kind].all).join(', ') + (playable !== undefined ? ' (' + playable + ' have a move for every step)' : '') + (stale ? ' (written startup of ' + stale + ' rows is not that of their hit boxes)' : '') + (apart ? ' (' + apart + ' advantages contradict their own row)' : '');
function main(args) {
 const options = {}, plain = [];
 for (let i = 0; i < args.length; i++) if (args[i] === '--list' || args[i] === '--training') options[args[i].slice(2)] = true; else if (args[i].startsWith('--')) options[args[i].slice(2)] = args[++i]; else plain.push(args[i]);
 const [folder = options.all, ...named] = plain, fighters = named.length ? named : options.all ? fs.readdirSync(options.all).filter(name => modelOf(options.all, name)) : [];
 if (!folder || !fighters.length) throw Error('Use: node tools/ki2013/parity.js <export folder> <fighter> [--pack <pack folder>] [--json <file>], or --all <folder of exports> [--packs <folder of packs>]');
 const results = [];
 for (const fighter of fighters) {
  const kept = options.packs && path.join(options.packs, fighter);
  try {
   const result = parity(folder, fighter, {pack: options.pack || (kept && fs.existsSync(path.join(kept, 'moves.json')) ? kept : undefined), measureTo: options.measure, training: options.training});
   results.push(result);
   console.log(line(result));
   if (options.list) for (const one of result.off) console.log('  ' + one.kind + ': ' + one.name + (one.row ? ' (' + one.row + ')' : '') + ': the game ' + one.game + ', here ' + one.ours + (one.landed ? ' (' + one.landed + ' hits at ' + one.at + ')' : ''));
  } catch (error) { results.push({fighter, error: error.message, compared: {}, off: []}); console.log(fighter.padEnd(10) + ' failed: ' + error.message.slice(0, 300)); }
 }
 if (results.length > 1) {
  const compared = {};
  for (const {compared: own} of results) for (const [kind, {same, all}] of Object.entries(own)) { const sum = compared[kind] ||= {same: 0, all: 0}; sum.same += same; sum.all += all; }
  const sum = key => results.reduce((total, one) => total + (one[key] || 0), 0);
  console.log(line({fighter: 'all', compared, stale: sum('stale'), apart: sum('apart'), playable: results.some(one => one.playable !== undefined) ? sum('playable') : undefined}));
 }
 if (options.json) fs.writeFileSync(options.json, JSON.stringify(results, null, 1) + '\n');
 return results.some(result => result.error) ? 1 : 0;
}
module.exports = {convert, compare, joined, readCombos, reachers, playCombo, advantages, touch, loadPack, engine, wordsFor, parity};
if (require.main === module) try { process.exitCode = main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
