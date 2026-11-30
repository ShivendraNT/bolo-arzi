// Script-level text handling for every Indian script we support. No language knowledge here:
// that lives in the language packs (src/engine/lang). Chrome's recognisers return native script,
// sometimes with ASCII digits or English words, so normalisation accepts all three.

// Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam occupy parallel
// 128-code-point blocks (they descend from ISCII), so the same offset is the same letter in each.
const INDIC_FIRST = 0x0900;
const INDIC_LAST = 0x0d7f;
const NUKTAS = /[\u093c\u09bc\u0a3c\u0abc\u0b3c\u0c3c\u0cbc]/g;
// chandrabindu -> anusvara in every script (हाँ = हां), Gurmukhi tippi -> bindi
const CANDRABINDU = /[\u0901\u0981\u0a01\u0a81\u0b01\u0c01\u0c81\u0d01\u0a70]/g;
const ANUSVARA_OF = (c: string) => (c === 'ੰ' ? 'ਂ' : String.fromCodePoint(c.codePointAt(0)! + 1));

/** Lower-case, native digits to ASCII, unify nukta/chandrabindu variants, strip punctuation. */
export function norm(input: string): string {
  let s = input.normalize('NFC').replace(/[\u200c\u200d]/g, '');
  // native digits sit at offset 0x66 in each block
  s = s.replace(/[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/g, (d) =>
    String((d.codePointAt(0)! & 0x7f) - 0x66),
  );
  // Urdu/Arabic digits
  s = s.replace(/[٠-٩۰-۹]/g, (d) => String((d.codePointAt(0)! - 0x0660) % 0x90));
  s = s.replace(/(\d),(?=\d{2})/g, '$1'); // 8,000 and 1,25,000 -> digits (a comma between two numbers stays a gap)
  s = s.replace(/(\d+)(st|nd|rd|th)\b/gi, '$1'); // 28th -> 28
  s = s.replace(/([a-z])['’]([a-z])/gi, '$1$2'); // haven't -> havent, that's -> thats
  s = s.toLowerCase();
  s = s.replace(NUKTAS, '').replace(CANDRABINDU, ANUSVARA_OF);
  s = s.replace(/₹/g, ' ');
  // punctuation, but a decimal point stays: 2.5 lakh
  s = s.replace(/[।॥,!?;:"'“”‘’()[\]{}…/\\–—_۔-]+|\.(?!\d)|(?<!\d)\./g, ' ');
  s = s.replace(/(\d)(?=[^\d\s.])/g, '$1 ').replace(/([^\d\s.])(?=\d)/g, '$1 '); // 28ஆம் -> 28 ஆம் (but 2.5 stays)
  return s.replace(/\s+/g, ' ').trim();
}

export function tokens(input: string): string[] {
  const n = norm(input);
  return n ? n.split(' ') : [];
}

export const isLatin = (s: string) => /^[\x20-\x7e]*$/.test(s);

// ---------- romanisation (for names and places in the English letter) ----------

/** Any Brahmic script -> Devanagari, letter for letter. */
export function toDevanagari(text: string): string {
  const s = text
    .normalize('NFC')
    .replace(/[\u200c\u200d]/g, '')
    // Malayalam chillu letters are a consonant with no vowel
    .replace(/[\u0d7a-\u0d7f]/g, (c) => ({ ൺ: 'ണ്', ൻ: 'ന്', ർ: 'ര്', ൽ: 'ല്', ൾ: 'ള്', ൿ: 'ക്' })[c] ?? '')
    // Gurmukhi addak doubles the next consonant; iri/ura are vowel bearers
    .replace(/ੱ(.)/g, '$1੍$1')
    .replace(/[\u0a72\u0a73]/g, 'ਅ')
    .replace(/ৎ/g, 'ত্') // Bengali khanda ta
    .replace(/ୱ/g, 'ଵ'); // Odia wa
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x0a70) out += 'ं';
    else if (cp > INDIC_FIRST + 0x7f && cp <= INDIC_LAST) out += String.fromCodePoint(INDIC_FIRST + (cp & 0x7f));
    else out += ch;
  }
  return out;
}

const CONS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ळ: 'l',
};
// with a nukta; ऩ ऱ ऴ are the Tamil/Malayalam ன ற ழ after toDevanagari
const NUKTA_CONS: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', न: 'n', र: 'r', ळ: 'zh', य: 'y' };
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऋ: 'ri', ऑ: 'o', ऍ: 'e', ऎ: 'e', ऒ: 'o',
};
const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e', 'ॆ': 'e', 'ॊ': 'o',
};
const VIRAMA = '्';
const NUKTA = '़';

