import { recognize, rarity } from './recognize.js';
import { romanize, decompose, jamoSound, DOUBLES, COMPOUND_VOWELS, CLUSTERS, VOWELS } from './hangul.js';
import { CONSONANTS, FLAT, TALL } from './jamo.js';
import { NOTES, GROUPS } from './letters.js';
import { readPhoto } from './photo.js';
import { setEntries, allEntries, find, lookup, keyOf } from './dictionary.js';

const $ = id => document.getElementById(id);
function el(tag, props = {}, ...kids) {
  const { dataset, textContent, ...rest } = props, n = Object.assign(document.createElement(tag), rest);
  for (const k of ['lang', 'aria-label', 'aria-pressed', 'style']) if (k in rest) n.setAttribute(k, rest[k]);
  Object.assign(n.dataset, dataset);
  if (textContent != null) kids = [textContent];
  return fill(n, ...kids);
}
function fill(n, ...kids) { n.replaceChildren(...kids.filter(k => k != null)); return n; }
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: progress lasts until the tab closes */ } },
};
function speak(text) {
  if (!text || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ko-KR'; u.rate = .85;
  u.voice = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-').startsWith('ko')) || null;
  speechSynthesis.speak(u);
}

// ---------- Writing pad ----------
const canvas = $('pad'), ctx = canvas.getContext('2d');
let strokes = [], reading = [], current = null, rare;

const COLOR = { C: '--c', C2: '--c', H: '--v', V: '--v', F: '--f', F2: '--f' };
function draw() {
  const css = getComputedStyle(document.documentElement), ratio = devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 7; ctx.lineCap = ctx.lineJoin = 'round';
  const all = current ? [...strokes, current] : strokes;
  all.forEach((s, k) => {
    const part = reading[0]?.parts.find(p => k >= p.from && k < p.to);
    ctx.strokeStyle = css.getPropertyValue(part ? COLOR[part.slot] : '--ink');
    ctx.beginPath();
    s.forEach(([x, y], n) => n ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
  });
}
const at = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
let pointer = null;
canvas.addEventListener('pointerdown', e => {
  if (pointer !== null) return;
  e.preventDefault();
  pointer = e.pointerId; canvas.setPointerCapture(pointer);
  clearTimeout(checkTimer);
  current = [at(e)]; $('padhint').hidden = true;
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== pointer) return;
  const batch = e.getCoalescedEvents?.() || [];
  for (const p of batch.length ? batch : [e]) current.push(at(p));
  draw();
});
function endStroke(e) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  const xs = current.map(p => p[0]), ys = current.map(p => p[1]);
  // Ignore accidental taps; every real Hangul stroke has some length.
  if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 5) strokes.push(current);
  current = null;
  read();
}
canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);
new ResizeObserver(draw).observe(canvas);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);

const isLetter = t => !decompose(t);
function read() {
  const lettersOnly = view === 'practice' && deck === 'letters';
  reading = recognize(strokes, rare, lettersOnly ? 400 : 8);
  if (lettersOnly) reading = reading.filter(r => isLetter(r.text));
  $('padhint').hidden = strokes.length > 0;
  draw();
  if (view === 'practice') checkAnswer(); else showWord();
  showTiles();
}
function clearPad() { strokes = []; read(); }
$('undo').onclick = () => {
  // With an empty pad, Undo takes back the last finished block.
  if (!strokes.pop() && view === 'write' && word.pop()) { picked = word.length - 1; hideMeaning(); }
  read();
};
$('clear').onclick = clearPad;

// ---------- Letters of the current block ----------
const merge = (slot, a, b) => ({ C: DOUBLES, F: CLUSTERS, H: COMPOUND_VOWELS })[slot][a + b];
function lettersOf(text) {
  const d = decompose(text);
  if (!d) return [[text, VOWELS.includes(text) ? 'vowel' : 'start']];
  return [[d[0], 'start'], [d[1], 'vowel'], ...(d[2] ? [[d[2], 'final']] : [])];
}
const ROLE = { start: ['--c', 'start'], vowel: ['--v', 'vowel'], final: ['--f', 'bottom'] };
function showTiles() {
  const text = strokes.length ? reading[0]?.text : view === 'write' ? word[picked] : '';
  $('tiles').replaceChildren(...(text ? lettersOf(text) : []).map(([j, role]) => {
    const sound = jamoSound(j, role), [color, label] = ROLE[role];
    return el('button', { className: 'tile', style: `--k: var(${color})`, 'aria-label': `${j}, ${sound}, ${label}`, onclick: () => openLetter(j) },
      el('b', { lang: 'ko', textContent: j }), el('span', {}, sound, el('small', { textContent: label })));
  }));
}

