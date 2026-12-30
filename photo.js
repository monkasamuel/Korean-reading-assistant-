// Reads Korean text in a photo, on the device: one model finds the lines, a second reads each line.
// Models: PaddleOCR PP-OCRv5 mobile (ocr/det.onnx, ocr/rec.onnx), run by ONNX Runtime Web.
const DET_SIZE = 960, INK = .3, SURE = .6, GROW = 1.5, HEIGHT = 48, LEGIBLE = .5;

/** Smallest rotated rectangle around points → { x, y, w, h, a }: centre, size, angle (within ±45° of level). */
function tightBox(pts) {
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = list => { const o = []; for (const p of list) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (p[1] - o.at(-2)[1]) <= (o.at(-1)[1] - o.at(-2)[1]) * (p[0] - o.at(-2)[0])) o.pop(); o.push(p); } o.pop(); return o; };
  const hull = [...half(pts), ...half([...pts].reverse())];
  let best;
  hull.forEach((p, k) => {
    const q = hull[(k + 1) % hull.length];
    let a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    a -= Math.round(a / (Math.PI / 2)) * Math.PI / 2;
    const c = Math.cos(a), s = Math.sin(a), u = hull.map(([x, y]) => x * c + y * s), v = hull.map(([x, y]) => y * c - x * s);
    const l = Math.min(...u), r = Math.max(...u), t = Math.min(...v), b = Math.max(...v), w = r - l, h = b - t;
    if (!best || w * h < best.w * best.h) best = { x: (l + r) / 2 * c - (t + b) / 2 * s, y: (l + r) / 2 * s + (t + b) / 2 * c, w, h, a };
  });
  return best;
}

/** Text lines in a w×h map of "is this text?" probabilities, top to bottom. */
export function findLines(map, w, h) {
  const seen = new Uint8Array(w * h), out = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || map[start] <= INK) continue;
    const stack = [start], edge = [];
    let sum = 0, n = 0;
    seen[start] = 1;
    while (stack.length) {
      const k = stack.pop(), x = k % w, y = (k - x) / w;
      sum += map[k]; n++;
      let inside = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const u = x + dx, v = y + dy, m = v * w + u;
        if (u < 0 || v < 0 || u >= w || v >= h || map[m] <= INK) continue;
        inside++;
        if (!seen[m]) { seen[m] = 1; stack.push(m); }
      }
      if (inside < 9) edge.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
    }
    if (n < 12 || sum / n < SURE) continue;
    const b = tightBox(edge), grow = GROW * b.w * b.h / (b.w + b.h); // the model marks only the core of each line
    out.push({ ...b, w: b.w + grow, h: b.h + grow });
  }
  return out.sort((p, q) => p.y - q.y);
}

/** Best character at each step, dropping repeats and blanks → [{ c, at (0..1 along the line), p }]. */
export function decodeLine(scores, steps, chars) {
  const size = scores.length / steps, out = [];
  for (let t = 0, last = 0; t < steps; t++) {
    let k = 0;
    for (let i = 1; i < size; i++) if (scores[t * size + i] > scores[t * size + k]) k = i;
    if (k && k !== last) out.push({ c: chars[k - 1] ?? ' ', at: (t + .5) / steps, p: scores[t * size + k] });
    last = k;
  }
  return out;
}

/** Runs of Hangul in a decoded line → [{ text, from, to }], positions 0..1 along the line. */
export function koreanWords(line) {
  const out = [], half = .5 / Math.max(1, line.length);
  let run = null;
  for (const { c, at } of line) {
    if (!/[가-힣]/.test(c)) { run = null; continue; }
    if (!run) out.push(run = { text: '', from: at, to: at });
    run.text += c; run.to = at;
  }
  for (const r of out) {
    const pad = r.text.length > 1 ? (r.to - r.from) / (r.text.length - 1) / 2 : half;
    r.from = Math.max(0, r.from - pad); r.to = Math.min(1, r.to + pad);
  }
  return out;
}

