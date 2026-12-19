// Title screen effect (KISplash), in two phases. 1: flames, and the Killer Instinct emblem builds itself in them (its
// outline traced on in white-hot lines, metal filling it from the bottom up), then "Press Start" flashes under it.
// 2, on press() (Start): KISplash plays audio/KI ULTIMATE.ogg and the "Killer Instinct" wordmark slashes across the
// emblem, then ULTIMATE (Arial Black) slams in letter by letter, timed to the sound. The emblem and wordmark are glyphs
// of the KInifed font (assets/fonts/kinifed.ttf: '(' emblem outline, '!' emblem with the wordmark), read from the TTF.
//   const fx = new KITitleFX(canvas); ... fx.stop();
(function () {
  'use strict';
  const FONT_URL = 'assets/fonts/kinifed.ttf';
  // timeline, seconds from the screen opening
  // phase 1, seconds from the screen opening: the emblem builds in the flames, then Press Start under it
  const T = { trace: .6, traceEnd: 2.1, fill: 1.8, fillEnd: 2.7, flash: 2.7, startIn: 3.3, built: 3.3, glint: 4.2, glintEvery: 4.5 };
  // phase 2, seconds from the press (press()): timed to audio/KI ULTIMATE.ogg, whose hits land at about .1 s ("Killer"),
  // .6 s ("Instinct") and 1.3 s ("Ultimate"): the wordmark slashes in on the first two, ULTIMATE slams on the third
  const P = { word: .05, wordEnd: .65, color: .05, colorEnd: 1.25, ult: 1.2, ultStep: .06, flash: 1.25, glint: 2.4 };   // color: the emblem's colours sweep in, left to right
  const ULT = 'ULTIMATE', PLAIN = '"Bebas Neue", "Arial Black", Arial, sans-serif';   // ULTIMATE and Press Start

  const CHAMPAGNE = [[0, '#fffaf0'], [.18, '#f3e3c2'], [.4, '#cfae76'], [.5, '#8a6a3a'], [.58, '#f6e7c8'], [.8, '#d9bb84'], [1, '#fff2d8']];
  // fractal value noise, made small and filtered up: the cloudy texture over the panels and faces
  function makeClouds(W, H, seed) {
    const w = Math.ceil(W / 4), h = Math.ceil(H / 4), c = document.createElement('canvas'); c.width = w; c.height = h;
    let sd = seed >>> 0; const rnd = () => (sd = sd * 1664525 + 1013904223 >>> 0) / 4294967296;
    const val = new Float32Array(w * h);
    for (let o = 0, amp = 1, cell = 48; o < 5; o++, amp *= .5, cell /= 2) {
      const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2, grid = new Float32Array(gw * gh).map(rnd);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const fx = x / cell, fy = y / cell, ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1], c2 = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
        val[y * w + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (c2 + (d - c2) * sx) * sy);
      }
    }
    const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = Math.max(0, Math.min(255, (val[i] / 1.94 - .5) * 2.4 * 255 + 128)); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0); return c;
  }
  // the clouds laid over what is already on `cv` (inside `clip` if given) with the overlay blend
  function texture(cv, clip, clouds, alpha) {
    const t = document.createElement('canvas'); t.width = cv.width; t.height = cv.height; const g = t.getContext('2d');
    g.drawImage(clouds, 0, 0, t.width, t.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(cv, 0, 0);
    const c = cv.getContext('2d'); c.save(); if (clip) c.clip(clip); c.globalCompositeOperation = 'overlay'; c.globalAlpha = alpha; c.drawImage(t, 0, 0); c.restore();
  }
  // a bevelled block like the Ultimate logo's lettering: extruded side (down and right), a dark outline, a gold rim lit
  // from above, then the face with clouds and an inset shade. shape(ctx, dx, dy, 'fill' | 'stroke') draws the outline.
  function block(cv, shape, o) {
    const g = cv.getContext('2d'), [, by, , bh] = o.box, rim = o.rim;
    const lin = (c, stops) => { const gr = c.createLinearGradient(0, by, 0, by + bh); stops.forEach(([p, col]) => gr.addColorStop(p, col)); return gr; };
    g.lineJoin = 'round'; g.lineCap = 'round';
    const side = lin(g, [[0, '#b08a44'], [1, '#4a3010']]);
    for (let i = o.depth; i >= 1; i--) {   // the side, darkest at the back
      g.fillStyle = g.strokeStyle = i > o.depth * .5 ? '#2b1b06' : side; g.lineWidth = rim * 2;
      shape(g, i * .55, i, 'fill'); shape(g, i * .55, i, 'stroke');
    }
    g.lineWidth = rim * 2 + 3; g.strokeStyle = '#140b02'; shape(g, 0, 0, 'stroke');
    g.lineWidth = rim * 2; g.strokeStyle = lin(g, [[0, '#fff3cf'], [.3, '#e8c77e'], [.5, '#8a6424'], [.65, '#f3d898'], [1, '#b8893a']]); shape(g, 0, 0, 'stroke');
    g.lineWidth = Math.max(1, rim * .4); g.strokeStyle = '#fff8e099'; shape(g, -rim * .35, -rim * .35, 'stroke');   // the rim's lit top edge
    // the face, on its own canvas so the shading stays inside it
    const f = document.createElement('canvas'); f.width = cv.width; f.height = cv.height; const fg = f.getContext('2d');
    fg.fillStyle = lin(fg, o.face); shape(fg, 0, 0, 'fill');
    if (o.clouds) texture(f, null, o.clouds, o.cloudAlpha);
    fg.globalCompositeOperation = 'source-atop'; fg.lineJoin = 'round'; fg.lineWidth = rim * 1.4; fg.strokeStyle = 'rgba(0,0,0,' + (o.shade ?? .55) + ')'; shape(fg, rim * .3, rim * .3, 'stroke');
    g.drawImage(f, 0, 0);
  }

  // a soft rim inside `mask` on the side away from (dx, dy): light on the top edge with (+, +), dark on the bottom with (-, -)
  function rim(layer, mask, dx, dy, blur, color) {
    const c = layer(), g = c.getContext('2d'); g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = 'destination-out'; g.filter = 'blur(' + blur + 'px)'; g.drawImage(mask, dx, dy); g.filter = 'none';
    g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); return c;
  }

  const RED_SILK = [[0, '#0a0002'], [.3, '#3a0206'], [.55, '#8e0c14'], [.75, '#cc1e26'], [.9, '#ee4a48'], [1, '#ff9a8e']];
  // silk: fractal noise whose features run `stretch` times longer along `angle` (the folds), coloured through `stops`
  // by brightness; worked out at a quarter of the size and filtered up
  function silk(layer, clouds, angle, stretch, stops, seed = 3, { scale = 14, bands = true, contrast = 2.4 } = {}) {
    const c = layer(), W = c.width, H = c.height, w = Math.ceil(W / 4), h = Math.ceil(H / 4), small = document.createElement('canvas'); small.width = w; small.height = h;
    const hash = (x, y) => { let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0; n = (n ^ (n >>> 13)) * 1274126177 | 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
    const noise = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = hash(ix, iy), b = hash(ix + 1, iy), c2 = hash(ix, iy + 1), d = hash(ix + 1, iy + 1); return (a + (b - a) * sx) * (1 - sy) + (c2 + (d - c2) * sx) * sy; };
    const lut = new Uint8ClampedArray(256 * 3), hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
    for (let v = 0; v < 256; v++) { const t = v / 255; let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
      const [p0, c0] = stops[i], [p1, c1] = stops[i + 1], f = Math.max(0, Math.min(1, (t - p0) / Math.max(1e-6, p1 - p0))), A = hex(c0), B = hex(c1); for (let k = 0; k < 3; k++) lut[v * 3 + k] = A[k] + (B[k] - A[k]) * f; }
    const g = small.getContext('2d'), img = g.createImageData(w, h), d = img.data, ca = Math.cos(angle), sa = Math.sin(angle);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x * ca + y * sa) / (scale * stretch), v = (-x * sa + y * ca) / scale;   // u along the folds, v across them
      let n = 0, amp = 1, f = 1; for (let o = 0; o < 4; o++, amp *= .5, f *= 2) n += amp * noise(u * f + o * 17, v * f - o * 9);
      n = n / 1.875; if (bands) n = .5 + .5 * Math.sin((n * 2.2 + v * .15) * Math.PI * 2); else n = .5 + (n - .5) * contrast;   // folds: the noise through a sine, so it bands like cloth
      const k = Math.max(0, Math.min(255, n * 255)) | 0, o4 = (y * w + x) * 4; d[o4] = lut[k * 3]; d[o4 + 1] = lut[k * 3 + 1]; d[o4 + 2] = lut[k * 3 + 2]; d[o4 + 3] = 255;
    }
    g.putImageData(img, 0, 0); const cg = c.getContext('2d'); cg.imageSmoothingEnabled = true; cg.imageSmoothingQuality = 'high'; cg.drawImage(small, 0, 0, W, H); return c;
  }
  // ---- TrueType outlines: simple and composite glyphs, flattened to polylines in font units (y up) ----
  let fontPromise = null;
  function loadFont() {
    return fontPromise || (fontPromise = fetch((globalThis.KIBASE || '') + FONT_URL).then((r) => { if (!r.ok) throw new Error('kinifed.ttf ' + r.status); return r.arrayBuffer(); }).then((buf) => {
      const face = new FontFace('KInifed', buf); document.fonts.add(face);
      return face.load().then(() => parseTTF(buf));
    }));
  }
  function parseTTF(buf) {
    const d = new DataView(buf), tables = {}, n = d.getUint16(4);
    for (let i = 0; i < n; i++) { const o = 12 + i * 16; tables[String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3))] = d.getUint32(o + 8); }
    const head = tables.head, unitsPerEm = d.getUint16(head + 18), longLoca = d.getInt16(head + 50) === 1;
    const numGlyphs = d.getUint16(tables.maxp + 4), loca = tables.loca, glyf = tables.glyf;
    const offset = (g) => longLoca ? d.getUint32(loca + g * 4) : d.getUint16(loca + g * 2) * 2;
    // cmap: format 4 subtable, (3,1) or the symbol (3,0) mapping at 0xF000 + code
    const cmap = tables.cmap, subs = [];
    for (let i = 0; i < d.getUint16(cmap + 2); i++) { const p = d.getUint16(cmap + 4 + i * 8), e = d.getUint16(cmap + 6 + i * 8), o = cmap + d.getUint32(cmap + 8 + i * 8); if (d.getUint16(o) === 4) subs.push({ p, e, o }); }
    const lookup4 = (o, c) => {
      const segX2 = d.getUint16(o + 6), ends = o + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        if (d.getUint16(ends + s * 2) < c) continue;
        const st = d.getUint16(starts + s * 2); if (st > c) return 0;
        const ro = d.getUint16(ranges + s * 2), delta = d.getInt16(deltas + s * 2);
        if (!ro) return (c + delta) & 0xFFFF;
        const g = d.getUint16(ranges + s * 2 + ro + (c - st) * 2); return g ? (g + delta) & 0xFFFF : 0;
      }
      return 0;
    };
    const glyphIndex = (ch) => { const c = ch.charCodeAt(0); for (const s of subs) { const g = lookup4(s.o, c) || lookup4(s.o, 0xF000 + c); if (g) return g; } return 0; };
    const contoursOf = (g, depth = 0) => {
      if (g >= numGlyphs || depth > 6) return [];
      const start = glyf + offset(g); if (offset(g + 1) === offset(g)) return [];
      const nc = d.getInt16(start);
      if (nc < 0) {   // composite
        const out = []; let p = start + 10, flags;
        do {
          flags = d.getUint16(p); const gi = d.getUint16(p + 2); p += 4;
          let dx, dy; if (flags & 1) { dx = d.getInt16(p); dy = d.getInt16(p + 2); p += 4; } else { dx = d.getInt8(p); dy = d.getInt8(p + 1); p += 2; }
          let a = 1, b = 0, c = 0, e = 1; const f2 = (q) => d.getInt16(q) / 16384;
          if (flags & 8) { a = e = f2(p); p += 2; } else if (flags & 0x40) { a = f2(p); e = f2(p + 2); p += 4; } else if (flags & 0x80) { a = f2(p); b = f2(p + 2); c = f2(p + 4); e = f2(p + 6); p += 8; }
          if (!(flags & 2)) { dx = 0; dy = 0; }
          for (const k of contoursOf(gi, depth + 1)) { const t = []; for (let i = 0; i < k.length; i += 2) t.push(a * k[i] + c * k[i + 1] + dx, b * k[i] + e * k[i + 1] + dy); out.push(t); }
        } while (flags & 0x20);
        return out;
      }
      const ends = []; for (let i = 0; i < nc; i++) ends.push(d.getUint16(start + 10 + i * 2));
      const count = nc ? ends[nc - 1] + 1 : 0; let p = start + 10 + nc * 2; p += 2 + d.getUint16(p);
      const fl = []; while (fl.length < count) { const f = d.getUint8(p++); fl.push(f); if (f & 8) { let r = d.getUint8(p++); while (r--) fl.push(f); } }
      const xs = [], ys = []; let v = 0;
      for (const f of fl) { if (f & 2) { const q = d.getUint8(p++); v += f & 16 ? q : -q; } else if (!(f & 16)) { v += d.getInt16(p); p += 2; } xs.push(v); }
      v = 0;
      for (const f of fl) { if (f & 4) { const q = d.getUint8(p++); v += f & 32 ? q : -q; } else if (!(f & 32)) { v += d.getInt16(p); p += 2; } ys.push(v); }
      const out = []; let s = 0;
      for (const e of ends) {
        const pts = []; for (let i = s; i <= e; i++) pts.push([xs[i], ys[i], fl[i] & 1]); s = e + 1;
        if (pts.length < 2) continue;
        out.push(flatten(pts));
      }
      return out;
    };
    const cache = {};
    return { unitsPerEm, glyph: (ch) => cache[ch] || (cache[ch] = contoursOf(glyphIndex(ch))) };
  }
  // quadratic contour (on/off-curve points, implied midpoints) -> closed polyline [x, y, x, y, ...]
  function flatten(pts) {
    const n = pts.length; let first = pts.findIndex((q) => q[2]);
    let list = pts;
    if (first < 0) { list = []; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; list.push(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1]); } first = 1; }
    const L = list.length, out = [], seq = []; for (let i = 0; i <= L; i++) seq.push(list[(first + i) % L]);
    out.push(seq[0][0], seq[0][1]);
    let cur = seq[0];
    for (let i = 1; i < seq.length; i++) {
      const q = seq[i];
      if (q[2]) { out.push(q[0], q[1]); cur = q; continue; }
      const nx = seq[i + 1] || seq[0], end = nx[2] ? nx : [(q[0] + nx[0]) / 2, (q[1] + nx[1]) / 2, 1];
      for (let k = 1; k <= 8; k++) { const t = k / 8, u = 1 - t; out.push(u * u * cur[0] + 2 * u * t * q[0] + t * t * end[0], u * u * cur[1] + 2 * u * t * q[1] + t * t * end[1]); }
      cur = end; if (nx[2]) i++;
    }
    return out;
  }

  // ---- the doom-style fire, small and filtered up; heat lowers the decay so flames climb higher ----
  const FW = 160, FH = 120;
  const PAL = (() => {
    const stops = [[0, 0, 0, 0], [7, 31, 7, 7], [24, 143, 39, 7], [33, 207, 111, 15], [37, 223, 175, 39], [42, 239, 239, 199], [45, 255, 255, 255]], p = [];
    for (let i = 0; i <= 45; i++) { let a = stops[0], b = stops[1]; for (let s = 1; s < stops.length; s++) if (i <= stops[s][0]) { a = stops[s - 1]; b = stops[s]; break; }
      const t = (i - a[0]) / Math.max(1, b[0] - a[0]); p.push([a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, Math.min(255, i * 14)]); }
    return p;
  })();

  class TitleFX {
    constructor(canvas) {
      this.cv = canvas; this.ctx = canvas.getContext('2d'); this.t0 = performance.now(); this.alive = true;
      this.fire = new Uint8Array(FW * FH); for (let x = 0; x < FW; x++) this.fire[(FH - 1) * FW + x] = 45;
      this.fireCv = document.createElement('canvas'); this.fireCv.width = FW; this.fireCv.height = FH; this.fireCtx = this.fireCv.getContext('2d'); this.fireImg = this.fireCtx.createImageData(FW, FH);
      this.embers = []; this.sparks = []; this.fireClock = {};
      this.font = null; loadFont().then((f) => { this.font = f; this.layout(); }).catch((e) => { console.warn('title font', e); this.failed = true; });
      const frame = () => { if (!this.alive) return; if (!this.cv.isConnected) { this.stop(); return; } this.draw(); requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
    }
    stop() { this.alive = false; }
    get reduce() { return document.documentElement.classList.contains('reduce-flashing'); }
    time() { return this.timeOverride ?? (performance.now() - this.t0) / 1000; }
    // Start pressed: phase 2. A press while the emblem is still building finishes it first.
    press() {
      if (this.pressAt != null) return;
      const t = this.time(); if (t < T.built && this.timeOverride == null) this.t0 -= (T.built - t) * 1000;
      this.pressAt = this.time();
    }
    since() { return this.pressAt == null ? -1 : this.time() - this.pressAt; }

    // glyph polylines -> screen paths, the emblem centred at (cx, cy) and h pixels high; the wordmark uses the same
    // placement (the font draws all of them on one origin, so they line up like the font's own combined glyph)
    layout() {
      const W = this.cv.width, H = this.cv.height, f = this.font;
      // '(' is the emblem drawn as outlines: one outer contour, every other contour a hole in it. The big holes are the
      // letters' insides (PANELS, by contour index), filled with colour like the Ultimate logo (img/ultimate.png); the
      // triangle between the K's arm and the I stays open; the thin holes between the double lines become chrome.
      // '!' is the same emblem with the wordmark placed across it: its other contours.
      const line = f.glyph('('), PANELS = line.length === 17 ? { k: [5], i: [6, 12, 16], blade: [8, 11], open: [10] } : { k: [], i: [], blade: [], open: [] };
      const used = new Set([0, ...PANELS.k, ...PANELS.i, ...PANELS.blade, ...PANELS.open]);
      const key = (k) => Math.round(k[0]) + ',' + Math.round(k[1]), own = new Set(line.map(key)), word = f.glyph('!').filter((k) => !own.has(key(k)));
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const k of line) for (let i = 0; i < k.length; i += 2) { x0 = Math.min(x0, k[i]); x1 = Math.max(x1, k[i]); y0 = Math.min(y0, k[i + 1]); y1 = Math.max(y1, k[i + 1]); }
      const h = H * .5, s = h / (y1 - y0), cx = W / 2, cy = H * .37;
      this.box = { x: cx - (x1 - x0) * s / 2, y: cy - h / 2, w: (x1 - x0) * s, h };
      const map = (k) => { const o = new Float32Array(k.length); for (let i = 0; i < k.length; i += 2) { o[i] = cx + (k[i] - (x0 + x1) / 2) * s; o[i + 1] = cy - (k[i + 1] - (y0 + y1) / 2) * s; } return o; };
      const path = (ks) => { const p = new Path2D(); for (const k of ks) { p.moveTo(k[0], k[1]); for (let i = 2; i < k.length; i += 2) p.lineTo(k[i], k[i + 1]); p.closePath(); } return p; };
      const lineK = line.map(map), wordK = word.map(map), pick = (ix) => path(ix.map((n) => lineK[n]));
      this.panelPaths = { k: pick(PANELS.k), i: pick(PANELS.i), blade: pick(PANELS.blade) }; this.solidPath = pick([...PANELS.k, ...PANELS.i, ...PANELS.blade]);
      this.gapPath = pick(lineK.map((_, n) => n).filter((n) => !used.has(n))); this.linePath = path(lineK); this.wordPath = path(wordK);
      let wx0 = 1e9, wx1 = -1e9, wy0 = 1e9, wy1 = -1e9; for (const k of wordK) for (let i = 0; i < k.length; i += 2) { wx0 = Math.min(wx0, k[i]); wx1 = Math.max(wx1, k[i]); wy0 = Math.min(wy0, k[i + 1]); wy1 = Math.max(wy1, k[i + 1]); }
      this.wordBox = { x: wx0, y: wy0, w: wx1 - wx0, h: wy1 - wy0 };
      // the trace: every outline contour with its cumulative lengths, longest first gets the same time as the rest
      this.trace = lineK.map((k) => { const cum = [0]; for (let i = 2; i < k.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(k[i] - k[i - 2], k[i + 1] - k[i - 1])); const len = cum[cum.length - 1] + Math.hypot(k[0] - k[k.length - 2], k[1] - k[k.length - 1]); const p = new Path2D(); p.moveTo(k[0], k[1]); for (let i = 2; i < k.length; i += 2) p.lineTo(k[i], k[i + 1]); p.closePath(); return { k, cum, len, p }; }).filter((c) => c.len > 4);
      // the finished layers, drawn once (look matched to img/ultimate.png): cloudy panels, a champagne border, the
      // wordmark and ULTIMATE as bevelled blocks with a gold rim and an extruded side
      const layer = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
      const b = this.box, clouds = makeClouds(W, H, 7);
      const lin = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
      // the panels: a deep indigo K, the I dark red into violet, the blade sweeping through in red; clouds over all
      this.metal = layer(); { const g = this.metal.getContext('2d');
        // the emblem's own block: its silhouette (minus the open triangle) pushed down and right, behind everything
        const sil = new Path2D(); for (const n of [0, ...PANELS.open]) { const k = lineK[n]; if (!k) continue; sil.moveTo(k[0], k[1]); for (let i = 2; i < k.length; i += 2) sil.lineTo(k[i], k[i + 1]); sil.closePath(); }
        const depth = Math.round(H / 70); for (let i = depth; i >= 1; i--) { g.save(); g.translate(i * .55, i); g.fillStyle = i > depth * .5 ? '#2b1b06' : '#7a5620'; g.fill(sil, 'evenodd'); g.restore(); }
        // Silk, as in img/ultimate.png: the K's stem dark navy with red smears across it, the I glossy rose into violet,
        // and the K's arms with the blade one red cloth, its folds running along each arm (up-right above the K's
        // vertex, down-right below it). The outline's champagne double line splits the blade from the K (user's choice).
        const zone = layer(); zone.getContext('2d').fill(this.panelPaths.blade);
        // split: the stem's inner edge, the K's rightmost point above where the arm leaves it
        const kK = lineK[PANELS.k[0]] || [], vertexY = b.y + b.h * .6; let split = b.x + b.w * .2;
        if (kK.length) { split = -1e9; for (let i = 0; i < kK.length; i += 2) if (kK[i + 1] < b.y + b.h * .3) split = Math.max(split, kK[i]); }
        const masked = (src, fill) => { const m = layer(), mg = m.getContext('2d'); fill(mg); mg.globalCompositeOperation = 'source-in'; mg.drawImage(src, 0, 0); return m; };
        const stem = silk(layer, clouds, .08, 5, [[0, '#0a0824'], [.4, '#141040'], [.58, '#22134c'], [.7, '#561236'], [.84, '#9e1e2e'], [1, '#d4444c']], 5, { scale: 30, bands: false, contrast: 1.7 });
        const up = silk(layer, clouds, -.5, 6, RED_SILK), down = silk(layer, clouds, .32, 6, RED_SILK);
        const rose = silk(layer, clouds, -.3, 3, [[0, '#2a0618'], [.4, '#6a1430'], [.65, '#b03a4e'], [.85, '#d87c88'], [1, '#ecb8bc']], 11, { scale: 40, bands: false });
        // the K: lower arm cloth everywhere, the upper arm's over it fading out across the vertex, then the stem over both
        // fading out across the stem's edge, so the three meet without seams
        const feather = (src, x0, y0, x1, y1) => { const m = masked(src, (mg) => mg.fill(this.panelPaths.k)), mg = m.getContext('2d'), gr = mg.createLinearGradient(x0, y0, x1, y1);
          gr.addColorStop(0, '#000'); gr.addColorStop(1, '#0000'); mg.globalCompositeOperation = 'destination-in'; mg.fillStyle = gr; mg.fillRect(0, 0, W, H); return m; };
        g.drawImage(masked(down, (m) => m.fill(this.panelPaths.k)), 0, 0);
        g.drawImage(feather(up, 0, vertexY - b.h * .02, 0, vertexY + b.h * .08), 0, 0);
        g.drawImage(feather(stem, split, 0, split + b.w * .06, 0), 0, 0);
        g.drawImage(masked(rose, (m) => m.fill(this.panelPaths.i)), 0, 0);
        { const v = layer(), vg = v.getContext('2d'); vg.fillStyle = lin(vg, 0, b.y, 0, b.y + b.h, [[0, '#e8c4c844'], [.3, '#00000000'], [.6, '#3a106000'], [1, '#6a22b0dd']]); vg.fill(this.panelPaths.i); g.globalCompositeOperation = 'source-atop'; g.drawImage(v, 0, 0); g.globalCompositeOperation = 'source-over'; }   // the I: rose at the top into violet at the foot
        // the blade, then a hard inset shade along every panel edge
        const bl = layer(), bg2 = bl.getContext('2d'); bg2.drawImage(zone, 0, 0); bg2.globalCompositeOperation = 'source-in';
        bg2.save(); bg2.beginPath(); bg2.rect(0, 0, W, vertexY + b.h * .04); bg2.clip(); bg2.drawImage(up, 0, 0); bg2.restore();
        bg2.save(); bg2.beginPath(); bg2.rect(0, vertexY + b.h * .04, W, H); bg2.clip(); bg2.drawImage(down, 0, 0); bg2.restore();
        g.drawImage(bl, 0, 0);
        g.save(); g.clip(this.solidPath); g.lineJoin = 'round'; g.lineWidth = H / 70; g.strokeStyle = '#00000088'; g.stroke(this.solidPath); g.restore(); }
      // the border: a thick champagne frame, bevelled: lit along its top-left edges, shaded along its bottom-right,
      // a dark seam outside it
      this.chrome = layer(); { const g = this.chrome.getContext('2d');
        g.fillStyle = lin(g, 0, b.y, 0, b.y + b.h, CHAMPAGNE); g.fill(this.linePath, 'nonzero'); g.fill(this.gapPath);
        g.globalCompositeOperation = 'source-atop'; g.fillStyle = lin(g, b.x, b.y, b.x + b.w, b.y + b.h, [[0, '#ffffff55'], [.45, '#ffffff00'], [.55, '#00000033'], [1, '#00000000']]); g.fillRect(b.x, b.y, b.w, b.h);
        g.globalCompositeOperation = 'source-over'; texture(this.chrome, null, clouds, .3);
        const frame = layer(); frame.getContext('2d').drawImage(this.chrome, 0, 0);
        g.globalAlpha = .9; g.drawImage(rim(layer, frame, 1.5, 2.5, 1.5, '#fffdf4'), 0, 0); g.globalAlpha = .7; g.drawImage(rim(layer, frame, -1.5, -2.5, 1.5, '#3a2608'), 0, 0); g.globalAlpha = 1;
        const outer = new Path2D(); { const k = lineK[0]; outer.moveTo(k[0], k[1]); for (let i = 2; i < k.length; i += 2) outer.lineTo(k[i], k[i + 1]); outer.closePath(); }
        g.globalCompositeOperation = 'destination-over'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#0a0602'; g.stroke(outer); g.globalCompositeOperation = 'source-over'; }
      // the wordmark: purple cloudy face in a gold bevelled rim, extruded down and right
      this.word = layer(); { const wb = this.wordBox, p = this.wordPath;
        const shape = (c, dx, dy, mode) => { c.save(); c.translate(dx, dy); if (mode === 'fill') c.fill(p, 'nonzero'); else c.stroke(p); c.restore(); };
        block(this.word, shape, { box: [wb.x, wb.y, wb.w, wb.h], depth: Math.round(H / 68), rim: Math.max(4, H / 200), clouds, cloudAlpha: .8,
          face: [[0, '#4a2a9a'], [.5, '#1c0d4a'], [1, '#3a1f86']] }); }
      // ULTIMATE in wide, spaced champagne-silver capitals, the same block treatment, letter by letter so each can slam in
      const size = Math.round(H * .1), uy = b.y + b.h + size * .8; this.ultSize = size; this.ultY = uy;
      const m = this.ctx; m.font = size + 'px ' + PLAIN; const gap = size * .3, widths = [...ULT].map((c) => m.measureText(c).width), total = widths.reduce((a, w) => a + w, 0) + gap * (ULT.length - 1);
      const pad = size * .35;
      let x = W / 2 - total / 2; this.letters = [...ULT].map((c, i) => { const w = widths[i], cv = document.createElement('canvas'); cv.width = Math.ceil(w + pad * 2); cv.height = Math.ceil(size * 1.6);
        const shape = (g, dx, dy, mode) => { g.font = size + 'px ' + PLAIN; g.textBaseline = 'middle'; if (mode === 'fill') g.fillText(c, pad + dx, cv.height / 2 + dy); else g.strokeText(c, pad + dx, cv.height / 2 + dy); };
        block(cv, shape, { box: [0, cv.height * .15, cv.width, cv.height * .7], depth: Math.round(size * .15), rim: size * .07, clouds, cloudAlpha: .25, shade: .35,
          face: [[0, '#fffdf6'], [.4, '#e9dfcb'], [.5, '#8f8574'], [.62, '#f6efe0'], [1, '#c2b394']] });
        const L = { cv, x: x - pad, cx: x + w / 2, w }; x += w + gap; return L; });
      this.glintCv = layer(); this.colorCv = layer();
      // phase 1's emblem: the same panels filled black (a faint sheen at the top left), its block side kept; the
      // colours sweep in over it after Start (drawLogo)
      this.black = layer(); { const g = this.black.getContext('2d'); g.drawImage(this.metal, 0, 0); g.save(); g.clip(this.solidPath);
        g.fillStyle = lin(g, b.x, b.y, b.x + b.w, b.y + b.h, [[0, '#1a1622'], [.35, '#06050a'], [1, '#020103']]); g.fillRect(b.x, b.y, b.w, b.h);
        g.lineJoin = 'round'; g.lineWidth = H / 70; g.strokeStyle = '#000000aa'; g.stroke(this.solidPath); g.restore(); }
    }

    // classic spread: each cell rises one row, drifts up to one cell sideways and cools by 0 or 1 (plus a random extra; heat > 1 cools less)
    stepFire(heat) {
      const f = this.fire, cool = .36 / (heat * heat);   // ~.7 cooling a row: flames reach about half way up
      for (let x = 0; x < FW; x++) f[(FH - 1) * FW + x] = 45;
      for (let y = 1; y < FH; y++) for (let x = 0; x < FW; x++) {
        const src = y * FW + x, v = f[src];
        if (!v) { f[src - FW] = 0; continue; }
        const r = Math.random() * 3 | 0, dst = src - FW - r + 1;
        f[dst < 0 ? 0 : dst] = Math.max(0, v - (r & 1) - (Math.random() < cool ? 1 : 0));
      }
      const img = this.fireImg.data;
      for (let i = 0; i < FW * FH; i++) { const p = PAL[f[i]], o = i * 4; img[o] = p[0]; img[o + 1] = p[1]; img[o + 2] = p[2]; img[o + 3] = p[3]; }
      this.fireCtx.putImageData(this.fireImg, 0, 0);
    }

    draw() {
      const c = this.ctx, W = this.cv.width, H = this.cv.height, t = this.time(), reduce = this.reduce;
      const pt = this.since(), surge = Math.max(0, 1 - Math.abs(t - T.flash) / .9, pt < 0 ? 0 : 1 - Math.abs(pt - P.flash) / .9);
      for (let n = KIGL.steps(this.fireClock ||= {}, undefined, 30); n > 0; n--) this.stepFire(1 + surge * .6);   // the fire runs on the real clock: 30 steps a second on any display (KIGL.steps)
      // backdrop: a dark violet glow behind where the logo will be
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      const bg = c.createRadialGradient(W / 2, H * .4, 0, W / 2, H * .4, H * .8); bg.addColorStop(0, '#24102f'); bg.addColorStop(.6, '#0b0410'); bg.addColorStop(1, '#000');
      c.fillStyle = bg; c.fillRect(0, 0, W, H);
      const fadeIn = Math.min(1, t / .8);
      c.globalAlpha = fadeIn; c.imageSmoothingEnabled = true;
      c.drawImage(this.fireCv, 0, 1, FW, FH - 1, -W * .02, H * .08, W * 1.04, H * .95);
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = fadeIn * .35; c.drawImage(this.fireCv, 0, 1, FW, FH - 1, -W * .05, H * .02, W * 1.1, H * 1.02);
      c.globalCompositeOperation = 'source-over';
      this.drawEmbers(c, W, H, t, fadeIn, surge);
      c.globalAlpha = 1;
      if (this.font) this.drawLogo(c, W, H, t, reduce);
      else if (this.failed) this.drawFallback(c, W, H, t);
      this.drawStart(c, W, H, t, reduce);
      for (const f of [t - T.flash, pt < 0 ? -1 : pt - P.flash]) if (!reduce && f > 0 && f < .5) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = (1 - f / .5) * .5; c.fillStyle = '#fff1d6'; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    }
    drawEmbers(c, W, H, t, fade, surge) {
      const want = 70 + surge * 90;
      while (this.embers.length < want) this.embers.push({ x: Math.random() * W, y: H + Math.random() * 40, vy: -(60 + Math.random() * 170), ph: Math.random() * 6, r: 1 + Math.random() * 2.6, life: 0, max: 2 + Math.random() * 3 });
      const dt = Math.min(.05, Math.max(0, t - (this.emberT ?? t))); this.emberT = t;
      c.globalCompositeOperation = 'lighter';
      this.embers = this.embers.filter((e) => {
        e.life += dt; e.y += e.vy * dt * (1 + surge); e.x += Math.sin(t * 2 + e.ph) * 20 * dt;
        const a = Math.max(0, 1 - e.life / e.max); if (a <= 0 || e.y < -10) return false;
        c.globalAlpha = a * fade; c.fillStyle = a > .6 ? '#ffe7a0' : '#ff7a1c'; c.beginPath(); c.arc(e.x, e.y, e.r, 0, 7); c.fill(); return true;
      });
      c.globalCompositeOperation = 'source-over';
    }
    drawStart(c, W, H, t, reduce) {
      // under the emblem once it is built; gone the moment Start is pressed
      const pt = this.since(), y = H * .8, size = H * .055;
      let a = Math.max(0, Math.min(1, (t - T.startIn) / .4)); if (pt >= 0) a *= Math.max(0, 1 - pt / .15); else if (this.pressing) a = 0;   // pressing: the sound is loading
      if (a <= 0) return;
      const blink = .5 + .5 * Math.cos(t * Math.PI * 2 / 1.6), b = reduce ? .65 + .35 * blink : .1 + .9 * blink;
      c.save(); c.globalAlpha = a * b; c.font = Math.round(size) + 'px ' + PLAIN; c.letterSpacing = Math.round(size * .25) + 'px'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const prompt = globalThis.KILang?.t('PRESS START') ?? 'PRESS START';
      c.lineJoin = 'round'; c.lineWidth = size * .12; c.strokeStyle = '#1a0500'; c.strokeText(prompt, W / 2 + size * .125, y);
      c.shadowColor = '#ff8a1c'; c.shadowBlur = size * .45; c.fillStyle = '#f4c54a'; c.fillText(prompt, W / 2 + size * .125, y);
      c.restore();
    }
    drawLogo(c, W, H, t, reduce) {
      if (t < T.trace) return;
      const b = this.box, ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
      // 1. metal rises from the bottom, a white-hot seam at its edge
      const fp = ease((t - T.fill) / (T.fillEnd - T.fill));
      if (fp > 0) {
        const top = b.y + b.h * (1 - fp) - 2; c.drawImage(this.black, 0, top, W, H - top, 0, top, W, H - top);
        // after Start the colours sweep across it, left to right, a hot edge leading (done as ULTIMATE lands)
        const pt = this.since(), cp = pt < 0 ? 0 : ease((pt - P.color) / (P.colorEnd - P.color));
        if (cp >= 1) c.drawImage(this.metal, 0, 0);
        else if (cp > 0) {
          const soft = b.w * .18, ex = b.x - soft + (b.w + soft * 2) * cp, cg = this.colorCv.getContext('2d');
          cg.globalCompositeOperation = 'source-over'; cg.clearRect(0, 0, W, H); cg.drawImage(this.metal, 0, 0);
          const m = cg.createLinearGradient(ex - soft, 0, ex, 0); m.addColorStop(0, '#000'); m.addColorStop(1, '#0000');
          cg.globalCompositeOperation = 'destination-in'; cg.fillStyle = m; cg.fillRect(0, 0, W, H); c.drawImage(this.colorCv, 0, 0);
          c.save(); c.clip(this.solidPath); const hot = c.createLinearGradient(ex - 50, 0, ex + 10, 0); hot.addColorStop(0, '#0000'); hot.addColorStop(.75, '#ff6a2a66'); hot.addColorStop(1, '#0000');
          c.globalCompositeOperation = 'lighter'; c.fillStyle = hot; c.fillRect(ex - 50, b.y, 60, b.h); c.restore();
        }
        if (fp < 1) { c.save(); c.clip(this.solidPath); const g = c.createLinearGradient(0, top - 26, 0, top + 30); g.addColorStop(0, '#0000'); g.addColorStop(.45, '#fff4cc'); g.addColorStop(.6, '#ff8a1c'); g.addColorStop(1, '#0000');
          c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.fillRect(b.x, top - 26, b.w, 56); c.restore(); }
      }
      // 2. the outline traced on, glowing; turns chrome once the metal is in
      const tp = ease((t - T.trace) / (T.traceEnd - T.trace)), chromeA = ease((t - T.flash) / .35);
      if (chromeA < 1) {
        c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.lineJoin = 'round';
        for (const pass of [[9, '#ff5a0a55'], [4, '#ffb347cc'], [1.6, '#fffbe8']]) {
          c.lineWidth = pass[0]; c.strokeStyle = pass[1]; c.globalAlpha = 1 - chromeA;
          for (const k of this.trace) { const L = k.len * tp; c.setLineDash([L, k.len + 1]); c.stroke(k.p); }
        }
        c.setLineDash([]);
        if (tp < 1) for (const k of this.trace) { const p = this.pointAt(k, k.len * tp); c.globalAlpha = 1; c.fillStyle = '#fff'; c.beginPath(); c.arc(p[0], p[1], 3.2, 0, 7); c.fill(); if (Math.random() < .25) this.sparks.push({ x: p[0], y: p[1], vx: (Math.random() - .5) * 260, vy: -Math.random() * 200, life: 0 }); }
        c.restore();
      }
      if (chromeA > 0) { c.globalAlpha = chromeA; c.drawImage(this.chrome, 0, 0); c.globalAlpha = 1; }
      // 3. the wordmark slashes in from the left, a bright edge leading it
      const pt = this.since(), wp = pt < 0 ? 0 : ease((pt - P.word) / (P.wordEnd - P.word));
      if (wp > 0) {
        const wb = this.wordBox, pad = 30, x0 = wb.x - pad, w = (wb.w + pad * 2) * wp;
        c.drawImage(this.word, x0, wb.y - pad, w, wb.h + pad * 2, x0, wb.y - pad, w, wb.h + pad * 2);
        if (wp < 1) { const ex = x0 + w, g = c.createLinearGradient(ex - 60, 0, ex + 8, 0); g.addColorStop(0, '#0000'); g.addColorStop(1, '#fff6d8'); c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.fillRect(ex - 60, wb.y - 6, 68, wb.h + 12); c.restore(); }
      }
      // 4. ULTIMATE, each letter dropping from big and see-through to its place
      for (let i = 0; i < this.letters.length; i++) {
        const L = this.letters[i], lt = pt < 0 ? 0 : (pt - P.ult - i * P.ultStep) / .22; if (lt <= 0) continue;
        const e = Math.min(1, lt), sc = 1 + (1 - e) * (1 - e) * 2.2, cy = this.ultY;
        c.save(); c.globalAlpha = Math.min(1, e * 1.4); c.translate(L.cx, cy); c.scale(sc, sc); c.drawImage(L.cv, L.x - L.cx, -L.cv.height / 2); c.restore();
        if (lt >= 1 && lt < 1.6 && !reduce) { const r = (lt - 1) / .6; c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = (1 - r) * .7; c.strokeStyle = '#ffd38a'; c.lineWidth = 3; c.beginPath(); c.ellipse(L.cx, cy, L.w * (.6 + r * 1.4), this.ultSize * (.2 + r * .5), 0, 0, 7); c.stroke(); c.restore(); }
        if (lt >= 1 && !L.hit) { L.hit = true; for (let s = 0; s < 14; s++) this.sparks.push({ x: L.cx + (Math.random() - .5) * L.w, y: cy + this.ultSize * .35, vx: (Math.random() - .5) * 420, vy: -Math.random() * 260, life: 0 }); }
      }
      // 5. a glint sweeping across the finished logo now and then
      if (!reduce) {   // the emblem alone in phase 1, the whole logo once ULTIMATE is in
        const full = pt >= P.glint, from = full ? P.glint : T.glint, at = full ? pt : t;
        if (pt < 0 || full) { if (at > from) { const g = ((at - from) % T.glintEvery) / .9; if (g < 1) this.drawGlint(c, W, H, g, full); } }
      }
      this.drawSparks(c, t);
    }
    pointAt(k, d) {
      const { cum, k: p } = k; let lo = 0, hi = cum.length - 1;
      if (d >= cum[hi]) { const i = hi * 2, f = (d - cum[hi]) / Math.max(1e-6, k.len - cum[hi]); return [p[i] + (p[0] - p[i]) * f, p[i + 1] + (p[1] - p[i + 1]) * f]; }
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
      const f = (d - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]); return [p[lo * 2] + (p[hi * 2] - p[lo * 2]) * f, p[lo * 2 + 1] + (p[hi * 2 + 1] - p[lo * 2 + 1]) * f];
    }
    drawGlint(c, W, H, g, full) {
      const gc = this.glintCv.getContext('2d'), b = this.box; gc.globalCompositeOperation = 'source-over'; gc.clearRect(0, 0, W, H);
      gc.drawImage(this.chrome, 0, 0); if (full) { gc.drawImage(this.word, 0, 0); for (const L of this.letters) gc.drawImage(L.cv, L.x, this.ultY - L.cv.height / 2); }
      // the band sweeps the whole logo (wordmark and ULTIMATE reach well past the emblem), leaning a little; the skew is
      // about the logo's middle so the top and the bottom of the band stay over the same part of it
      const x0 = (full ? Math.min(b.x, this.wordBox.x, this.letters[0].x) : b.x) - 200, x1 = (full ? Math.max(b.x + b.w, this.wordBox.x + this.wordBox.w, ...this.letters.map((L) => L.x + L.cv.width)) : b.x + b.w) + 200;
      const mid = (b.y + this.ultY) / 2, x = x0 + (x1 - x0) * g, gr = gc.createLinearGradient(x - 110, 0, x + 110, 0);
      gc.globalCompositeOperation = 'source-in'; gr.addColorStop(0, '#fff0'); gr.addColorStop(.5, '#ffffffcc'); gr.addColorStop(1, '#fff0');
      gc.setTransform(1, 0, -.25, 1, .25 * mid, 0); gc.fillStyle = gr; gc.fillRect(-W, 0, W * 3, H); gc.setTransform(1, 0, 0, 1, 0, 0);
      c.save(); c.globalCompositeOperation = 'lighter'; c.drawImage(this.glintCv, 0, 0); c.restore();
    }
    drawSparks(c, t) {
      const dt = Math.min(.05, Math.max(0, t - (this.sparkT ?? t))); this.sparkT = t;
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ffd890';
      this.sparks = this.sparks.filter((s) => { s.life += dt; if (s.life > .7) return false; s.vy += 600 * dt; s.x += s.vx * dt; s.y += s.vy * dt; c.globalAlpha = 1 - s.life / .7; c.fillRect(s.x, s.y, 2.4, 2.4); return true; });
      c.restore();
    }
    // the font did not load: the old Ultimate logo fades in at the same moment instead
    drawFallback(c, W, H, t) {
      if (!this.fallback) { this.fallback = new Image(); this.fallback.src = 'img/ultimate.png'; }
      const a = Math.max(0, Math.min(1, (t - T.trace) / 1.2)), im = this.fallback; if (!a || !im.complete || !im.naturalWidth) return;
      const w = W * .86, h = w * im.naturalHeight / im.naturalWidth; c.globalAlpha = a; c.drawImage(im, (W - w) / 2, H * .4 - h / 2, w, h); c.globalAlpha = 1;
    }
  }
  globalThis.KITitleFX = TitleFX;
})();
