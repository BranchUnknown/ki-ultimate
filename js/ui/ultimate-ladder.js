// Ultimate Ladder screens and run controller (docs/ultimate-ladder.md). Sequencing: js/engine/ultimate-ladder.js.
// The fights themselves are the Ultimate fight screen (KINativeTest); its post-match menu hands back to matchOver.
(function () {
'use strict';
const L = KIUltimateLadder;
const STYLE = `
.ul-root{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 30%,#2a1208 0%,#0a0503 70%,#000 100%);color:#f3e6c8;font-family:inherit;display:flex;gap:48px;padding:72px 300px 60px;box-sizing:border-box}
.ul-root h1{margin:0 0 6px;font-size:44px;white-space:nowrap;letter-spacing:4px;color:#ffcf5a;text-shadow:0 0 18px #c2410c}
.ul-root .ul-sub{font-size:24px;opacity:.85;margin-bottom:18px}
.ul-root[data-view=tower]{display:block;padding:0;overflow:hidden;background:transparent}
.ul-root[data-view=tower] .ul-bg{display:none}
.ul-bg{position:absolute;inset:0;background:radial-gradient(ellipse at 30% 40%,#5a1f6e 0%,#24062e 45%,#07010a 100%)}
.ul-root[data-game="2"] .ul-bg{background:radial-gradient(ellipse at 50% 110%,#ffb020 0%,#e0400c 28%,#5a0e02 58%,#090100 100%)}
.ul-title{position:absolute;left:300px;top:60px;font-size:38px;letter-spacing:6px;color:#ffcf5a;text-shadow:0 0 18px #c2410c,0 3px 0 #000}
.ul-fighter{position:absolute;top:150px;width:520px;text-align:center}
.ul-fighter .ul-pose{width:520px;height:520px}
.ul-fighter .ul-name{margin-top:14px;font-size:64px;letter-spacing:6px;color:#ffe9a8;text-transform:uppercase;text-shadow:0 0 14px #ff8a1c,0 4px 0 #000}
.ul-fighter small{display:block;font-size:24px;color:#f3e6c8;opacity:.85;text-shadow:0 2px 0 #000}
.ul-me{left:290px}.ul-opp{left:1150px}
.ul-column{position:absolute;left:868px;top:0;width:150px}
.ul-face{position:absolute;left:0;width:150px;height:150px}
.ul-face img{width:150px;height:150px;display:block}
.ul-face.boss img{filter:drop-shadow(0 0 10px #ff2a10)}
.ul-face.done img{filter:grayscale(1) brightness(.45)}
.ul-face.done::after{content:"";position:absolute;inset:18px;background:linear-gradient(45deg,transparent 45%,#d01010 45%,#d01010 55%,transparent 55%),linear-gradient(-45deg,transparent 45%,#d01010 45%,#d01010 55%,transparent 55%)}
.ul-face.lit img{filter:drop-shadow(0 0 18px #ffd060) brightness(1.15)}
.ul-face.flash img{filter:brightness(2.6) saturate(.4)}
.ul-slot{position:absolute;left:854px;top:626px;width:170px;height:170px;border:4px solid #ffcf5a;box-shadow:0 0 24px #ffb020,inset 0 0 18px #ffb02088;opacity:0;transition:opacity .2s}
.ul-slot.on{opacity:1}
.ul-press{position:absolute;right:24px;bottom:-58px;display:flex;align-items:center;gap:10px;padding:4px 16px 4px 5px;border-radius:24px;background:#000d;border:2px solid #ffcf5a;font-style:normal;font-size:22px;letter-spacing:2px;color:#fff;white-space:nowrap;opacity:0;pointer-events:none}
.ul-press i{width:32px;height:32px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#6ee08a,#1f9d3a 60%,#0d5a20);border:2px solid #d8ffe2;font:bold 19px/32px sans-serif;font-style:normal;text-align:center;color:#fff;text-shadow:0 1px 0 #000}
.ul-story.ul-prompt .ul-press{animation:ul-press .7s steps(1) infinite}
@keyframes ul-press{0%{opacity:1}50%{opacity:.2}}
.ul-kind{display:block;font-size:22px;letter-spacing:5px;color:#e8c8ff;text-shadow:0 0 10px #9b4dff,0 2px 0 #000}
.ul-info{position:absolute;left:1150px;width:520px;top:822px;text-align:center;font-size:34px;letter-spacing:4px;color:#f3e6c8;text-shadow:0 3px 0 #000}.ul-info b{color:#ffcf5a}
.ul-foot{position:absolute;left:290px;width:520px;top:838px;text-align:center;font-size:22px;opacity:.8;text-shadow:0 2px 0 #000}
.ul-root.survival .ul-fighter{top:96px}
.ul-root.survival .ul-info{top:62px}
.ul-root.survival .ul-column{left:0;top:780px;width:auto;height:100px}
.ul-root.survival .ul-face,.ul-root.survival .ul-face img{width:100px;height:100px}
.ul-root.survival .ul-face.done::after{inset:12px}
.ul-root.survival .ul-slot{left:902px;top:772px;width:116px;height:116px}
.ul-root.survival .ul-story{display:flex;justify-content:center;align-items:center;gap:36px;font-size:28px;letter-spacing:3px;text-transform:uppercase}
.ul-root.survival .ul-story b{color:#ffcf5a;font-size:34px;margin-left:10px}
.ul-root.survival .ul-story .boss b{color:#ff7a5a}
.ul-crystals{position:absolute;left:600px;top:34px;width:720px;display:flex;justify-content:center;align-items:center;gap:22px;z-index:5;font-size:24px;letter-spacing:2px;color:#d9fbff;text-shadow:0 2px 0 #000;white-space:nowrap}
.ul-crystals .tc-held{display:flex;align-items:center;gap:8px;font-size:38px}
.ul-crystals .tc-pieces{display:flex;align-items:center;gap:8px;height:58px;padding:4px 14px;border:2px solid #2fa3b8;border-radius:8px;background:#04141ccc}
.ul-crystals svg,.tc-pop svg,.mi .tc-row svg{display:block}
.ul-crystals .ul-tc-hint{display:flex;align-items:center;gap:8px;font-size:20px}
.tc-pop{position:relative;width:850px;box-sizing:border-box;margin-bottom:22px;padding:14px 36px;display:flex;align-items:center;gap:36px;border:3px solid #79e6f0;border-radius:14px;background:linear-gradient(180deg,#0b3344f5,#03090ff5);color:#e8fdff;text-shadow:0 2px 0 #000;animation:tc-in .35s ease-out}
.tc-pop .tc-art{position:relative;flex:none;width:132px;height:220px}
.tc-pop .tc-art>svg{position:absolute;inset:0;overflow:visible}
.tc-pop .tc-head{font-size:36px;letter-spacing:3px;color:#8ff3ff}.tc-pop .tc-name{font-size:30px;color:#ffd27a}.tc-pop .tc-line{font-size:23px;margin-top:6px}
.tc-pop .tc-arrive{transform-box:view-box;transform-origin:50% 50%;animation:tc-slot .8s cubic-bezier(.5,0,.8,.4) .3s backwards}
.tc-pop.whole .tc-build{animation:tc-gone .25s linear 1.25s forwards}.tc-pop.whole .tc-full{animation:tc-form .7s ease-out 1.25s backwards}
.tc-pop.whole.steady .tc-full{animation-name:tc-form-steady}
@keyframes tc-in{from{opacity:0;transform:translateY(-30px)}}
@keyframes tc-slot{from{opacity:0;transform:translate(120px,-30px) rotate(50deg) scale(1.4)}30%{opacity:1}}
@keyframes tc-gone{to{opacity:0}}
@keyframes tc-form{from{opacity:0;transform:scale(1.35);filter:brightness(4)}}
@keyframes tc-form-steady{from{opacity:0;transform:scale(1.35)}}
.tc-note{min-height:150px}.tc-note .tc-icons{flex:none;display:flex;align-items:center;gap:6px}.tc-note .tc-body{flex:1;min-width:0}.tc-note .tc-head{font-size:42px;line-height:1.1}.tc-note .tc-line{font-size:28px}
.tc-note .ul-face{position:relative;flex:none;width:120px;height:120px}.tc-note .ul-face img{width:120px;height:120px}
.tc-note.float{position:absolute;left:535px;top:120px;z-index:60;margin:0;box-shadow:0 0 34px #2fd6e088,0 12px 30px #000;animation:tc-in .35s ease-out,tc-out .4s ease-in 3.4s forwards;pointer-events:none}
@keyframes tc-out{to{opacity:0;transform:translateY(-20px)}}
.sv-hp{position:relative;height:28px;margin-top:12px;border:2px solid #fff;background:#3a0508;overflow:hidden}.sv-hp i{position:absolute;inset:0 auto 0 0;background:linear-gradient(180deg,#b9ff8a,#38b52a);animation:sv-hp 1s ease-out .35s backwards}.sv-hp::after{content:"";position:absolute;left:50%;top:0;bottom:0;width:3px;margin-left:-1.5px;background:#fff}
@keyframes sv-hp{from{width:var(--from)}}
.nt-match-options.sv-over .mbox{flex:none}
.sv-path{width:850px;box-sizing:border-box;flex:none;display:flex;align-items:flex-start;justify-content:center;margin-bottom:16px;padding:14px 24px 12px;border:3px solid #ffcf5a;border-radius:14px;background:linear-gradient(180deg,#1d1208f5,#050302f5);text-shadow:0 2px 0 #000;text-align:center;color:#f3e6c8}
.sv-stop{width:190px;flex:none}.sv-stop .sv-tag{height:28px;font-size:21px;letter-spacing:2px;white-space:nowrap}.sv-stop .sv-name{margin-top:6px;font-size:22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sv-stop .ul-face{position:relative;width:104px;height:104px;margin:0 auto}.sv-stop .ul-face img{width:104px;height:104px}
.sv-stop.back .sv-tag{color:#79e6f0}.sv-stop.back .ul-face img{filter:sepia(1) hue-rotate(145deg) saturate(1.6)}.sv-stop.back.off{opacity:.45}
.sv-stop.next .sv-tag{color:#ffcf5a}.sv-stop.next .ul-face img{filter:drop-shadow(0 0 14px #ffd060)}.sv-stop.next.boss .sv-tag{color:#ff7a5a}
.sv-stop.here .sv-tag{color:#fff}.sv-stop.here .ul-face{outline:3px solid #fff;outline-offset:3px}.sv-stop.here .sv-hp{height:18px;margin:12px 12px 0}
.sv-way{flex:1;height:104px;margin-top:28px;display:flex;align-items:center}.sv-way svg{width:100%;height:30px;display:block}.sv-way.off{opacity:.35}
.sv-bag{width:850px;flex:none;display:flex;gap:16px;margin-bottom:16px}.sv-bag>div{flex:1;min-width:0;height:76px;box-sizing:border-box;padding:0 16px;display:flex;align-items:center;justify-content:center;gap:10px;font-size:32px;white-space:nowrap;text-shadow:0 2px 0 #000}.sv-bag svg{display:block;flex:none}
.sv-bag .sv-time{border:2px solid #79e6f0;border-radius:10px;background:linear-gradient(180deg,#0b3344f5,#03090ff5);color:#e8fdff}
.sv-bag .sv-rift{border:2px solid #b07cff;border-radius:10px;background:linear-gradient(90deg,#2a0b4df5,#5a1d9cf5);box-shadow:0 0 14px #8e4dffaa;color:#e9d8ff}.sv-bag .sv-rift small{font-size:21px;letter-spacing:2px}.sv-bag .sv-rift img{width:52px;height:52px;display:block;filter:drop-shadow(0 0 6px #ff2a10)}.sv-bag .sv-rift.lost svg{filter:grayscale(1) brightness(.6)}
.mi .tc-row{display:flex;align-items:center;gap:16px}.mi .tc-row .tc-box{width:22px;height:22px;flex:none;border:2px solid currentColor;display:grid;place-items:center;font-size:20px;line-height:1}.mi .tc-row .tc-ico{width:44px;display:grid;place-items:center}.mi .tc-row .tc-odds{margin-left:auto;font-size:.82em}
.ul-side{width:420px;display:flex;flex-direction:column}
.ul-side .menu{position:static;transform:none;margin-top:24px}
.ul-results{flex:1;display:flex;gap:40px;align-items:flex-start}
.ul-results img.hero{width:320px;height:420px;object-fit:cover;object-position:top;border:3px solid #ffcf5a;background:#000}
.ul-stats{font-size:30px;line-height:1.7}.ul-stats b{color:#ffcf5a}
.ul-rewards{margin-top:20px;font-size:26px;line-height:1.6}.ul-rewards .new{color:#7dffb0;font-size:18px;letter-spacing:2px;margin-left:10px}
.nt-match-options.ul-has-challenge{flex-direction:column;align-items:center;justify-content:flex-start;padding-top:150px}
.ul-challenge{position:relative;width:850px;box-sizing:border-box;margin-bottom:22px;padding:18px 28px 20px;text-align:center;border:3px solid #ffcf5a;border-radius:14px;
 background:linear-gradient(180deg,#3a2408f5,#120802f5);box-shadow:0 0 28px #ffb020,0 0 70px #ff7a1c88,inset 0 0 26px #ffb02066;
 animation:ul-ch-in .55s cubic-bezier(.2,1.6,.4,1) both,ul-ch-glow 1.4s ease-in-out .55s infinite alternate}
.ul-challenge::before{content:"";position:absolute;inset:-3px;border-radius:14px;pointer-events:none;background:linear-gradient(105deg,transparent 35%,#fff6 50%,transparent 65%) -200% 0/200% 100% no-repeat;animation:ul-ch-shine 2.4s ease-in-out .3s infinite}
.ul-challenge .ul-ch-head{font-size:44px;letter-spacing:6px;color:#ffe27a;text-shadow:0 0 14px #ffb020,0 0 34px #ff6a00,0 3px 0 #000}
.ul-challenge .ul-ch-sub{font-size:22px;letter-spacing:2px;color:#f3e6c8;opacity:.9;margin:2px 0 10px}
.ul-challenge .ul-ch-body{font-size:30px;color:#f3e6c8;text-shadow:0 2px 0 #000}.ul-challenge .ul-ch-body b{color:#7dffb0;text-shadow:0 0 12px #2bff8a}
.ul-challenge.old .ul-ch-body{color:#d8ccb0;text-shadow:0 2px 0 #000}
@keyframes ul-ch-in{0%{transform:scale(.3);opacity:0;filter:brightness(3)}60%{opacity:1}100%{transform:scale(1);filter:brightness(1)}}
@keyframes ul-ch-glow{from{box-shadow:0 0 22px #ffb020,0 0 50px #ff7a1c66,inset 0 0 20px #ffb02055}to{box-shadow:0 0 40px #ffd060,0 0 110px #ff7a1cbb,inset 0 0 34px #ffb02099}}
@keyframes ul-ch-shine{0%{background-position:-200% 0}60%,100%{background-position:200% 0}}
/* first showing: marquee lights. Each letter lights once on its own in turn (--d), then all flash together 3 times
   (from --t) and stay on. */
.ul-ch-head.seq span{display:inline-block;white-space:pre;color:#5a3c14;text-shadow:0 2px 0 #000;
 animation:ul-ch-chase var(--step) linear var(--d) 1 forwards,ul-ch-flash .32s linear var(--t) 3 forwards}
@keyframes ul-ch-chase{0%,85%{color:#fff8d0;text-shadow:0 0 10px #fff,0 0 22px #ffcf5a,0 0 44px #ff6a00,0 3px 0 #000;transform:scale(1.18)}100%{color:#5a3c14;text-shadow:0 2px 0 #000;transform:none}}
@keyframes ul-ch-flash{0%,49%{color:#fff8d0;text-shadow:0 0 12px #fff,0 0 26px #ffcf5a,0 0 50px #ff6a00,0 3px 0 #000}50%,99%{color:#5a3c14;text-shadow:0 2px 0 #000}100%{color:#ffe27a;text-shadow:0 0 14px #ffb020,0 0 34px #ff6a00,0 3px 0 #000}}
.ul-story{position:absolute;z-index:5;left:300px;width:1320px;box-sizing:border-box;padding:14px 40px;top:904px;text-align:center;font-size:24px;line-height:1.4;color:#fff;background:rgba(0,0,0,.72);border:3px solid #ffcf5a;border-radius:10px;box-shadow:0 0 16px #c2410c99,inset 0 0 12px #ffcf5a33;text-shadow:0 2px 0 #000}
.ul-rift{position:absolute;left:1150px;width:520px;top:62px;text-align:center;font-size:22px;letter-spacing:4px;color:#e8dcff;text-shadow:0 2px 0 #000}
.ul-rift .bar{display:flex;gap:6px;justify-content:center;margin-top:8px}.ul-rift .bar i{width:40px;height:14px;background:#2a1640;border:2px solid #8a5cff;box-shadow:0 0 8px #7a2cff}
.ul-rift .bar i.on{background:linear-gradient(#d8c4ff,#8a5cff)}
.ul-rift.low{color:#ff9ad0}.ul-rift.low .bar i.on{background:linear-gradient(#ffc4e4,#ff3a8a);border-color:#ff3a8a}
.ul-root.unstable .ul-bg{animation:ul-rift-glitch 2.6s steps(1) infinite}
@keyframes ul-rift-glitch{0%,86%,100%{filter:none;transform:none}88%{filter:hue-rotate(140deg) saturate(1.6);transform:translateX(-10px)}91%{filter:invert(.15) hue-rotate(260deg);transform:translateX(8px)}94%{filter:none;transform:translateX(-3px)}}
.ul-confetti{position:absolute;left:0;top:0;pointer-events:none;z-index:40}
.ul-gauge{position:absolute;left:50%;bottom:26px;height:40px;transform:translateX(-50%);width:52%;z-index:25;pointer-events:none;display:flex;align-items:center;gap:.7em;white-space:nowrap;font-size:clamp(11px,1.5vw,22px);letter-spacing:3px;color:#e8dcff;text-shadow:0 2px 0 #000}
.ul-gauge .track{position:relative;flex:1;height:clamp(8px,1.1vw,16px);background:#1a0b28cc;border:2px solid #8a5cff;border-radius:4px;box-shadow:0 0 10px #7a2cff;overflow:hidden}
.ul-gauge .fill{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#8a5cff,#ff3a8a);transition:width .12s linear}
.ul-gauge.low{color:#ff9ad0}.ul-gauge.low .track{border-color:#ff3a8a;box-shadow:0 0 14px #ff3a8a}
.ul-gauge .pop{position:absolute;left:50%;bottom:100%;transform:translateX(-50%);white-space:nowrap;margin-bottom:6px;color:#7dffb0;text-shadow:0 0 10px #2bff8a,0 2px 0 #000;animation:ul-gauge-pop 1.6s ease-out forwards}
@keyframes ul-gauge-pop{0%{opacity:0;transform:translate(-50%,6px)}12%{opacity:1;transform:translate(-50%,0)}75%{opacity:1}100%{opacity:0;transform:translate(-50%,-10px)}}
.ul-santa{position:absolute;inset:0;pointer-events:none}
.ul-santa-text{position:absolute;left:0;right:0;top:90px;text-align:center;font:italic 900 104px/1 Georgia,serif;letter-spacing:3px;color:#fff6e0;-webkit-text-stroke:3px #8a0d1f;text-shadow:0 0 18px #ffcf5a,0 6px 0 #5a0814,0 10px 24px #000;opacity:0;transform:scale(.6);transition:opacity .5s,transform .6s cubic-bezier(.2,1.6,.4,1)}
.ul-santa.on .ul-santa-text{opacity:1;transform:scale(1)}
`;
function style() { if (document.getElementById('ul-style')) return; const s = document.createElement('style'); s.id = 'ul-style'; s.textContent = STYLE; document.head.appendChild(s); }
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const charOf = (id) => KIRoster.cast.find((c) => c.id === id);
function stageName(id) { const custom = !/^ki[12]:/.test(id) && globalThis.KINativeStageCatalog?.find((d) => d.id === id); if (custom) return custom.name; const [g, n] = id.slice(2).split(':').map(Number), s = KIRoster.stages[g]?.find((x) => x.n === n); return s ? s.name.replace(/\s*\([^)]*\)$/, '') : id; }
const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
// The Fracture: the story told between fights. A third timeline's Gargos subjugated Eyedol and is tearing rifts into the
// other timelines to destroy his other self (there can be only one true Shadow Lord). Fighters are pulled through the
// rifts; meeting your own parallel self is a paradox that corrupts it into a shadow (the doppelganger rung siphons,
// KINativeTest.stepShadowSiphon). Time-stream stability falls with every rung (RIFT_CELLS).
const RIFT_CELLS = 10;
const REGULAR_STORY = [
  'A rift splits the sky. Across every timeline, warriors are torn from their own worlds and thrown into yours.',
  'The walls between the timelines are thinning. Someone on the other side is pulling them apart on purpose.',
  'Fighters who should never meet trade blows: two histories bleed into one, and the time stream shudders.',
  'Each fighter pulled through the rift is a crack in time. The rift widens and feels more malevolent as you get closer to the source.',
  'Whispers from beyond the rift: a third timeline, where Gargos broke Eyedol and chained him to his will.',
  "The Gargos of the third timeline is opening the rifts to hunt down his other self. Even Ultratech's forces appear to be making an effort to stop him.",
];
// The Christmas timeline (Santa Jago, Santa Orchid): pulled into a world with no holiday spirit, and taking it personally.
const SANTA_STORY = [
  'A rift splits the sky and drops you into a world with no tinsel, no carols and not one festive hat. This entire timeline is on the naughty list.',
  'Not a single wreath on these walls. Someone is tearing the timelines apart, and judging by the decorations, it is a Grinch.',
  'Your next opponent has never heard of eggnog. You will be explaining it with your fists.',
  'Every fighter pulled through the rift is a crack in time. Every one of them also forgot to hang a stocking. Unforgivable.',
  'Whispers from beyond the rift: a third timeline, where Gargos chained Eyedol. Neither of them has ever sent a holiday card.',
  'The third-timeline Gargos hunts his other self so there can be only one true Shadow Lord. Fine. There can also be only one true Santa.',
];
// The rivals who are not another version of you (each pair: the KI1 fighter and the KI2 fighter who took their place on
// the roster). Keyed by the player's identity; the rival's name is the opponent's.
const PAIR_STORY = {
  thunder: 'Tusk steps out of the rift: the warrior who took your place when history was rewritten. Only one of you was meant to be, and the paradox has made him a shadow. Its hits siphon your life and power.',
  tusk: 'Thunder steps out of the rift: the shaman whose place you took when history was rewritten. Only one of you was meant to be, and the paradox has made him a shadow. Its hits siphon your life and power.',
  cinder: 'Kim Wu steps out of the rift: the guardian who took your place when history was rewritten. Only one of you was meant to be, and the paradox has made her a shadow. Its hits siphon your life and power.',
  kimwu: 'Cinder steps out of the rift: the living flame whose place you took when history was rewritten. Only one of you was meant to be, and the paradox has made him a shadow. Its hits siphon your life and power.',
  riptor: 'Maya steps out of the rift: the huntress who took your place when history was rewritten. Only one of you was meant to be, and the paradox has made her a shadow. Its hits siphon your life and power.',
  maya: 'Riptor steps out of the rift: the beast whose place you took when history was rewritten. Only one of you was meant to be, and the paradox has made it a shadow. Its hits siphon your life and power.',
};
const PAIR_FORESHADOW = 'The rifts are widening. You have no other self out there, but somewhere ahead waits the one who took your place in another history.';
const SELF_FORESHADOW = 'The rifts are widening. Somewhere ahead, two of you are about to exist in the same moment.';
const SANTA_FORESHADOW = 'The rifts are widening. Ahead waits a version of you from a timeline that never had Christmas. Brace yourself: no hat.';
function story(run) {
  const r = run.current, me = run.player.char, them = charOf(r.id), key = L.identity(me.id);
  const santa = L.SANTA_RIVALS[me.id], next = run.rungs[run.rung + 1];
  const lines = santa ? SANTA_STORY : REGULAR_STORY;
  if (next?.kind === 'rival' || next?.kind === 'mirror') {
    if (santa) return SANTA_FORESHADOW;
    return L.identity(next.id) === key ? SELF_FORESHADOW : PAIR_FORESHADOW;
  }
  if (r.kind === 'sub-boss') {
    if (r.id === 'ki1_spinal') return lines[4];
    if (r.id === 'ki2_fulgore') return lines[5];
  }
  if (santa) {
    if (r.kind === 'rival') return 'The ' + them.name.toUpperCase() + ' of this timeline steps out of the rift: no hat, no beard, not one jingle bell. The paradox has corrupted this Grinch into a shadow, and its hits siphon your life, your power and your holiday cheer.';
    if (r.id === 'ki1_eyedol') return 'Eyedol, the enslaved Shadow Lord. Two heads, and neither one has ever worn a Santa hat. He serves the third-timeline Gargos now. Coal for both of them.';
    if (r.id === 'ki2_gargos') return 'The third-timeline Gargos, master of the rift and the biggest Scrooge in any timeline. Stop him before every time stream collapses into one long, cold, giftless winter.';
    return lines[Math.min(r.rung, lines.length - 1)];
  }
  if (r.kind === 'rival' && PAIR_STORY[key]) return PAIR_STORY[key];
  if (r.kind === 'rival' || r.kind === 'mirror') return (r.kind === 'mirror' ? 'Your own reflection' : them.name.toUpperCase() + ' of the other timeline') +
    ' steps out of the rift. Two versions of one soul cannot share the time stream: the paradox has corrupted it into a shadow of itself. Its hits siphon your life and power.';
  if (r.id === 'ki1_eyedol') return me.id === 'ki2_gargos' ? 'You are the other self he hunts. The third-timeline Gargos sends his chained Eyedol to end you. Break the slave, then the master.'
    : 'Eyedol, the conquered Shadow Lord, enslaved by the third-timeline Gargos. The two Shadow Lords stand together to crush the other timelines.';
  if (r.id === 'ki2_gargos') return me.id === 'ki1_eyedol' ? 'The Gargos who chained your other self. Your rival in this timeline, master of the next: tear his hold from the rift.'
    : 'The third-timeline Gargos, master of the rift. Defeat him before every time stream collapses into his alone. There can be only one true Shadow Lord.';
  return lines[Math.min(r.rung, lines.length - 1)];
}
// cells of time-stream stability left before this fight (full before the first, near collapse at the final boss)
const stability = (run) => Math.max(1, RIFT_CELLS - run.rung);
// The tower backdrop: a time portal (KI1 violet / KI2 fire) whose spiral spins faster, wider and wilder with every rung
// (level 0 at the first fight, 1 at the final boss); from fight 7 the backdrop cracks, and the cracks open into tears in
// space-time (a glimpse of another time stream) that multiply toward the top. Textures are drawn once per game (canvas).
const PORTAL = { 1: { base: '#07010a', hue: [190, 90, 255], core: '#f2dcff' }, 2: { base: '#090100', hue: [255, 120, 30], core: '#fff0c8' } };
function canvasTexture(gl, w, h, paint) { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h); return gl.texture(c); }
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; }
function portalArt(gl, game) {
  const P = PORTAL[game], [r, g, b] = P.hue, rgba = (a, k = 1) => 'rgba(' + Math.min(255, r * k | 0) + ',' + Math.min(255, g * k | 0) + ',' + Math.min(255, b * k | 0) + ',' + a + ')';
  // spiral: log-spiral arms of soft glow on transparent (drawn additive and rotated)
  const spiral = canvasTexture(gl, 1024, 1024, (x, W) => {
    const c = W / 2; x.globalCompositeOperation = 'lighter';
    for (let arm = 0; arm < 5; arm++) for (let s = 0; s < 420; s++) {
      const t = s / 420, ang = arm * 2 * Math.PI / 5 + t * 7.5, rad = 18 + Math.pow(t, 1.35) * 490, px = c + Math.cos(ang) * rad, py = c + Math.sin(ang) * rad, size = 6 + t * 46;
      const gr = x.createRadialGradient(px, py, 0, px, py, size); gr.addColorStop(0, rgba(.10 * (1 - t * .6), 1.4)); gr.addColorStop(1, rgba(0)); x.fillStyle = gr; x.fillRect(px - size, py - size, size * 2, size * 2);
    }
  });
  // glow: the portal's bright eye
  const glow = canvasTexture(gl, 512, 512, (x, W) => { const gr = x.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2); gr.addColorStop(0, P.core); gr.addColorStop(.18, rgba(.9, 1.2)); gr.addColorStop(.5, rgba(.25)); gr.addColorStop(1, rgba(0)); x.fillStyle = gr; x.fillRect(0, 0, W, W); });
  // vignette: the dark around the portal
  const shade = canvasTexture(gl, 960, 540, (x, W, H) => { const gr = x.createRadialGradient(W / 2, H * .45, H * .2, W / 2, H * .45, W * .62); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, P.base); x.fillStyle = gr; x.fillRect(0, 0, W, H); });
  // cracks: jagged fractures across the screen, each a torn-open seam showing another time stream (stars on a cold gradient)
  const cracks = [1, 2, 3, 4].map((n) => canvasTexture(gl, 1920, 1080, (x, W, H) => {
    const R = rng(n * 7919 + game * 104729), edge = (k) => [[R() * W, -20], [W + 20, R() * H], [R() * W, H + 20], [-20, R() * H]][k];
    const a = Math.floor(R() * 4), [x0, y0] = edge(a), [x1, y1] = edge((a + 1 + Math.floor(R() * 2)) % 4), pts = [];
    for (let i = 0; i <= 26; i++) { const t = i / 26, nx = -(y1 - y0), ny = x1 - x0, len = Math.hypot(nx, ny) || 1, j = (R() - .5) * 90; pts.push([x0 + (x1 - x0) * t + nx / len * j, y0 + (y1 - y0) * t + ny / len * j]); }
    const top = [], bot = [];
    pts.forEach(([px, py], i) => { const q = pts[Math.min(i + 1, pts.length - 1)], p0 = pts[Math.max(i - 1, 0)], dx = q[0] - p0[0], dy = q[1] - p0[1], l = Math.hypot(dx, dy) || 1, w = (10 + 34 * Math.sin(Math.PI * i / (pts.length - 1))) * (.6 + R() * .5); top.push([px - dy / l * w, py + dx / l * w]); bot.push([px + dy / l * w, py - dx / l * w]); });
    const tear = new Path2D(); [...top, ...bot.reverse()].forEach(([px, py], i) => i ? tear.lineTo(px, py) : tear.moveTo(px, py)); tear.closePath();
    // the other time stream inside the tear
    x.save(); x.clip(tear); const gr = x.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, '#0a2a5a'); gr.addColorStop(.5, '#1fd3c6'); gr.addColorStop(1, '#2a0a5a'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { x.fillStyle = 'rgba(255,255,255,' + (.3 + R() * .7) + ')'; const z = R() * 2.4; x.fillRect(R() * W, R() * H, z, z); } x.restore();
    // glowing rim and branching hairline cracks
    x.lineJoin = 'round'; x.shadowColor = '#bff8ff'; x.shadowBlur = 24; x.strokeStyle = 'rgba(235,255,255,.95)'; x.lineWidth = 3; x.stroke(tear);
    x.shadowBlur = 10; x.lineWidth = 1.6;
    for (let k = 0; k < 14; k++) { let [px, py] = pts[1 + Math.floor(R() * (pts.length - 2))], ang = R() * Math.PI * 2; x.beginPath(); x.moveTo(px, py); for (let s = 0; s < 6; s++) { ang += (R() - .5) * 1.2; px += Math.cos(ang) * (20 + R() * 40); py += Math.sin(ang) * (20 + R() * 40); x.lineTo(px, py); } x.strokeStyle = 'rgba(220,250,255,' + (.4 + R() * .5) + ')'; x.stroke(); }
  }));
  return { spiral, glow, shade, cracks, base: P.base };
}
function freeArt(gl, art) { if (!art) return; for (const t of [art.spiral, art.glow, art.shade, ...art.cracks]) gl.free(t); }
function drawPortal(gl, art, level, rung, t, reduce) {
  const cx = 960, cy = 470, spin = (reduce ? .3 : 1) * (0.004 + level * 0.022), wob = reduce ? 0 : level * level;
  const rgb = [1, 3, 5].map((i) => parseInt(art.base.slice(i, i + 2), 16) / 255); gl.rect(0, 0, 1920, 1080, [...rgb, 1]);
  gl.mode(true);
  // spiral layers: more of them, faster, and counter-rotating as the climb goes on
  const simple = globalThis.KIPerfGuard?.off('ladderEffects');
  const layers = simple ? 1 : 2 + Math.round(level * 3);
  for (let i = 0; i < layers; i++) {
    const dir = i % 2 ? -1 : 1, size = (1500 + i * 380) * (1 + 0.06 * Math.sin(t * (0.02 + level * .05) + i) * (0.3 + wob)), k = (0.5 + level * 0.5) / (1 + i * .35);
    const jx = wob * 18 * Math.sin(t * .37 + i * 2.1), jy = wob * 14 * Math.cos(t * .29 + i);
    gl.draw(art.spiral, cx - size / 2 + jx, cy - size / 2 + jy, size, size, { filter: true, rotation: dir * t * spin * (1 + i * .45) + i, tint: [k, k, k, 1] });
  }
  const pulse = 1 + (0.08 + level * .25) * Math.sin(t * (0.05 + level * .12)), eye = (420 + level * 380) * pulse, ek = .55 + level * .45;
  gl.draw(art.glow, cx - eye / 2, cy - eye / 2, eye, eye, { filter: true, tint: [ek, ek, ek, 1] });
  gl.mode(false);
  gl.draw(art.shade, 0, 0, 1920, 1080, { filter: true });
  // the top of the ladder: the backdrop cracks open (fight 7 on), one more tear each rung; they shudder and flicker
  const open = Math.max(0, Math.min(simple ? 1 : art.cracks.length, rung - 5));
  for (let i = 0; i < open; i++) {
    const flick = reduce ? 1 : 0.82 + 0.18 * Math.sin(t * (0.21 + i * .07) + i * 3), sh = reduce ? 0 : (level * 4) * Math.sin(t * 1.7 + i * 5);
    gl.draw(art.cracks[i], sh, 0, 1920, 1080, { filter: true, tint: [flick, flick, flick, flick] });
  }
}
const SV_PITCH = 124;   // Survival's row of portraits: spacing (stage px)
const PITCH = 166, SLOT_Y = 640, PROMPT_DELAY = 180;   // frames after the opponent is in before Press A To Fight shows   // column portrait spacing; where the next opponent stops (stage px)
// free play, or the $5 Challenge with the dollars left
const purse = (r) => r.freeplay ? 'Free Play' : '$5 Challenge · ' + KIArcadeProfile.money(r.credits) + ' left';
const FOOT = (r) => 'Losses ' + r.losses + ' &nbsp;·&nbsp; ' + (r.collapse ? 'Rift Collapse' : purse(r));

