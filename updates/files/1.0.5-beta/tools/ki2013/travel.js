'use strict';
// How far a move reaches. The export has the clips, and in them the steps a clip itself takes; what a move travels on top of that the
// game keeps in its scripts. Its attack table does say from how far its own CPU uses each move ("AIRange"), and that is where the move
// still touches: for the plain normals, which stay on the spot, it is the front of their hit box and BODY more, half an opponent; for
// Orchid's Handstand Kick, whose clip has its whole way, the same within three centimetres, for all three strengths. So:
//  a special whose blow comes short of its distance travels what is missing, one that would go too far that much less (carry);
//  a normal that comes short has its hit box made longer instead (stretch): he stands where he stood, the limb is out farther there.
// How a way is spread over the frames is an estimate.
const BODY = .31;   // metres: the median of 349 standing and crouching normals of the 29 fighters

// The numbers the table is filled up with where nobody measured a move. For a special, one of them counts where another strength of
// the same move has a number of its own; for a normal never, nor for what is sent out: that comes to its place by itself (sent, rows.js: sentOut).
const FILLED = [3, 5, 6, 8, 10, 100], NORMAL = /_(stnd|crch)_/, stemOf = row => row.replace(/_(lt|med|hvy|light|medium|heavy)(?=_|$)/g, '');
function farOf(row, table, sent = false) {
 const far = table.get(row)?.[1];
 // (the distance of a close normal is the one it comes out within, not how far it reaches)
 if (!far || /_cl_/.test(row) || NORMAL.test(row) && Number.isInteger(far) && far > 2) return undefined;
 if (!FILLED.includes(far)) return far;
 return !sent && [...table].some(([other, [, own]]) => other !== row && stemOf(other) === stemOf(row) && !FILLED.includes(own)) ? far : undefined;
}

// Blows, windows with no more than GAP frames between them being one (a charge that hits every few frames): [[first, last frame]].
const GAP = 3;
function blowsOf(active) {
 const out = [];
 for (const [from, to] of [...active].sort((a, b) => a[0] - b[0])) if (out.length && from - out.at(-1)[1] <= GAP) out.at(-1)[1] = Math.max(out.at(-1)[1], to); else out.push([from, to]);
 return out;
}

// steps: how far each frame of the move takes him (pixels); fronts: how far ahead of him its hit box ends on that frame (null: none)
const NEAR = 10, MOST = 16, STILL = 16;   // pixels: what is close enough, the most a frame can add, and a clip that stays where it is
const reached = (steps, fronts, [first, last], scale = 1, extra = 0, until = last) => {
 let gone = 0, most = -Infinity;
 for (let i = 0; i < last; i++) { gone += i < until ? steps[i] * scale + extra : steps[i]; if (i >= first - 1 && fronts[i] !== null) most = Math.max(most, fronts[i] + gone); }
 return most;
};

// The steps up to the end of a blow, changed so that it just touches from far (pixels from his middle to the front of the blow), or
// null where nothing is to change. The table does not say which blow of several its distance is about. A clip with a way of its own
// may be right for any of them: it changes only where all of them come short, or the first already goes too far.
function carry(steps, fronts, blows, far) {
 const [first] = blows, last = blows.at(-1), all = [first[0], last[1]], now = reached(steps, fronts, first), most = reached(steps, fronts, all);
 if (!Number.isFinite(now)) return null;
 const own = Math.abs(steps.slice(0, last[1]).reduce((sum, step) => sum + step, 0)) > STILL, [short, blow] = own ? [most < far - NEAR, all] : [now < far - NEAR, first];
 const solve = (low, high, at) => { for (let i = 0; i < 40; i++) { const middle = (low + high) / 2; if (at(middle) < far) low = middle; else high = middle; } return (low + high) / 2; };
 const tenth = step => Math.round(step * 10) / 10;
 if (short) { const extra = solve(0, MOST, value => reached(steps, fronts, blow, 1, value)); return steps.slice(0, blow[1]).map(step => tenth(step + extra)); }
 // (where the box alone reaches farther it is no matter of travel, and he keeps the steps of his clip)
 if (now <= far + NEAR || reached(steps, fronts, first, 0) > far + NEAR) return null;
 const scale = solve(0, 1, value => reached(steps, fronts, first, value));
 return steps.slice(0, first[1]).map(step => tenth(step * scale));
}

// How much longer the hit boxes of a normal have to be, in pixels (0: they are long enough).
function stretch(steps, fronts, blows, far) {
 const most = reached(steps, fronts, [blows[0][0], blows.at(-1)[1]]);
 return Number.isFinite(most) && most < far - NEAR ? Math.round((far - most) * 10) / 10 : 0;
}

module.exports = {BODY, NORMAL, farOf, blowsOf, reached, carry, stretch};
