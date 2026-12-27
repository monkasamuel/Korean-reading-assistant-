// Offline Hangul stroke recognizer. Splits the strokes of one syllable block into letters by
// trying every way to cut the stroke sequence, scoring each piece against letter templates and
// each arrangement against how Hangul blocks are laid out. An image model (net.js) then weighs in on the whole block.
import { CONSONANTS, FLAT, TALL } from './jamo.js';
import { LEARNED } from './learned.js';
import { compose, decompose, DOUBLES, CLUSTERS, COMPOUND_VOWELS, VOWELS } from './hangul.js';
import { look } from './net.js';

// Tuned on real pen recordings plus distorted font strokes.
export const W = { angle: .5, max: .42, base: .5, part: .042, geo: 1.7, extra: .06, missing: .13, small: .5, lone: .3, half: .25, rare: .25, net: .16, cap: 9, joined: .25 };
const POINTS = 26, MIN_PER_STROKE = 5, KEEP = 4, MAX_STROKES = 5;

function sample(stroke, n) {
  const at = [0];
  for (let k = 1; k < stroke.length; k++)
    at.push(at[k - 1] + Math.hypot(stroke[k][0] - stroke[k - 1][0], stroke[k][1] - stroke[k - 1][1]));
  const total = at[at.length - 1], out = [];
  for (let k = 0, s = 1; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (s < stroke.length - 1 && at[s] < d) s++;
    const a = stroke[s - 1], b = stroke[s] || a, span = at[s] - at[s - 1] || 1, t = (d - at[s - 1]) / span;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

export function box(strokes) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const s of strokes) for (const [x, y] of s) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  return { l, t, r, b, w: r - l, h: b - t, x: (l + r) / 2, y: (t + b) / 2 };
}

/** Points [x, y, cos2θ, sin2θ] in a normalised box; doubling the angle ignores pen direction. */
export function cloud(strokes) {
  const b = box(strokes), sx = Math.max(b.w, .4 * b.h) || 1, sy = Math.max(b.h, .4 * b.w) || 1;
  const norm = strokes.map(s => s.map(([x, y]) => [(x - b.x) / sx, (y - b.y) / sy]));
  const len = norm.map(s => s.reduce((d, p, k) => k ? d + Math.hypot(p[0] - s[k - 1][0], p[1] - s[k - 1][1]) : 0, 0));
  const total = len.reduce((a, c) => a + c, 0) || 1, out = [];
  norm.forEach((s, k) => {
    const pts = sample(s, MIN_PER_STROKE + Math.round((POINTS * len[k]) / total));
    pts.forEach((p, m) => {
      const a = pts[Math.max(0, m - 1)], c = pts[Math.min(pts.length - 1, m + 1)];
      const t = 2 * Math.atan2(c[1] - a[1], c[0] - a[0]);
      out.push([p[0], p[1], Math.cos(t), Math.sin(t)]);
    });
  });
  return out;
}

export function distance(p, q) {
  const near = new Float64Array(q.length).fill(Infinity);
  let sum = 0, max = 0;
  for (const a of p) {
    let best = Infinity;
    for (let k = 0; k < q.length; k++) {
      const b = q[k], dx = a[0] - b[0], dy = a[1] - b[1];
      const d = dx * dx + dy * dy + W.angle * W.angle * Math.max(0, 1 - a[2] * b[2] - a[3] * b[3]) / 2;
      if (d < best) best = d;
      if (d < near[k]) near[k] = d;
    }
    best = Math.sqrt(best); sum += best; if (best > max) max = best;
  }
  let sum2 = 0;
  for (let d of near) { d = Math.sqrt(d); sum2 += d; if (d > max) max = d; }
  return (sum / p.length + sum2 / q.length) / 2 + W.max * max;
}

const build = (set, type) => Object.entries(set).flatMap(([jamo, variants]) =>
  [...variants, ...(LEARNED[type + jamo] || [])].map(v => ({ jamo, n: v.length, pts: cloud(v) })));
export const MODELS = { C: build(CONSONANTS, 'C'), H: build(FLAT, 'H'), V: build(TALL, 'V') };
// Letters still being written, so the live display does not jump to an unrelated block halfway through.
MODELS.half = build(Object.fromEntries(Object.entries({ ㅁ: [2], ㅂ: [2, 3], ㅍ: [2, 3], ㅊ: [2], ㅎ: [2] })
  .map(([j, sizes]) => [j, sizes.flatMap(n => CONSONANTS[j].filter(v => v.length > n).map(v => v.slice(0, n)))])), 'half');

