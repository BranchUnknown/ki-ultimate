// Getting a board to a fight: load the program image + translated code, resume an attract-mode snapshot (made
// by the board emulator, ki-arcade/out/state/*.gz), switch the hidden arcade to free play, press Start for both
// players, write the picks into the select screen and confirm, then run until the fight loop has started.
// Nothing of this is shown: the player only sees our select screen and then the fight.
(function () {
  'use strict';
  const GAMES = {
    1: { gen: (globalThis.KIBASE || '') + 'js/engine/gen/ki1.js', genName: 'KIGen_ki1', bin: (globalThis.KIBASE || '') + 'arcade/kinst_l15d.bin', disk: (globalThis.KIBASE || '') + 'disk/kinst.raw', state: (globalThis.KIBASE || '') + 'arcade/state/ki_attract700.gz',
      credits: 0x8808F3E8, sel: [0x8808F5F0, 0x8808F5F4], cpu: [0x8808F5F3, 0x8808F5F7], P: [0x8808BC00, 0x8808BD00],
      minFrames: 900, blit: 0x880107A8, skip: [], stage: [0x8803108C, 0x88030D94, 0x88030CCC, 0x88030D10, 0x88030B9C],
      // stage choice (FightSetup $88000398): vs CPU from TblStageForOpponent (4 bytes per type: stage, variant x2),
      // 2P from TblStage2P (re-rolled while equal to the previous stage $8808DC28); variant byte $88086241
      stages: { vsCpu: [0x8800E528, 44], twoP: [0x8800E4A4, 32], prev: 0x8808DC28, variant: 0x88086241 } },
    2: { gen: (globalThis.KIBASE || '') + 'js/engine/gen/ki2.js', genName: 'KIGen_ki2', bin: (globalThis.KIBASE || '') + 'arcade/kinst2_l14.bin', disk: (globalThis.KIBASE || '') + 'disk/kinst2.raw', state: (globalThis.KIBASE || '') + 'arcade/state/ki2_attract1300.gz',
      credits: 0x887FF124, sel: [0x887FF438, 0x887FF43C], cpu: [0x887FF43B, 0x887FF43F], P: [0x887FC0B0, 0x887FC1B0],
      minFrames: 1200, blit: 0x88017BC8, skip: [], stage: [0x8802D4C0],
      stages: { vsCpu: [0x88016C40, 11], twoP: [0x88000788, 44] } },
  };
  const loaded = {};
  function script(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('cannot load ' + src)); document.head.appendChild(s); }); }
  async function gunzip(url) {
    const r = await fetch(url); if (!r.ok) throw new Error('missing ' + url);
    const ds = r.body.pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(ds).arrayBuffer());
  }
  // program image, translated code and the attract snapshot for one game (cached)
  async function prepare(game) {
    if (loaded[game]) return loaded[game];
    const g = GAMES[game];
    const [img, snap] = await Promise.all([fetch(g.bin).then((r) => { if (!r.ok) throw new Error('missing ' + g.bin); return r.arrayBuffer(); }), gunzip(g.state), globalThis[g.genName] ? null : script(g.gen)]);
    loaded[game] = { g, image: new Uint8Array(img), snap, gen: globalThis[g.genName], disk: new KIDisk(g.disk) };
    return loaded[game];
  }
  function restoreSnap(b, raw) {
    const dv = new DataView(raw.buffer, raw.byteOffset), n = dv.getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + n)));
    b.m.ram.set(raw.subarray(4 + n, 4 + n + 0x80000)); b.m.ram2.set(raw.subarray(4 + n + 0x80000, 4 + n + 0x80000 + 0x800000));
    b.pc = meta.pc; b.npc = meta.npc; b.m.rl.set(meta.rl); b.m.rh.set(meta.rh); [b.m.hiL, b.m.hiH, b.m.loL, b.m.loH] = meta.hi;
    b.m.cp0.set(meta.cp0); b.m.fi.set(meta.fi); b.m.fcsr = meta.fcsr; b.m.cyc = meta.cycles; b.frame = Math.floor(meta.cycles / KIBoard.FRAME); b.ctrl.set(meta.ctrl);
    const i = meta.ide, ide = b.ide; ide.r.set(i.r); ide.status = i.status; ide.irq = i.irq; ide.bp = i.bp; ide.left = i.left; ide.mode = i.mode; ide.lba = i.lba; ide.H = i.H; ide.S = i.S; ide.buf = Uint8Array.from(i.buf);
  }
  // run one game frame, fetching disk sectors whenever the drive waits
  async function frame(b, disk) { let r; while ((r = b.runFrame(globalThis.KIMAXBLOCKS)) === 'disk') { await disk.load(b.waiting); b.resume(); } }
  // make the arcade's own stage choice come out as `st`: every entry of both stage tables
  function forceStage(b, g, st) {
    const T = g.stages, w = (a, n) => { for (let i = 0; i < n; i++) b.m.wr8(a + i, st); };
    w(...T.vsCpu); w(...T.twoP);
    if (T.prev) b.m.wr8(T.prev, 0xFF);          // (no re-roll loop: the previous stage is never this one)
    if (T.variant) b.m.wr8(T.variant, st);
  }

  // KI1 program image + disk only (a transplanted KI1 fighter in a KI2 match needs no KI1 code)
  async function prepareData(game) {
    if (loaded[game]) return loaded[game];
    const key = 'data' + game; if (loaded[key]) return loaded[key];
    const g = GAMES[game], img = await fetch(g.bin).then((r) => { if (!r.ok) throw new Error('missing ' + g.bin); return r.arrayBuffer(); });
    loaded[key] = { g, image: new Uint8Array(img), disk: new KIDisk(g.disk) };
    return loaded[key];
  }
  // KI2 slots a transplanted KI1 fighter may use when its own type number is taken by the KI2 opponent
  const SPARE = [2, 1, 5, 8, 6, 9, 3, 4, 7, 11, 10];
  async function completeKI1Art(b,L,types){
    // KI1's two resident banks (D7C8 / D80C). Rebuild authored chunk bindings
    // before exposing the round: a stale Cinder overlay index on a 3D stage
    // otherwise points outside RAM and backtracks through millions of zeros.
    b.ki1ArtRepairs=[];
    const seen=new Set();
    for(let side=0;side<2;side++){
      const type=types[side];if(seen.has(type))continue;seen.add(type);
      const [lba,sectors,extra]=KITransplant.fighterBlock(L.image,type),base=side===0?0x880B1400:0x88331000;
      await L.disk.preload(lba,sectors);const bytes=new Uint8Array(sectors*512);
      for(let i=0;i<sectors;i++)bytes.set(L.disk.get(lba+i),i*512);
      b.m.ram2.set(bytes,base-0x88000000);
      const index=b.m.rd32(0x88088D84+type*4)>>>0;
      if(index<0x88000000||index+1600>0x88A00000)throw Error('Invalid KI1 resident art index');
      const chunks=KIDirectStream.chunks(bytes,extra);
      const assigned=new Set();let repairs=0;for(const chunk of chunks)if(chunk.aid<200){const at=index+(chunk.aid+(extra&&chunk.co>=extra?200:0))*4,value=base+chunk.co;if(assigned.has(at))continue;assigned.add(at);if((b.m.rd32(at)>>>0)!==value)repairs++;b.m.wr32(at,value);}
      b.ki1ArtRepairs.push({type,repairs});
      for(let i=0;i<2;i++)if(types[i]===type){const actor=0x8808BC00+i*256,animation=b.m.rd16(actor+0x34),chunk=chunks.find(c=>c.aid===animation&&(!extra||c.co<extra));if(!chunk)continue;let frame=Math.min(chunk.offs.length,Math.max(1,b.m.rd8(actor+0x14)))-1;while(frame>0&&chunk.offs[frame]>=chunk.size-16)frame--;b.m.wr32(actor+0x30,base+chunk.co+chunk.offs[frame]);}
    }
  }
  function fastKI1Waits(m){
    // These two source blocks only count down a0. Preserve every simulated
    // instruction cycle and final register while avoiding host busy-wait work.
    for(const [address,next]of [[0x8801784C,0x88017858],[0x880013B4,0x880013C0]]){const index=(address-m.base)>>>2,original=m.T[index];m.T[index]=()=>{const n=m.rl[4];if(n<=0)return original();m.cyc+=n*3;m.rl[4]=m.rh[4]=0;return next|0;};}
  }

  // make a board in a fight. chars = [{ game, type }, { game, type }] (arcade fighter types 1..11 of their
  // game). Same game: that game's board. KI1 vs KI2: the KI2 board with the KI1 fighter transplanted into a type
  // slot (js/engine/transplant.js). cpu2 = P2 is the CPU. Returns the board and the type slot of each fighter.
  async function startFight(chars, opts) {
    opts = opts || {};
    const mixed = chars[0].game !== chars[1].game, game = mixed ? 2 : chars[0].game;
    const L = await prepare(game), g = L.g;
    const b = new KIBoard(game, L.gen, L.image);
    if(game===1&&opts.versus)fastKI1Waits(b.m);
    restoreSnap(b, L.snap);
    b.provider = L.disk;
    const slots = chars.map((c) => c.type);
    let k1 = null;
    if (mixed) {
      const i1 = chars[0].game === 1 ? 0 : 1, i2 = 1 - i1;
      slots[i1] = chars[i1].type === chars[i2].type ? SPARE.find((t) => t !== chars[i2].type) : chars[i1].type;
      const D = await prepareData(1);
      const [lba, cnt, extra] = KITransplant.fighterBlock(D.image, chars[i1].type);
      await D.disk.preload(lba, cnt);                  // the KI1 art block (the KI2 loader reads it, and its index is built from it)
      b.provider = KITransplant.mux(L.disk, D.disk);
      b.provider.addIndex(lba, cnt, extra);
      k1 = { image: D.image, type: chars[i1].type, slot: slots[i1], disk: D.disk, lba, cnt };
    }
    const t1 = slots[0], t2 = slots[1];
    if(game===1&&opts.versus)for(const type of new Set(slots)){const [lba,sectors]=KITransplant.fighterBlock(L.image,type);L.disk.preload(lba,sectors).catch(()=>{});}
    const difficulty = Number.isInteger(opts.difficulty) && opts.difficulty >= 0 && opts.difficulty <= 4 ? opts.difficulty : null;
    const skill = game === 1 ? {setting: 0x8803A168, table: 0x8800055C, value: 0x8808DC2C, dynamic: 0x8808DC2E} : {setting: 0x88036518, table: 0x880007B4, value: 0x887FEA5C, dynamic: 0x887FEA5E};
    // nothing of the hidden start-up is shown: skip its drawing (sprites and stage background) to make it quick
    const hiddenActors=game===1&&opts.versus?[0x880017E4]:[];
    b.m.skip(g.skip.concat([g.blit], g.stage,hiddenActors));
    const W = (a, v) => b.m.wr8(a, v);
    b.m.wr32(g.credits, 9);                      // hidden: the arcade shell needs credits to start; never shown
    const sounds = [];
    // KI1's special stages (6-9) pre-filter their textures in one long frame at load: allow it while hidden
    b.maxBlocks = 4e9; b.maxMs = 120000;
    const press = (f, at, bit) => f >= at && f < at + 6 ? bit : 0;
    const P = g.P, inFight = () => b.m.rd8(P[0]) === t1 && b.m.rd8(P[1]) === t2;
    const joined = () => !opts.versus || game!==1 || (b.m.rd16(0x8808F326)===1&&b.m.rd16(0x8808F38E)===1);
    const fresh = () => joined() && inFight() && b.m.rd16(P[0] + 0x54) === 0x7800 && b.m.rd16(P[1] + 0x54) === 0x7800 && !b.m.rd8(P[0] + 0x8F) && !b.m.rd8(P[1] + 0x8F);
    let lastYield = performance.now(),freshFrames=0;
    // KI2 never takes the confirm button's colour here: each fighter's +A7 (colour << 4 | character) is seeded at the
    // fight start from the select bytes 887FF438 / 439 (P1 character / colour, P2 at +4), and every frame +8C (palette)
    // comes from the table 88003CDC[character * 8 + colour] (type, palette). Our costume c is bank palette
    // 6 * (type - 1) + c + 1: write the arcade colour whose table entry is that palette. The table lists Kim Wu's
    // palette 38 twice and never 41; a palette with no entry goes into this board's spare colour 6 (no button picks 6 / 7).
    const ki2Colour=game===2?slots.map((t,i)=>{if(chars[i].game!==2)return null;const want=6*(t-1)+Math.max(0,Math.min(5,opts.colors?.[i]||0))+1;for(let h=0;h<8;h++)if(b.m.rd8(0x88003CDC+((t-1)*8+h)*2+1)===want)return h;b.m.wr8(0x88003CDC+((t-1)*8+6)*2+1,want);return 6;}):null;
    for (let f = 0; f < 2400; f++) {
      // Start, then a punch now and then to confirm the picks - not once the fighters are loaded (it would attack)
      // the confirming button picks the arcade's colour (QP MP FP QK MK FK = colours 1-6)
      const tap = f >= 400 && f % 40 < 4 && !inFight(), col = opts.colors || [0, 0];
      const joinP2=opts.versus&&game===1&&f>=390&&!joined()&&f%40<4;
      const p1 = press(f, 10, 0x400) | (tap ? 1 << col[0] : 0), p2 = press(f, 30, 0x400) | (joinP2?0x400:tap ? 1 << col[1] : 0);
      b.m.in[0] = 0xFFFF & ~p1; b.m.in[1] = opts.cpu2 && !opts.versus ? 0xFFFF : 0xFFFF & ~p2;
      if (f === 389 && k1) KITransplant.patch(b.m, k1.image, k1.type, k1.slot);   // after attract mode (its demo fights use the slots)
      if (f >= 390) { W(g.sel[0], t1 - 1); W(g.sel[1], t2 - 1); }
      if(f>=390&&ki2Colour)ki2Colour.forEach((h,i)=>h===null||W(g.sel[i]+1,h));
      if(f>=390&&game===1&&opts.versus){W(0x8808F314,t1-1);W(0x8808F37C,t2-1);W(0x8808F33D,col[0]);W(0x8808F3A5,col[1]);}
      if (opts.stage >= 0 && !inFight()) forceStage(b, g, opts.stage);
      if (difficulty !== null) W(skill.setting, difficulty);
      const ft = performance.now();
      await frame(b, b.provider);
      if (globalThis.KISLOW && performance.now() - ft > 50) globalThis.KISLOW(f, performance.now() - ft, b);
      if (f >= 390 && b.sound.length) sounds.push(...b.sound);       // the fight's music cue is sent during setup
      // hand the page back every few ms: the VS screen's FMVs keep playing smoothly while this runs
      if (performance.now() - lastYield > 6) { if (opts.progress) opts.progress(Math.min(1, f / g.minFrames)); await new Promise((ok) => setTimeout(ok, 0)); lastYield = performance.now(); }
      // in the fight: both fighters loaded with full health
      // (both on their first bar: a fight that started early and cost someone a bar refills that fighter's
      // health too, which used to pass for a fresh start)
      const fightPC=game!==1||!opts.versus||[0x88001418,0x8800142C].includes(b.pc>>>0);
      freshFrames=f>400&&fresh()&&fightPC?freshFrames+1:0;
      if(freshFrames>=(game===1&&opts.versus?3:1))break;
    }
    if(game===1&&opts.versus){
      await completeKI1Art(b,L,slots);
      // The hidden cabinet's colour cursor can differ from our selection
      // (P2 initially moves to colour 2). Software knock-off frames use these
      // source palettes, while the GPU body already uses the requested colour.
      slots.forEach((type,i)=>{const color=Math.max(0,Math.min(5,opts.colors?.[i]||0));b.m.wr8(i?0x8808F3A5:0x8808F33D,color);b.m.wr8(P[i]+0xA7,(color<<4)|(type-1));b.m.wr8(P[i]+0x8C,KIDirectStream.costumePalette(1,L.image,type,color));});
    }
    if(ki2Colour)ki2Colour.forEach((h,i)=>{if(h!==null)W(P[i]+0xA7,(h<<4)|(slots[i]-1));});
    // KI2 can enter the fight after loading only the first 0x100 art sectors,
    // streaming its middle section over later frames. A fast special can select
    // an indexed chunk that still contains the previous fighter's pixels.
    // Complete the transplanted block before exposing the first playable frame.
    if (k1) {
      const destination = b.m.rd32(0x88090100 + 4 * (k1.slot - 1)) >>> 0;
      if (destination < 0x88000000 || destination + k1.cnt * 512 > 0x88A00000) throw new Error('Invalid transplanted fighter art destination');
      for (let sector = 0; sector < k1.cnt; sector++) {
        const data = k1.disk.get(k1.lba + sector);
        if (!data) throw new Error('Missing preloaded transplanted fighter art sector');
        b.m.ram2.set(data, destination - 0x88000000 + sector * 512);
      }
    }
    // Versus always joins both cabinet players; CPU control is applied only after setup.
    if(opts.versus)g.cpu.forEach((address,i)=>W(address,i===1&&opts.cpu2?255:0));
    const difficultySettings = KIDifficulty.apply(b.m, game, difficulty);
    b.m.in[0] = b.m.in[1] = 0xFFFF;
    b.maxBlocks = 0; b.maxMs = 0;                // the usual runaway-frame limits again
    // in the fight: the stage background is drawn by the arcade code again (until our own stage drawing), the
    // sprite blitter is replaced by the recorder
    b.m.unskip(g.stage); b.m.unskip([g.blit]);b.m.unskip(hiddenActors);
    if (opts.onBlit) opts.onBlit(b, g.blit);
    return { board: b, g, game, disk: b.provider, sounds, slots, difficulty: difficultySettings };
  }
  // KI1 movie speed (Settings > Gameplay > KI1 Arcade > Movie Speed). The original decodes each movie picture
  // (GfxDecodeFrame 88031250: one 'VIM1' frame, 16 x 16 macroblocks) and shows it at the next vblank, so movies play as
  // fast as the board decodes. The emulated CPU counts about one cycle per instruction, with no memory stalls and an
  // instant hard drive, so pictures come out sooner than on the real board and movies play fast (victory screens,
  // endings, Video Test clips, the movie parts of the bios: clip 2 at 20 pictures a second). Measured against a real
  // board, MAME (the same kind of emulation) plays the attract intro about 1.57x fast (MAME Testers 7952). With no board
  // to time, 'arcade' charges MOVIE_FRAME_COST cycles (about two frames) per picture, an estimate that slows movies by
  // about 1.5-1.6x: clip 2 3.2 s -> 5.2 s, Supreme Victory 3.1 s -> 4.8 s, ending clip 38 7.3 s -> 11.0 s. Fights never
  // call the decoder (stage 6's load does, once per picture). 'fast' is the emulator as it was. Read when a board opens.
  const MOVIE_FRAME_COST=3400000,MOVIE_SPEEDS=['arcade','fast'];
  function movieSpeed(){let v=null;try{v=globalThis.localStorage?.getItem('kiu.movieSpeed');}catch{}return MOVIE_SPEEDS.includes(v)?v:'arcade';}
  function setMovieSpeed(v){if(!MOVIE_SPEEDS.includes(v))return;try{globalThis.localStorage?.setItem('kiu.movieSpeed',v);}catch{}}
  function movieTiming(board){
    if(board.game!==1||movieSpeed()!=='arcade')return;
    const m=board.m,index=(0x88031250-m.base)>>>2,decode=m.T[index];if(typeof decode!=='function')return;
    m.T[index]=function(){m.cyc+=MOVIE_FRAME_COST;return decode.apply(this,arguments);};
  }
  async function openArcade(game){
    if(game!==1&&game!==2)throw Error('Classic Ladder requires one original game');
    const L=await prepare(game),board=new KIBoard(game,L.gen,L.image);restoreSnap(board,L.snap);board.provider=L.disk;
    movieTiming(board);
    const records=new KICabinetRecords.Store(globalThis.localStorage);records.restore(board,game);
    // KI1's resume snapshot predates the records init 8802E4B0 (boot caller 88025FB8, a0 = 88500000): the records
    // file handle 88040EC0 is still 0, so pages and record writes used "file 0" (the start of the disk) instead of
    // copy A / B (LBA table 88040EB0 / EB4). Run the original init once, preserving the snapshot's CPU registers.
    // The init reads and may rewrite both copies through the drive (sector fetches, completion interrupts), so it runs
    // in the board's own frame loop; a sentinel return address stops it. Afterwards the snapshot's CPU and drive
    // registers come back; the init's RAM results and disk writes are kept.
    if(game===1&&board.m.rd32(0x88040EC0)===0){
     const m=board.m,before=board.snapshot(),done=0x88000000,entry=m.T[0];let returned=false;
     m.T[0]=()=>{returned=true;m.stop=true;return done|0;};
     // 8802E4B0 stores a0 in its caller's argument slot at the incoming sp.
     // The suspended attract frame has a live return address in that slot.
     // Give this out-of-band call a private stack, then restore its scratch bytes.
     const stackTop=0x884FF000,stackLow=stackTop-0x2000,stackBytes=m.ram2.slice(stackLow-0x88000000,stackTop+16-0x88000000);
     m.rl[29]=stackTop|0;m.rh[29]=-1;
     m.rl[4]=0x88500000|0;m.rh[4]=-1;m.rl[31]=done|0;m.rh[31]=-1;board.pc=0x8802E4B0|0;board.npc=undefined;
     for(let frame=0;!returned;frame++){
      if(frame>600)throw new Error('KI1 records init 8802E4B0 did not return');
      if(board.runFrame()==='disk'){await L.disk.load(board.waiting);board.resume();}
     }
     m.T[0]=entry;m.ram2.set(stackBytes,stackLow-0x88000000);const after=board.snapshot();
     board.restore({...before,ram:after.ram,ram2:after.ram2,ide:{...before.ide,writes:after.ide.writes}});
    }
    if(game===2){recoverStageFlags(board.m);const m=board.m,index=(0x880028D4-m.base)>>>2,draw=m.T[index];
     if(typeof draw==='function'){loadShrineArt().catch(()=>{});m.T[index]=()=>{shrineBlit(m);return draw();};}}
    const m=board.m;
    installArcadeCaptions(game,m,(address,wrap)=>{
      const index=(address-m.base)>>>2,original=m.T[index];
      m.T[index]=()=>wrap(original);
    });
    installArcadeNarration(game,m);
    return {board,g:L.g,disk:L.disk,records};
  }
  // KI2 match end (block 8800B444): table 8800B4C0 holds a (flag, prop counter 887FEA18) pair per stage, but the
  // original indexes it by stage 887F5706 instead of stage*2, so most stage-event ending flags (887FEA68[n], copied
  // to 887F5740 for the ending) were never set. Ultimate reads the pair as laid out (flag 13 Ultratech museum,
  // 14 Ship gold, 15 Stonehenge artifact, 16 Castle wall, 17 Crash Site cure, 18 Jungle) and resumes at 8800B48C
  // with s1 / s0 as the fixed code would leave them. Ultimate counts "at least N" breaks, not exactly N.
  // Classic KI2 Dojo shrine, once per frame from the arcade viewer: impacts from the fighters' own RAM (P1 887FC0B0,
  // P2 +100; +04 x 24.8, +2C bit 10 hit reaction); a fresh fight (both full health 7800 on bar 1) starts it over.
  function shrineTick(m){
    if(!globalThis.KINativeShrineKI2||m.rd8(0x887F5706)!==8)return;const P=[0x887FC0B0,0x887FC1B0];
    if(P.every(a=>m.rd16(a+0x54)===0x7800&&!m.rd8(a+0x8F)))m.kiShrine=KINativeShrineKI2.create();
    KINativeShrineKI2.update(m.kiShrine||(m.kiShrine=KINativeShrineKI2.create()),P.map(a=>({x:m.rd32(a+4)|0,reacting:!!(m.rd8(a+0x2C)&16)})));
  }
  // Classic KI2 Dojo shrine drawing: hooked at DrawActors 880028D4, i.e. after the 3D stage and before the actors, so
  // it lands in the frame being built behind the fighters. Placement is fitted to the fighters' own render positions
  // (+68 / +6C screen x / feet y in 16.16, +70 scale 1000 = 1x): the shrine stands on their plane at world x
  // KINativeShrineKI2.X. shrineArt[state] = {w, h, data} RGBA of assets/kimwu-shrine (512px; body 390px over the
  // shrine's 68px world span, base row 435, centre column 256), loaded by loadShrineArt.
  let shrineArt=null;
  async function loadShrineArt(){
    if(shrineArt)return shrineArt;
    shrineArt=await Promise.all([0,1,2,3].map(async i=>{const blob=await (await fetch('assets/kimwu-shrine/state'+i+'.png')).blob(),bmp=await createImageBitmap(blob),c=new OffscreenCanvas(bmp.width,bmp.height),x=c.getContext('2d');x.drawImage(bmp,0,0);return {w:bmp.width,h:bmp.height,data:x.getImageData(0,0,bmp.width,bmp.height).data};}));
    return shrineArt;
  }
  function shrineBlit(m){
    const S=globalThis.KINativeShrineKI2;if(!S||!shrineArt||m.rd8(0x887F5706)!==S.STAGE)return;const P=[0x887FC0B0,0x887FC1B0];
    if(!P.every(a=>m.rd8(a)))return;
    const sx=P.map(a=>(m.rd32(a+0x68)|0)/65536),sy=P.map(a=>(m.rd32(a+0x6C)|0)/65536),wx=P.map(a=>(m.rd32(a+4)|0)/256),sc=P.map(a=>(m.rd32(a+0x70)|0)/4096);
    if(Math.abs(wx[1]-wx[0])>24)m.kiShrineK=(sx[1]-sx[0])/(wx[1]-wx[0]);
    const k=m.kiShrineK||(sc[0]+sc[1])/2,f=Math.abs(k)*(2*S.HALF/256)/390,cx=sx[0]+(S.X/256-wx[0])*k,
     // floor under each fighter: render y plus its height (+0C, 24.8, up) back down, so jumps do not lift the shrine
     feet=P.reduce((n,a,i)=>n+sy[i]+((m.rd32(a+0x0C)|0)/256)*sc[i],0)/2;
    const art=shrineArt[S.frame(m.kiShrine)],left=cx-256*f,top=feet-435*f,flip=k<0;
    const flag=m.rd8(0x887F56C0),base=(0x30000+((flag&1)^1)*0x28000)>>1,dst=m.r_16;
    const x0=Math.max(0,Math.floor(left)),x1=Math.min(320,Math.ceil(left+art.w*f)),y0=Math.max(0,Math.floor(top)),y1=Math.min(240,Math.ceil(top+art.h*f));
    for(let y=y0;y<y1;y++){const ty=Math.floor((y-top)/f);if(ty<0||ty>=art.h)continue;
     for(let x=x0;x<x1;x++){let tx=Math.floor((x-left)/f);if(tx<0||tx>=art.w)continue;if(flip)tx=art.w-1-tx;const o=(ty*art.w+tx)*4;if(art.data[o+3]<128)continue;
      dst[base+y*320+x]=(art.data[o]>>3)|((art.data[o+1]>>3)<<5)|((art.data[o+2]>>3)<<10);}}
  }
  function recoverStageFlags(m){
    const index=(0x8800B444-m.base)>>>2;if(typeof m.T[index]!=='function')throw new Error('KI2 stage flag block 8800B444 not found');
    m.T[index]=()=>{const at=0x8800B4C0+2*m.rd8(0x887F5706),flag=m.rd8(at),set=flag&&m.rd8(0x887FEA18)>=m.rd8(at+1)?1:0;   // at least the listed count (the original compared ==)
     if(flag)m.wr8(0x887FEA68+flag,set);
     // Ultimate: Kim Wu's dragon shrine (native-shrine-ki2.js) on the Dojo, which has no table entry: flag 19 = it survived.
     if(m.rd8(0x887F5706)===8&&globalThis.KINativeShrineKI2)m.wr8(0x887FEA68+19,KINativeShrineKI2.survived(m.kiShrine||KINativeShrineKI2.create())?1:0);m.rl[17]=flag;m.rh[17]=0;m.rl[16]=set;m.rh[16]=0;return 0x8800B48C|0;};
  }
  // Ending gallery. spec: a slot number 1..11 (that slot's ending) or {slot, part, flags, line, clips, list}.
  // KI1 8802BC50 plays the slot's clip list (8803DB7C[slot]) then the credits 8802A4D4; KI2 880294B8 plays
  // Gargos's death (movie 1B, 8802BB28), the fighter's movie (type + 15, 8802BB38) and story 88029B40 (a branch
  // graph over the ladder flags 887F5740[n], 88037DC0[slot]), then the credits 88029794. Each part is its own entry.
  // Spanish biographies and endings (js/data/ending-text-es.js): the arcade's own page routine draws them. KI1
  // 88029FB0 takes a page record in a0 (u16 x, u16 y, u32 n, n pointers to lines: font, flags, timing, text, NUL); KI2
  // 88029BF8 takes a caption record in a0 (u8 n, u16 y, then n lines: font, flag (0x3C on the last), text, NUL).
  // The original's text is hashed (FNV-1a of its lines joined by newlines) to find the translation, which is written as a
  // new record in the emulator extension beyond the arcade board's 8 MB of RAM and passed in a0 instead.
  // No translation, or another language: the original record goes through untouched.
  // Screen reader: the biography and ending pages the arcade draws (the same page routines as the captions below) are
  // read aloud from the lines in the board's RAM as the page is drawn; in another language, the translated caption when
  // there is one. Installed after the captions, so it sees the original record before any translation is swapped in.
  function installArcadeNarration(game,m){
    const at=game===1?0x88029FB0:0x88029BF8,index=(at-m.base)>>>2,original=m.T[index];if(typeof original!=='function')return;
    const rd16=a=>m.rd8(a)|m.rd8(a+1)<<8,rd32=a=>(rd16(a)|rd16(a+2)<<16)>>>0;
    const text=a=>{let s='';for(let c;(c=m.rd8(a+s.length))&&s.length<120;)s+=String.fromCharCode(c);return s;};
    const fnv=s=>{let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0');};
    const lines=p=>{if(game===1){const n=rd32(p+4);if(!n||n>16)return null;return Array.from({length:n},(_,k)=>text(rd32(p+8+4*k)+3));}
      const n=m.rd8(p);if(!n||n>8)return null;const out=[];let a=p+3;for(let k=0;k<n;k++){const t=text(a+2);out.push(t);a+=2+t.length+1;}return out;};
    // a page as spoken (js/ui/narration-phrases.js: sentence case, wrapped lines joined, a biography's rows paired)
    const spoken=l=>globalThis.KIArcadeSpeech.spoken(l);
    // the first page of an ending or biography cuts off whatever the narrator was saying (the menu); the pages after it queue
    let spokeAt=-1e9;
    const heard=new Map();   // page key -> when it was read; a page redrawn within a minute (KI1 shows its first page again as it ends) is not read twice
    const speak=l=>{const N=globalThis.KINarrator;if(!N||!l)return;const key=fnv(l.join('\n'));const now=performance.now();if(now-(heard.get(key)??-1e9)<60000)return;const queue=now-spokeAt<45000;spokeAt=now;heard.set(key,now);
      const lang=globalThis.KILang?.lang,es=lang==='es'&&globalThis.KIEndingTextES?.['ki'+game]?.[key],tr=globalThis.KIFMVCaptions?.[lang]?.text?.[key];
      // then what the card's picture shows (js/data/ending-cards.js, by the same page key), after a short pause
      const look=globalThis.KIEndingCards?.['ki'+game]?.[key];
      N.say([...(es?es.filter(Boolean):tr?[tr]:spoken(l)),...(look?[700,look]:[])],{queue,page:key});};
    const valid=p=>p>=0x88000000&&p<0x88800000;
    // Holding a page until its words (and a KI2 card's picture description) are read. Where the game would move on from a
    // page (KI1: the next page, 88029FB0, two frames after the last one's timer, from the same player loop for endings
    // and attract biographies; KI2: its caption timer running out, 88029D20, or the page after the opening movie,
    // 88029BF8) the board waits while the narrator is still reading a page, so the page stays up: the frame stops at that
    // block and comes back to it next frame. A page read within its own time plays as before. Any button held, or
    // HOLD_MAX, lets the game go on.
    const HOLD_MAX=45000;let heldSince=0;
    const hold=()=>{const N=globalThis.KINarrator,now=performance.now();
      if(!N?.busy||now-spokeAt>120000||m.in[0]!==0xFFFF||m.in[1]!==0xFFFF){heldSince=0;return false;}
      if(!heldSince)heldSince=now;if(now-heldSince>HOLD_MAX){heldSince=0;spokeAt=-1e9;return false;}
      m.stop=true;return true;};
    m.kiNarrationHold=hold;   // openEnding: KI1's clip list ending (a Character Bio is a single page) waits the same way
    m.T[index]=()=>{if(hold())return at|0;heldSince=0;const p=m.rl[4]>>>0;if(valid(p))try{speak(lines(p));}catch(e){}return original();};
    if(game===2){const atEnd=0x88029D20,i=(atEnd-m.base)>>>2,leave=m.T[i];if(typeof leave==='function')m.T[i]=()=>hold()?atEnd|0:(heldSince=0,leave());}
    // KI2: the words over an ending movie (Tusk's "has achieved his goal..."), from the movie's table entry (8803B7F4 +
    // 16n, +8: its text record) as the movie list player starts it (8802BBC0: t6 = the entry, then 8802C3BC)
    if(game===2){const at2=(0x8802C3BC-m.base)>>>2,play=m.T[at2];
      if(typeof play==='function')m.T[at2]=()=>{const e=m.rl[14]>>>0;
        if(e>=0x8803B7F4&&e<0x8803B7F4+16*64&&!((e-0x8803B7F4)&15))try{const p=rd32(e+8);if(valid(p))speak(lines(p));}catch(x){}return play();};}
    // KI2 attract biographies: not page records but a typewriter script (8803C498: a pointer per page, three pages a
    // fighter: the NAME / HEIGHT / WEIGHT / AGE page, then two of story). A page is fd n, ff x y, fc 0, fb ff ff ff, then
    // text with fe x y starting each line, up to the next page's fd. The script player keeps its read pointer in s7; its
    // step blocks 880278D8 / 880279A0 see it enter each page. A page is read as it starts typing; one that would start
    // (and clear the screen) while the narrator is still reading the last one waits in its header, as the cards do.
    if(game===2){const pages=[];
      // the table points past each page's fd n ff, at its x y; a page here starts at its fd
      for(let k=0;k<64;k++){const p=rd32(0x8803C498+4*k)-3;if(p<0x8803C540||p>0x8803D400||m.rd8(p)!==0xFD)break;pages.push(p);}
      const header=p=>{for(let a=p;a<p+16;a++)if(m.rd8(a)===0xFB&&m.rd8(a+1)===0xFF&&m.rd8(a+2)===0xFF&&m.rd8(a+3)===0xFF)return a+4;return -1;};
      const page=p=>{const out=[];let a=header(p),line='';if(a<0)return null;
        for(let c;a<p+400&&(c=m.rd8(a))!==0xFD;a++){if(c===0xFE){out.push(line);line='';a+=2;}else if(c>=32&&c<127)line+=String.fromCharCode(c);}
        out.push(line);return out;};
      let current=-1;
      const step=(pc,run)=>()=>{const s=m.rl[23]>>>0;
        if(pages.length&&s>=pages[0]&&s<pages[pages.length-1]+400){let k=pages.length-1;while(k>0&&pages[k]>s)k--;
          // in the header: wait there if the last page is still being read; read the page once its text starts (a bio
          // ends on the next page's fd, which is never shown)
          if(k!==current){const start=header(pages[k]);if(start>0&&s<start){if(current>=0&&hold())return pc|0;heldSince=0;}
            else{heldSince=0;current=k;try{speak(page(pages[k]));}catch(e){}}}}
        return run();};
      for(const pc of [0x880278D8,0x880279A0]){const i=(pc-m.base)>>>2,run=m.T[i];if(typeof run==='function')m.T[i]=step(pc,run);}}
  }
  function installArcadeCaptions(game,m,hook){
    const lang=globalThis.KILang?.lang;
    const native=lang==='es';
    const table=globalThis.KIEndingTextES?.['ki'+game];
    const captions=globalThis.KIFMVCaptions?.[lang];
    if(!table||(!native&&!captions))return;
    const rd16=a=>m.rd8(a)|m.rd8(a+1)<<8,rd32=a=>(rd16(a)|rd16(a+2)<<16)>>>0;
    const text=a=>{let s='';for(let c;(c=m.rd8(a+s.length))&&s.length<120;)s+=String.fromCharCode(c);return s;};
    const fnv=s=>{let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0');};
    const ascii=s=>[...String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()].map(c=>c.charCodeAt(0)).filter(c=>c===9||(c>=32&&c<127));
    let top=0x88980000;const made=new Map();
    const put=bytes=>{const at=top;bytes.forEach((v,i)=>m.wr8(at+i,v&255));top=(top+bytes.length+3)&~3;return at;};
    const le16=v=>[v&255,(v>>8)&255],le32=v=>[v&255,(v>>>8)&255,(v>>>16)&255,(v>>>24)&255];
    let pending=null;
    const blank=s=>' '.repeat(s.length);
    const page1=p=>{const x=rd16(p),y=rd16(p+2),n=rd32(p+4);if(!n||n>16)return null;
      const ptrs=Array.from({length:n},(_,k)=>rd32(p+8+4*k)),lines=ptrs.map(q=>text(q+3));
      const key=fnv(lines.join('\n')),es=table[key],caption=captions?.text[key];
      if(!es||(!native&&!caption))return null;
      if(!native){
        const stats=y===0xfffe?lines.slice(1,5).map(line=>line.split('\t')[1]):null;
        const profile=stats?.length===4&&stats.every(Boolean)?stats:null;
        const out=ptrs.map((q,i)=>{
          if((es[i]==null||!lines[i].trim())&&!(profile&&i>=1&&i<=4))return q;
          return put([m.rd8(q),m.rd8(q+1),m.rd8(q+2),...ascii(blank(lines[i])),0]);
        });
        return {address:put([...le16(x),...le16(y),...le32(n),...out.flatMap(le32)]),caption:{text:caption,profile,labels:captions.profile}};
      }
      const labels={NAME:'NOMBRE',HEIGHT:'ALTURA',WEIGHT:'PESO  ',AGE:'EDAD'};
      const out=es.map((t,i)=>{const j=Math.min(i,n-1),q=ptrs[j];
        if(t===null){const [label,value]=lines[j].split('\t'),translated=labels[label.trim()];
          if(value===undefined||!translated)return q;
          t=translated+'\t'+(value==='UNKNOWN'?'SIN DATOS':value);
        }
        return put([m.rd8(q),m.rd8(q+1),m.rd8(q+2),...ascii(t),0]);});
      const extra=es.length-n,ny=extra>0&&y>100&&y<0x8000?Math.max(0,y-16*extra):y;
      return {address:put([...le16(x),...le16(ny),...le32(out.length),...out.flatMap(le32)])};};
    const record2=p=>{const n=m.rd8(p),y=rd16(p+1);if(!n||n>8)return null;const lines=[];let a=p+3;
      for(let k=0;k<n;k++){const t=text(a+2);lines.push({font:m.rd8(a),flag:m.rd8(a+1),t});a+=2+t.length+1;}
      const key=fnv(lines.map(l=>l.t).join('\n')),es=table[key],caption=captions?.text[key];
      if(!es||(!native&&!caption))return null;
      if(!native)return {address:put([n,...le16(y),...lines.flatMap(l=>[l.font,l.flag,...ascii(blank(l.t)),0])]),caption:{text:caption}};
      const ny=es.length>n?Math.max(0,y-12*(es.length-n)):y;
      return {address:put([es.length,...le16(ny),...es.flatMap((t,i)=>[lines[0].font,i===es.length-1?lines[n-1].flag:0,...ascii(t),0])])};};
    const swap=build=>original=>{const p=m.rl[4]>>>0;
      if(!native){pending=null;m.arcadeCaption=null;}
      if(p>=0x88000000&&p<0x88800000){if(!made.has(p))made.set(p,build(p));const record=made.get(p);if(record){const q=record.address;m.rl[4]=q|0;m.rh[4]=-1;pending=record.caption;
      // KI2 stores the caption cursor before reaching the hook. The frame renderer reads through this cursor.
      if(game===2)m.wr32(0x887FF4B0,q);
    }}return original();};
    hook(game===1?0x88029FB0:0x88029BF8,swap(game===1?page1:record2));
    if(!native){
      // Display after the picture has loaded. Clear as the original leaves the caption loop.
      hook(game===1?0x88029FDC:0x88029C68,original=>{m.arcadeCaption=pending||null;return original();});
      if(game===2)hook(0x88029D20,original=>{pending=null;m.arcadeCaption=null;return original();});
    }
    // KI2: the words over an ending movie ("Tusk has achieved his goal..."). 8802BE3C points 887FF4B0 at the movie
    // entry's text record (8803B7F4 + 16n, +8; the same layout as a story caption) and 8802C16C draws it a letter at a
    // time every frame. Before a frame's draw, a movie record still in the original is swapped for its Spanish record,
    // or a blanked one plus the caption overlay; no text (0) or the credits (88029794) take the overlay down. The movie
    // table itself is left as it is, for the narrator (installArcadeNarration reads the entry as the list is built).
    if(game===2){
      let movies=null,shown=0;const translated=new Map();
      const movieRecords=()=>{if(movies)return movies;movies=new Set();
        for(let n=0;n<64;n++){const p=rd32(0x8803B7F4+16*n+8);if(p>=0x88000000&&p<0x88800000)movies.add(p);}return movies;};
      hook(0x8802C16C,original=>{const p=rd32(0x887FF4B0);
        if(movieRecords().has(p)){if(!made.has(p))made.set(p,record2(p));const record=made.get(p);
          if(record){m.wr32(0x887FF4B0,record.address);translated.set(record.address,record.caption);if(!native){m.arcadeCaption=record.caption;shown=record.address;}}}
        else if(shown&&p!==shown){if(!translated.has(p)&&m.arcadeCaption===translated.get(shown))m.arcadeCaption=null;shown=translated.has(p)?p:0;if(shown)m.arcadeCaption=translated.get(p);}
        return original();});
      hook(0x88029794,original=>{if(shown){m.arcadeCaption=null;shown=0;}return original();});
    }
  }
  async function openEnding(game,spec){
    if(typeof spec==='number')spec={slot:spec,part:'ending'};
    const part=spec?.part||'ending',slot=spec?.slot|0;
    if(![1,2].includes(game)||(part==='ending'&&(slot<1||slot>11)))throw Error('Invalid ending');
    const result=await openArcade(game),b=result.board,m=b.m,done=0x88000000;
    const finish=()=>{b.presentationDone=true;m.stop=true;return done|0;};
    const hook=(address,fn)=>{const index=(address-m.base)>>>2,original=m.T[index];m.T[index]=()=>fn(original);};
    const enter=(pc,a0)=>{if(a0!==undefined){m.rl[4]=a0|0;m.rh[4]=a0<0||a0>=0x80000000?-1:0;}m.rl[31]=done|0;m.rh[31]=-1;b.pc=pc|0;b.npc=undefined;};
    m.T[0]=finish;   // private return sentinel: the routine returned
    if(game===1){
     if(part==='credits'){enter(0x8802A4D4);return result;}   // scrolling credits (music 4D, text 880225AC)
     if(part==='victory'){   // 88027AF0 -> 88023C1C(selection): announcer 1528 + 2 * 88086230 (Fight on / Awesome / Supreme)
      m.wr8(0x88086230,spec.line|0);enter(0x88023C1C,slot-1);return result;}
     if(part==='eyedol'){m.wr8(0x8808623E,spec.list==='A'?1:0);enter(0x8802BB44);return result;}   // 8803DBA8 (A) / 8803DBB0 (B)
     let select=slot-1;
     if(part==='clips'){   // Movie Test: a scratch clip list in slot 0's place (this board is discarded afterwards)
      const clips=(spec.clips||[]).slice(0,40);m.wr16(0x8803DBB8,clips.length);clips.forEach((c,i)=>m.wr16(0x8803DBBA+i*2,c));m.wr32(0x8803DB7C,0x8803DBB8);select=0;}
     m.wr16(0x8808F314,select);m.wr16(0x8808F37C,select);m.wr16(0x8808F326,1);
     hook(0x8802A4D4,()=>m.kiNarrationHold?.()?0x8802A4D4|0:finish());   // stop before the credits (8802C9B8 only clears the screen), once the narrator has read the last page
     enter(0x8802BC50);return result;
    }
    if(part==='credits'){enter(0x88029794);return result;}
    // an attract-mode biography: 880272A4 plays bio v0 (0-9; the attract loop steps 887FF3D8 through them) and returns
    if(part==='bio'){m.T[0]=()=>m.kiNarrationHold?.()?done|0:finish();   // the last page stays up until it has been read
      // music: sound 1795 under the bios (the attract loop's own cue at 880265B4 is the 1771 shell, which this bypasses).
      // The board sends it through its own sound call (88005C78, as 88029588 does), then comes back here for the bio.
      let scored=false;hook(0x880272A4,original=>{
       if(!scored){scored=true;m.rl[4]=0x1795;m.rh[4]=0;m.rl[31]=0x880272A4|0;m.rh[31]=-1;return 0x88005C78|0;}
       m.rl[2]=spec.bio|0;m.rh[2]=0;m.rl[31]=done|0;m.rh[31]=-1;return original();});
      enter(0x880272A4);return result;}
    const saved=new KIMetaProfile.Profile(globalThis.localStorage).state.endingStates['2:'+slot],decode=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
    if(saved){m.ram2.set(decode(saved.player),0x7FF148);m.ram2.set(decode(saved.history),0x7F5700);}
    if(spec.flags)for(const [flag,value]of Object.entries(spec.flags))m.wr8(0x887F5740+(+flag),value?1:0);
    m.wr8(0x887FF148,1);m.wr8(0x887FF278,0);m.wr8(0x887FF15B,Math.max(0,slot-1));
    if(part==='gargos'||part==='movie')hook(0x8802A228,()=>finish());   // right after the movie-1B loop
    // Video Test: the Gargos-death call site (880294F0 stores [1B, FF] at 887FF49A, 887FF49C points at it, then
    // 8802BB28 plays the list) with the chosen movie number swapped in just before the player reads it
    // sound before the movie starts belongs to the Gargos-death scene (his theme); KIEnding drops it (b.movieStarted)
    // spec.file: play that disk clip through the movie's table entry (8803B7F4 + 16n, byte 0 = clip; movie 2 Orchid
    // uses clip 30, leaving clip 2 - her alternate victory pose - unreferenced). This board is discarded afterwards.
    if(part==='movie'&&spec.file!==undefined)m.wr8(0x8803B7F4+(spec.movie&255)*16,spec.file&255);
    if(part==='movie')hook(0x8802BB28,original=>{b.movieStarted=true;b.sound.length=0;m.wr8(0x887FF49A,spec.movie&255);m.wr8(0x887FF49B,0xFF);m.wr32(0x887FF49C,0x887FF49A);return original();});
    if(part!=='gargos'&&part!=='movie'){
     // Skip Gargos's death (character endings only): the movie-1B loop sees its movie as finished at once (8802BCDC returns nonzero).
     let gargos=false;hook(0x8802BB28,original=>{gargos=true;return original();});hook(0x8802BB38,original=>{gargos=false;return original();});
     hook(0x8802BCDC,original=>{if(!gargos)return original();m.rl[2]=1;m.rh[2]=0;return m.rl[31]|0;});
     hook(0x88029794,()=>finish());   // stop before the credits
    }
    enter(0x880294B8,0x887FF148);return result;
  }
  async function openRecords(game){
    const result=await openArcade(game),b=result.board,m=b.m,done=0x88000000;let phase=0;
    if(game===1){for(const p of[0x8808F3F4,0x88039AF0,0x8808F3F0,0x8808F312,0x8808F37A,0x8808F326,0x8808F38E])m.wr8(p,0);}
    else{m.wr8(0x887FF110,0);m.wr8(0x887FF3B4,0);}
    m.T[0]=()=>{if(game===2&&!phase++){m.rl[31]=done|0;m.rh[31]=-1;return (game===1?0x88027038:0x88024F44)|0;}b.presentationDone=true;m.stop=true;return done|0;};
    // KI1 88026CF8 already calls 88027038, then 88025FE0 releases its sector cache.
    // Returning must end the viewer; re-entering 88027038 would read through a zero cache base.
    // KI2's record renderer assumes 88178000 was loaded by its caller. A fresh
    // gallery board must first read and validate the persisted IDE block.
    m.rl[31]=done|0;m.rh[31]=-1;b.pc=(game===1?0x88026CF8:0x880247DC)|0;b.npc=undefined;return result;
  }
  globalThis.KIBoot = { shrineTick, shrineBlit, loadShrineArt, startFight, prepare, frame, GAMES, openArcade, openEnding, openRecords, movieSpeed, setMovieSpeed };
})();



