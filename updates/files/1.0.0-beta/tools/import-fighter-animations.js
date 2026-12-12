'use strict';

const fs = require('node:fs');

function readClips(file) {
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
  const data = JSON.parse(json.toString('utf8'));
  return (data.animations || []).map((clip, i) => ({
   name: clip.name || 'animation_' + i,
   duration: Math.max(0, ...clip.samplers.map(sampler => data.accessors?.[sampler.input]?.max?.[0] || 0))
  }));
 } finally { fs.closeSync(fd); }
}

function loadAnimationMap(filename, model) {
 const clips = readClips(model);
 if (!clips.length) throw Error('The GLB has no embedded animation clips. Export it with animation data.');
 const clipNames = new Set(clips.map(clip => clip.name));
 let map;
 if (filename === '--auto') {
  const idle = clips.find(clip => clip.name === 'main:0:0') ||
   clips.find(clip => /(?:^|[^a-z0-9])idle(?:$|[^a-z0-9])|^idle\d*$/i.test(clip.name));
  if (!idle) throw Error('No idle clip was detected. Set main:0:0 in an animation map using one of these GLB clip names: '+[...clipNames].slice(0, 12).join(', '));
  const clipEntries = [idle, ...clips.filter(clip => clip !== idle && /^main:[1-9]\d*:0$/.test(clip.name))];
  map = { entries: clipEntries.map((clip, i) => {
   const count = Math.ceil(clip.duration * 30);
   return {key:i?clip.name:'main:0:0',action:clip.name,loop:i===0,
    pose_times:Array.from({length:count+1}, (_, frame) => Math.min(frame / 30, clip.duration))};
  }) };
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
 if (!keys.has('main:0:0')) throw Error('Animation map is missing main:0:0. Assign that key to the GLB’s idle clip.');
 return map;
}

module.exports = { loadAnimationMap, readClips, validateAnimationMap };