// ---------- Write view ----------
let view = 'write', word = [], picked = -1, showingMeaning = false;
function showWord() {
  const live = reading[0]?.text;
  $('word').replaceChildren(
    ...word.map((c, k) => el('button', { textContent: c, 'aria-pressed': String(!live && k === picked), 'aria-label': `${c}, show letters`, onclick: () => { picked = k; showWord(); showTiles(); } })),
    ...(live ? [el('span', { className: 'live', textContent: live })] : []));
  const text = word.join('') + (live || '');
  const entry = find(text)[0];
  $('roman').textContent = romanize(text, entry?.[4]);
  $('speak').hidden = $('reset').hidden = !text;
  $('next').disabled = !live;
  $('meaning').disabled = !text;
  $('cands').replaceChildren(...reading.map(r => el('button', { textContent: r.text, lang: 'ko', onclick: () => commit(r.text) })));
}
function commit(text) {
  word.push(text); picked = word.length - 1;
  clearPad();
}
function setReading(on) {
  showingMeaning = on;
  document.body.classList.toggle('reading', on);
  $('meaning').textContent = on ? 'Keep writing' : 'Meaning';
}
function hideMeaning() { setReading(false); $('results').replaceChildren(); }
$('next').onclick = () => reading[0] && commit(reading[0].text);
$('reset').onclick = () => { word = []; picked = -1; hideMeaning(); clearPad(); };
$('speak').onclick = () => speak(word.join('') + (reading[0]?.text || ''));
$('meaning').onclick = () => {
  if (showingMeaning) return hideMeaning();
  if (reading[0]) commit(reading[0].text);
  showMeaning();
};
let dictState = 'loading';
function showMeaning() {
  const text = word.join('');
  if (!text) return;
  setReading(true);
  $('results').replaceChildren(...meaningOf(text, 'Tap Keep writing, then Undo to fix a block.'));
  $('top').scrollTop = 0;
}
/** What to show for a word: its entries, or why there are none. */
function meaningOf(text, hint) {
  if (dictState !== 'ready') {
    return [el('p', { className: 'note' }, dictState === 'loading' ? 'Loading the dictionary…' : 'The dictionary did not load. Check your connection.'),
      ...(dictState === 'failed' ? [el('button', { textContent: 'Try again', onclick: loadDict })] : [])];
  }
  const r = lookup(text), group = (title, list) => list.length ? [el('p', { className: 'group', textContent: title }), ...list.map(entryView)] : [];
  const views = [...r.exact.map(entryView), ...group('Built from', r.base), ...group('Words that start this way', r.more)];
  return views.length ? views : [el('p', { className: 'note', textContent: `No entry for ${text}. ${hint}` })];
}
const LEVELS = ['', 'beginner', 'intermediate', 'advanced'];
function entryView(e) {
  const name = e[0].replace(/\^/g, ' '), saved = store.get('saved', []).includes(e[0]);
  const star = el('button', { className: 'icon star', textContent: saved ? '★' : '☆', 'aria-pressed': String(saved), 'aria-label': `Save ${name} to practise`, onclick: () => {
    const list = store.get('saved', []), had = list.includes(e[0]);
    store.set('saved', had ? list.filter(w => w !== e[0]) : [...list, e[0]]);
    star.textContent = had ? '☆' : '★'; star.setAttribute('aria-pressed', String(!had));
  } });
  return el('article', { className: 'entry' },
    el('div', {}, el('h2', { lang: 'ko' }, name + ' ', el('small', { textContent: romanize(name, e[4]) })),
      el('div', { className: 'meta', textContent: [e[1], LEVELS[e[2]], e[3]].filter(Boolean).join(' · ') })),
    el('div', {}, el('button', { className: 'icon', textContent: '🔊', 'aria-label': `Hear ${name}`, onclick: () => speak(name) }), star),
    el('ol', {}, ...e[5].map(([gloss, text]) => el('li', {}, gloss || text, gloss && text ? el('p', { textContent: text }) : null))));
}