let engine;
function load() {
  return engine ||= (async () => {
    const ort = await import('./ocr/ort.wasm.min.mjs'), at = f => new URL(`ocr/${f}`, import.meta.url).href;
    ort.env.logLevel = 'error';
    ort.env.wasm.wasmPaths = at('');
    ort.env.wasm.numThreads = 1; // more need headers GitHub Pages cannot send
    ort.env.wasm.proxy = true;   // work in the background so the page stays responsive
    const get = async f => { const r = await fetch(at(f)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
    const [det, rec, chars] = await Promise.all([get('det.onnx').then(r => r.arrayBuffer()), get('rec.onnx').then(r => r.arrayBuffer()), get('chars.txt').then(r => r.text())]);
    const open = m => ort.InferenceSession.create(new Uint8Array(m), { executionProviders: ['wasm'], logSeverityLevel: 3 });
    return { ort, det: await open(det), rec: await open(rec), chars: chars.split('\n') };
  })().catch(err => { engine = null; throw err; });
}

const canvasOf = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.imageSmoothingQuality = 'high'; return [c, ctx]; };
// The models were trained on blue-green-red images.
function tensor(ort, ctx, w, h, mean, std, padTo = w) {
  const px = ctx.getImageData(0, 0, w, h).data, out = new Float32Array(3 * h * padTo);
  for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    out[(c * h + y) * padTo + x] = (px[(y * w + x) * 4 + 2 - c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', out, [1, 3, h, padTo]);
}
async function run({ ort }, session, input) {
  const r = await session.run({ [session.inputNames[0]]: input });
  return r[session.outputNames[0]];
}

/** The line's pixels as a level strip 48 high. Letters stacked in a column are laid side by side. */
function strip(image, b) {
  const stacked = b.h > 1.5 * b.w, cells = stacked ? Math.round(b.h / b.w) : 1;
  const across = b.w, down = b.h / cells, k = HEIGHT / down, cell = Math.max(8, Math.round(across * k));
  const [canvas, ctx] = canvasOf(Math.min(3200, cell * cells), HEIGHT);
  for (let n = 0; n < cells; n++) {
    ctx.save();
    ctx.beginPath(); ctx.rect(n * cell, 0, cell, HEIGHT); ctx.clip();
    ctx.translate((n + .5) * cell, HEIGHT / 2);
    ctx.scale(k, k); ctx.translate(0, -(n - (cells - 1) / 2) * down);
    ctx.rotate(-b.a); ctx.drawImage(image, -b.x, -b.y);
    ctx.restore();
  }
  return { canvas, ctx, stacked };
}

/** image: canvas → [[{ text, x, y, w, h, a }]], the Korean words of each line, placed in image pixels. */
export async function readPhoto(image) {
  const e = await load(), zoom = Math.min(1.5, DET_SIZE / Math.max(image.width, image.height));
  const w = Math.max(32, Math.round(image.width * zoom / 32) * 32), h = Math.max(32, Math.round(image.height * zoom / 32) * 32);
  const [, ctx] = canvasOf(w, h);
  ctx.drawImage(image, 0, 0, w, h);
  const map = await run(e, e.det, tensor(e.ort, ctx, w, h, [.485, .456, .406], [.229, .224, .225]));
  const out = [];
  for (const f of findLines(map.data, w, h)) {
    const b = { x: f.x * image.width / w, y: f.y * image.height / h, w: f.w * image.width / w, h: f.h * image.height / h, a: f.a };
    const s = strip(image, b), wide = Math.max(320, s.canvas.width);
    const r = await run(e, e.rec, tensor(e.ort, s.ctx, s.canvas.width, HEIGHT, [.5, .5, .5], [.5, .5, .5], wide));
    const line = decodeLine(r.data, r.dims[1], e.chars);
    if (!line.length || line.reduce((sum, l) => sum + l.p, 0) / line.length < LEGIBLE) continue;
    const words = koreanWords(line.map(l => ({ ...l, at: Math.min(1, l.at * wide / s.canvas.width) }))).map(({ text, from, to }) => {
      const off = (from + to) / 2 - .5, c = Math.cos(b.a), n = Math.sin(b.a);
      return s.stacked ? { text, a: b.a, w: b.w, h: b.h * (to - from), x: b.x - n * off * b.h, y: b.y + c * off * b.h }
        : { text, a: b.a, h: b.h, w: b.w * (to - from), x: b.x + c * off * b.w, y: b.y + n * off * b.w };
    });
    if (words.length) out.push(words);
  }
  return out;
}
