#!/usr/bin/env node
'use strict';
// Stages a release for static hosting (docs/packaging/RELEASES.md, "Publishing"). LOCAL ONLY: it builds the folder
// you would upload; it never uploads, so nothing goes public without you doing it.
//
//   node tools/release/publish-release.js --version 1.0.1 [--releases dist/releases] [--site dist/site]
//
// Layout produced (upload as-is to any static host, object storage bucket or GitHub Pages):
//   <site>/files/<version>/<path>        immutable artifacts (each version folder only gains files, never changes)
//   <site>/manifest.json  or  manifest-beta.json   the signed manifest, written LAST
// Order is enforced: every file the manifest names must already be in <site>/files with the right size and SHA-256
// before the manifest is written. Upload in the same order (files first, manifest last).
const fs = require('node:fs'), path = require('node:path');
const K = require('../kipak/kipak'), semver = require('../kipak/semver'), signing = require('./signing');
const {validateSigned} = require('../updater/updater');
const here = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2), flags = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); flags[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
function main() {
  const releases = path.resolve(flags.releases || path.join(here, 'dist/releases')), site = path.resolve(flags.site || path.join(here, 'dist/site'));
  const version = flags.version; if (!version) throw new Error('--version is required');
  const dir = path.join(releases, version);
  const manifestFile = fs.existsSync(path.join(dir, 'manifest.json')) ? path.join(dir, 'manifest.json') : flags['allow-unsigned'] ? path.join(dir, 'manifest.unsigned.json') : null;
  if (!manifestFile) throw new Error(`Release ${version} has no signed manifest.json (sign it, or --allow-unsigned for a local test site)`);
  const envelope = JSON.parse(fs.readFileSync(manifestFile, 'utf8')), m = envelope.signed;
  // 0. the manifest is checked the way installed games will check it: signed by a key they trust (the keys in
  //    tools/updater/update-config.json; development keys only with KI_UPDATER_ALLOW_DEV_KEYS=1), valid paths, hashes
  //    and sizes. A manifest games would refuse is never staged.
  if (!flags['allow-unsigned']) {
    const cfg = JSON.parse(fs.readFileSync(path.join(here, 'tools/updater/update-config.json'), 'utf8'));
    const keys = (cfg.trustedKeys || []).filter(k => k && k.alg === 'ed25519' && (!k.dev || process.env.KI_UPDATER_ALLOW_DEV_KEYS === '1'));
    signing.verifyEnvelope(envelope, keys);
  }
  validateSigned(m, null);
  const filesRoot = path.join(site, 'files');
  // 1. artifacts: copy every version folder the manifest points into, from its own release folder; each copy is
  //    written under a temporary name and checked before it takes its final (immutable) name
  let copied = 0, present = 0;
  for (const f of m.files) {
    let rel; try { rel = K.normalizePath(decodeURIComponent(f.url)); } catch { throw new Error('bad URL ' + f.url); }
    const ver = rel.split('/')[0];
    if (!semver.valid(ver)) throw new Error('bad URL ' + f.url + ' (must start with a version folder)');
    const from = path.join(releases, ver, 'files', rel), to = path.join(filesRoot, rel);
    if (!to.startsWith(filesRoot + path.sep) || !from.startsWith(path.join(releases, ver, 'files') + path.sep)) throw new Error('bad URL ' + f.url);
    if (fs.existsSync(to)) {
      if (fs.statSync(to).size !== f.size || K.fileSha256(to) !== f.sha256) throw new Error(`${to} is already published with different bytes: published files are immutable (bump the version)`);
      present++; continue;
    }
    if (!fs.existsSync(from)) throw new Error('Missing artifact ' + from + ' (was release ' + ver + ' built here?)');
    const tmp = to + '.publishing';
    fs.mkdirSync(path.dirname(to), {recursive: true}); fs.copyFileSync(from, tmp);
    if (fs.statSync(tmp).size !== f.size || K.fileSha256(tmp) !== f.sha256) { fs.rmSync(tmp, {force: true}); throw new Error(`Artifact ${from} does not match the manifest (size or SHA-256); rebuild the release`); }
    fs.renameSync(tmp, to); copied++;
  }
  // 2. verify all of them, then 3. the manifest, last
  for (const f of m.files) { const p = path.join(site, 'files', decodeURIComponent(f.url)); if (fs.statSync(p).size !== f.size || K.fileSha256(p) !== f.sha256) throw new Error('Verification failed for ' + p); }
  const name = m.channel === 'beta' ? 'manifest-beta.json' : 'manifest.json';
  fs.writeFileSync(path.join(site, name + '.tmp'), JSON.stringify(envelope, null, 1)); fs.renameSync(path.join(site, name + '.tmp'), path.join(site, name));
  console.log(`Staged ${version} (${m.channel}) in ${site}: ${copied} new artifacts, ${present} already there, then ${name}.\nUpload files/ first, ${name} last. Nothing was uploaded.`);
}
try { main(); } catch (e) { console.error('publish-release: ' + e.message); process.exitCode = 1; }
