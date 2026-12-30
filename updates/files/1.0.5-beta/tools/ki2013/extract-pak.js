'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {pipeline} = require('node:stream/promises');

// Iron Galaxy PAK_ directory layout as documented by the community QuickBMS script:
// https://www.zenhax.com/viewtopic.php%40t%3D17086.html
const extensions = new Map([
 [2, 'kimesh'], [3, 'kimat'], [4, 'kitex'], [13, 'CinematicShot.xml'],
 [21, 'EventList.xml'], [22, 'MeshAttachmentInfo.xml'], [28, 'kihkx'],
 [29, 'hkAnim'], [53, 'ProceduralAnimationData.xml']
]);

function readDirectory(source) {
 const length = fs.fstatSync(source).size;
 let cursor = 0;
 function read(size) {
  if (size > length - cursor) throw Error('Truncated KI 2013 PAK directory.');
  const data = Buffer.alloc(size);
  if (fs.readSync(source, data, 0, size, cursor) !== size) throw Error('Could not read PAK directory.');
  cursor += size;
  return data;
 }
 function skip(size) {
  if (size > length - cursor) throw Error('Truncated KI 2013 PAK directory.');
  cursor += size;
 }
 const header = read(28);
 if (header.toString('ascii', 0, 4) !== 'PAK_') throw Error('Expected an Iron Galaxy KI 2013 PAK_ archive.');
 const [count, names, groups] = [16, 20, 24].map(offset => header.readUInt32LE(offset));
 if (Math.max(count, names, groups) > 1_000_000) throw Error('Invalid KI 2013 PAK directory counts.');
 for (let i = 0; i < groups; i++) skip(read(12).readUInt32LE(4) * 4);
 for (let i = 0; i < names; i++) skip(read(8).readUInt32LE(4));
 const directoryEnd = cursor + count * 262, entries = [];
 for (let i = 0; i < count; i++) {
  const row = read(262);
  const name = row.subarray(0, 240).toString('utf8').split('\0')[0].replaceAll('\\', '/');
  const offset = row.readUInt32LE(244), size = row.readUInt32LE(252), type = row.readUInt16LE(256);
  if (!size) continue;
  if (offset < directoryEnd || size > length - offset) throw Error('Invalid PAK entry bounds: ' + name);
  const filename = name + '.' + (extensions.get(type) || 'type' + type.toString(16));
  entries.push({filename, offset, size, type});
 }
 return entries;
}

function listPak(file) {
 const source = fs.openSync(file, 'r');
 try { return readDirectory(source); }
 finally { fs.closeSync(source); }
}

async function extractPak(file, output, select = () => true) {
 const source = fs.openSync(file, 'r');
 try {
  const entries = readDirectory(source).filter(select);
  const seen = new Set();
  for (const {filename} of entries) {
   const parts = filename.split('/');
   if (parts.some(part => !part || /^[.]|[. ]$|[<>:"|?*\x00-\x1f]|^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))) {
    throw Error('Unsafe path inside PAK: ' + filename);
   }
   if (seen.has(filename.toLowerCase())) throw Error('Repeated path inside PAK: ' + filename);
   seen.add(filename.toLowerCase());
  }
  if (!entries.length) throw Error('This PAK contains no extractable assets.');
  fs.mkdirSync(output);
  for (const {filename, offset, size} of entries) {
   const target = path.join(output, filename);
   fs.mkdirSync(path.dirname(target), {recursive: true});
   await pipeline(fs.createReadStream(null, {fd: source, autoClose: false, start: offset, end: offset + size - 1}),
    fs.createWriteStream(target, {flags: 'wx'}));
  }
  return entries.length;
 } finally {
  fs.closeSync(source);
 }
}

if (require.main === module) {
 const [file, output] = process.argv.slice(2);
 if (!file || !output) {
  console.error('Usage: node tools/ki2013/extract-pak.js <character.pak> <new-folder>');
  process.exitCode = 1;
 } else extractPak(file, output).then(count => console.log('Extracted ' + count + ' KI 2013 assets.')).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
 });
}

module.exports = {extractPak, listPak};
