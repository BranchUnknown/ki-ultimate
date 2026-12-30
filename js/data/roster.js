// The two casts. Order = each game's own select-screen order (from the arcade portraits), boss last.
// type = the arcade fighter type (1..11) in that game's program; dir = its art folder.
(function () {
  'use strict';
  const KI1 = [
    ['fulgore', 6, 'Fulgore'], ['tjcombo', 2, 'T.J. Combo'], ['spinal', 3, 'Spinal'], ['jago', 1, 'Jago'],
    ['thunder', 4, 'Thunder'], ['glacius', 5, 'Glacius'], ['orchid', 9, 'Orchid'], ['cinder', 7, 'Cinder'],
    ['sabrewulf', 8, 'Sabrewulf'], ['riptor', 10, 'Riptor'], ['eyedol', 11, 'Eyedol'],
  ];
  const KI2 = [
    ['fulgore', 6, 'Fulgore'], ['combo', 2, 'Combo'], ['orchid', 9, 'Orchid'], ['jago', 1, 'Jago'],
    ['glacius', 5, 'Glacius'], ['tusk', 4, 'Tusk'], ['spinal', 3, 'Spinal'], ['kimwu', 7, 'Kim Wu'],
    ['sabrewulf', 8, 'Sabrewulf'], ['maya', 10, 'Maya'], ['gargos', 11, 'Gargos'],
  ];
  const pad = (n) => String(n).padStart(2, '0');
  // VS-screen FMV per fighter type: the game's own clips (ki-arcade/out/art/<game>/video/<clip>/fNNN.png, made by
  // tools/emu/ki1cmp.js): [folder, frames]. KI1 has half-screen VS portraits; KI2 its character intros.
  const VS = {
    1: { 1: ['12_lba189961', 47], 2: ['11_lba189706', 47], 3: ['19_lba192401', 47], 4: ['13_lba190183', 47], 5: ['14_lba190575', 47], 6: ['20_lba192684', 47],
      7: ['16_lba191372', 45], 8: ['17_lba191787', 47], 9: ['15_lba190979', 47], 10: ['18_lba192087', 47], 11: ['21_lba193094', 46] },
    2: { 1: ['03_lba257010', 101], 2: ['13_lba273532', 101], 3: ['06_lba263834', 91], 4: ['05_lba262265', 86], 5: ['04_lba259400', 109], 6: ['00_lba250000', 101],
      7: ['07_lba265165', 70], 8: ['08_lba266901', 78], 9: ['02_lba254116', 107], 10: ['09_lba269153', 34], 11: ['18_lba340842', 67] },
  };
  const vsClip = (game, type) => { const v = VS[game][type]; return v && { dir: 'art/' + (game === 2 ? 'kinst2' : 'kinst') + '/video/' + v[0], frames: v[1] }; };
  const cast = [];
  KI1.forEach(([key, type, name], i) => cast.push({
    id: 'ki1_' + key, game: 1, type, name, boss: type === 11, row: 0, col: i,
    dir: 'art/kinst/fighters_4x/' + pad(type) + '_' + key,
    costumeDir: (c) => c ? 'art/kinst/fighters_c' + c + '_4x/' + pad(type) + '_' + key : 'art/kinst/fighters_4x/' + pad(type) + '_' + key,
    portrait: ['art/portraits_4x/ki1_' + pad(i + 1) + '.png'], crop: 14, vs: vsClip(1, type),
  }));
  KI2.forEach(([key, type, name], i) => cast.push({
    id: 'ki2_' + key, game: 2, type, name, boss: type === 11, row: 1, col: i,
    dir: 'art/kinst2/fighters_4x/' + pad(type) + '_' + key,
    costumeDir: (c) => c ? 'art/kinst2/fighters_c' + c + '_4x/' + pad(type) + '_' + key : 'art/kinst2/fighters_4x/' + pad(type) + '_' + key,
    portrait: Array.from({ length: 9 }, (_, f) => 'art/portraits_4x/ki2_' + pad(i + 12) + '_f' + f + '.png'), crop: 18, vs: vsClip(2, type),
  }));
  const suppliedPortraits = {
    ki1_fulgore: 'KI1/fulgore.webp', ki1_tjcombo: 'KI1/comboki1.webp',
    ki1_spinal: 'KI1/spinalki1-1.webp', ki1_jago: 'KI1/jago.webp',
    ki1_thunder: 'KI1/thunder.webp', ki1_glacius: 'KI1/glaciuski1.webp',
    ki1_orchid: 'KI1/orchidki1.webp', ki1_cinder: 'KI1/cinder.webp',
    ki1_sabrewulf: 'KI1/wulf1.webp', ki1_riptor: 'KI1/riptor.webp', ki1_eyedol: 'KI1/eyedol.webp',
    ki2_fulgore: 'KI2/fulgore.webp', ki2_combo: 'KI2/Combo.webp',
    ki2_jago: 'KI2/jagoki2.webp', ki2_gargos: 'KI2/KI2 Gargos.webp', ki2_glacius: 'KI2/KI2 Glacius.webp',
    ki2_kimwu: 'KI2/KI2 Kim Wu.webp', ki2_maya: 'KI2/maya again.webp', ki2_orchid: 'KI2/KI2 Orchid.webp',
    ki2_spinal: 'KI2/KI2 Spinal.webp', ki2_tusk: 'KI2/Tusk.webp', ki2_sabrewulf: 'KI2/Sabrewulf KI2.webp',
  };
  const alternateOutfits = {
    ki2_jago: {name: 'Blue Gi', base: 5, finish: 'jago-blue'},
    ki2_orchid: {name: 'Green Outfit', base: 1, finish: 'orchid-green'},
    ki2_maya: {name: 'Green Outfit', base: 2, finish: 'maya-green'},
  };
  for (const ch of cast) if (alternateOutfits[ch.id]) ch.alternateOutfit = alternateOutfits[ch.id];
  const singlePalette = ch => ch?.model?.sprites && (ch.model.colors?.length||1)===1;
  const colorCount = ch => ch?.model?.paletteNames?.length || (singlePalette(ch) ? 1 : ch?.alternateOutfit || ch?.id === 'ki1_eyedol' ? 9 : 8);
  const colorName = (ch, c) => ch?.model?.paletteNames?.[c] || (c === 6 ? 'Silver' : c === 7 ? 'Gold' : c === 8 ? ch?.alternateOutfit?.name || 'SNES Green' : 'Color ' + (c + 1));
  const colorFinish = (ch, c) => singlePalette(ch)||ch?.model?.paletteNames ? null : c === 6 ? 'silver' : c === 7 ? 'gold' : c === 8 ? ch?.alternateOutfit?.finish || 'snes-green' : null;
  const colorBase = (ch, c) => singlePalette(ch)||ch?.model?.paletteNames ? 0 : c === 8 ? ch?.alternateOutfit?.base ?? 3 : c >= 6 ? 0 : c;
  // Player-facing color numbers are 1..6; costume data uses zero-based indices.
  const defaultColors = { ki2_fulgore: 4, ki2_jago: 2, ki2_glacius: 2, ki2_kimwu: 5 };
  for (const ch of cast) ch.defaultColor = defaultColors[ch.id] === undefined ? 0 : defaultColors[ch.id];
  // The KI 2013 portraits (img/Portraits/) are user-supplied and not part of releases: the arcade portraits are shown
  // until one supplied portrait is found, then every fighter with a supplied portrait switches to it (roster.ready waits).
  for (const ch of cast) { ch.arcadePortraitUrl = 'arcade/' + ch.portrait[ch.portrait.length - 1]; ch.portraitUrl = ch.arcadePortraitUrl; }
  const suppliedProbe = typeof fetch === 'function' ? fetch(encodeURI('img/Portraits/' + Object.values(suppliedPortraits)[0]), { method: 'HEAD' })
    .then(r => { if (r.ok) for (const ch of cast) if (suppliedPortraits[ch.id]) ch.portraitUrl = 'img/Portraits/' + suppliedPortraits[ch.id]; }, () => {}) : Promise.resolve();
  const jago = cast.find(ch => ch.id === 'ki2_jago');
  // KI2 Jago's Spirit (move 0F, not in the StrategyWiki list): pays 30 life now; knocked out on his last bar later, he gets up
  // again with it and the announcer says "Spirit" (js/engine/native-revival.js; arcade op 9B arms it, op A3 / 8800BCF0 uses it)
  const spirit = {section: 'Specials', move: {name: 'Spirit', input: ['DF', 'D', 'DB', 'F', '+', 'QK'],
    note: 'Costs 30 life, only while he has more than 30 and has not stored it yet. If he is later knocked out on his last life bar, his spirit gets back up with those 30 life and the announcer says “Spirit”. Once per match.'}};
  jago.commands = {base: 'Jago', add: [spirit]};
  // stages per game: arcade stage number, name, home fighter type (the arcade's vs-CPU table). Previews:
  // art/stage_thumbs/<game>_<nn>.png, rendered from each arcade with the sprites off (test/board_fight.js STAGE)
  const ST = (game, list) => list.map(([n, name, home]) => ({ game, n, name, home, thumb: 'art/stage_thumbs/ki' + game + '_' + pad(n) + '.png' }));
  const stages = {
    1: ST(1, [[10, "Tiger Shrine (Jago)", 1], [0, "Boxing Gym (TJ Combo)", 2], [6, "Castle Rooftop (Spinal)", 3], [5, "Canyon Bridge (Thunder)", 4], [3, "Mountain Temple (Glacius)", 5],
      [15, "Industrial Warehouse (Fulgore)", 6], [8, "Desert Rooftop (Cinder)", 7], [1, "Castle Hall (Sabrewulf)", 8], [7, "Chicago Rooftop (Orchid)", 9], [12, "Palace Interior (Riptor)", 10],
      [14, "The Colosseum (Eyedol)", 11], [20, "Warehouse Basement (Eyedol)", 0], [2, 'Back Alley', 0], [4, 'Castle Gate', 0], [11, 'Mountain Shrine', 0],
      [13, 'Skull Room', 0], [9, 'Sky Stage', 0]]),
    2: ST(2, [[5, "Tiger Shrine Bridge (Jago)", 1], [7, "City Streets (TJ Combo)", 2], [12, "Ship (Spinal)", 3], [11, "Stonehenge (Tusk)", 4], [3, "Spaceship Crash Site (Glacius)", 5],
      [15, "Ultratech Museum (Fulgore)", 6], [8, "Dojo (Kim Wu)", 7], [0, "Castle (Sabrewulf)", 8], [4, "Helipad (Orchid)", 9], [1, "The Jungle (Maya)", 10],
      [6, "Dungeon Lair (Gargos)", 11], [9, 'Sky Stage', 0], [10, 'Harbour', 0]]),
  };
  const PACK_ROOT = 'Custom Characters and Stages/';
  const pathParts = value => {
    if (typeof value !== 'string' || value.split('/').some(part => !part || part === '.' || part === '..' || /[\\:<>|"?#*%\x00-\x1f]/.test(part))) throw Error('Invalid custom pack path');
    return value;
  };
  const asset = (root, file) => root + pathParts(file);
  // A pack may come from a stranger, and the game puts its names and notes into the page as HTML: without < and > they stay text.
  const textOnly = data => JSON.parse(JSON.stringify(data), (key, value) => typeof value === 'string' ? value.replace(/[<>]/g, '') : value);
  function readPack(folder, manifest) {
    if (pathParts(folder).includes('/') || manifest.version !== 1) throw Error('Invalid custom pack');
    const root = PACK_ROOT + folder + '/';
    const pack = { root, order: Number.isFinite(manifest.order) ? manifest.order : 100 };
    if (manifest.stage) pack.stageUrl = asset(root, manifest.stage);
    if (!manifest.fighter) return pack;
    const fighter = textOnly(manifest.fighter);
    const standalone = fighter.standalone === true;
    const base = cast.find(ch => !ch.ultimateOnly && ch.id === (standalone ? 'ki2_jago' : fighter.gameplayId));
    if (!base || typeof fighter.name !== 'string' || !/^ultimate_[a-z0-9_]+$/.test(fighter.id)) throw Error('Invalid custom fighter');
    const model = fighter.model;
    if (!model) throw Error('Custom fighter needs a model');
    if (standalone && (!model.sprites || !fighter.moveData || !fighter.collisionData || fighter.gameplayId)) throw Error('Standalone fighter needs sprites, moves and collision');
    if (model.sprites) model.sprites = asset(root, model.sprites);
    else for (const key of ['url', 'animations']) model[key] = asset(root, model[key]);
    if (model.nativeSpriteMap) {
      if (standalone || !model.sprites) throw Error('A native sprite map needs a baked fighter with native gameplay');
      model.nativeSpriteMap = asset(root, model.nativeSpriteMap);
    }
    if (model.sweets) model.sweets = asset(root, model.sweets);
    for (const prop of model.props || []) prop.url = asset(root, prop.url);
    fighter.portraitUrl = asset(root, fighter.portraitUrl);
    if (fighter.sackSound) fighter.sackSound = asset(root, fighter.sackSound);
    if (fighter.nameCall) fighter.nameCall = asset(root, fighter.nameCall);   // the announcer's call on the character select
    if (fighter.moveData) fighter.moveData = asset(root, fighter.moveData);
    if (fighter.collisionData) fighter.collisionData = asset(root, fighter.collisionData);
    if (fighter.audioCues) fighter.audioCues = fighter.audioCues.map(cue => ({...cue, clip: asset(root, cue.clip)}));
    pack.fighter = { ...base, alternateOutfit: undefined, ...fighter, game: base.game, type: base.type, row: 2, ultimateOnly: true };
    if (singlePalette(pack.fighter)||model.paletteNames) pack.fighter.defaultColor=0;
    if (standalone) Object.assign(pack.fighter, {vs:undefined, commands:undefined, noShadowMoves:true});
    const spriteRoot = model.sprites?.slice(0, model.sprites.lastIndexOf('/') + 1);
    const spriteFiles = spriteRoot ? Array.from({length:model.colors?.length||1}, (_, i) => [spriteRoot+'color-'+i+'/anchors.json',spriteRoot+'color-'+i+'/textures.kipack']).flat() : [];
    // what has to be there for the fighter to play. Of the sounds only one: fighters from KI (2013) have hundreds, a pack is put into
    // place as a whole, and a sound that is missing is only silent
    pack.fighterFiles = [model.url, model.animations, model.sprites, model.nativeSpriteMap, ...spriteFiles, fighter.portraitUrl, model.sweets, fighter.sackSound, fighter.nameCall, fighter.moveData, fighter.collisionData, fighter.audioCues?.[0]?.clip, ...(model.props || []).map(prop => prop.url)].filter(Boolean);
    return pack;
  }
  // The game a fighter is labelled with. Custom fighters are KIU (KI Ultimate) unless their pack names the game they come
  // from ("origin", such as KI3). They run on KI2's rules, so ch.game stays 2 for everything else.
  const gameTag = ch => !ch ? '' : ch.ultimateOnly || ch.row === 2 ? (typeof ch.origin === 'string' && ch.origin.trim().slice(0, 12)) || 'KIU' : ch.game === 1 || ch.game === 2 ? 'KI' + ch.game : '';
  const roster = globalThis.KIRoster = { gameTag, cast, stages, colorCount, colorName, colorFinish, colorBase, readPack, packs: [],
    rows: [{ title: 'Killer Instinct', game: 1 }, { title: 'Killer Instinct 2', game: 2 }, { title: 'Ultimate', game: 0 }] };
  function installPacks(packs) {
    roster.packs = packs.filter(Boolean).sort((a,b) => a.order-b.order || a.root.localeCompare(b.root));
    for (let i = cast.length - 1; i >= 0; i--) if (cast[i].row === 2) cast.splice(i, 1);
    for (const pack of roster.packs) if (pack.fighter && !cast.some(ch => ch.id === pack.fighter.id)) cast.push({ ...pack.fighter, col: cast.filter(ch => ch.row === 2).length });
    return roster.packs;
  }
  if (typeof module !== 'undefined' && typeof require === 'function') {
    const fs = require('node:fs'), path = require('node:path'), base = path.resolve(__dirname, '../..');
    const dirs = fs.existsSync(path.join(base, PACK_ROOT)) ? fs.readdirSync(path.join(base, PACK_ROOT), { withFileTypes: true }) : [];
    installPacks(dirs.filter(dir => dir.isDirectory()).map(({name}) => {
      const file = path.join(base, PACK_ROOT, name, 'pack.json');
      if (!fs.existsSync(file)) return null;
      try {
        const pack = readPack(name, JSON.parse(fs.readFileSync(file, 'utf8')));
        if (pack.fighterFiles?.some(url => !fs.existsSync(path.join(base, url)))) delete pack.fighter;
        return pack;
      } catch (error) {
        console.warn('Custom pack:', file, error.message);
        return null;
      }
    }));
  } else {
    const json = async url => {
      const response = await fetch(encodeURI(url), { cache: 'no-store' });
      if (!response.ok) throw Error('HTTP ' + response.status);
      return response.json();
    };
    const loadPacks = listing => listing.then(folders => Promise.all(folders.map(async folder => {
      try {
        const pack = readPack(folder, await json(PACK_ROOT + pathParts(folder) + '/pack.json'));
        // one after the other in each pack: a browser refuses more than about a thousand requests at once
        for (const url of pack.fighterFiles || []) if (!await fetch(encodeURI(url), { method: 'HEAD' }).then(r => r.ok, () => false)) { delete pack.fighter; break; }
        return pack;
      } catch (error) { return null; }
    }))).then(installPacks);
    roster.ready = suppliedProbe.then(() => loadPacks(json('api/custom-packs').catch(() => ['Santa Jago', 'Santa Orchid', 'Santa_Jago1'])));
    roster.refresh = async () => {
      await roster.ready;
      return loadPacks(json('api/custom-packs'));
    };
  }
})();
