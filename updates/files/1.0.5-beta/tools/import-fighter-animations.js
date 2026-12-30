'use strict';

const fs = require('node:fs');

function readModelJSON(file) {
 const fd = fs.openSync(file, 'r');
 try {
  const header = Buffer.alloc(20);
  if (fs.readSync(fd, header, 0, 20, 0) !== 20 || header.toString('ascii', 0, 4) !== 'glTF' ||
      header.readUInt32LE(4) !== 2 || header.toString('ascii', 16, 20) !== 'JSON') {
   throw Error('Model must be a valid glTF 2.0 GLB.');
  }
  const length = header.readUInt32LE(12);
  if (length > fs.fstatSync(fd).size - 20) throw Error('The GLB JSON chunk is incomplete.');
  const json = Buffer.alloc(length);
  if (fs.readSync(fd, json, 0, length, 20) !== length) throw Error('Could not read the GLB JSON chunk.');
  return JSON.parse(json.toString('utf8'));
 } finally { fs.closeSync(fd); }
}

function readClips(file) {
 const data = readModelJSON(file);
 return (data.animations || []).map((clip, i) => ({
  name: clip.name || 'animation_' + i,
  duration: Math.max(0, ...clip.samplers.map(sampler => data.accessors?.[sampler.input]?.max?.[0] || 0))
 }));
}

// The path a clip's own root bone takes, one [height, forward] in metres per 60 Hz frame, for the clips "wanted" matches.
function readRootMotion(file, wanted, rootName = 'S_XForm') {
 const data = readModelJSON(file), root = (data.nodes || []).findIndex(node => node.name === rootName), paths = new Map();
 if (root < 0) return paths;
 const fd = fs.openSync(file, 'r');
 try {
  const length = Buffer.alloc(4);
  fs.readSync(fd, length, 0, 4, 12);
  const binary = 20 + length.readUInt32LE(0) + 8;
  const floats = (index, width) => {
   const accessor = data.accessors[index], view = data.bufferViews?.[accessor.bufferView];
   if (!view || accessor.componentType !== 5126 || accessor.sparse || view.byteStride && view.byteStride !== width * 4) return null;
   const bytes = Buffer.alloc(accessor.count * width * 4);
   if (fs.readSync(fd, bytes, 0, bytes.length, binary + (view.byteOffset || 0) + (accessor.byteOffset || 0)) !== bytes.length) return null;
   return Array.from({length: accessor.count}, (_, i) => Array.from({length: width}, (_, k) => bytes.readFloatLE((i * width + k) * 4)));
  };
  for (const clip of data.animations || []) {
   if (!wanted.test(clip.name || '')) continue;
   const channel = clip.channels.find(channel => channel.target.node === root && channel.target.path === 'translation');
   const sampler = channel && clip.samplers[channel.sampler];
   if (!sampler || sampler.interpolation === 'CUBICSPLINE') continue;
   const times = floats(sampler.input, 1)?.map(([time]) => time), values = floats(sampler.output, 3);
   if (!times?.length || times.length !== values?.length) continue;
   const duration = Math.max(...clip.samplers.map(sampler => data.accessors[sampler.input].max?.[0] || 0));
   paths.set(clip.name, Array.from({length: Math.round(duration * 60) + 1}, (_, frame) => {
    const time = frame / 60;
    let next = times.findIndex(value => value >= time - 1e-6);
    if (next < 0) next = times.length - 1;
    const last = Math.max(0, next - 1), share = next === last ? 0 : Math.max(0, Math.min(1, (time - times[last]) / (times[next] - times[last])));
    return [1, 2].map(axis => values[last][axis] + (values[next][axis] - values[last][axis]) * share);
   }));
  }
 } finally { fs.closeSync(fd); }
 return paths;
}

// Some KI (2013) clips open or close on one broken frame (a limb pulled out of its socket) that the game's own blending never
// shows. Returns {clip: {first, last}} for the ones whose joints jump more than any body can between two frames.
function readBrokenEnds(file, limit = .06) {
 const data = readModelJSON(file), broken = new Map(), joints = new Set();
 (data.nodes || []).forEach((node, index) => { if (/clavicle|shoulder|elbow|wrist$|upperarm$|hip|knee|ankle|spine|neck|head$/i.test(node.name || '')) joints.add(index); });
 const fd = fs.openSync(file, 'r');
 try {
  const length = Buffer.alloc(4);
  fs.readSync(fd, length, 0, 4, 12);
  const binary = 20 + length.readUInt32LE(0) + 8;
  const at = (accessor, frame) => {
   const view = data.bufferViews?.[accessor.bufferView], bytes = Buffer.alloc(12);
   if (!view || accessor.componentType !== 5126 || accessor.type !== 'VEC3' || accessor.sparse || view.byteStride && view.byteStride !== 12) return null;
   return fs.readSync(fd, bytes, 0, 12, binary + (view.byteOffset || 0) + (accessor.byteOffset || 0) + frame * 12) === 12 ? [0,4,8].map(k => bytes.readFloatLE(k)) : null;
  };
  for (const clip of data.animations || []) {
   let first = 0, last = 0;
   for (const channel of clip.channels) {
    if (channel.target.path !== 'translation' || !joints.has(channel.target.node)) continue;
    const accessor = data.accessors[clip.samplers[channel.sampler].output];
    if (accessor.count < 4) continue;
    const jump = (a, b) => { const from = at(accessor, a), to = at(accessor, b); return from && to ? Math.hypot(...from.map((value, axis) => value - to[axis])) : 0; };
    if (jump(1, 2) < limit / 4) first = Math.max(first, jump(0, 1));
    if (jump(accessor.count - 3, accessor.count - 2) < limit / 4) last = Math.max(last, jump(accessor.count - 1, accessor.count - 2));
   }
   if (first > limit || last > limit) broken.set(clip.name, {first: first > limit, last: last > limit});
  }
 } finally { fs.closeSync(fd); }
 return broken;
}

