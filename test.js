// Self-check: node test.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { romanize, compose, decompose } from './hangul.js';
import { recognize, rarity } from './recognize.js';
import { CONSONANTS, FLAT, TALL } from './jamo.js';
import { setEntries, lookup } from './dictionary.js';
import { NOTES, GROUPS } from './letters.js';

for (const [ko, want] of Object.entries({
  한국말: 'hangungmal', 좋아요: 'joayo', 같이: 'gachi', 독립: 'dongnip', 신라: 'silla', 값이: 'gapsi', 읽다: 'ikda',
  설날: 'seollal', 감사합니다: 'gamsahamnida', 안녕하세요: 'annyeonghaseyo', 축하: 'chuka', 영어: 'yeongeo', 있어요: 'isseoyo', 'ㄱ': 'g', 'ㅏ': 'a',
})) assert.equal(romanize(ko), want, ko);
assert.equal(romanize('깻잎', '깬닙'), 'kkaennip');
assert.equal(romanize('목격', '목껵'), 'mokgyeok');
for (const c of '가힣뷁') assert.equal(compose(...decompose(c)), c);

const entries = JSON.parse(fs.readFileSync(new URL('dict.json', import.meta.url), 'utf8'));
setEntries(entries);
const first = t => { const r = lookup(t); return [...r.exact, ...r.base].map(e => e[0]); };
for (const [text, want] of Object.entries({
  사람: '사람', 먹었어요: '먹다', 갔어요: '가다', 좋아요: '좋다', 학생은: '학생', 한국에서: '한국', 했어요: '하다', 갈: '가다', 마셔요: '마시다', 추워요: '춥다', 배웠어요: '배우다', 봤어요: '보다', 공부했어요: '공부하다', 기다려요: '기다리다', 도와주세요: '도와주다', 물을: '물', 예뻐요: '예쁘다',
})) assert.ok(first(text).slice(0, 6).includes(want), `${text} → ${first(text).slice(0, 6)}`);
assert.deepEqual(lookup(''), { exact: [], base: [], more: [] });

// Lay textbook letters out as a block and read them back.
const put = (s, x, y, w, h) => s.map(t => t.map(([a, b]) => [x + a * w, y + b * h]));
function block(ch) {
  const [i, v, f] = decompose(ch), h = f ? .5 : .85;
  const top = FLAT[v] ? [...put(CONSONANTS[i][0], .2, 0, .6, h * .55), ...put(FLAT[v][0], 0, h * .68, 1, h * .6)]
    : [...put(CONSONANTS[i][0], 0, .05, .5, h * .85), ...put(TALL[v][0], .68, 0, h * .9, h)];
  return f ? [...top, ...put(CONSONANTS[f][0], .2, .68, .6, .32)] : top;
}
const rare = rarity(entries.flatMap(e => [e[0], ...e[6]]));
let right = 0, total = 0;
for (const i of '가나다라마바사아자차카타파하')
  for (const [v, f] of [['ㅏ', ''], ['ㅓ', 'ㄴ'], ['ㅣ', ''], ['ㅗ', ''], ['ㅜ', 'ㄹ'], ['ㅡ', ''], ['ㅐ', 'ㅇ']]) {
    const ch = compose(decompose(i)[0], v, f);
    total++; if (recognize(block(ch), rare)[0].text === ch) right++; else console.log('misread', ch, recognize(block(ch), rare).slice(0, 3).map(r => r.text).join(' '));
  }
assert.ok(right / total > .95, `recognizer ${right}/${total}`);
// Joined-up writing: 가 and 나 drawn without lifting the pen.
for (const ch of '가나') assert.equal(recognize([block(ch).flat()], rare)[0].text, ch, `joined ${ch}`);
assert.deepEqual(recognize([]), []);
assert.ok(recognize(CONSONANTS.ㅂ[0].slice(0, 3), rare)[0].parts[0].half, 'half-written ㅂ is marked');
for (const j in CONSONANTS) assert.ok(recognize(CONSONANTS[j][0], rare).slice(0, 3).some(r => r.text === j), `lone ${j}`);
for (const [, list] of GROUPS) for (const j of list) assert.ok(NOTES[j], j);
console.log(`ok (recognizer ${right}/${total})`);