// ---------- Photo view ----------
let photoJob = 0;
const soundOf = text => romanize(text, find(text)[0]?.[4]);
function openWord(text) {
  const sheet = $('sheet');
  fill(sheet, el('h2', {}, el('span', { lang: 'ko', textContent: text }), ` ${soundOf(text)}`),
    ...meaningOf(text, 'The photo may have been misread.'),
    el('div', { className: 'row bar' },
      el('button', { textContent: '🔊 Hear', onclick: () => speak(text) }),
      el('button', { className: 'primary', textContent: 'Close', onclick: () => sheet.close() })));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
// Android's picker for a plain image input often leaves out the camera, so it is asked for by name.
$('camera').onclick = () => { $('file').setAttribute('capture', 'environment'); $('file').click(); };
$('choose').onclick = () => { $('file').removeAttribute('capture'); $('file').click(); };
$('file').onchange = async () => {
  const file = $('file').files[0], job = ++photoJob, say = t => { $('photonote').textContent = t; };
  $('file').value = ''; // so the same photo can be picked again
  if (!file) return;
  $('found').replaceChildren(); $('shot').hidden = true;
  say('Reading the photo… The first time takes longer while the text reader downloads.');
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { return job === photoJob && say('That file could not be opened as a picture. Try another one.'); }
  if (job !== photoJob) return;
  // Phone cameras take far more detail than reading needs.
  const k = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const shot = el('canvas', { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) });
  const ctx = shot.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, shot.width, shot.height);
  bitmap.close();
  $('shot').replaceChildren(shot); $('shot').hidden = false;
  try {
    const lines = await readPhoto(shot);
    if (job !== photoJob) return;
    const pct = (v, of) => `${(100 * v / of).toFixed(2)}%`;
    $('shot').append(...lines.flat().map(w => el('button', { tabIndex: -1, onclick: () => openWord(w.text), 'aria-label': w.text,
      style: `left:${pct(w.x - w.w / 2, shot.width)};top:${pct(w.y - w.h / 2, shot.height)};width:${pct(w.w, shot.width)};height:${pct(w.h, shot.height)};transform:rotate(${w.a}rad)` })));
    $('found').replaceChildren(...lines.map(words => el('div', {}, ...words.map(w =>
      el('button', { onclick: () => openWord(w.text) }, el('b', { lang: 'ko', textContent: w.text }), el('span', { textContent: soundOf(w.text) }))))));
    say(lines.length ? 'Tap a word in the photo or the list.' : 'No Korean text found. Try a closer, sharper photo.');
  } catch (err) {
    console.error('Photo reading failed', err);
    if (job === photoJob) say('The photo could not be read. If this is your first photo, check your connection and try again.');
  }
};

