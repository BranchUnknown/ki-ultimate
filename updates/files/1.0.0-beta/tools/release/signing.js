'use strict';
// Ed25519 signing for update manifests (docs/packaging/UPDATES.md, "Signing").
//
//   node tools/release/signing.js generate <private key file> [--dev]   new key pair; prints the public key entry for
//                                                                      tools/updater/update-config.json
//   node tools/release/signing.js public <private key file>             print the public key entry again
//
// The private key file must be OUTSIDE the game folder and the release output (refused otherwise) and is never
// printed. Keep production keys offline; give the build machine only what it needs (KI_RELEASE_SIGNING_KEY_FILE).
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const {stableStringify} = require('../kipak/kipak');
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');   // DER prefix of an Ed25519 SubjectPublicKeyInfo

function rawPublic(keyObject) { return crypto.createPublicKey(keyObject).export({format: 'der', type: 'spki'}).subarray(SPKI_ED25519.length); }
function keyId(raw) { return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16); }
function publicKeyFromRaw(b64) {
  const raw = Buffer.from(b64, 'base64'); if (raw.length !== 32) throw new Error('Ed25519 public keys are 32 bytes');
  return crypto.createPublicKey({key: Buffer.concat([SPKI_ED25519, raw]), format: 'der', type: 'spki'});
}
// compared by real location too: a link or junction cannot smuggle a key folder into the game or the release output
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
function refuseInside(file, roots) {
  for (const f of new Set([path.resolve(file), real(file)].map(x => x.toLowerCase())))
    for (const r of roots) if (r) for (const base of new Set([path.resolve(r), real(r)].map(x => x.toLowerCase())))
      if ((f + path.sep).startsWith(base + path.sep)) throw new Error('Refusing a signing key inside ' + r + ': keep it outside the game folder and release output.');
}
function loadPrivateKey(file, roots = []) {
  refuseInside(file, roots);
  const key = crypto.createPrivateKey(fs.readFileSync(file));
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Signing key must be Ed25519');
  return key;
}
/** The canonical bytes that are signed: the "signed" object as sorted-key JSON (UTF-8). */
function canonical(signed) { return Buffer.from(stableStringify(signed)); }
function sign(signed, privateKey) {
  const raw = rawPublic(privateKey);
  return {keyid: keyId(raw), alg: 'ed25519', sig: crypto.sign(null, canonical(signed), privateKey).toString('base64')};
}
/** Checks an envelope {signed, signatures[]} against trusted keys [{keyid, key (base64 raw)}]; returns the key used or throws. */
function verifyEnvelope(envelope, trusted) {
  if (!envelope || typeof envelope !== 'object' || !envelope.signed || !Array.isArray(envelope.signatures)) throw new Error('Manifest is not signed');
  if (!trusted.length) throw new Error('No trusted update keys are configured, so no update can be verified');
  const data = canonical(envelope.signed);
  for (const s of envelope.signatures) {
    if (!s || s.alg !== 'ed25519' || typeof s.sig !== 'string') continue;
    const k = trusted.find(t => t.keyid === s.keyid); if (!k) continue;
    if (crypto.verify(null, data, publicKeyFromRaw(k.key), Buffer.from(s.sig, 'base64'))) return k;
  }
  throw new Error('Manifest signature is invalid or made with an untrusted key');
}

if (require.main === module) {
  const [cmd, file] = process.argv.slice(2), dev = process.argv.includes('--dev');
  const root = path.resolve(__dirname, '../..');
  try {
    if (cmd === 'generate') {
      if (!file) throw new Error('usage: generate <private key file> [--dev]');
      refuseInside(file, [root, path.join(root, 'dist')]);
      if (fs.existsSync(file)) throw new Error(file + ' already exists; not overwritten');
      const {privateKey} = crypto.generateKeyPairSync('ed25519');
      fs.mkdirSync(path.dirname(path.resolve(file)), {recursive: true});
      fs.writeFileSync(file, privateKey.export({format: 'pem', type: 'pkcs8'}), {mode: 0o600});
      const raw = rawPublic(privateKey);
      console.log(JSON.stringify({keyid: keyId(raw), alg: 'ed25519', key: raw.toString('base64'), ...(dev ? {dev: true} : {})}, null, 1));
    } else if (cmd === 'public') {
      const raw = rawPublic(loadPrivateKey(file, [root]));
      console.log(JSON.stringify({keyid: keyId(raw), alg: 'ed25519', key: raw.toString('base64')}, null, 1));
    } else { console.log('usage: signing.js generate <file> [--dev] | public <file>'); process.exitCode = 1; }
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = {sign, verifyEnvelope, canonical, loadPrivateKey, publicKeyFromRaw, keyId, rawPublic, refuseInside};
