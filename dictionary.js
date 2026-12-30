// Lookup over dict.json. Entry: [word, pos, level, hanja, pronunciation, [[english, explanation]], [forms]]
import { compose, decompose } from './hangul.js';
let entries = [], exact = new Map(), forms = new Map(), sorted = [];

export const keyOf = word => word.replace(/[-^\s]/g, '');
const add = (map, key, e) => { const l = map.get(key); if (!l) map.set(key, [e]); else if (!l.includes(e)) l.push(e); };
const byLevel = (a, b) => (a[2] || 9) - (b[2] || 9);
const isVerb = e => /verb|adjective/.test(e[1]) && e[1] !== 'adverb';

// KRDICT lists 마시어 and 배우어; people write 마셔 and 배워. Many 하다 verbs list no forms at all.
const FUSE = { ㅣ어: 'ㅕ', ㅜ어: 'ㅝ', ㅗ아: 'ㅘ', ㅚ어: 'ㅙ' };
function spoken(e) {
  const word = keyOf(e[0]), out = e[6].map(keyOf);
  if (isVerb(e) && word.endsWith('하다')) out.push(word.slice(0, -2) + '해');
  for (const f of e[6]) {
    const [i, v, end] = decompose(f[f.length - 2] || '') || [], fused = !end && FUSE[v + f[f.length - 1]];
    if (fused) out.push(f.slice(0, -2) + compose(i, fused));
  }
  return out;
}

export function setEntries(list) {
  entries = list; exact = new Map(); forms = new Map();
  for (const e of entries) { add(exact, keyOf(e[0]), e); for (const f of spoken(e)) add(forms, f, e); }
  for (const l of [...exact.values(), ...forms.values()]) l.sort(byLevel);
  sorted = [...exact.keys()].sort();
}
export const allEntries = () => entries;
export const find = word => exact.get(word) || [];

// Dictionary words that `p` could be the start of a conjugation of: 먹었 → 먹어 → 먹다, 갈 → 가다.
function stems(p) {
  const out = [...(forms.get(p) || []), ...(exact.get(p + '다') || []).filter(isVerb)];
  const [i, v, f] = decompose(p[p.length - 1]) || [];
  if (f === 'ㅆ') out.push(...(forms.get(p.slice(0, -1) + compose(i, v)) || []), ...(exact.get(p.slice(0, -1) + compose(i, v) + '다') || []).filter(isVerb));
  if ('ㄴㄹㅂㅁ'.includes(f || '-')) out.push(...(exact.get(p.slice(0, -1) + compose(i, v) + '다') || []).filter(isVerb));
  return [...new Set(out)].sort(byLevel);
}

// Dictionary words found one after another inside a run-together phrase: 계단주의 → 계단, 주의.
function pieces(text) {
  const out = [];
  for (let k = 0; k < text.length - 1;) {
    let n = text.length - k, hit = [];
    for (; n > 1 && !hit.length; n--) { const p = text.slice(k, k + n); hit = [...find(p), ...stems(p)]; if (hit.length) break; }
    out.push(...hit.slice(0, 2)); k += hit.length ? n : 1;
  }
  return out;
}

/** → { exact: entries for the word itself, base: entries it is built from, more: longer words } */
export function lookup(text) {
  const word = keyOf(text), hit = find(word);
  if (!word) return { exact: [], base: [], more: [] };
  let base = stems(word).filter(e => !hit.includes(e));
  for (let n = word.length - 1; n > 0 && !hit.length && !base.length; n--) {
    const p = word.slice(0, n);
    // A leftover tail means a noun plus particle, or a longer verb ending.
    base = [...find(p).filter(e => e[1] !== 'affix' && e[1] !== 'ending'), ...stems(p)];
    // One syllable is a weak match, so fuller words further along come before it.
    if (base.length) base = [...new Set(n > 1 ? [...base, ...pieces(word.slice(n))] : [...pieces(word.slice(n)), ...base])];
  }
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < word) lo = m + 1; else hi = m; }
  const more = [];
  for (; lo < sorted.length && sorted[lo].startsWith(word); lo++) if (sorted[lo] !== word) more.push(...exact.get(sorted[lo]));
  more.sort((a, b) => byLevel(a, b) || a[0].length - b[0].length);
  return { exact: hit, base, more: more.filter(e => !base.includes(e)).slice(0, 12) };
}