class LadderScreen {
  constructor(app, run, view = 'tower') {
    style(); this.app = app; this.gl = app.gl; this.tex = app.tex; this.meta = new Map(); this.t = 0; this.run = run; this.view = view; this.menuInput = true; app.ui.innerHTML = ''; app.perf.el.hidden = true;
    this.root = document.createElement('div'); this.root.className = 'ul-root'; this.root.dataset.view = view; app.ui.appendChild(this.root);
    if (view === 'results') this.results(); else this.tower();
  }
  header(title) {
    const r = this.run, ch = r.player.char;
    return '<h1>' + esc(title) + '</h1><div class="ul-sub">' + esc(ch.name.toUpperCase()) + ' · ' + esc(KIRoster.gameTag(ch)) + ' · ' + L.LEVELS[r.difficulty] + ' · ' + purse(r) + ' · Losses ' + r.losses + '</div>';
  }
  // The classic between-fight sequence (both arcades): your fighter on the left, the column of framed opponent
  // portraits scrolling up beside them and stopping on the next opponent, who then slides in from the right and is
  // called by the announcer, and the Fracture narration waits for A (the fight's loading screen is the VS screen). A skips
  // ahead, then starts the fight; B / Start opens the ladder menu.
  tower() {
    if (this.run.survival) return this.survivalTower();
    const r = this.run, me = r.player.char, next = r.current, opp = charOf(next.id), n = r.rungs.length;
    const kind = next.kind === 'boss' ? 'SHADOW LORD' : next.kind === 'rival' ? 'CORRUPTED SHADOW' : next.kind === 'mirror' ? 'CORRUPTED SHADOW' : next.kind === 'sub-boss' ? 'SUB-BOSS' : '';
    const cells = r.collapse ? Math.ceil(r.gauge / 10) : stability(r), low = r.collapse ? r.gauge >= 70 : cells <= 3;
    const faces = r.rungs.map((g, i) => '<div class="ul-face' + (i < r.rung ? ' done' : '') + (i === r.rung ? ' next' : '') + (g.kind === 'boss' ? ' boss' : '') +
      '" style="top:' + ((n - 1 - i) * PITCH) + 'px" data-rung="' + i + '"><img alt="" src="' + esc(charOf(g.id).portraitUrl) + '"></div>').join('');
    const fighter = (cls, ch, line) => '<div class="ul-fighter ' + cls + '"><div class="ul-pose"></div><div class="ul-name">' + esc(ch.name.toUpperCase()) + '</div><small>' + esc(line) + '</small></div>';
    this.root.dataset.view = 'tower'; this.root.dataset.game = me.game; this.root.classList.toggle('unstable', low); this.root.classList.remove('survival');
    music(this.app);
    this.root.innerHTML = '<div class="ul-bg"></div><div class="ul-title">' + (r.collapse ? 'RIFT COLLAPSE' : 'ULTIMATE LADDER') + '</div>' +
      fighter('ul-me', me, 'Killer Instinct' + (me.game === 2 ? ' 2' : '')) +
      '<div class="ul-slot"></div><div class="ul-column">' + faces + '</div>' +
      fighter('ul-opp', opp, KIRoster.gameTag(opp) + ' · ' + stageName(next.stageId) + ' · ' + L.LEVELS[r.difficulty > L.EXTREME ? r.difficulty : next.difficulty]) +   // Extreme+ and up: the run's level (the CPU itself is at Extreme)
      '<div class="ul-info"><b>FIGHT ' + (r.rung + 1) + ' OF ' + n + '</b>' + (kind ? '<span class="ul-kind">' + kind + '</span>' : '') + '</div>' +
      '<div class="ul-foot">' + FOOT(r) + '</div>' +
      '<div class="ul-rift' + (low ? ' low' : '') + '">' + (r.collapse ? 'RIFT INSTABILITY · ' + Math.floor(r.gauge) + '% · ' + clock(Math.round(r.fightSeconds)) : 'TIME STREAM · ' + (cells === RIFT_CELLS ? 'STABLE' : low ? 'COLLAPSING' : 'FRACTURED')) + '<div class="bar">' + Array.from({ length: RIFT_CELLS }, (_, i) => '<i' + (i < cells ? ' class="on"' : '') + '></i>').join('') + '</div></div>' +
      '<div class="ul-story">' + esc(story(r)) + '<div class="ul-press">Press '+KIInput.prompt('a','hint')+' to fight</div></div>';
    const q = (c) => this.root.querySelector(c);
    this.el = { me: q('.ul-me'), opp: q('.ul-opp'), column: q('.ul-column'), slot: q('.ul-slot'), next: q('.ul-face.next'), info: q('.ul-info'), foot: q('.ul-foot'), story: q('.ul-story') };
    // the column enters from below at the arcade's pace (4 px per 240-line frame = 18 px here) and stops with the next
    // opponent in the slot; the scroll eases out over its last stretch
    const from = 1080, to = SLOT_Y - (n - 1 - r.rung) * PITCH, scroll = Math.max(40, Math.round((from - to) / 18));
    this.anim = { t: 0, from, to, scroll, stop: 12 + scroll, oppIn: 12 + scroll + 24, done: 12 + scroll + 46, go: 12 + scroll + 46 + 120 };
    this.hold = false; this.prev = 0xFFFF; this.render();
    // start once the portraits are decoded (at most a second's wait), so the column never scrolls empty frames
    this.waiting = 60; Promise.all([...this.root.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))).then(() => { this.waiting = 0; });
  }
  // Survival's VS screen: the same sequence, with the portraits in a row along the bottom that slides one place left with
  // each win (the last few beaten crossed out, then the next opponent in the slot, then the rest of this set of 10 to its
  // boss), and the win streak and the opponents left in the set under it.
  survivalTower() {
    const r = this.run, me = r.player.char, next = r.current, opp = charOf(next.id), boss = next.kind === 'boss';
    const past = r.beaten.slice(-4), row = [...past, next, ...r.ahead], at = past.length, left = r.ahead.length + 1;
    const best = this.app.arcadeProfile?.ultimate?.().survivalBest?.[me.id] || 0, risk = r.rift?.atRisk || 0;
    const faces = row.map((g, i) => '<div class="ul-face' + (i < at ? ' done' : '') + (i === at ? ' next' : '') + (g.kind === 'boss' ? ' boss' : '') +
      '" style="left:' + (i * SV_PITCH) + 'px"><img alt="" src="' + esc(charOf(g.id).portraitUrl) + '"></div>').join('');
    const fighter = (cls, ch, line) => '<div class="ul-fighter ' + cls + '"><div class="ul-pose"></div><div class="ul-name">' + esc(ch.name.toUpperCase()) + '</div><small>' + esc(line) + '</small></div>';
    this.root.dataset.view = 'tower'; this.root.dataset.game = me.game; this.root.classList.add('survival'); this.root.classList.toggle('unstable', boss);
    music(this.app);
    this.root.innerHTML = '<div class="ul-bg"></div><div class="ul-title">SURVIVAL</div><div class="ul-crystals"></div>' +
      fighter('ul-me', me, 'Killer Instinct' + (me.game === 2 ? ' 2' : '') + (best ? ' · Best ' + best : '')) +
      '<div class="ul-slot"></div><div class="ul-column">' + faces + '</div>' +
      fighter('ul-opp', opp, KIRoster.gameTag(opp) + ' · ' + stageName(next.stageId) + ' · ' + L.SURVIVAL_LEVELS[r.level]) +
      '<div class="ul-info"><b>FIGHT ' + (r.wins + 1) + '</b>' + (boss ? '<span class="ul-kind">BOSS</span>' : '') + '</div>' +
      '<div class="ul-foot"></div>' +
      '<div class="ul-story"><span>Win streak<b>' + (r.wins-r.startWins) + '</b></span><span class="' + (boss ? 'boss' : '') + '">' + (boss ? 'Boss fight<b>last of the set</b>' : 'Opponents left<b>' + left + '</b>') + '</span>' +
      (risk ? '<span>Rift Shards at risk<b>' + risk + '</b></span>' : '') + '<div class="ul-press">Press ' + KIInput.prompt('a', 'hint') + ' to fight</div></div>';
    this.paintCrystals();
    const q = (c) => this.root.querySelector(c);
    this.el = { me: q('.ul-me'), opp: q('.ul-opp'), column: q('.ul-column'), slot: q('.ul-slot'), next: q('.ul-face.next'), info: q('.ul-info'), foot: q('.ul-foot'), story: q('.ul-story') };
    // the row slides one place left from where the last VS screen left it (the first fight: in from the right)
    const place = (i) => 960 - 50 - i * SV_PITCH, from = at ? place(at - 1) : 1920, to = place(at), scroll = Math.max(40, Math.round((from - to) / 18));
    this.anim = { x: true, t: 0, from, to, scroll, stop: 12 + scroll, oppIn: 12 + scroll + 24, done: 12 + scroll + 46, go: 12 + scroll + 46 + 120 };
    this.hold = false; this.prev = 0xFFFF; this.render();
    this.waiting = 60; Promise.all([...this.root.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))).then(() => { this.waiting = 0; });
  }
  // Survival: the Time Crystals and fragments held, along the top
  paintCrystals() {
    const r = this.run, C = KITimeCrystal, el = this.root.querySelector('.ul-crystals'); if (!el) return;
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', inventory(r));
    el.innerHTML = '<span class="tc-held">' + C.crystalSvg(66) + '×' + r.crystals + '</span><span class="tc-pieces">' +
      L.FRAGMENTS.map((_, i) => C.fragmentSvg(i, 48, !r.pieces.includes(i))).join('') + '</span>' +
      (r.crystals || r.fragments ? '<span class="ul-tc-hint">' + KIInput.prompt('start', 'hint') + ' Use</span>' : '');
  }
  render() {
    const a = this.anim, t = a.t, e = this.el, clamp = (x) => Math.max(0, Math.min(1, x)), out = (x) => 1 - Math.pow(1 - clamp(x), 3);
    this.slide = { me: Math.round(-760 * (1 - out(t / 20))), opp: Math.round(780 * (1 - out((t - a.oppIn) / 22))), oppShown: t >= a.oppIn };
    e.me.style.transform = 'translateX(' + this.slide.me + 'px)';
    e.column.style.transform = (a.x ? 'translateX(' : 'translateY(') + Math.round(a.from + (a.to - a.from) * out((t - 12) / a.scroll)) + 'px)';
    const stopped = t >= a.stop, flashing = stopped && t < a.stop + 24 && !this.app.reduceFlashing && Math.floor((t - a.stop) / 4) % 2 === 0;
    e.slot.classList.toggle('on', stopped); e.next.classList.toggle('flash', flashing); e.next.classList.toggle('lit', stopped);
    const o = out((t - a.oppIn) / 22);
    e.opp.style.transform = 'translateX(' + Math.round(780 * (1 - o)) + 'px)'; e.opp.style.opacity = String(t >= a.oppIn ? 1 : 0);
    e.info.style.opacity = e.foot.style.opacity = e.story.style.opacity = String(clamp((t - a.oppIn) / 20));
    e.story.classList.toggle('ul-prompt', t >= a.done + PROMPT_DELAY);   // the flashing Press A To Fight, a few seconds in
  }
  nameCall(ch) { const id = globalThis.KISelect?.NAMECALL?.[ch.game]?.[ch.type], p = id && this.app.sfx?.(ch.game); if (p) p.command(id, 'announcer'); }
  openMenu() {
    this.hold = true; const next = charOf(this.run.current.id);
    const sv = this.run.survival;
    this.menu = new KIMenu(this.root, sv ? 'SURVIVAL' : 'LADDER', [
      { label: 'Fight · ' + next.name, act: () => fight(this.app) },
      ...(sv ? timeItems(this.app, this.run, (title, items, back, opts) => { this.menu?.close(); this.menu = new KIMenu(this.root, title.toUpperCase(), items, { onCancel: back, ...opts }); },
        () => { this.closeMenu(); this.openMenu(); }, (result) => { this.closeMenu(); if (result === 'rewound') show(this.app); else this.paintCrystals(); }) : []),
      { label: sv ? 'Quit Survival' : 'Quit Ladder', act: () => this.confirmQuit() },
    ], { onCancel: () => this.closeMenu(), subtitle: sv ? 'Wins so far: ' + this.run.wins + ' · Health ' + percent(this.run.healthLeft) : 'The fight waits for you now. Losses so far: ' + this.run.losses + '.' });
  }
  closeMenu() { this.menu?.close(); this.menu = null; this.prev = 0xFFFF; }
  confirmQuit() {
    this.menu?.close();
    this.menu = new KIMenu(this.root, this.run.survival ? 'QUIT SURVIVAL?' : 'QUIT LADDER?', [
      { label: 'No, keep going', act: () => this.closeMenu() },
      { label: 'Yes, quit (run is lost)', act: () => this.app.toMainMenu() },
    ], { onCancel: () => this.closeMenu() });
  }
  results() {
    const r = this.run, ch = r.player.char, fresh = new Set([...(r.fresh || []), ...(r.rivalFresh ? [r.rivalSkin()] : [])]);
    const rewards = L.rewards(ch, { difficulty: r.difficulty, losses: r.losses, rival: r.rivalFinished, freeplay: r.freeplay });
    this.root.innerHTML = '<div class="ul-results"><img class="hero" alt="" src="' + esc(ch.portraitUrl) + '"><div>' + this.header('LADDER CLEARED') +
      '<div class="ul-stats">Difficulty <b>' + L.LEVELS[r.difficulty] + '</b><br>Mode <b>' + (r.collapse ? 'Rift Collapse' : r.freeplay ? 'Free Play' : '$5 Challenge') + '</b><br>Losses <b>' + r.losses + '</b><br>Time <b>' + clock(r.seconds) + '</b>' +
      (r.collapse ? '<br>Rift instability <b>' + Math.floor(r.gauge) + '%</b> (peak ' + Math.floor(r.peak) + '%)<br>Fight time <b>' + clock(Math.round(r.fightSeconds)) + '</b>' : '') + '</div>' +
      '<div class="ul-rewards">' + rewards.map((w) => '<div data-reward="' + esc(w.id) + '">' + esc(w.label) + (fresh.has(w.id) ? '<span class="new">NEW</span>' : '') + '</div>').join('') + '</div></div></div><div class="ul-side"></div>';
    this.menu = new KIMenu(this.root.querySelector('.ul-side'), '', [{ label: 'Main Menu', act: () => this.app.toMainMenu() }], { onCancel: () => this.app.toMainMenu() });
    this.app.playEffect?.('StatsLand'); music(this.app);
  }
  step(pads) {
    if (this.disposed) return;
    if (this.menu || this.view !== 'tower') { this.menu?.step(pads); return; }
    const B = KIInput.BTN, w = pads[0] | pads[1], nw = w & ~this.prev, a = this.anim; this.prev = w;
    if (nw & B.B) { if (a.t < a.done) { a.t = a.done; this.render(); } else fight(this.app); return; }
    if (nw & (B.A | B.Select | B.Start)) { this.openMenu(); return; }
    if (this.waiting > 0) { this.waiting--; return; }
    a.t++; if (a.t === a.oppIn) this.nameCall(charOf(this.run.current.id));
    this.render();
  }
  // The tower's two fighters stand in their idle stance (main animation 0), in the colour and look they fight in (the
  // player's pick; the opponent's rung colour and Shadow skin), drawn like the character select (select.js drawFighter)
  // over the ladder's backdrop, which is drawn here too (the page sits above the canvas). ul-pose boxes hold their place.
  draw() {
    const gl = this.gl; gl.begin([1920, 1080]); this.t += KIGL.ticks(this);   // real time, not one per picture (KIGL.ticks)
    if (this.view === 'tower' && this.slide && !this.disposed) {
      const r = this.run, me = r.player.char, next = r.current;
      const level = r.survival ? (r.wins % 10) / 9 : r.collapse ? Math.min(1, r.gauge / 100) : r.rung / (r.rungs.length - 1);   // Survival: wilder toward each boss
      drawPortal(gl, this.art ||= portalArt(gl, me.game), level, r.survival ? r.wins % 10 : r.rung, this.t, !!this.app.reduceFlashing);   // Rift Collapse: the portal runs wild with the instability
      const finish = r.player.finish ?? KIRoster.colorFinish(me, r.player.color);
      this.pose(0, me, r.player.color, { char: me, finish, skin: r.player.skin || null, recolor: r.player.recolor || null }, 550 + this.slide.me, 666, false, 1);
      if (this.slide.oppShown) { const opp = charOf(next.id); this.pose(1, opp, next.color, { char: opp, finish: null, skin: next.skin || null, recolor: next.recolor || null, rival: !!next.skin }, 1410 + this.slide.opp, 666, true, 1); }
    }
    gl.end();
  }
  getMeta(ch, original = !!this.app.art1x) {
    const dir = original ? ch.dir.replace('_4x', '') : ch.dir; let m = this.meta.get(dir); if (m) return m.obj;
    m = { obj: null }; this.meta.set(dir, m);
    fetch('arcade/' + dir + '/meta.json', { cache: 'no-cache' }).then((x) => x.json()).then((d) => { const main = new Map(); for (const a of d.anims) if (a.section === 'main') main.set(a.id, a.frames); m.obj = { main }; }).catch(() => { m.obj = { main: new Map() }; });
    return null;
  }
  pose(i, ch, color, pick, fx, fy, flip) {
    const gl = this.gl, SCALE = 4.5;
    if (ch.model) {
      this.models ||= []; let model = this.models[i];
      if (!model || model.character !== ch) { model?.release(); model = this.models[i] = KIModelFighter.create(gl, ch, 0, this.app.tex, true); model.ready.catch(() => {}); }
      model.setColor(color); model.draw({ animation: 0, time: this.t / 60 }, fx, fy, SCALE, flip); return;
    }
    const original = this.app.originalArt ? this.app.originalArt(ch, color) : !!this.app.art1x;   // per fighter (main.js)
    const m = this.getMeta(ch, original); if (!m) return;
    const frames = (m.main.get(0) || []).filter((g) => g && g.file && g.w); if (!frames.length) return;
    const costume = KIRoster.colorBase(ch, color), artScale = original ? 1 : 4, base = original ? ch.dir.replace('_4x', '') : ch.dir, dir = original ? ch.costumeDir(costume).replace('_4x', '') : ch.costumeDir(costume);
    for (const g of frames) this.tex.get('arcade/' + (g.blend === 'add' ? base : dir) + '/' + g.file);   // the whole stance, so it animates without gaps
    const g = frames[Math.floor(this.t / 5) % frames.length];
    let tex = this.tex.get('arcade/' + (g.blend === 'add' ? base : dir) + '/' + g.file);
    if (tex === false && costume) tex = this.tex.get('arcade/' + base + '/' + g.file);
    if (!tex) return;
    const k = SCALE / artScale, w = tex.w * k, h = tex.h * k, left = flip ? fx - (tex.w / artScale - g.x) * SCALE : fx - g.x * SCALE, top = fy - (tex.h / artScale - g.y) * SCALE;
    const look = KICosmetics.appearance(pick, this.app.metaProfile), fxs = this.fx ||= {};
    if (look.skin) KICosmetics.haze(gl, (fxs.aura ||= KICosmetics.auraTexture(gl)), left, top, w, h, this.t, this.app.reduceFlashing, false, look.skin);
    gl.draw(tex, left, top, w, h, { flip, add: g.blend === 'add', filter: true, ...look });
    if (look.skin) KICosmetics.haze(gl, fxs.aura, left, top, w, h, this.t, this.app.reduceFlashing, true, look.skin);
    gl.mode(false);
  }
  releaseTextures() { this.disposed = true; this.menu?.close(); this.menu = null; this.models?.forEach((m) => m?.release()); this.models = null; freeArt(this.gl, this.art); this.art = null; }
}

