// Hangul composition and Revised Romanization (with sound changes between syllables).
export const INITIALS = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
export const VOWELS = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
export const FINALS = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const R_INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const R_VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const R_FINAL = { '': '', ㄱ: 'k', ㄴ: 'n', ㄷ: 't', ㄹ: 'l', ㅁ: 'm', ㅂ: 'p', ㅇ: 'ng' };

export const DOUBLES = { ㄱㄱ: 'ㄲ', ㄷㄷ: 'ㄸ', ㅂㅂ: 'ㅃ', ㅅㅅ: 'ㅆ', ㅈㅈ: 'ㅉ' };
export const CLUSTERS = { ㄱㄱ: 'ㄲ', ㅅㅅ: 'ㅆ', ㄱㅅ: 'ㄳ', ㄴㅈ: 'ㄵ', ㄴㅎ: 'ㄶ', ㄹㄱ: 'ㄺ', ㄹㅁ: 'ㄻ', ㄹㅂ: 'ㄼ', ㄹㅅ: 'ㄽ', ㄹㅌ: 'ㄾ', ㄹㅍ: 'ㄿ', ㄹㅎ: 'ㅀ', ㅂㅅ: 'ㅄ' };
export const COMPOUND_VOWELS = { ㅗㅏ: 'ㅘ', ㅗㅐ: 'ㅙ', ㅗㅣ: 'ㅚ', ㅜㅓ: 'ㅝ', ㅜㅔ: 'ㅞ', ㅜㅣ: 'ㅟ', ㅡㅣ: 'ㅢ' };
const SPLIT = Object.fromEntries(Object.entries(CLUSTERS).map(([k, v]) => [v, [...k]]));

export const compose = (i, v, f = '') =>
  String.fromCharCode(0xac00 + (INITIALS.indexOf(i) * 21 + VOWELS.indexOf(v)) * 28 + FINALS.indexOf(f));

export function decompose(ch) {
  const n = ch.charCodeAt(0) - 0xac00;
  if (n < 0 || n > 11171) return null;
  return [INITIALS[Math.floor(n / 588)], VOWELS[Math.floor((n % 588) / 28)], FINALS[n % 28]];
}

/** Letter-by-letter sound of one jamo, e.g. ㄱ → "g" at the start, "k" at the bottom. */
export function jamoSound(j, role) {
  if (role === 'final') return R_FINAL[neutral(j)];
  if (VOWELS.includes(j)) return R_VOWEL[VOWELS.indexOf(j)];
  return R_INITIAL[INITIALS.indexOf(j)] || 'silent';
}

// The seven sounds a final consonant can actually make.
function neutral(f) {
  if ('ㄲㅋㄳㄺ'.includes(f)) return f && 'ㄱ';
  if ('ㅅㅆㅈㅊㅌㅎ'.includes(f)) return 'ㄷ';
  if ('ㅍㅄㄿ'.includes(f)) return 'ㅂ';
  if ('ㄵㄶ'.includes(f)) return 'ㄴ';
  if ('ㄼㄽㄾㅀ'.includes(f)) return 'ㄹ';
  return f === 'ㄻ' ? 'ㅁ' : f;
}

const ASPIRATE = { ㄱ: 'ㅋ', ㄷ: 'ㅌ', ㅂ: 'ㅍ', ㅈ: 'ㅊ' };
const NASAL = { ㄱ: 'ㅇ', ㄷ: 'ㄴ', ㅂ: 'ㅁ' };

/** Apply the standard pronunciation rules between neighbouring syllables, in place. */
function link(a, b) {
  let f = a[2], i = b[0];
  if (!f) return;
  if (i === 'ㅇ') {
    if (f === 'ㅇ') return;
    if (f === 'ㅎ') { a[2] = ''; return; }
    if (f === 'ㄶ' || f === 'ㅀ') { a[2] = ''; b[0] = SPLIT[f][0]; return; }
    const [keep, move] = SPLIT[f] && f !== 'ㄲ' && f !== 'ㅆ' ? SPLIT[f] : ['', f];
    a[2] = keep;
    b[0] = b[1] === 'ㅣ' && move === 'ㄷ' ? 'ㅈ' : b[1] === 'ㅣ' && move === 'ㅌ' ? 'ㅊ' : move;
    return;
  }
  if ('ㅎㄶㅀ'.includes(f)) {
    const rest = f === 'ㅎ' ? '' : SPLIT[f][0];
    if (ASPIRATE[i]) { a[2] = rest; b[0] = ASPIRATE[i]; return; }
    if (i === 'ㅅ') { a[2] = rest; b[0] = 'ㅆ'; return; }
  }
  if (i === 'ㅎ') {
    if (SPLIT[f] && ASPIRATE[SPLIT[f][1]]) { a[2] = SPLIT[f][0]; b[0] = ASPIRATE[SPLIT[f][1]]; return; }
    const n = neutral(f);
    if (ASPIRATE[n]) {
      a[2] = '';
      b[0] = f === 'ㅈ' ? 'ㅊ' : f === 'ㄷ' && 'ㅣㅕ'.includes(b[1]) ? 'ㅊ' : ASPIRATE[n];
      return;
    }
  }
  f = neutral(f);
  if (i === 'ㄹ' && f !== 'ㄹ' && f !== 'ㄴ' && f) i = 'ㄴ';
  if ('ㄴㅁ'.includes(i) && NASAL[f]) f = NASAL[f];
  if ((f === 'ㄴ' && i === 'ㄹ') || (f === 'ㄹ' && i === 'ㄴ')) f = i = 'ㄹ';
  a[2] = f; b[0] = i;
}

const PLAIN = { ㄲ: 'ㄱ', ㄸ: 'ㄷ', ㅃ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ' };

/** pron: optional dictionary pronunciation, for words whose sound no rule predicts (깻잎 → 깬닙). */
export function romanize(text, pron = '') {
  const syl = [...text].map(c => decompose(c) || c);
  const said = [...pron.split('/')[0].replace(/[ː\s]/g, '')].map(decompose);
  if (said.length === syl.length && said.every(Boolean))
    said.forEach((p, k) => {
      if (!Array.isArray(syl[k])) return;
      const [i, v] = syl[k];
      // Romanization ignores tensing and vowel reductions, so keep those as spelled.
      syl[k] = [PLAIN[p[0]] === i ? i : p[0], v, p[2]];
    });
  for (let k = 0; k + 1 < syl.length; k++)
    if (Array.isArray(syl[k]) && Array.isArray(syl[k + 1])) link(syl[k], syl[k + 1]);
  let out = '', prevL = false;
  for (const s of syl) {
    if (!Array.isArray(s)) {
      out += VOWELS.includes(s) ? jamoSound(s) : INITIALS.includes(s) ? R_INITIAL[INITIALS.indexOf(s)] : s;
      prevL = false;
      continue;
    }
    out += (prevL && s[0] === 'ㄹ' ? 'l' : R_INITIAL[INITIALS.indexOf(s[0])]) + R_VOWEL[VOWELS.indexOf(s[1])] + R_FINAL[neutral(s[2])];
    prevL = neutral(s[2]) === 'ㄹ';
  }
  return out;
}