// ---------- Letters view ----------
/** Stroke-order strokes for any letter, assembling doubles and combined vowels from their parts. */
function strokesFor(j) {
  const put = (s, x, y, w, h) => s.map(t => t.map(([a, b]) => [x + a * w, y + b * h]));
  const whole = CONSONANTS[j]?.[0];
  if (whole) return put(whole, .12, .12, .76, .76);
  if (FLAT[j]) return put(FLAT[j][0], .1, .35, .8, .8);
  if (TALL[j]) return put(TALL[j][0], .3, .1, .8, .8);
  const pair = Object.entries(DOUBLES).find(([, v]) => v === j);
  if (pair) { const s = CONSONANTS[pair[0][0]][0]; return [...put(s, .06, .2, .4, .6), ...put(s, .54, .2, .4, .6)]; }
  const [h, v] = Object.entries(COMPOUND_VOWELS).find(([, x]) => x === j)[0];
  return [...put(FLAT[h][0], .06, .5, .6, .6), ...put(TALL[v][0], .7, .08, .45, .84)];
}
function strokeSvg(j) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), list = strokesFor(j);
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'strokes');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `Stroke order for ${j}, ${list.length} strokes`);
  for (const kind of ['ghost', 'pen', 'num']) list.forEach((s, k) => {
    const n = document.createElementNS(NS, kind === 'num' ? 'text' : 'polyline');
    if (kind === 'num') { const same = list.slice(0, k).filter(o => Math.hypot(o[0][0] - s[0][0], o[0][1] - s[0][1]) < .05).length; n.setAttribute('x', s[0][0] * 100 - 9); n.setAttribute('y', s[0][1] * 100 - 5 + same * 13); n.textContent = k + 1; }
    else {
      n.setAttribute('class', kind); n.setAttribute('pathLength', 1);
      n.setAttribute('points', s.map(([x, y]) => `${(x * 100).toFixed(1)},${(y * 100).toFixed(1)}`).join(' '));
      if (kind === 'pen') n.style.animationDelay = `${.3 + k * .75}s`;
    }
    svg.append(n);
  });
  return svg;
}
function openLetter(j) {
  const sheet = $('sheet'), note = NOTES[j], cluster = Object.entries(CLUSTERS).find(([, v]) => v === j);
  const syllable = VOWELS.includes(j) ? String.fromCharCode(0xc544 + VOWELS.indexOf(j) * 28) : j;
  const body = note
    ? [el('p', { textContent: note[1] }), strokeSvg(j)]
    : [el('p', { textContent: `Two letters sharing the bottom of a block: ${[...cluster[0]].join(' + ')}. Only one is heard unless a vowel follows.` }), el('div', { className: 'row' }, ...[...cluster[0]].map(strokeSvg))];
  fill(sheet, el('h2', {}, el('span', { lang: 'ko', textContent: j }), note ? ` ${note[0]}` : ''), ...body,
    el('div', { className: 'row' },
      note ? el('button', { textContent: 'Replay', onclick: () => openLetter(j) }) : null,
      el('button', { textContent: '🔊 Hear', onclick: () => speak(syllable) }),
      el('button', { className: 'primary', textContent: 'Close', onclick: () => sheet.close() })));
  if (!sheet.open) sheet.showModal();
}
$('sheet').onclick = e => { if (e.target === $('sheet')) $('sheet').close(); };
for (const [title, list] of GROUPS)
  $('letters').append(el('h2', { textContent: title }), el('div', { className: 'grid' }, ...list.map(j =>
    el('button', { onclick: () => openLetter(j) }, el('b', { lang: 'ko', textContent: j }), el('span', { textContent: jamoSound(j) })))));

