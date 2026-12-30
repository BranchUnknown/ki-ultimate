'use strict';
// How many hits a move makes. Its boxes alone do not say: one blow can have several that follow each other, and boxes that touch can be several
// blows. What the game has written about its rows does: the frame data lists the damage of each hit (five at most), and the attack tables name
// how many there are ("linker_med_2hit_lowKV", "Normal_Hvy_3Hit") or have a line for each ("(X_Atk2)").
// A window is [from, to], in frames.

const spans = windows => { const out = []; for (const [from, to] of [...windows].sort((a, b) => a[0] - b[0])) if (out.length && from <= out.at(-1)[1] + 1) out.at(-1)[1] = Math.max(out.at(-1)[1], to); else out.push([from, to]); return out; };
const gapAfter = (windows, index) => windows[index + 1][0] - windows[index][1];
const nearestPair = windows => windows.slice(1).map((_, index) => index).sort((a, b) => gapAfter(windows, a) - gapAfter(windows, b))[0];
const merge = (windows, index) => [...windows.slice(0, index), [windows[index][0], Math.max(windows[index][1], windows[index + 1][1])], ...windows.slice(index + 2)];

// Windows as that many hits: as they are, those that touch as one, the nearest ones joined, or their frames shared out.
// null: more hits than frames.
function asMany(windows, count) {
 const whole = spans(windows);
 if (count === windows.length) return windows;
 if (count === whole.length) return whole;
 if (count < windows.length) { let out = count < whole.length ? whole : windows; while (out.length > count) out = merge(out, nearestPair(out)); return out; }
 const frames = windows.flatMap(([from, to]) => Array.from({length: to - from + 1}, (_, k) => from + k));
 return frames.length < count ? null : Array.from({length: count}, (_, k) => [frames[Math.floor(k * frames.length / count)], frames[Math.floor((k + 1) * frames.length / count) - 1]]);
}

// told: how many damages the frame data lists (0: none), named: the numbers of hits the attack tables name, apart and joined: how many windows there
// are, and how many where those that touch are one. close: a shadow move, a linker or an auto-double, whose hits come that close together.
// shadow: its hits are more than the damages listed. single: all of it is one row.
function howMany({told, named = [], apart, joined, close, shadow, single}) {
 if (told === apart || told === joined || told > 1 && told < joined && named.includes(told)) return told;
 const said = named.includes(apart) ? apart : named.includes(joined) ? joined : 0;
 if (!told) return said || (close ? apart : joined);
 if (told > apart) return apart;
 if (told === 5) return said || Math.max(joined, 5);   // (the list may be cut)
 if (told > joined) return told;
 // more blows with a gap between them than damages: one blow with several boxes only where nothing names more
 if (told === 1 && single && !named.some(count => count > 1)) return 1;
 return said || (shadow ? apart : joined);
}

// phases: one for each phase of a move, {windows, list (the damages its row lists, as text), named, close, shadow, fixed (it stays as it is)}
// -> their windows, one for each hit. Phases whose rows list the same damages share them.
function windowsByHit(phases) {
 const out = phases.map(phase => phase.windows), groups = new Map();
 phases.forEach((phase, index) => { if (phase.windows.length && !phase.fixed) { const key = phase.list || index; groups.set(key, [...(groups.get(key) || []), index]); } });
 for (const group of groups.values()) {
  const all = group.map(index => phases[index]), sum = count => all.reduce((total, phase) => total + count(phase), 0);
  const want = howMany({told: all[0].list ? all[0].list.split(',').length : 0, named: [...new Set(all.flatMap(phase => phase.named || []))], apart: sum(phase => phase.windows.length), joined: sum(phase => spans(phase.windows).length),
   close: all.some(phase => phase.close), shadow: all.some(phase => phase.shadow), single: group.length === 1});
  for (let have = sum(phase => phase.windows.length); have > want; have--) {
   const next = group.filter(index => out[index].length > 1).map(index => [index, nearestPair(out[index])]).sort((a, b) => gapAfter(out[a[0]], a[1]) - gapAfter(out[b[0]], b[1]))[0];
   if (!next) break;
   out[next[0]] = merge(out[next[0]], next[1]);
  }
 }
 return out;
}
module.exports = {spans, asMany, howMany, windowsByHit};