function readWorkshopProject(file) {
 const model = readModelJSON(file);
 const roots = model.scenes?.[model.scene || 0]?.nodes || [];
 return roots.map(index => model.nodes?.[index]?.extras?.kiUltimateWorkshop).find(Boolean);
}

function loadAnimationMap(filename, model, base) {
 const clips = readClips(model);
 if (!clips.length) clips.push({name:'__static_pose__', duration:0});
 let map;
 if (filename === '--auto') {
  const id = name => name.toLowerCase().split('/').at(-1).replace(/[^a-z0-9]/g, '');
  const idle = clips.find(clip => clip.name === 'main:0:0') ||
   clips.find(clip => /(?:^|[^a-z0-9])idle(?:$|[^a-z0-9])|^idle/i.test(clip.name) && !/crouch/i.test(clip.name)) ||
   clips.find(clip => !/^(?:main|custom):/.test(clip.name)) || clips[0];
  const slots = new Map([[0, idle]]);
  for (const clip of clips) {
   const key = /^main:([1-9]\d*):0$/.exec(clip.name);
   if (key && Number(key[1]) <= 255 && clip !== idle) slots.set(Number(key[1]), clip);
  }
  const orchid = base === 'orchid' ? require('./ki2013/orchid.json') : null;
  const aliases = new Map([
   [1, /^(walk|walkforward|walkf|forwardwalk)$/], [10, /^(crouch|crouchidle|duck)$/], [13, /^(jump|jumpstart)$/],
   [4, /^(jab|quickpunch|lightpunch)$/], [28, /^(mediumpunch)$/], [55, /^(fiercepunch|heavypunch)$/],
   [17, /^(quickkick|lightkick)$/], [18, /^(mediumkick)$/], [27, /^(fiercekick|heavykick)$/], [130, /^(taunt|mock)$/]
  ]);
  const taunt = {combo:131, fulgore:133, glacius:131, jago:131, kimwu:134, maya:132, sabrewulf:131, spinal:131, tusk:134}[base];
  if (orchid) {
   for (const {anim, clip: name} of orchid.slots) {
    const clip = clips.find(item => item.name.toLowerCase() === name.toLowerCase());
    if (clip && !slots.has(anim)) slots.set(anim, clip);
   }
  } else if (taunt) {
   const tauntName = aliases.get(130);
   aliases.delete(130);
   aliases.set(taunt, tauntName);
  }
  for (const [slot, pattern] of aliases) {
   if (slot !== taunt && !orchid) continue;
   const clip = clips.find(item => pattern.test(id(item.name)));
   if (clip && !slots.has(slot)) slots.set(slot, clip);
  }
  map = {entries: [...slots].map(([slot, clip]) => {
   const count = orchid?.nativeFrames[slot] || Math.max(1, Math.min(255, Math.ceil(clip.duration * 60) + 1));
   return {key:'main:'+slot+':0',action:clip.name,loop:slot===0,
    pose_times:Array.from({length:count}, (_, frame) => count > 1 ? clip.duration * frame / (count - 1) : 0)};
  })};
 } else {
  try { map = JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { throw Error('Could not read the animation map JSON: '+error.message); }
  if (Array.isArray(map)) map = {entries:map};
 }
 return validateAnimationMap(map, clips);
}

function validateAnimationMap(map, clips) {
 const clipNames = new Set(clips.map(clip => clip.name));
 if (!Array.isArray(map?.entries) || !map.entries.length) throw Error('Animation map needs a non-empty entries array.');
 const first = map.entries[0];
 if (first && !Object.hasOwn(first, 'key') && (Object.hasOwn(first, 'move') || Object.hasOwn(first, 'frame_data'))) {
  throw Error('This JSON contains move or frame data. Clear Animation map to use embedded GLB clips, or choose a map containing key, action and pose_times.');
 }
 const keys = new Set();
 for (const [i, entry] of map.entries.entries()) {
  const fail = message => { throw Error('Animation map entry '+(i+1)+(entry?.key?' ('+entry.key+')':'')+': '+message); };
  if (typeof entry?.key !== 'string' || !/^(?:main|custom|\d+):\d+:\d+$/.test(entry.key)) fail('expected an Ultimate animation key such as main:0:0. Each entry needs key, action and pose_times.');
  if (keys.has(entry.key)) fail('duplicate key');
  if (!clipNames.has(entry.action)) fail('action "'+String(entry.action)+'" is not an embedded GLB clip. Available: '+[...clipNames].slice(0, 12).join(', '));
  if (!Array.isArray(entry.pose_times) || !entry.pose_times.length || entry.pose_times.some(time => !Number.isFinite(time) || time < 0)) {
   fail('pose_times must list one or more nonnegative times in seconds, such as [0, 0.0333]');
  }
  keys.add(entry.key);
 }
 if (!keys.has('main:0:0')) throw Error('Animation map is missing main:0:0. Assign that key to the GLBÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢s idle clip.');
 return map;
}

// A few KI (2013) clips were made for a skeleton with a bone or two fewer (Jago's crouch has no hair bone), and the export
// numbers their tracks as if it were the same one: from the missing bone on, every bone gets its neighbour's movement (a
// stretched arm, the sword in the wrong place). Such a clip fits the skeleton's own bone lengths far better moved along.
// Writes a GLB with those clips put right and returns their names; writes nothing when there are none.
function repairShiftedClips(file, output, log = () => {}) {
 const data = readModelJSON(file), nodes = data.nodes || [], repaired = [], fd = fs.openSync(file, 'r');
 try {
  const header = Buffer.alloc(20), size = fs.fstatSync(fd).size;
  fs.readSync(fd, header, 0, 20, 0);
  const rest = 20 + header.readUInt32LE(12), joints = new Set((data.skins || []).flatMap(skin => skin.joints || []));
  const middle = index => {
   const accessor = data.accessors[index], view = data.bufferViews?.[accessor.bufferView], bytes = Buffer.alloc(12);
   if (!view || accessor.componentType !== 5126 || accessor.type !== 'VEC3' || accessor.sparse || view.byteStride && view.byteStride !== 12) return null;
   fs.readSync(fd, bytes, 0, 12, rest + 8 + (view.byteOffset || 0) + (accessor.byteOffset || 0) + (accessor.count >> 1) * 12);
   return [0,4,8].map(offset => bytes.readFloatLE(offset));
  };
  const tracks = clip => clip.channels.filter(channel => channel.target.path === 'translation' && Number.isInteger(channel.target.node));
  const counts = new Map();
  for (const clip of data.animations || []) counts.set(tracks(clip).length, (counts.get(tracks(clip).length) || 0) + 1);
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const clip of data.animations || []) {
   const moved = tracks(clip), missing = usual - moved.length;
   if (missing !== 1 && missing !== 2) continue;
   const at = new Map(moved.map(channel => [channel.target.node, middle(clip.samplers[channel.sampler].output)]).filter(([, value]) => value));
   const order = [...at.keys()].sort((a, b) => a - b);
   const miss = (index, by) => { const own = nodes[index + by]?.translation || [0,0,0]; return Math.min(.2, Math.hypot(...at.get(index).map((value, axis) => value - own[axis]))); };
   const plain = order.reduce((sum, index) => sum + miss(index, 0), 0);
   // the cost with every track from "from" on moved along, worked out from the last one back
   let best = plain, from, tail = 0, head = plain;
   for (const index of [...order].reverse()) {
    tail += miss(index, missing); head -= miss(index, 0);
    if (head + tail < best - .001) { best = head + tail; from = index; }
   }
   if (from === undefined || plain < 1 || best > plain * .3) continue;
   if (!clip.channels.every(({target}) => !(target.node >= from) || joints.has(target.node + missing) || !joints.has(target.node))) continue;
   for (const {target} of clip.channels) if (target.node >= from) target.node += missing;
   repaired.push(clip.name);
  }
  if (!repaired.length) return repaired;
  let json = Buffer.from(JSON.stringify(data));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const binary = Buffer.alloc(size - rest);
  fs.readSync(fd, binary, 0, binary.length, rest);
  header.writeUInt32LE(20 + json.length + binary.length, 8);
  header.writeUInt32LE(json.length, 12);
  fs.writeFileSync(output, Buffer.concat([header, json, binary]));
  log('Bones put right in ' + repaired.length + ' clip' + (repaired.length > 1 ? 's' : '') + ' made for a slightly different skeleton: ' + repaired.join(', '));
  return repaired;
 } finally { fs.closeSync(fd); }
}

module.exports = { loadAnimationMap, readBrokenEnds, repairShiftedClips, readClips, readRootMotion, readWorkshopProject, validateAnimationMap };