function matches(strokes, type) {
  const pts = cloud(strokes), best = new Map();
  for (const m of MODELS[type]) {
    const d = distance(pts, m.pts) + (m.n > strokes.length ? W.missing * (m.n - strokes.length) : W.extra * (strokes.length - m.n));
    if (!(best.get(m.jamo) <= d)) best.set(m.jamo, d);
  }
  return best;
}

const pos = v => Math.max(0, v);
// How badly piece `b` is placed, given the pieces already read, relative to block size.
const LAYOUT = {
  C: () => 0,
  C2: (b, p) => pos(p.C.x - b.l) + pos(p.C.r - b.x) + Math.abs(p.C.y - b.y) * .5,
  H: (b, p, s) => !p.C ? 0 : pos(p.C.b - b.b) + pos(p.C.y - b.t) + pos(Math.abs(p.C.x - b.x) - .3 * s) + W.small * pos(.6 * p.C.w - b.w),
  V: (b, p, s) => (p.C ? pos(p.C.r - b.r) + pos(p.C.x - b.l) + pos(b.t - p.C.y) + W.small * pos(.8 * p.C.h - b.h) : 0)
    + (p.H ? pos(p.H.x - b.l) + pos(b.t - p.H.t) + pos(p.H.t - b.b) : 0),
  F: (b, p) => pos(p.C.b - b.t) + (p.H ? pos(p.H.y - b.t) : 0) + (p.V ? pos(p.V.y - b.t) + pos(p.V.b - b.b) + pos(p.C.x - b.r) : 0),
  F2: (b, p) => pos(p.F.x - b.l) + pos(p.F.r - b.x) + Math.abs(p.F.y - b.y) * .5,
};
// Joined-up letters leave gaps in what has been placed; those cannot be judged.
const placed = (slot, b, p, s) => {
  if (slot === 'C2' && !p.C || slot === 'F2' && !p.F || slot === 'F' && !p.C) return 0;
  return LAYOUT[slot](b, p, s);
};
const NEXT = { '': ['C', 'H', 'V'], C: ['C2', 'H', 'V'], C2: ['H', 'V'], H: ['V', 'F'], V: ['F'], F: ['F2'], F2: [] };

function toText(parts) {
  const g = Object.fromEntries(parts.map(p => [p.slot, p.jamo]));
  const initial = g.C2 ? DOUBLES[g.C + g.C2] : g.C;
  const vowel = g.H && g.V ? COMPOUND_VOWELS[g.H + g.V] : g.H || g.V;
  const final = g.F2 ? CLUSTERS[g.F + g.F2] : g.F;
  if (!initial) return vowel;
  if (!vowel) return initial;
  return compose(initial, vowel, final);
}

/** How common each syllable is in the dictionary, as a cost from 0 (common) to 1 (never seen). */
export function rarity(words) {
  const count = new Map();
  for (const w of words) for (const c of w) count.set(c, (count.get(c) || 0) + 1);
  const top = Math.log(Math.max(...count.values()) + 1);
  return c => 1 - Math.log((count.get(c) || 0) + 1) / top;
}

const cache = new WeakMap();

const parted = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, [...k]]));
const TWO = { C: parted(DOUBLES), H: parted(COMPOUND_VOWELS), F: parted(CLUSTERS) };
/** The slots a block is written in, e.g. 왔 → C ㅇ, H ㅗ, V ㅏ, F ㅅ, F2 ㅅ. */
function slotsOf(text) {
  const [i, v, f] = decompose(text) || (VOWELS.includes(text) ? ['', text, ''] : [text, '', '']);
  const flat = j => FLAT[j] ? 'H' : 'V', slots = [];
  if (i) (TWO.C[i] || [i]).forEach((j, k) => slots.push([k ? 'C2' : 'C', j]));
  if (v) (TWO.H[v] || [v]).forEach(j => slots.push([flat(j), j]));
  if (f) (TWO.F[f] || [f]).forEach((j, k) => slots.push([k ? 'F2' : 'F', j]));
  return slots;
}
/** Likely blocks according to the image model alone. */
function guesses(net) {
  const top = o => Object.entries(o).sort((a, b) => a[1] - b[1]).slice(0, 4), out = [];
  for (const [i, a] of top(net.start)) for (const [v, b] of top(net.vowel)) for (const [f, c] of top(net.final))
    if ((i || v) && (!f || i && v)) out.push([i && v ? compose(i, v, f) : i || v, a + b + c]);
  return out.sort((a, b) => a[1] - b[1]).slice(0, 8).map(g => g[0]);
}