type Syl = { c: string; v: string | null; inherent: boolean; nasal?: boolean };

function translitWord(w: string, schwa: boolean): string {
  const chars = Array.from(w.normalize('NFD'));
  const syls: Syl[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (CONS[ch]) {
      let c = CONS[ch];
      if (chars[i + 1] === NUKTA) {
        c = NUKTA_CONS[ch] ?? c;
        i++;
      }
      syls.push({ c, v: null, inherent: true });
    } else if (MATRAS[ch] && syls.length) {
      const last = syls[syls.length - 1];
      last.v = MATRAS[ch];
      last.inherent = false;
    } else if (ch === VIRAMA && syls.length) {
      syls[syls.length - 1].inherent = false;
      syls[syls.length - 1].v = '';
    } else if (VOWELS[ch]) {
      syls.push({ c: '', v: VOWELS[ch], inherent: false });
    } else if ((ch === 'ं' || ch === 'ँ') && syls.length) {
      syls[syls.length - 1].nasal = true;
    } else if (ch === 'ः') {
      syls.push({ c: 'h', v: '', inherent: false });
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      syls.push({ c: ch, v: '', inherent: false });
    }
  }
  // Hindi-style schwa deletion, right to left: word-final, and V C(a) C V in the middle.
  // Dravidian scripts write a virama where there is no vowel, so they skip this.
  const hasVowel = (s?: Syl) => !!s && (s.inherent || !!s.v);
  const last = syls.length - 1;
  for (let i = last; schwa && i >= 0; i--) {
    const s = syls[i];
    if (!s.inherent) continue;
    if (i === last && i > 0) s.inherent = false;
    else if (i > 0 && i < last && hasVowel(syls[i - 1]) && hasVowel(syls[i + 1]) && syls[i + 1].c) s.inherent = false;
  }
  let out = '';
  for (const s of syls) out += s.c + (s.inherent ? 'a' : (s.v ?? '')) + (s.nasal ? 'n' : '');
  return out;
}

// Tamil writes k/g, t/d, p/b with one letter: voiced between vowels and after a nasal, voiceless at
// the start or doubled (மதுரை = Madurai, முருகன் = Murugan, செல்வம் = Selvam). Works on toDevanagari output.
const TAMIL_VOICED: Record<string, string> = { क: 'ग', ट: 'ड', त: 'द', प: 'ब', च: 'ज' };
function tamilVoicing(dev: string): string {
  const c = [...dev];
  return c
    .map((ch, i) => {
      if (!TAMIL_VOICED[ch] || c[i + 1] === VIRAMA) return ch; // the first of a cluster or a double is voiceless
      if (i === 0) return ch === 'च' ? 'स' : ch;
      if (c[i - 1] === VIRAMA) return 'ङञणनमऩ'.includes(c[i - 2]) ? TAMIL_VOICED[ch] : ch; // after a nasal; doubled stays
      return ch === 'च' ? 'स' : TAMIL_VOICED[ch]; // between vowels
    })
    .join('');
}

/** Native-script name or place -> Latin, word by word ("सुनीता देवी" -> "Sunita Devi", "மதுரை" -> "Madurai"). */
export function romanize(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      let t = w;
      if (/[ऀ-ൿ]/.test(w)) {
        const dev = toDevanagari(w);
        // Dravidian scripts write a virama where no vowel is spoken, so every written vowel is kept.
        t = translitWord(/[஀-௿]/.test(w) ? tamilVoicing(dev) : dev, !/[஀-ൿ]/.test(w));
      }
      return t ? t[0].toUpperCase() + t.slice(1) : t;
    })
    .join(' ');
}
