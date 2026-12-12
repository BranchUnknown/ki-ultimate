'use strict';
// Semantic versions (https://semver.org) for releases, the updater and mod compatibility. Small on purpose:
// parse / compare (with pre-release precedence) and ranges: "*", "1.2.3", "=1.2.3", ">=1.0.0 <2.0.0", "^1.2.0",
// "~1.2.0", "1.x", "1.2.x", and alternatives joined by "||".
const RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
function parse(v) {
  const m = RE.exec(String(v).trim());
  if (!m) return null;
  return {major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [], build: m[5] || '', raw: String(v).trim()};
}
function valid(v) { return parse(v) !== null; }
function comparePre(a, b) {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;              // 1.0.0 > 1.0.0-beta
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1; if (i >= b.length) return 1;
    const x = a[i], y = b[i], nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) { if (+x !== +y) return +x < +y ? -1 : 1; }
    else if (nx) return -1; else if (ny) return 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
function compare(a, b) {
  const x = typeof a === 'string' ? parse(a) : a, y = typeof b === 'string' ? parse(b) : b;
  if (!x || !y) throw new Error('Invalid version: ' + (x ? b : a));
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  return comparePre(x.pre, y.pre);
}
const gt = (a, b) => compare(a, b) > 0, lt = (a, b) => compare(a, b) < 0, eq = (a, b) => compare(a, b) === 0;
function comparators(part) {
  const out = [];
  for (let tok of part.trim().split(/\s+/).filter(Boolean)) {
    let op = /^(>=|<=|>|<|=|\^|~)/.exec(tok)?.[1] || '';
    tok = tok.slice(op.length);
    if (tok === '*' || tok === 'x' || tok === '') { continue; }
    const xm = /^(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/.exec(tok);
    if (xm && (xm[2] === undefined || xm[3] === undefined || /x|\*/.test(xm[2] + xm[3]))) {   // partial: 1, 1.x, 1.2, 1.2.x
      const M = +xm[1], m = xm[2] === undefined || /x|\*/.test(xm[2]) ? null : +xm[2];
      if (op === '' || op === '=' || op === '^' || op === '~') {
        out.push(['>=', `${M}.${m ?? 0}.0`]);
        out.push(['<', m === null || op === '^' ? `${M + 1}.0.0` : `${M}.${m + 1}.0`]);
        continue;
      }
      tok = `${M}.${m ?? 0}.0`;
    }
    const v = parse(tok); if (!v) throw new Error('Invalid version range: ' + part);
    if (op === '^') {
      out.push(['>=', v.raw]);
      out.push(['<', v.major ? `${v.major + 1}.0.0` : v.minor ? `0.${v.minor + 1}.0` : `0.0.${v.patch + 1}`]);
    } else if (op === '~') { out.push(['>=', v.raw]); out.push(['<', `${v.major}.${v.minor + 1}.0`]); }
    else out.push([op || '=', v.raw]);
  }
  return out;
}
function satisfies(version, range) {
  const v = parse(version); if (!v) return false;
  if (range === undefined || range === null || String(range).trim() === '' || String(range).trim() === '*') return true;
  return String(range).split('||').some(part => comparators(part).every(([op, w]) => {
    const c = compare(v, w);
    return op === '>=' ? c >= 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : op === '<' ? c < 0 : c === 0;
  }));
}
function max(list) { return list.filter(valid).sort(compare).pop() || null; }
module.exports = {parse, valid, compare, gt, lt, eq, satisfies, max};