/** strokes: [[[x,y],...],...] → [{ text, cost, parts: [{slot, jamo, from, to}] }] best first. */
export function recognize(strokes, rare = () => 0, limit = 8) {
  const n = strokes.length;
  if (!n) return [];
  const whole = box(strokes), size = Math.max(whole.w, whole.h) || 1, found = new Map();
  let best = Infinity;
  // Cached by last stroke, so each new stroke only scores the pieces that contain it.
  const piece = (from, to, type) => {
    const last = strokes[to - 1], key = to - from + type;
    if (!cache.has(last)) cache.set(last, new Map());
    const memo = cache.get(last);
    if (memo.get(key)?.first !== strokes[from]) { const s = strokes.slice(from, to), all = matches(s, type); memo.set(key, { first: strokes[from], box: box(s), all, list: [...all].sort((a, b) => a[1] - b[1]).slice(0, KEEP) }); }
    return memo.get(key);
  };
  (function walk(from, slot, parts, boxes, cost) {
    if (cost > best + 1.5) return;
    if (from === n) {
      const text = toText(parts);
      if (parts.length > 1 || n > 1) cost += slot[0] === 'C' || !boxes.C ? W.lone : 0; // prefer whole blocks
      if (parts.length > 1) cost += W.rare * rare(text);
      if (text && !(found.get(text)?.cost <= cost)) found.set(text, { text, cost, parts });
      if (text && cost < best) best = cost;
      return;
    }
    if (!from && n < 4) for (const [jamo, d] of piece(0, n, 'half').list)
      if (n > 1) walk(n, 'C', [{ slot: 'C', jamo, from, to: n, half: true }], {}, d * (W.base + n) + W.half);
    for (const next of NEXT[slot]) {
      if (next === 'F' && !boxes.C) continue;
      const type = next === 'H' || next === 'V' ? next : 'C';
      for (let to = from + 1; to <= Math.min(n, from + MAX_STROKES); to++) {
        const p = piece(from, to, type);
        const place = W.part + (W.geo * LAYOUT[next](p.box, boxes, size)) / size;
        for (const [jamo, d] of p.list) {
          const g = parts[parts.length - 1]?.jamo;
          if (next === 'C2' && !DOUBLES[g + jamo] || next === 'F2' && !CLUSTERS[g + jamo] || next === 'V' && boxes.H && !COMPOUND_VOWELS[g + jamo]) continue;
          if (next === 'F2' && g === jamo && g !== 'ㄱ' && g !== 'ㅅ') continue;
          walk(to, next, [...parts, { slot: next, jamo, from, to }], { ...boxes, [next]: p.box }, cost + d * (W.base + to - from) + place);
        }
      }
    }
  })(0, '', [], {}, 0);
  // Fit the strokes to a block the walk above missed; a letter joined onto its neighbour gets no strokes of its own.
  const fit = text => {
    const slots = slotsOf(text);
    let rows = [{ cost: 0, parts: [], boxes: {} }];
    for (const [slot, jamo] of slots) {
      const next = [];
      rows.forEach((q, from) => {
        for (let to = from; to <= Math.min(n, from + MAX_STROKES); to++) {
          const p = to > from && piece(from, to, slot === 'H' || slot === 'V' ? slot : 'C');
          const cost = q.cost + (p ? p.all.get(jamo) * (W.base + to - from) + W.part + (W.geo * placed(slot, p.box, q.boxes, size)) / size : W.joined);
          if (!(next[to]?.cost <= cost)) next[to] = { cost, parts: [...q.parts, { slot, jamo, from, to }], boxes: p ? { ...q.boxes, [slot]: p.box } : q.boxes };
        }
      });
      rows = next;
    }
    if (rows[n]) found.set(text, { text, cost: rows[n].cost + (slots.length > 1 ? W.rare * rare(text) : 0), parts: rows[n].parts });
  };
  const net = look(strokes);
  for (const text of guesses(net)) if (!found.has(text)) fit(text);
  const doubt = text => {
    const [i, v, f] = decompose(text) || (VOWELS.includes(text) ? ['', text, ''] : [text, '', '']);
    return Math.min(W.cap, net.start[i] + net.vowel[v] + net.final[f]);
  };
  const calm = Math.min(...[...found.keys()].map(doubt));
  // The model never saw half-written letters, so it does not get to judge those.
  for (const r of found.values()) r.cost += W.net * (r.parts[0].half ? calm : doubt(r.text));
  return [...found.values()].sort((a, b) => a.cost - b.cost).slice(0, limit);
}
