'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {importCharacter} = require('./import-character');
const {discard} = require('./character-packs');

// Accept only the GLB bytes produced by the locally hosted Workshop. This command has
// no source-path argument, so the browser cannot ask the server to import an arbitrary file.
async function main(folder) {
 if (!folder || !/^[a-z0-9][a-z0-9 _-]{0,63}$/i.test(folder)) throw Error('Enter a valid fighter name.');
 const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-workshop-bake-'));
 try {
  const model = path.join(workspace, folder + '.glb'), limit = 128 * 1024 * 1024;
  let bytes = 0;
  const maxSize = new Transform({
   transform(chunk, encoding, done) {
    bytes += chunk.length;
    if (bytes > limit) return done(Error('Workshop uploads are limited to 128 MiB.'));
    done(null, chunk);
   }
  });
  await pipeline(process.stdin, maxSize, fs.createWriteStream(model, {flags:'wx'}));
  if (bytes < 20) throw Error('The uploaded GLB is empty or truncated.');
  await importCharacter(model, {folder, name:folder});
 } finally { discard(workspace); }
}

main(process.argv[2]).catch(error => {
 console.error(error.message);
 process.exitCode = 1;
});