// ---------- Practice: write from memory, spaced repetition ----------
const DAYS = [0, 1, 3, 7, 16, 35, 90], DAY = 864e5;
let deck = store.get('deck', 'letters'), card = null, checkTimer;
const progress = () => store.get('progress', {});
const hash = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
let wordDeck = null;
function deckItems() {
  if (deck === 'letters') return [...GROUPS[2][1].slice(0, 1), ...GROUPS[0][1], ...GROUPS[2][1].slice(1), ...GROUPS[3][1], ...GROUPS[1][1]];
  if (deck === 'saved') return store.get('saved', []);
  // Beginner nouns, verbs and so on; shortest first, otherwise in a fixed shuffled order.
  return wordDeck ||= [...new Set(allEntries().filter(e => e[2] === 1 && /^[가-힣]{1,4}$/.test(e[0]) && e[5][0][0]).map(e => e[0]))]
    .sort((a, b) => a.length - b.length || hash(a) - hash(b));
}
function nextCard(previous) {
  const p = progress(), now = Date.now(), items = deckItems();
  const due = items.filter(i => p[i] && p[i].due <= now).sort((a, b) => p[a].due - p[b].due);
  // A card just missed waits for one other card, unless it is the only one left.
  const pool = [...due, ...items.filter(i => !p[i])], item = pool.find(i => i !== previous) ?? pool[0];
  card = item ? { item, chars: [...keyOf(item)], at: 0, missed: false, shown: false, done: false } : null;
  strokes = []; read(); showCard();
}
function showCard() {
  for (const b of $('decks').children) b.setAttribute('aria-pressed', String(b.dataset.deck === deck));
  const box = $('card');
  if (deck !== 'letters' && dictState !== 'ready') return box.replaceChildren(el('p', { className: 'note', textContent: dictState === 'loading' ? 'Loading the dictionary…' : 'The dictionary did not load. Open Write and tap Meaning to retry.' }));
  if (!card) {
    const empty = deck === 'saved' && !store.get('saved', []).length;
    return box.replaceChildren(el('h2', { textContent: empty ? 'No saved words yet' : 'All done for now' }),
      el('p', { className: 'note', textContent: empty ? 'Look up a word in Write and tap ☆ to add it here.' : 'Cards come back when it is time to review them. Try another deck meanwhile.' }));
  }
  const letters = deck === 'letters', e = letters ? null : find(keyOf(card.item))[0], sound = letters ? jamoSound(card.item) : romanize(card.item, e?.[4]);
  const reveal = card.shown || card.done;
  fill(box,
    el('h2', { textContent: letters ? `Write ${card.item === 'ㅇ' ? 'the silent letter' : `“${sound}”`}` : e?.[5][0][0] || e?.[5][0][1] || card.item }),
    letters && VOWELS.includes(card.item) ? null : el('div', { className: 'say', textContent: letters ? NOTES[card.item][0] : sound }),
    letters ? el('p', { className: 'note', textContent: NOTES[card.item][1] }) : null,
    letters && card.shown && !card.done ? null : el('div', { className: 'slots', lang: 'ko' }, ...card.chars.map((c, k) => el('span', { className: k < card.at ? 'done' : card.shown ? 'shown' : k === card.at ? 'now' : '', textContent: k < card.at || reveal ? c : '' }))),
    letters && card.shown && !card.done ? strokeSvg(card.item) : null,
    el('div', { className: 'row' },
      el('button', { textContent: '🔊 Hear', onclick: () => speak(letters && VOWELS.includes(card.item) ? String.fromCharCode(0xc544 + VOWELS.indexOf(card.item) * 28) : card.item) }),
      card.done ? el('button', { className: 'primary', textContent: 'Next', onclick: () => nextCard(card.item) })
        : card.shown ? el('button', { textContent: 'Skip', onclick: () => { grade(false); nextCard(card.item); } })
          : el('button', { textContent: 'Show me', onclick: () => { card.shown = card.missed = true; showCard(); } })));
}
function grade(good) {
  const p = progress(), box = good ? Math.min((p[card.item]?.box ?? 0) + 1, DAYS.length - 1) : 0;
  p[card.item] = { box, due: Date.now() + DAYS[box] * DAY };
  store.set('progress', p);
}
function checkAnswer() {
  clearTimeout(checkTimer);
  if (!card || card.done || !strokes.length) return;
  const want = card.chars[card.at], hit = reading.findIndex(r => r.text === want && !r.parts[0].half);
  // Accept a close second: the writer knows the answer, the recognizer may just be unsure.
  if (hit < 0 || hit > 2 || reading[hit].cost > reading[0].cost + .35) return;
  // Wait, in case this is only the first half of a different letter.
  checkTimer = setTimeout(() => {
    card.at++;
    if (card.at === card.chars.length) { card.done = true; grade(!card.missed); speak(card.item); }
    clearPad(); showCard();
  }, 700);
}
for (const b of $('decks').children) b.onclick = () => { deck = b.dataset.deck; store.set('deck', deck); nextCard(); };

// ---------- Navigation and loading ----------
for (const b of document.querySelectorAll('nav button')) b.onclick = () => {
  clearTimeout(checkTimer);
  view = document.body.dataset.view = b.dataset.go;
  for (const n of document.querySelectorAll('nav button')) n.setAttribute('aria-current', n === b ? 'page' : 'false');
  for (const id of ['write', 'photo', 'practice', 'letters']) $(id).hidden = id !== view;
  $('top').scrollTop = 0;
  hideMeaning();
  strokes = [];
  if (view === 'practice') nextCard(); else read();
};
async function loadDict() {
  dictState = 'loading'; if (showingMeaning) showMeaning();
  try {
    const r = await fetch('dict.json');
    if (!r.ok) throw new Error(r.status);
    setEntries(await r.json());
    rare = rarity(allEntries().flatMap(e => [e[0], ...e[6]]));
    dictState = 'ready';
  } catch (err) { console.error('Dictionary failed to load', err); dictState = 'failed'; }
  if (showingMeaning) showMeaning();
  if (view === 'practice' && deck !== 'letters') nextCard();
}
read();
loadDict();
navigator.serviceWorker?.register('sw.js').catch(err => console.warn('Offline mode unavailable', err));
