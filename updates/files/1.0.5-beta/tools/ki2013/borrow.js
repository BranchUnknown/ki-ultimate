'use strict';
// A fighter's own blows, for rows whose clip the export does not name. The rows still say when they hit and with what, so a blow
// of the same fighter that lands with the same limb at about the same height and time stands in. It is a guess and always marked
// as one. Nothing in here knows a fighter.
const {framesOf, toldOf, readName, similar} = require('./rows');

const LIMBS = [['leg',/ankle|foot|calf|knee|shin|thigh|hip(?!s)/i],['head',/head|jaw|mouth|neck/i],['tail',/tail/i],['arm',/wrist|elbow|arm|hand|middle|clavicle|shoulder|baton|sword|blade|mace|naginata|claw/i]];
const HEIGHT = {leg:.5, arm:1.2, head:1.6, tail:.8};
const mean = list => list.reduce((sum,value) => sum + value,0) / list.length;
// With what a row hits ({limb, height in metres above the ground}), from its boxes; most hang on the root and only say how high.
function aimOf(row) {
 const boxes = (row?.events || []).filter(({class:type, props:p}) => type === 'HitboxProps' && /^(?:Attack|Timeline Projectile) Active/.test(p.Flags || '') && p['Bone Attachment 1'] && !p['Relative To Opponent']).map(({props}) => props);
 if (!boxes.length) return {limb:/(?:^|_)(?:K|Kick|Knee|Stomp|Boot)(?:_|$)/i.test(row?.move || '') ? 'leg' : null, height:null};
 const limbs = boxes.map(p => LIMBS.find(([,pattern]) => pattern.test(p['Bone Attachment 1']))?.[0]).filter(Boolean), limb = limbs[0] || null;
 const heights = boxes.filter(p => /XForm|root/i.test(p['Bone Attachment 1'])).map(p => Math.max(p['Bone 1 Offset Y'] ?? 0,p['Bone 2 Offset Y'] ?? 0));
 return {limb, height:heights.length ? mean(heights) : limb ? HEIGHT[limb] : null};
}
const stanceOf = name => /^(?:Jmp|Air)_|_(?:Air|InAir)(?:_|$)|_Jmp_/i.test(name) ? 'air' : /^Crch_/i.test(name) ? 'crouch' : 'stand';

module.exports = function borrower(rows, picker) {
 const blows = [];
 for (const row of rows) {
  if (!(row.frames > 0) || /_(?:Ult|Stage|NoMercy|React|BOSS|Old|Jitter)(?:_|$)/i.test(row.move) || /Ultimate/i.test(row.move)) continue;
  const found = picker.pick(row), hits = framesOf(row,'hit'), name = picker.suffix(row);
  if (!found || found.weak || !hits.length) continue;
  const length = picker.framesOfClip(found.clip);
  if (length < hits[0] + 4) continue;
  blows.push({row, clip:found.clip, first:hits[0], hits:hits.length, length, stance:stanceOf(name), core:readName(name).core, heavy:/_Hvy/i.test(name) ? 2 : /_Med/i.test(name) ? 1 : 0, ...aimOf(row)});
 }
 // -> [{clip, from (its first frame here), first (the frame it lands on then), row}], best first. first: when the wanted hit lands (or null),
 // frames: how long the row is. stance: 'stand', 'crouch' or 'air'.
 function like(row, {first = null, frames = row.frames, stance = stanceOf(picker.suffix(row)), aim = aimOf(row), avoid = new Set()} = {}) {
  const core = readName(picker.suffix(row)).core;
  return blows.filter(blow => blow.row !== row).map(blow => {
   const late = first === null ? 0 : first - blow.first, from = Math.max(0,-late);      // a blow that lands later starts later
   let cost = (late > 0 ? late * .06 : -late * .025) + (blow.stance === stance ? 0 : stance === 'air' || blow.stance === 'air' ? 1.2 : .5) - .8 * similar(core,blow.core);
   if (aim.limb && blow.limb) cost += aim.limb === blow.limb ? 0 : .6; else if (aim.limb || blow.limb) cost += .15;
   if (aim.height !== null && blow.height !== null) cost += Math.min(1,Math.abs(aim.height - blow.height)) * .6;
   cost += Math.max(0,frames - (blow.length - from)) / frames * .5 + (avoid.has(blow.clip) ? .9 : 0);
   return {cost, clip:blow.clip, from, first:blow.first - from, row:blow.row.move};
  }).sort((a,b) => a.cost - b.cost);
 }
 // What phases.js asks for: a clip for one row, or null. told: the frame data's word on when it lands, where the row has no box.
 function standIn(row) {
  const hits = framesOf(row,'hit'), told = toldOf(row).impact, first = hits[0] ?? (told && told < row.frames ? told : null);
  const best = like(row,{first})[0];
  return best ? {clip:best.clip, weak:true, from:best.from} : null;
 }
 return {blows, like, standIn};
};
Object.assign(module.exports,{aimOf, stanceOf});
