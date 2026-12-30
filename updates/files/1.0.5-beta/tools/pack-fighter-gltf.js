'use strict';

const fs = require('node:fs');
const path = require('node:path');

function packGltf(source, output) {
 const model = JSON.parse(fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
 if (model.asset?.version !== '2.0') throw Error('Choose a glTF 2.0 model.');
 const root = fs.realpathSync(path.dirname(source)), chunks = [];
 let bytes = 0;
 function resource(uri) {
  if (typeof uri !== 'string') throw Error('A glTF resource is missing its URI.');
  const data = /^data:[^,]*;base64,(.*)$/is.exec(uri);
  if (data) return Buffer.from(data[1], 'base64');
  const local = decodeURIComponent(uri);
  if (path.isAbsolute(local) || /[:?#\\]/.test(local) || local.split('/').includes('..')) {
   throw Error('Keep glTF resources inside the model folder: ' + uri);
  }
  const filename = fs.realpathSync(path.join(root, local));
  if (!filename.startsWith(root + path.sep)) throw Error('A glTF resource points outside the model folder: ' + uri);
  return fs.readFileSync(filename);
 }
 function append(data) {
  const offset = bytes;
  const padding = (4 - data.length % 4) % 4;
  chunks.push(data, Buffer.alloc(padding));
  bytes += data.length + padding;
  return offset;
 }
 const offsets = (model.buffers || []).map(buffer => {
  const data = resource(buffer.uri);
  if (data.length < buffer.byteLength) throw Error('A glTF buffer is truncated.');
  return append(data);
 });
 model.bufferViews ||= [];
 for (const view of model.bufferViews) {
  const meshopt = view.extensions?.EXT_meshopt_compression;
  if (meshopt) throw Error('Export the glTF without meshopt compression.');
  view.byteOffset = offsets[view.buffer] + (view.byteOffset || 0);
  view.buffer = 0;
 }
 for (const image of model.images || []) {
  if (!image.uri) continue;
  const data = resource(image.uri);
  const png = data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = data[0] === 0xff && data[1] === 0xd8;
  const webp = data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP';
  if (!png && !jpeg && !webp) throw Error('Use PNG, JPEG, or WebP textures in glTF.');
  image.mimeType = png ? 'image/png' : jpeg ? 'image/jpeg' : 'image/webp';
  image.bufferView = model.bufferViews.push({buffer: 0, byteOffset: append(data), byteLength: data.length}) - 1;
  delete image.uri;
 }
 if (bytes) model.buffers = [{byteLength: bytes}];
 else delete model.buffers;
 const json = Buffer.from(JSON.stringify(model)), jsonPad = Buffer.alloc((4 - json.length % 4) % 4, 32);
 const header = Buffer.alloc(20);
 header.write('glTF'); header.writeUInt32LE(2, 4);
 header.writeUInt32LE(20 + json.length + jsonPad.length + (bytes ? 8 + bytes : 0), 8);
 header.writeUInt32LE(json.length + jsonPad.length, 12); header.write('JSON', 16);
 const binHeader = Buffer.alloc(8);
 binHeader.writeUInt32LE(bytes);
 binHeader.write('BIN\0', 4);
 fs.writeFileSync(output, Buffer.concat([header, json, jsonPad, ...(bytes ? [binHeader, ...chunks] : [])]));
}

module.exports = {packGltf};
