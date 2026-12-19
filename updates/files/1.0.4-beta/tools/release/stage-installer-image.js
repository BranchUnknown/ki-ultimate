#!/usr/bin/env node
'use strict';
// Puts together what the installers ship for a self-updating install:
//
//   node tools/release/stage-installer-image.js --release dist/releases/<version> --source ../ki-ultimate-public --out <empty folder>
//
// = the release's install image (dist/releases/<version>/install/ki-ultimate: the signed packages, packages.json,
// installed-manifest.json, version.json and the managed loose files), plus the player drop-in folders of the source
// tree (unmanaged). The install-time data build unpacks plain copies of the packaged files itself.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
const fail = (m) => { console.error('stage-installer-image: ' + m); process.exit(1); };
if (!opt.release || !opt.source || !opt.out) fail('usage: --release <dist/releases/version> --source <public tree> --out <empty folder>');
const image = path.resolve(opt.release, 'install', 'ki-ultimate'), source = path.resolve(opt.source), out = path.resolve(opt.out);
if (!fs.existsSync(path.join(image, 'packages', 'installed-manifest.json'))) fail('no install image in ' + image);
if (fs.existsSync(out) && fs.readdirSync(out).length) fail(out + ' is not empty');
const release = JSON.parse(fs.readFileSync(path.resolve(opt.release, 'release.json'), 'utf8'));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };

// 1. the install image, file by file
let imageFiles = 0;
const walk = (dir, rel = '') => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) walk(path.join(dir, e.name), r); else { copy(path.join(dir, e.name), path.join(out, r)); imageFiles++; } } };
walk(image);

// 2. (no plain copies of the packaged files: tools/release/build-data.js unpacks them on the player's machine before
// its first step, which keeps the download to one copy of the game)
// 3. player drop-in folders (Custom Characters and Stages/<folder> without pack.json: Narration, Sounds), unmanaged:
// the updater never touches Custom Characters and Stages/, so the player's recordings and edits stay theirs
let dropins = 0;
const custom = path.join(source, 'Custom Characters and Stages');
if (fs.existsSync(custom)) for (const e of fs.readdirSync(custom, { withFileTypes: true })) {
  if (!e.isDirectory() || fs.existsSync(path.join(custom, e.name, 'pack.json'))) continue;
  const walkDrop = (dir, rel) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const r = rel + '/' + f.name; if (f.isDirectory()) walkDrop(path.join(dir, f.name), r); else if (!fs.existsSync(path.join(out, r))) { copy(path.join(dir, f.name), path.join(out, r)); dropins++; } } };
  walkDrop(path.join(custom, e.name), 'Custom Characters and Stages/' + e.name);
}
console.log(`Installer image: ${imageFiles} release files + ${dropins} player drop-in files -> ${out}`);
