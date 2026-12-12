// Runtime tables of the KI1 3D stages (built at stage init): shading ramps and the texture mip table.
//   node tools/emu/stage3d_runtime.js   -> out/art/kinst/stages3d/NN/runtime.json  (needs out/state/ki_fight_stageN.gz)
// ramps: 20 x 128 xBGR colours at $8860F000 + 256*t (polygon kind 2: colour = ramp[t][shade * 8]);
// textures: *($880359F0) -> 4 mip levels x 8 texture pointers (kind 1; level by depth, 0 = nearest).
const fs = require('fs'), path = require('path'); const { KInst } = require('./kinst.js'); const R = path.join(__dirname, '../..');
for (const st of [6, 7, 8, 9]) {
  const f = R + '/out/state/ki_fight_stage' + st + '.gz';
  if (!fs.existsSync(f)) { console.log('no state for', st); continue; }
  const k = new KInst({ rom: R + '/roms/kinst/ki-l15d.u98', disk: R + '/disk/kinst.raw' }); k.load(f);
  const ramps = [];
  for (let t = 0; t < 20; t++) { const r = []; for (let i = 0; i < 128; i++) r.push(k.rd16(0x8860F000 + t * 256 + 2 * i)); ramps.push(r); }
  const tb = k.rd32(0x880359F0) >>> 0, tex = [];
  for (let m = 0; m < 4; m++) { const l = []; for (let t = 0; t < 8; t++) l.push((k.rd32(tb + m * 32 + t * 4) >>> 0).toString(16).toUpperCase().padStart(8, '0')); tex.push(l); }
  const d = path.join(R, 'out/art/kinst/stages3d', String(st).padStart(2, '0')); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'runtime.json'), JSON.stringify({ ramps, texTable: (tb >>> 0).toString(16), textures: tex }));
  console.log('stage', st, 'tex table', tb.toString(16), 'mip0', tex[0].join(' '));
}