// The ladder screens' own theme (audio/MX_Ladder.ogg; Rift Collapse: audio/MX_RiftCollapse.ogg); keeps playing across tower / menu / results, stops when a
// fight starts (KINativeTest stops all music) or the player leaves. Silent if the file is missing.
const themeOf = (app) => app.ladderRun?.collapse ? 'RiftCollapse' : 'UltimateLadder';
function music(app) { const name = themeOf(app); if (!app.customPlaying?.(name)) app.playCustom?.(name, null, { fade: 0.5 }); }
// Rival challenge banner over the post-match menu: its own glowing panel above the Victory / Ladder Cleared box, with
// the unlock fanfare (audio/MX_Award.ogg) once per match result.
function challenge(screen) {
  const c = screen.rivalChallenge; if (!c) return;
  rewardPanel(screen, c, 'CHALLENGE COMPLETED', 'Beat your rival with a finisher',
    c.fresh ? 'Unlocked <b>' + esc(c.name) + '</b> shadow skin!' : esc(c.name) + ' shadow skin already unlocked');
}
function rewardPanel(screen, reward, HEAD, subtitle, body) {
  const box = screen.menu?.el; if (!box) return; style();
  box.classList.add('ul-has-challenge');
  const el = document.createElement('div'); el.className = 'ul-challenge' + (reward.fresh ? '' : ' old');
  const STEP = 0.07, LIGHTS = 0.45, first = !reward.played;   // s per letter; chase starts after the pop-in
  const letters = [...HEAD].map((ch, i) => '<span style="--d:' + (LIGHTS + i * STEP).toFixed(2) + 's">' + esc(ch) + '</span>').join('');
  el.style.setProperty('--step', STEP + 's'); el.style.setProperty('--t', (LIGHTS + HEAD.length * STEP + 0.1).toFixed(2) + 's');
  el.innerHTML = '<div class="ul-ch-head' + (first ? ' seq' : '') + '">' + (first ? letters : esc(HEAD)) + '</div>' +
    (subtitle ? '<div class="ul-ch-sub">' + esc(subtitle) + '</div>' : '') + '<div class="ul-ch-body">' + body + '</div>';
  box.insertBefore(el, box.firstChild);
  if (first) { reward.played = true; screen.app.playEffect?.('Unlock'); confetti(screen.root, [0, (LIGHTS + HEAD.length * STEP + 0.1) * 1000]); }
  return el;
}
// Ultratech Labs White keycard (Ultimate Ladder clear as Fulgore, newly earned): its panel under the challenge banner
// (js/ui/keycard-award.js), sound once; after the rival fanfare when both play.
function keycard(screen) {
  const run = screen.app.ladderRun, box = screen.menu?.el; if (!box || !run?.fresh?.includes('labkey:white') || !globalThis.KIKeycardAward) return;
  box.classList.add('ul-has-challenge'); const first = !run.keycardPlayed; run.keycardPlayed = true;
  KIKeycardAward.insert(screen.app, box, 'white', { sound: false });
  if (first) { const late = screen.rivalChallenge && !screen.rivalChallenge.played; setTimeout(() => screen.app.playEffect?.(KIKeycardAward.SOUND), late ? 2200 : 0); if (!late) confetti(screen.root, [0]); }
}
// Confetti over the post-match screen: a burst from each bottom corner (and a shower from the top) at each time in
// bursts (ms). Its own canvas; removed when it has all fallen or the screen goes away.
function confetti(root, bursts) {
  style();
  const W = root.offsetWidth || 1920, H = root.offsetHeight || 1080, cv = document.createElement('canvas'); cv.className = 'ul-confetti';
  cv.width = W; cv.height = H; cv.style.width = W + 'px'; cv.style.height = H + 'px'; root.appendChild(cv);
  const g = cv.getContext('2d'), COLORS = ['#ffcf5a', '#ffe27a', '#ff7a1c', '#7dffb0', '#ff3b3b', '#5ad1ff', '#ffffff', '#c86bff'], bits = [], rnd = (a, b) => a + Math.random() * (b - a);
  const add = (x, y, angle, spread, speed, n) => { for (let i = 0; i < n; i++) { const a = angle + rnd(-spread, spread), v = speed * rnd(.55, 1.1);
    bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: rnd(8, 16), h: rnd(5, 10), r: rnd(0, 6.3), vr: rnd(-.3, .3), sway: rnd(0, 6.3), c: COLORS[i % COLORS.length], life: 0 }); } };
  const burst = () => { add(0, H, -1.05, .3, 34, 90); add(W, H, -Math.PI + 1.05, .3, 34, 90); for (let i = 0; i < 70; i++) add(rnd(0, W), rnd(-200, -20), Math.PI / 2, .4, 3, 1); };
  const timers = bursts.map((ms) => setTimeout(burst, ms)); const t0 = performance.now(); let last = t0, started = false;
  const frame = (now) => {
    if (!cv.isConnected) { timers.forEach(clearTimeout); return; }
    const k = Math.min(3, (now - last) / 16.7); last = now; g.clearRect(0, 0, W, H);
    for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i];
      b.vy += .55 * k; b.vx *= Math.pow(.985, k); if (b.vy > 6) b.vy = 6; b.sway += .12 * k; b.x += (b.vx + Math.sin(b.sway) * 1.6) * k; b.y += b.vy * k; b.r += b.vr * k; b.life += k;
      if (b.y > H + 40) { bits.splice(i, 1); continue; }
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.scale(1, Math.cos(b.sway * 1.3)); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore(); }
    if (bits.length) started = true;
    if (started && !bits.length && now - t0 > bursts[bursts.length - 1] + 500) { cv.remove(); return; }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
