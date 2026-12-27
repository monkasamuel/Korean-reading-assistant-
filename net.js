// Small image model that reads a whole block at once, so it copes with joined-up strokes and other people's
// handwriting. weights.js holds its int8 weights.
import { INITIALS, VOWELS, FINALS } from './hangul.js';
import { LAYERS, DATA } from './weights.js';

const N = 32;
const bytes = Int8Array.from(atob(DATA), c => c.charCodeAt(0));
let at = 0;
const layers = LAYERS.map(({ out, inp, k, pool, scale, bias }) => {
  const size = inp * k * k, w = new Float32Array(out * size);
  for (let o = 0; o < out; o++) for (let i = 0; i < size; i++) w[o * size + i] = bytes[at++] * scale[o];
  return { out, inp, k, pool, w, bias };
});

/** Draw the strokes into a 32×32 picture, centred and scaled to fit. */
export function raster(strokes) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const s of strokes) for (const [x, y] of s) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  const k = 27 / (Math.max(r - l, b - t) || 1), im = new Float32Array(N * N);
  const dot = (x, y) => {
    const cx = Math.round(x), cy = Math.round(y);
    for (let v = cy - 1; v <= cy + 1; v++) for (let u = cx - 1; u <= cx + 1; u++) {
      const d = 1 - Math.hypot(u - x, v - y) / 1.4;
      if (d > im[v * N + u]) im[v * N + u] = d;
    }
  };
  for (const s of strokes) s.forEach(([x, y], n) => {
    const [px, py] = s[Math.max(0, n - 1)], steps = Math.ceil(Math.hypot(x - px, y - py) * k / .3) || 1;
    for (let m = 1; m <= steps; m++) dot((px + (x - px) * m / steps - (l + r) / 2) * k + 15.5, (py + (y - py) * m / steps - (t + b) / 2) * k + 15.5);
  });
  return im;
}

function conv({ out, inp, w, bias }, x, n) {
  // Zero border, so the inner loop needs no edge checks and reads all nine neighbours in one go.
  const m = n + 2, pad = new Float32Array(inp * m * m), y = new Float32Array(out * n * n);
  for (let i = 0; i < inp; i++) for (let r = 0; r < n; r++) pad.set(x.subarray((i * n + r) * n, (i * n + r + 1) * n), (i * m + r + 1) * m + 1);
  for (let o = 0, k = 0; o < out; o++) {
    y.fill(bias[o], o * n * n, (o + 1) * n * n);
    for (let i = 0; i < inp; i++, k += 9) {
      const a = w[k], b = w[k + 1], c = w[k + 2], d = w[k + 3], e = w[k + 4], f = w[k + 5], g = w[k + 6], h = w[k + 7], j = w[k + 8];
      for (let r = 0, to = o * n * n; r < n; r++) {
        let p = (i * m + r) * m, q = p + m, s = q + m;
        for (const end = to + n; to < end; to++, p++, q++, s++)
          y[to] += a * pad[p] + b * pad[p + 1] + c * pad[p + 2] + d * pad[q] + e * pad[q + 1] + f * pad[q + 2] + g * pad[s] + h * pad[s + 1] + j * pad[s + 2];
      }
    }
  }
  return y;
}
function pool(x, ch, n) {
  const h = n / 2, y = new Float32Array(ch * h * h);
  for (let c = 0; c < ch; c++) for (let r = 0; r < h; r++) for (let q = 0; q < h; q++) {
    const a = c * n * n + 2 * r * n + 2 * q;
    y[c * h * h + r * h + q] = Math.max(x[a], x[a + 1], x[a + n], x[a + n + 1]);
  }
  return y;
}
function dense({ out, inp, w, bias }, x) {
  const y = new Float32Array(out);
  for (let o = 0; o < out; o++) { let s = bias[o]; for (let i = 0; i < inp; i++) s += w[o * inp + i] * x[i]; y[o] = s; }
  return y;
}
const surprise = z => { const m = Math.max(...z), sum = Math.log(z.reduce((a, v) => a + Math.exp(v - m), 0)); return [...z].map(v => sum + m - v); };

/** → { start, vowel, final }: how surprising each letter would be there (0 = certain); key '' means nothing there. */
export function look(strokes) {
  let x = raster(strokes), n = N;
  layers.forEach((l, k) => {
    x = l.k === 3 ? conv(l, x, n) : dense(l, x);
    if (k < layers.length - 1) for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0;
    if (l.pool) { x = pool(x, l.out, n); n /= 2; }
  });
  const named = (names, from) => { const s = surprise(x.subarray(from, from + names.length)); return Object.fromEntries(names.map((j, k) => [j, s[k]])); };
  return { start: named(['', ...INITIALS], 0), vowel: named(['', ...VOWELS], 20), final: named(FINALS, 42) };
}
