'use strict';
// The player key and the kiultimate.com leaderboards (docs/leaderboards-design.md; the site's leaderboards.php).
// There are no accounts: the first time scores are posted, the game makes an ECDSA P-256 key pair and keeps it on this PC
// (kiu.playerKey). Its public key is the player's id; the online name is only a label. Self-reported scores (ladder
// clears, Survival, a banked Rift Shard) are signed with it, and each side of a rift fight signs "rift:<room id>" so the
// relay can report a verified result without anyone posting under someone else's key.
// Online Settings > Post Scores to Leaderboards (kiu.lbPost, on by default) turns all of it off.
(() => {
  const SITE = 'https://kiultimate.com/';
  const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const posting = () => read('kiu.lbPost', '1') !== '0';
  const setPosting = on => write('kiu.lbPost', on ? '1' : '0');
  // the site: ?lb=<url> on the page (a local copy of the site for testing), else kiu.lbSite, else kiultimate.com
  function site() {
    let s = null;
    try { s = new URLSearchParams(location.search).get('lb'); } catch {}
    s = s || read('kiu.lbSite', '') || SITE;
    return /^https?:\/\//.test(s) ? s.replace(/\/?$/, '/') : SITE;
  }

  let loading = null;
  async function load() {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    let stored = null;
    try { stored = JSON.parse(read('kiu.playerKey', 'null')); } catch {}
    let pair;
    if (stored?.priv && stored?.pub) {
      pair = {privateKey: await subtle.importKey('jwk', stored.priv, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']),
        publicKey: await subtle.importKey('jwk', stored.pub, {name: 'ECDSA', namedCurve: 'P-256'}, true, ['verify'])};
    } else {
      pair = await subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
      write('kiu.playerKey', JSON.stringify({priv: await subtle.exportKey('jwk', pair.privateKey), pub: await subtle.exportKey('jwk', pair.publicKey)}));
    }
    const raw = await subtle.exportKey('raw', pair.publicKey);
    const id = [...new Uint8Array(await subtle.digest('SHA-256', raw))].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
    return {
      key: b64url(raw), id,
      sign: async text => b64url(await subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, pair.privateKey, new TextEncoder().encode(text))),
    };
  }
  // the key (made on first use); null without WebCrypto or with posting off
  function get() {
    if (!posting()) return Promise.resolve(null);
    return loading ??= load().catch(() => { loading = null; return null; });
  }

  // This PC (the in-game Leaderboards, js/ui/leaderboards.js): every score is kept here too, posting on or off
  const LOCAL = 'kiu.lbLocal';
  function localScores() { try { const list = JSON.parse(read(LOCAL, '[]')); return Array.isArray(list) ? list.filter(s => s && typeof s.board === 'string' && Number.isFinite(s.value)) : []; } catch { return []; } }
  function keepLocal(score) { write(LOCAL, JSON.stringify([...localScores(), {...score, ts: Date.now()}].slice(-300))); }

  // a self-reported score: {board: 'ladder' | 'survival' | 'rift-shard', difficulty, value, losses?, mode?, fighter?}
  async function submit(score) {
    keepLocal(score);
    const k = await get();
    if (!k) return false;
    const text = JSON.stringify({...score, name: globalThis.KINetplayName?.get?.() || 'Player', ts: Date.now()});
    try {
      const r = await fetch(site() + 'wp-json/ki-ultimate/v1/lb/scores', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({score: text, key: k.key, sig: await k.sign(text)})});
      return r.ok;
    } catch { return false; }
  }

  // the boards on the website, opened on this player's row
  async function openBoards(board = '') {
    const k = await get();
    const q = new URLSearchParams();
    if (board) q.set('board', board);
    if (k) q.set('player', k.id);
    window.open(site() + 'ki-ultimate/leaderboards' + (q.size ? '?' + q : ''), '_blank', 'noopener');
  }

  globalThis.KIPlayerKey = Object.freeze({get, submit, posting, setPosting, site, openBoards, localScores});
})();