function leave(app) { const s = app.screen; s?.leave?.(); s?.releaseTextures?.(); }
function show(app, view) { leave(app); app.screen = new LadderScreen(app, app.ladderRun, view); if (!view || view === 'tower') globalThis.KIRift?.tower(app, app.screen); return app.screen; }   // Rift Invasions (js/netplay/rift.js): the run's rift and Rift Shard
// Character select finished (single player): a fresh run with the ladder menu's settings (PLAY > ARCADE LADDERS >
// ULTIMATE LADDER: difficulty, free play or the $5 Challenge; KIArcadeProfile ultimate()).
function start(app, pick) {
  app.selectMusicEnd?.();   // the select theme gives way to the ladder's
  const p = pick[0], u0 = app.arcadeProfile.ultimate();
  // a saved level above Extreme that is no longer open (Developer unlocks switched off) plays at Extreme
  const u = app.metaProfile?.ultimateLevelOpen(u0.difficulty) === false ? { ...u0, difficulty: Math.min(L.EXTREME, u0.difficulty) } : u0;
  if (app.ultimateLadderMode==='survival') { app.ladderRun = new L.Survival({ char: p.char, color: p.color, finish: p.finish || null, skin: p.skin || null, recolor: p.recolor || null, empowered: !!p.empowered }, { difficulty:u.survivalStart,unlocked:u.survivalUnlocked }); return show(app); }
  app.ladderRun = new (app.ultimateLadderMode==='collapse' ? L.Collapse : L.Run)({ char: p.char, color: p.color, finish: p.finish || null, skin: p.skin || null, recolor: p.recolor || null, empowered: !!p.empowered }, { difficulty: u.difficulty, freeplay: u.freeplay, cash: KIArcadeProfile.CASH });
  app.ladderRun.finisherRule = !!u.finisherRule;   // Challenge: Ultra or Ultimate Only
  return show(app);
}
function fight(app, { hidden = false } = {}) {
  const run = app.ladderRun; if (!run?.current) return;
  leave(app);
  // the ladder theme carries on, unbroken, through the fight's loading screen (in place of the 2013 loading ambience)
  // and stops once the fight is loaded
  app.keepMusic = true; let screen;
  try { screen = app.screen = new KINativeTest(app, hidden ? run.hiddenPick() : run.pick()); } finally { app.keepMusic = false; }
  if (hidden) screen.hiddenSpinal = true;
  if (run.collapse) screen.ladderTick = () => collapseTick(screen, run);   // Rift Collapse: the instability gauge
  else if (run.current.skullRoom) screen.onSkullSecret = () => challenger(app, screen);
  app.loadingMusicOwner = screen; music(app);
  screen.ready.then(() => {
    if (app.loadingMusicOwner === screen) app.loadingMusicOwner = null;
    if (app.screen !== screen) return;
    if (app.customPlaying?.(themeOf(app))) app.stopCustom();
    if (!screen.loadError) { screen.playMatch(); if (run.survival) carryHealth(screen, run); }
  });
  return screen;
}
// The rival fight in the Skull Room, interrupted (Select while the eyes show): A NEW CHALLENGER APPROACHES, Spinal's
// laugh, then the hidden fight (Run.hiddenPick). Finding him is a victory in itself: win or lose, the rival rung is
// cleared and the run goes on to Eyedol. One chance only: no rematch, and a loss is not counted.
const DEV_HINT = 'Press Start 13 times on the code menu, select CEO. Season 2 of KI2013 introduced a new robo-CEO. What was her name again?';
function challenger(app, screen) {
  screen.music?.stop?.(); app.stopCustom?.();
  const card = document.createElement('div'); card.className = 'ul-challenger' + (app.reduceFlashing ? ' steady' : ''); card.setAttribute('role', 'alert');
  card.innerHTML = '<div class="a">A NEW CHALLENGER</div><div class="b">APPROACHES</div>'; screen.root.appendChild(card);
  app.sfxReady?.(1).then((p) => p?.command(0x1568, 'announcer')).catch(() => {});
  setTimeout(() => { if (app.screen === screen) fight(app, { hidden: true }); }, 4200);
}
// the hidden fight's end: a win reveals the Developer Options hint (kept in Unlockable Content > Characters)
// Rift Collapse (KIUltimateLadder.Collapse): every live fight frame the rift's instability rises; each combo you finish
// (2+ hits; more for a manual link) and each Combo Breaker you land pulls it back, shown on a gauge at the foot of the screen.
// Full: the run ends there and then.
const pct = (n) => (Math.round(n * 10) / 10) + '%';
function collapseTick(screen, run) {
  const w = screen.world; if (!w || screen.ladderOutcome !== undefined || run.collapsed) return;
  const st = screen.collapseState ||= { combos: 0, manual: 0, breaker: null };
  const live = w.match.phase === 'fight' && !w.match.paused && !w.sceneState?.finisher && !w.sceneState?.ultra;
  if (live && run.fill(1 / 60)) { paintGauge(screen, run); return collapsed(screen, run); }
  const s = w.stats?.sides?.[0];
  if (s) {
    if (s.combos < st.combos) Object.assign(st, { combos: s.combos, manual: s.manual });   // stats reset (a new round)
    if (s.combos > st.combos) {
      const hits = w.stats.lastCombo?.[0]?.hits || 2, manual = s.manual > st.manual;
      const off = run.drain(L.GAUGE.combo(hits) + (manual ? L.GAUGE.manual : 0));
      if (off) gaugePop(screen, hits + ' hit' + (manual ? ' manual' : '') + ' combo −' + pct(off));
      Object.assign(st, { combos: s.combos, manual: s.manual });
    }
  }
  const b = w.sceneState?.breakers?.[0];
  if (b && b.serial !== st.breaker) { st.breaker = b.serial; const off = run.drain(L.GAUGE.breaker); if (off) gaugePop(screen, 'Combo Breaker −' + pct(off)); }
  if (screen.t % 6 === 0 || !screen.gaugeEl) paintGauge(screen, run);
}
function paintGauge(screen, run) {
  if (!screen.root) return;
  if (!screen.gaugeEl?.isConnected) { style(); const el = screen.gaugeEl = document.createElement('div'); el.className = 'ul-gauge'; el.setAttribute('role', 'meter'); el.setAttribute('aria-label', 'Rift instability');
    el.innerHTML = '<span class="label"></span><div class="track"><div class="fill"></div></div>'; screen.root.appendChild(el); }
  const g = run.gauge, el = screen.gaugeEl; el.classList.toggle('low', g >= 70);
  el.querySelector('.label').textContent = 'RIFT INSTABILITY:'; el.querySelector('.fill').style.width = g.toFixed(1) + '%'; el.setAttribute('aria-valuenow', String(Math.floor(g)));
}
function gaugePop(screen, text) {
  if (!screen.gaugeEl) return; screen.gaugeEl.querySelector('.pop')?.remove();
  const p = document.createElement('div'); p.className = 'pop'; p.textContent = text; screen.gaugeEl.appendChild(p); setTimeout(() => p.remove(), 1700);
}
function collapsed(screen, run) {
  const app = screen.app; screen.ladderOutcome = 'collapsed'; screen.world.match.paused = true; run.finishedAt = Date.now();
  if (!run.riftSettled) { run.riftSettled = true; globalThis.KIRift?.ladderResult(run, 'collapsed'); }   // the run's Rift Shards at risk are lost
  screen.showMenu('The Rift Collapses', [{ label: 'New Run', act: () => app.toUltimateLadder() }, { label: 'Main Menu', act: () => app.toMainMenu() }], null,
    { cls: 'nt-match-options', subtitle: 'The instability reached 100% in fight ' + (run.rung + 1) + ' of ' + run.rungs.length + ', and both worlds fell into the rift. Fight time ' + clock(Math.round(run.fightSeconds)) + '.' + (run.riftLost ? ' ' + run.riftLost + ' Rift Shards at risk were lost.' : '') });
}
const gaugeLine = (run) => run.collapse ? ' · Rift instability ' + Math.floor(run.gauge) + '%' : '';
function hiddenOver(screen) {
  const app = screen.app, run = app.ladderRun, won = screen.world.match.winner === 0; screen.world.match.paused = true;
  if (screen.ladderOutcome === undefined) { screen.ladderOutcome = run.result(0, Date.now(), { finished: false }); if (won) app.metaProfile.unlock('secret:devHint'); }
  const next = [{ label: 'Next Opponent', act: () => show(app) }];
  if (won) {
    screen.showMenu('Hidden Spinal Defeated', next, null, { cls: 'nt-match-options' });
    const reward = screen.spinalCodeReward ||= { fresh: true };
    const panel = rewardPanel(screen, reward, 'DEVELOPER TRIAL', '', '');
    if (panel) KIMenu.promptCopy(panel.querySelector('.ul-ch-body'), DEV_HINT);
  }
  else screen.showMenu('Spinal Prevails', next, null, { cls: 'nt-match-options', subtitle: 'The shadow sinks back into the dark, and the way past your rival lies open. Fight ' + run.rung + ' of ' + run.rungs.length + ' cleared.' });
}
// KINativeTest.matchOptions in a ladder match: count the result once per match, then offer the next step.
// Survival: the player's bar and health from the last fight (none before the first)
function carryHealth(screen, run) { const a = screen.actors?.[0]; if (!a) return; run.beginFight(run.health||{bar:a.read(0x8F),hp:a.read(0x54,2)}); if (run.health) { a.write(0x8F, 1, run.health.bar); a.write(0x54, 2, run.health.hp); } }
const percent = (n) => Math.round(n * 100) + '%';
const inventory = (run) => run.crystals + (run.crystals === 1 ? ' Time Crystal' : ' Time Crystals') + ' · ' + run.fragments + ' of 5 fragments';
// The rows that spend Survival's Time Crystals and fragments, before and after a match. open(title, items, back, opts)
// shows a menu in their place, back() returns to the first one, done(result) follows a use.
function timeItems(app, run, open, back, done) {
  const use = (result, spent, from) => { app.playEffect?.('Unlock'); done(result); timeNote(app, run, result, spent, from); };
  const items = [];
  if (run.crystals) items.push({ label: 'Use Time Crystal · +1 Health Bar', act: () => { const from = run.healthLeft; if (run.useCrystal()) use('healed', null, from); else timeNote(app, run, 'full'); } });
  if (run.fragments) items.push({ label: 'Use Fragments', act: () => {
    const chosen = new Set(), list = () => [...chosen].sort();
    const odds = (o) => 'Health ' + percent(1 - o.rewind) + ' · Back a match ' + percent(o.rewind);
    const rows = [...run.pieces].sort().map((i) => ({ html: true, act: () => { if (!chosen.delete(i)) chosen.add(i); },
      label: () => '<span class="tc-row"><span class="tc-box">' + (chosen.has(i) ? '✓' : '') + '</span><span class="tc-ico">' + KITimeCrystal.fragmentSvg(i, 40) + '</span><span>' + L.FRAGMENTS[i].name + '</span><span class="tc-odds">' + odds(run.fragmentOdds([i])) + '</span></span>' }));
    open('Use Fragments', [...rows,
      { label: () => { const o = run.fragmentOdds(list()); return chosen.size ? 'Spend ' + chosen.size + ' · ' + odds(o) : 'Choose pieces to spend'; }, act: () => {
        const spent = list(), from = run.healthLeft, result = run.useFragments(spent);
        if (result) use(result, spent, from); else timeNote(app, run, 'none');
      } },
      { label: 'Back', act: back }], back, { cls: 'nt-match-options', subtitle: 'Every piece you add makes health likelier and heals more' });
  } });
  return items;
}
// a fragment earned by this win: it slots into its place in the crystal, and the fifth makes it whole. Once per match.
// It plays whatever the system's motion setting (as the VS stickers do); Reduce Flashing drops the bright flash.
// What a use did, in the fragment pop-up's box: the pieces spent, then the health bar filling or who you went back to.
// Over a post-match menu it heads the column; anywhere else it floats near the top of the screen and fades.
// spent: FRAGMENTS indexes, [] for the free roll, null for a crystal. result 'full' / 'none': nothing was spent.
function timeNote(app, run, result, spent = null, from = 1) {
  const screen = app.screen; if (!screen?.root) return; style();
  screen.root.querySelectorAll('.tc-note').forEach((n) => n.remove());
  const refused = result === 'full' || result === 'none', box = !refused && screen.menu?.el?.classList.contains('sv-over') ? screen.menu.el : null, C = KITimeCrystal;
  const head = { rewound: 'TIME REVERSED', restored: 'FULLY RESTORED', healed: 'HEALTH RESTORED', full: 'HEALTH ALREADY FULL', none: 'CHOOSE A FRAGMENT' }[result];
  const icons = result === 'none' ? L.FRAGMENTS.map((_, i) => C.fragmentSvg(i, 56, !run.pieces.includes(i))).join('') : spent?.length ? spent.map((i) => C.fragmentSvg(i, spent.length > 2 ? 64 : 100)).join('') : C.crystalSvg(120);
  const el = document.createElement('div'); el.className = 'tc-pop tc-note' + (box ? '' : ' float'); el.setAttribute('role', 'status');
  const back = result === 'rewound' ? charOf(run.current.id) : null;
  el.innerHTML = '<div class="tc-icons">' + icons + '</div><div class="tc-body"><div class="tc-head">' + head + '</div>' +
    (back ? '<div class="tc-line">Fight ' + (run.wins + 1) + ' · ' + esc(back.name.toUpperCase()) + '</div>' : result === 'none' ? '' : healthBar(run.healthLeft, from)) + '</div>' + (back ? face(back) : '');
  if (box) box.insertBefore(el, box.firstChild); else { screen.root.appendChild(el); setTimeout(() => el.remove(), 3900); }
}
const face = (ch) => '<div class="ul-face"><img alt="" src="' + esc(ch.portraitUrl) + '"></div>';
// both life bars as one gauge, split in the middle; from: where the fill starts
const healthBar = (left, from = left) => '<div class="sv-hp" role="img" aria-label="Health ' + percent(left) + '"><i style="width:' + percent(left) + ';--from:' + percent(from) + '"></i></div>';
// Survival's post-match picture, above the menu: who time travel would take you back to, you, and who is next; then what
// you hold and the Rift Shards at stake (with the boss who banks them)
function survivalPath(screen, run, { bag = true } = {}) {
  const box = screen.menu?.el; if (!box) return; style(); box.classList.add('ul-has-challenge', 'sv-over');
  const lost = screen.ladderOutcome === 'over', prev = run.canRewind ? charOf(run.attempts.get(run.wins - 1).opponent.id) : null, next = charOf(run.current.id), boss = run.current.kind === 'boss';
  const canGoBack = run.fragments > 0 || run.canRoll(), name = (ch) => '<div class="sv-name">' + esc(ch.name.toUpperCase()) + '</div>';
  const stop = (cls, tag, ch, foot) => '<div class="sv-stop ' + cls + '"><div class="sv-tag">' + tag + '</div>' + face(ch) + foot + '</div>';
  const way = (back) => '<div class="sv-way' + (back && !canGoBack ? ' off' : '') + '"><svg viewBox="0 0 120 30" aria-hidden="true"' + (back ? '' : ' style="transform:scaleX(-1)"') + '><path d="M20 15H118" stroke="' + (back ? '#79e6f0' : '#ffcf5a') + '" stroke-width="5" fill="none"' + (back ? ' stroke-dasharray="12 8"' : '') + '/><path d="M2 15L24 3V27Z" fill="' + (back ? '#79e6f0' : '#ffcf5a') + '"/></svg></div>';
  let html = '';
  if (!lost || canGoBack || run.crystals) html += '<div class="sv-path">' + (prev ? stop('back' + (canGoBack ? '' : ' off'), 'TIME TRAVEL', prev, name(prev)) + way(true) : '') +
    stop('here', 'YOU ARE HERE', run.player.char, healthBar(run.healthLeft)) + way(false) +
    stop('next' + (boss ? ' boss' : ''), lost ? 'FIGHT AGAIN' : boss ? 'NEXT · BOSS' : 'NEXT', next, name(next)) + '</div>';
  if (bag) {
    const C = KITimeCrystal, K = globalThis.KIRift, risk = run.rift?.atRisk || 0, n = lost ? run.riftLost || 0 : run.riftBanked || risk, end = [run.current, ...run.ahead].find((g) => g.kind === 'boss');
    const look = n >= 100 ? 9 : n >= 40 ? 6 : n >= 15 ? 3 : 1;   // as the ladder's badge (js/netplay/rift.js tier)
    html += '<div class="sv-bag"><div class="sv-time" role="img" aria-label="' + inventory(run) + '">' + C.crystalSvg(58) + '×' + run.crystals + '<span style="width:10px"></span>' + L.FRAGMENTS.map((_, i) => C.fragmentSvg(i, 42, !run.pieces.includes(i))).join('') + '</div>' +
      (n && K?.shardSvg ? '<div class="sv-rift' + (lost ? ' lost' : '') + '">' + K.shardSvg(look, 54) + '<b>' + n + '</b><small>' + (lost ? 'LOST' : run.riftBanked ? 'BANKED' : 'AT RISK') + '</small>' +
        (!lost && !run.riftBanked && end ? '<span aria-hidden="true">→</span><img alt="Banked by beating ' + esc(charOf(end.id).name) + '" src="' + esc(charOf(end.id).portraitUrl) + '">' : '') + '</div>' : '') + '</div>';
  }
  const at = document.createElement('div'); at.innerHTML = html; box.prepend(...at.childNodes);
}
function fragmentPop(screen, run) {
  const award = run.award, box = screen.menu?.el; if (!award || !box) return; run.award = null; style();
  const C = KITimeCrystal, f = L.FRAGMENTS[award.piece], held = award.crystal ? [0, 1, 2, 3, 4] : run.pieces, el = document.createElement('div');
  el.className = 'tc-pop' + (award.crystal ? ' whole' : '') + (screen.app.reduceFlashing ? ' steady' : ''); el.setAttribute('role', 'status');
  const art = (svg, cls) => svg.replace('<svg ', '<svg class="' + cls + '" ');
  el.innerHTML = '<div class="tc-art">' + art(C.progressSvg(held, 220, award.piece), 'tc-build') + (award.crystal ? art(C.crystalSvg(220), 'tc-full') : '') + '</div><div>' +
    '<div class="tc-head">' + (award.crystal ? 'TIME CRYSTAL COMPLETE' : 'TIME CRYSTAL FRAGMENT') + '</div><div class="tc-name">' + f.name + '</div><div class="tc-line">' +
    (award.crystal ? 'Restores a full bar of health. You hold ' + run.crystals + '.' : run.fragments + ' of 5 pieces') + '</div>' +
    (award.crystal ? '' : '<div class="tc-line">Alone: ' + percent(f.rewind) + ' back a match, ' + percent(1 - f.rewind) + ' health</div>') + '</div>';
  box.classList.add('ul-has-challenge'); box.insertBefore(el, box.firstChild);
  screen.app.playEffect?.('Unlock'); if (award.crystal) confetti(screen.root, [1250]);
}
function survivalOver(screen) {
  const app = screen.app, run = app.ladderRun, a = screen.actors[0];
  if (screen.ladderOutcome === undefined) {
    const won = screen.world.match.winner === 0;
    const boss=run.current.kind==='boss',level=run.level;
    run.health={bar:a.read(0x8F),hp:a.read(0x54,2)};
    screen.ladderOutcome=run.result(won?0:1);
    if(!won||run.lastNewWin)globalThis.KIRift?.ladderResult(run,screen.ladderOutcome);
    if(won&&boss&&level<7&&app.arcadeProfile.ultimate().survivalUnlocked<=level){
      app.arcadeProfile.setUltimate({survivalUnlocked:level+1});
      app.toast?.(L.SURVIVAL_LEVELS[level+1]+' Survival unlocked');
    }
    if (screen.ladderOutcome === 'over') { const id = run.player.char.id, u = app.arcadeProfile.ultimate(), best = u.survivalBest[id] || 0; run.best = Math.max(best, run.highest); run.newBest = run.highest > best;
      if (run.newBest) app.arcadeProfile.setUltimate({ survivalBest: { ...u.survivalBest, [id]: run.highest } }); }
  }
  screen.world.match.paused = true;
  const quit = { label: 'Quit Survival', act: () => screen.showMenu('Quit Survival?', [{ label: 'No', act: () => survivalOver(screen) }, { label: 'Yes, quit (run is lost)', act: () => app.toMainMenu() }], () => survivalOver(screen), { cls: 'nt-match-options' }) };
  const roll=(label,after)=>({label,act:()=>{const from=run.healthLeft,result=run.roll();if(!result)return;after(result);timeNote(app,run,result,[],from);}});
  // after a win, healing stays on this menu; going back, or any use after a loss, returns to the VS screen
  const time=timeItems(app,run,(title,items,back,opts)=>{screen.showMenu(title,items,back,{...opts,pauseSide:undefined});survivalPath(screen,run,{bag:false});},()=>survivalOver(screen),result=>result==='rewound'||screen.ladderOutcome==='over'?show(app):survivalOver(screen));
  if (screen.ladderOutcome === 'won') screen.showMenu('Victory',[
    {label:'Next Opponent',act:()=>show(app)},
    ...time,
    quit
  ],null,{cls:'nt-match-options'});
  else screen.showMenu('Survival Over', [...(run.canRoll()?[roll('Free Time Roll',()=>show(app))]:[]), ...time, { label: 'New Run', act: () => app.toUltimateLadder() }, { label: 'Main Menu', act: () => app.toMainMenu() }], null, { cls: 'nt-match-options', subtitle: run.wins + (run.wins === 1 ? ' win' : ' wins') + ' with ' + run.player.char.name.toUpperCase() + ' · ' + (run.newBest ? 'New best!' : 'Best ' + run.best) + ' · ' + clock(run.seconds) });
  survivalPath(screen,run);
  if(screen.ladderOutcome==='won')fragmentPop(screen,run);
}
// Cinematics between fights: each [game, spec] in turn through the arcade ending player (KIEnding, Start skips one),
// then then(). A boss's death plays when you beat them: Eyedol's Colosseum version (KI1 list B, 8803DBB0; Classic
// players mostly see the Bridge one), Gargos's movie 1B. Clearing the ladder adds the player's own ending.
// The Christmas-timeline fighters' ending (they have no arcade ending): in the Ultratech Christmas Workshop, holding a
// wrapped present (built here, placed between the wrists every frame), "Christmas is saved!" to the workshop's jingle
// bells (its Round 2 cue, once). It ends with the cue; A / Start skip after a second.
const SANTA_END = {
  ultimate_santa_jago1: { key: 'custom:901:0', progress: 0.5 },
  ultimate_santa_jago: { key: 'custom:901:0', progress: 0.5 },   // the two-handed sack hold, mid-move
  ultimate_santa_orchid: { key: 'main:104:0', progress: 1, hand: 1, turn: -108, scale: 4.3 },   // her victory pose, turned to the camera, the present hoisted overhead in her raised hand
};
class SantaEnding {
  constructor(app, ch, color, onDone) {
    style(); this.app = app; this.gl = app.gl; this.ch = ch; this.onDone = onDone; this.t = 0; this.end = 600; this.menuInput = true; this.prev = ~0;
    app.ui.innerHTML = ''; app.perf.el.hidden = true; app.stopCustom?.();
    this.root = document.createElement('div'); this.root.className = 'ul-santa'; this.root.innerHTML = '<div class="ul-santa-text">Christmas is saved!</div>'; app.ui.appendChild(this.root);
    this.model = KIModelFighter.create(this.gl, ch, color, app.tex); this.model.ready.then((m) => { if (!this.disposed) { if(ch.model.sprites)this.ready=true;else this.present(m); } }).catch(() => {});
    this.snow = Array.from({ length: 90 }, () => ({ x: Math.random() * 1920, y: Math.random() * 1080, r: 2 + Math.random() * 5, v: .6 + Math.random() * 1.4, ph: Math.random() * 6.28 }));
    const ctx = app.audio?.();
    // the release ships the .ogg (the .wav is the local master)
    this.workshop = KINativeStageCatalog.find(stage => stage.id === L.WORKSHOP);
    const cue = this.workshop?.root + 'Audio/Extras/Round_2/CST7_Round_2_03', get = (ext) => fetch(encodeURI(cue + ext)).then((r) => r.ok ? r.arrayBuffer() : Promise.reject());
    if (ctx && this.workshop) get('.ogg').catch(() => get('.wav')).then((b) => ctx.decodeAudioData(b)).then((buffer) => {
      if (this.disposed) return; const s = this.source = ctx.createBufferSource(); s.buffer = buffer; s.connect(app.musicBus?.() || (globalThis.KIAudioBus?.ctx === ctx ? KIAudioBus.game : ctx.destination)); s.start();
      this.end = this.t + Math.round(buffer.duration * 60) + 30;
    }).catch(() => {});
  }
  // a wrapped present: red box, gold ribbons both ways, a two-loop bow. Held between both wrists, or (pose.hand: 0 left,
  // 1 right) balanced on top of one raised hand
  present(m) {
    const T = m.THREE, g = this.gift = new T.Group(), box = new T.MeshStandardMaterial({ color: 0xc8102e, roughness: .45 }), gold = new T.MeshStandardMaterial({ color: 0xffc83d, roughness: .3, metalness: .6 });
    g.add(new T.Mesh(new T.BoxGeometry(1, .8, .8), box));
    g.add(new T.Mesh(new T.BoxGeometry(1.02, .82, .14), gold), new T.Mesh(new T.BoxGeometry(.14, .82, .82), gold));
    for (const s of [-1, 1]) { const loop = new T.Mesh(new T.TorusGeometry(.17, .045, 8, 20), gold); loop.position.set(s * .15, .5, 0); loop.rotation.set(0, Math.PI / 2, s * .6); g.add(loop); }
    const turn = SANTA_END[this.ch.id]?.turn; if (turn) m.model.rotation.y += turn * Math.PI / 180;
    m.scene.add(g); this.wrists = ['bind_left_wrist', 'bind_right_wrist'].map((n) => m.model.getObjectByName(n));
    const pose = m.pose.bind(m), a = new T.Vector3(), b = new T.Vector3();
    m.pose = (state) => {
      pose(state); if (!this.wrists.every(Boolean)) { g.visible = false; return; }
      m.model.updateMatrixWorld(true); this.wrists[0].getWorldPosition(a); this.wrists[1].getWorldPosition(b);
      const hand = (this.posing || SANTA_END[this.ch.id])?.hand;
      if (hand != null) { const size = .42; g.position.copy(hand ? b : a); g.position.y += size * .3; g.scale.setScalar(size); g.rotation.y = .35; return; }
      const size = Math.max(.4, Math.min(.6, a.distanceTo(b) * 1.1));
      g.position.copy(a).add(b).multiplyScalar(.5); g.position.y -= size * .3; g.position.z += size * .15; g.scale.setScalar(size); g.rotation.y = .35;
    };
    this.ready = true;
  }
  step(pads) {
    this.t++; const B = KIInput.BTN, w = pads[0] | pads[1], nw = w & ~this.prev; this.prev = w;
    if (this.t === 45) this.root.classList.add('on');
    if (this.t >= this.end || (this.t > 60 && nw & (B.A | B.B | B.START))) this.finish();
  }
  finish() { if (this.done) return; this.done = true; this.onDone?.(); }
  draw() {
    const gl = this.gl; gl.begin([1920, 1080]);
    const bg = this.workshop?.thumbUrl && this.app.tex.get(this.workshop.thumbUrl);
    if (bg) gl.draw(bg, 0, 0, 1920, 1080, { filter: true, tint: [.7, .7, .75, 1] }); else gl.rect(0, 0, 1920, 1080, [.05, .08, .12, 1]);
    if (this.ready) { const p = this.posing || SANTA_END[this.ch.id] || { key: 'main:0:0', time: 0 }; this.model.draw({ ...p, tick: this.t }, 960, 990, p.scale || 5.2, false); }
    gl.mode(true); const k = KIGL.ticks(this);
    for (const f of this.snow) { f.y += f.v * k * (this.app.reduceFlashing ? .6 : 1); f.ph += .02 * k; if (f.y > 1090) { f.y = -10; f.x = Math.random() * 1920; }
      gl.draw(gl.roundParticle(), f.x + Math.sin(f.ph) * 12 - f.r, f.y - f.r, f.r * 2, f.r * 2, { tint: [1, 1, 1, .8], add: true }); }
    gl.mode(false); gl.end();
  }
  releaseTextures() { this.disposed = true; try { this.source?.stop(); } catch (e) {} this.source?.disconnect(); this.model?.release(); this.model = null; this.root?.remove(); }
}
function cinema(app, list, then) {
  const [next, ...rest] = list; if (!next) return then();
  const after = () => cinema(app, rest, then);
  leave(app); app.screen = typeof next === 'function' ? next(after) : new KIEnding(app, next[0], next[1], after);
}
function bossDeath(rung) { return rung?.kind !== 'boss' ? null : rung.id === 'ki1_eyedol' ? [1, { part: 'eyedol', list: 'B' }] : [2, { part: 'gargos' }]; }
// The player's ending (the slot unlocked by the clear). KI2's story branches on the run's finishers (Run.ki2Flags);
// that version is opened in the Videos gallery too.
function playerEnding(app, run) {
  const ch = run.player.char;
  if (L.SANTA_RIVALS[ch.id]) return (done) => new SantaEnding(app, ch, run.player.color, done);
  const slot = L.endingSlot(ch); if (!slot) return null;
  if (ch.game === 1) return [1, slot];
  const flags = run.ki2Flags(); app.metaProfile.addVariant?.(slot, Object.entries(flags).reduce((m, [f, v]) => v ? m | 1 << f : m, 0));
  return [2, { slot, part: 'ending', flags }];
}
function matchOver(screen) {
  const app = screen.app, run = app.ladderRun;
  if (screen.hiddenSpinal) return hiddenOver(screen);
  if (screen.riftCpu) return globalThis.KIRift.cpuOver(screen);   // a CPU rift invader (js/netplay/rift.js)
  if (run?.survival) return survivalOver(screen);
  if (screen.ladderOutcome === 'collapsed') return collapsed(screen, run);
  if (screen.ladderOutcome === undefined) {
    const w = screen.world, s = w.sceneState || {}, rival = run.current?.kind === 'rival';
    const finished = w.match.winner === 0 && L.finishedOff({ reason: w.match.reason, ultra: !!s.ultra, ultimate: s.ultimateCombo?.side === 0 });
    // Challenge: Ultra or Ultimate Only (GitHub #8): a win without one counts as a loss
    screen.finisherMissed = run.finisherRule && w.match.winner === 0 && !(s.ultra || s.ultimateCombo?.side === 0);
    // Rift Collapse: a win itself, the health left and a finisher steady the rift (KIUltimateLadder.Collapse settle)
    if (run.collapse) { const a = screen.actors[0], hp = a.read(0x54, 2) + (a.read(0x8F) ? 0 : 0x7800);
      screen.settled = run.settle({ won: w.match.winner === 0 && !screen.finisherMissed, finished, health: hp / 0xF000 }); paintGauge(screen, run); }
    screen.ladderOutcome = run.result(screen.finisherMissed ? 1 : w.match.winner, Date.now(), { finished });
    // a loss takes the next 50-cent credit for the continue; none left ends the $5 Challenge
    if (screen.ladderOutcome === 'lost' && !run.pay()) screen.ladderOutcome = 'over';
    globalThis.KIRift?.ladderResult(run, screen.ladderOutcome);   // the Rift Shard streak
    // finishing off the rival unlocks the rival's Shadow skin now, whether or not the run is cleared
    if (rival && run.rivalSkin()) { const id = run.rivalSkin(), name = charOf(run.rivalFinished).name.toUpperCase(); run.rivalFresh = !app.metaProfile.has(id); app.metaProfile.unlock(id); screen.rivalChallenge = { name, fresh: run.rivalFresh }; }
    if (screen.ladderOutcome === 'cleared') {
      if(!run.collapse&&!app.metaProfile.riftRoyaleOpen())app.metaProfile.unlock('riftRoyale');
      run.fresh = app.metaProfile.completeUltimateLadder(run.player.char, { difficulty: run.difficulty, losses: run.losses, rival: run.rivalFinished, freeplay: run.freeplay });
    }
  }
  const o = screen.ladderOutcome, quit = { label: 'Quit Ladder', act: () => screen.showMenu('Quit Ladder?', [
    { label: 'No', act: () => matchOver(screen) }, { label: 'Yes, quit (run is lost)', act: () => app.toMainMenu() }], () => matchOver(screen), { cls: 'nt-match-options' }) };
  screen.world.match.paused = true;
  if (o === 'cleared') { screen.showMenu('Ladder Cleared', [{ label: 'OK', act: () => cinema(app, [playerEnding(app, run)].filter(Boolean), () => show(app, 'results')) }], null, { cls: 'nt-match-options' }); keycard(screen); challenge(screen); }
  else if (o === 'won') { screen.showMenu('Victory', [{ label: 'Next Opponent', act: () => show(app) }, quit], null, { cls: 'nt-match-options', subtitle: 'Fight ' + run.rung + ' of ' + run.rungs.length + ' cleared' + gaugeLine(run) + (screen.settled?.length ? ' (' + screen.settled.map(([label, n]) => label + ' −' + pct(n)).join(', ') + ')' : '') }); challenge(screen); }
  else if (o === 'over') screen.showMenu('Game Over', [{ label: 'New Run', act: () => app.toUltimateLadder() }, { label: 'Main Menu', act: () => app.toMainMenu() }], null, { cls: 'nt-match-options', subtitle: 'Out of cash: the $5 Challenge is over. The machine spits your $5 bill back out.' });
  else screen.showMenu(screen.finisherMissed ? 'No Finisher' : 'Defeat', [{ label: run.freeplay ? 'Continue · Fight Again' : 'Continue · 50¢ · Fight Again', act: () => { screen.ladderOutcome = undefined; screen.rematch(); } }, { label: 'Ladder', act: () => show(app) }, quit], null, { cls: 'nt-match-options', subtitle: (screen.finisherMissed ? 'Challenge: finish them with an Ultra or an Ultimate. ' : '') + 'Losses ' + run.losses + ' · ' + (run.freeplay ? 'Continues are unlimited' : KIArcadeProfile.money(run.credits) + ' left after this continue') + gaugeLine(run) });
}
globalThis.KIUltimateLadderScreen = LadderScreen;
globalThis.KISantaEnding = SantaEnding;
globalThis.KIUltimateLadderUI = Object.freeze({ start, show, fight, matchOver, bossDeath, confetti, DEV_HINT });
})();
