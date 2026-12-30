'use strict';
// The folder of the character packs, and how a new pack gets into it: it is put together in a hidden folder beside the others and
// moved into place as a whole, as the very last step. Until then character select does not see it, so an import that fails
// at any point leaves no fighter behind, and trying again adds one fighter and not two.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// KI_PACK_ROOT: another folder for the packs (tests, tools that only measure, and an import that is still going on)
const packRoot = path.resolve(process.env.KI_PACK_ROOT || path.join(__dirname, '..', 'Custom Characters and Stages'));
const STAGE = '.fighter-add-';
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

const idOf = folder => 'ultimate_' + folder.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_+$/, '');
const packFolders = () => fs.existsSync(packRoot) ? fs.readdirSync(packRoot) : [];
// the fighters on character select now, as their packs describe them
const packFighters = () => packFolders().flatMap(folder => { try { return readJSON(path.join(packRoot, folder, 'pack.json')).fighter || []; } catch { return []; } });

// Takes a folder away that is of no use any more. Never an error: a scanner may still hold a file of it for a moment, and by then the
// fighter is in place. clearLeftovers gets what stays.
function discard(folder) { try { fs.rmSync(folder, {recursive: true, force: true, maxRetries: 4, retryDelay: 100}); } catch { /* in use */ } }

// What an interrupted import left behind (a KI (2013) fighter's folders are a few hundred megabytes), once it is six hours old:
// the importers' folders in the temp folder and unfinished packs.
function clearLeftovers() {
 for (const [root, ours] of [[os.tmpdir(), /^ki-fighter-(add|import|draw)-/], [packRoot, /^\.(fighter-(add|bake)|mugen-import)-/]])
  for (const name of fs.existsSync(root) ? fs.readdirSync(root) : []) if (ours.test(name)) try {
   const folder = path.join(root, name);
   if (Date.now() - fs.statSync(folder).mtimeMs > 6 * 36e5) fs.rmSync(folder, {recursive: true, force: true});
  } catch { /* in use */ }
}

// a hidden folder for a pack that is being made
function stage() {
 fs.mkdirSync(packRoot, {recursive: true});
 clearLeftovers();
 return fs.mkdtempSync(path.join(packRoot, STAGE));
}

// Gives a finished folder its last name. Windows refuses that as long as a scanner looks at one of the new files, so it is tried for
// ten seconds.
function moveFolder(made, target) {
 for (let left = 40; ; left--) {
  if (fs.existsSync(target)) throw Error('There is a folder called ' + path.basename(target) + ' by now. Add the fighter again.');
  try { return fs.renameSync(made, target); }
  catch (error) {
   if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
   if (!left) throw Error('The finished fighter could not be moved into the folder Custom Characters and Stages (' + error.code + '). Close other programs that use it and add the fighter again.');
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
  }
 }
}

// puts the finished pack into place
function publish(made, folder) {
 const live = path.join(packRoot, folder);
 moveFolder(made, live);
 return live;
}

module.exports = {packRoot, STAGE, idOf, packFolders, packFighters, discard, clearLeftovers, stage, moveFolder, publish, readJSON};
