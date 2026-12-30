'use strict';
// Which part of a long clip a row shows. The export says how long a row is and which clip it plays, not where in the clip the
// game starts it (its scripts do). Most start at the front. But where the clip is longer than the row and the blow, started
// there, would come while the hand or foot that strikes is still inside his own body, and further on in the clip it goes out,
// the row shows that part: the clip starts so late that the blow meets the limb on its way out. An estimate, named as one.
const fs = require('node:fs');

const INSIDE = .35, GAIN = .35;   // metres ahead of his feet: half a body, and what the later part has to reach further

// front(frame) -> how far ahead the strike's box is at that frame of the clip (length frames). first, last: the row's ticks
// the blow is out, from 1. Returns the frame of the clip to start at (0: from the front, as it was).
function startOf({length, frames, first, last, front}) {
 const room = length - frames;
 if (room <= 0) return 0;
 const over = start => { let most = -Infinity; for (let t = first; t <= Math.min(last, first + 8, frames); t++) most = Math.max(most, front(start + t - 1)); return most; };
 const now = over(0);
 if (!(now <= INSIDE)) return 0;
 let best = 0, far = now;
 for (let start = 1; start <= room; start++) { const reach = over(start); if (reach > far + .001) { far = reach; best = start; } }
 if (far < now + GAIN) return 0;
 // the first start that comes (nearly) as far: the less of the clip is left out, the better
 for (let start = 1; start < best; start++) if (over(start) >= now + (far - now) * .85) return start;
 return best;
}

// A step back inside a lunge: the clip's own way goes out and comes back while the game's script carries him forward. The way
// back before the blow is over (last tick) would carry him off it, so he stays where he was. A step back at the start is one.
function lungeWay(path, last) {
 let out = false;
 return path.map(([ahead, height], i) => { if (ahead > 0) out = true; return ahead < 0 && out && i < last ? [0, height] : [ahead, height]; });
}

// Where the bones of a GLB are: at(clip, frame, bone) -> [side, height, ahead] in metres, or null. (node transforms only)
function skeleton(file) {
 const fd = fs.openSync(file, 'r');
 let bytes;
 try {
  const read = (length, at) => { const buffer = Buffer.alloc(length); fs.readSync(fd, buffer, 0, length, at); return buffer; };
  const json = read(20, 0).readUInt32LE(12), model = JSON.parse(read(json, 20).toString('utf8'));
  const nodes = model.nodes || [], parent = new Map(), number = new Map(nodes.map((node, i) => [node.name, i]));
  nodes.forEach((node, i) => { for (const child of node.children || []) parent.set(child, i); });
  bytes = accessor => {
   const own = model.accessors[accessor], view = model.bufferViews?.[own.bufferView], width = {SCALAR:1, VEC3:3, VEC4:4}[own.type], short = own.componentType === 5122;
   if (!view || !width || own.sparse || view.byteStride || !short && own.componentType !== 5126) return null;
   const handle = fs.openSync(file, 'r'), size = short ? 2 : 4, buffer = Buffer.alloc(own.count * width * size);
   try { fs.readSync(handle, buffer, 0, buffer.length, 20 + json + 8 + (view.byteOffset || 0) + (own.byteOffset || 0)); } finally { fs.closeSync(handle); }
   return Array.from({length:own.count}, (_, i) => Array.from({length:width}, (_, k) => short ? Math.max(-1, buffer.readInt16LE((i * width + k) * 2) / 32767) : buffer.readFloatLE((i * width + k) * 4)));
  };
  const tracks = new Map(), clips = new Map((model.animations || []).map(clip => [clip.name, clip]));
  const track = (clip, node, what) => {
   const key = clip.name + '|' + node + '|' + what;
   if (!tracks.has(key)) {
    const channel = clip.channels.find(one => one.target.node === node && one.target.path === what), sampler = channel && clip.samplers[channel.sampler];
    const times = sampler && sampler.interpolation !== 'CUBICSPLINE' && bytes(sampler.input), values = times && bytes(sampler.output);
    tracks.set(key, values ? {times:times.map(([time]) => time), values} : null);
   }
   return tracks.get(key);
  };
  const value = (own, time, rest) => {
   if (!own) return rest;
   const {times, values} = own;
   let low = 0;
   while (low < times.length - 1 && times[low + 1] <= time) low++;
   const high = Math.min(times.length - 1, low + 1), share = high === low ? 0 : Math.max(0, Math.min(1, (time - times[low]) / (times[high] - times[low]))), a = values[low], b = values[high];
   const sign = a.length === 4 && a.reduce((sum, x, i) => sum + x * b[i], 0) < 0 ? -1 : 1, mixed = a.map((x, i) => x * (1 - share) + sign * b[i] * share), size = a.length === 4 ? Math.hypot(...mixed) || 1 : 1;
   return mixed.map(x => x / size);
  };
  const turn = ([x, y, z, w], [a, b, c]) => { const p = 2 * (y * c - z * b), q = 2 * (z * a - x * c), r = 2 * (x * b - y * a); return [a + w * p + y * r - z * q, b + w * q + z * p - x * r, c + w * r + x * q - y * p]; };
  return {at(name, frame, bone) {
   const clip = clips.get(name);
   if (!clip || !number.has(bone)) return null;
   let place = [0, 0, 0];
   for (let node = number.get(bone); node !== undefined; node = parent.get(node)) {
    const own = nodes[node], scale = own.scale || [1, 1, 1], move = value(track(clip, node, 'translation'), frame / 60, own.translation || [0, 0, 0]);
    place = turn(value(track(clip, node, 'rotation'), frame / 60, own.rotation || [0, 0, 0, 1]), place.map((x, i) => x * scale[i])).map((x, i) => x + move[i]);
   }
   return place;
  }};
 } finally { fs.closeSync(fd); }
}

module.exports = {startOf, lungeWay, skeleton};
