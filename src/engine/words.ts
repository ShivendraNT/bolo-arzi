// Names, banks, branches, dates and the complaint itself.
import { norm, tokens, numbersIn, dropNegated } from './hindi';

// ---------- transliteration (Devanagari -> Latin, tuned for names and places) ----------
const CONS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ळ: 'l',
};
const NUKTA_CONS: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f' };
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऋ: 'ri', ऑ: 'o', ऍ: 'e',
};
const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e',
};
const VIRAMA = '्';
const NUKTA = '़';

type Syl = { c: string; v: string | null; inherent: boolean; nasal?: boolean };

function translitWord(w: string): string {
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
  // schwa deletion, right to left: word-final, and V C(a) C V in the middle
  const hasVowel = (s?: Syl) => !!s && (s.inherent || !!s.v);
  const last = syls.length - 1;
  for (let i = last; i >= 0; i--) {
    const s = syls[i];
    if (!s.inherent) continue;
    if (i === last && i > 0) s.inherent = false;
    else if (i > 0 && i < last && hasVowel(syls[i - 1]) && hasVowel(syls[i + 1]) && syls[i + 1].c) s.inherent = false;
  }
  let out = '';
  for (const s of syls) out += s.c + (s.inherent ? 'a' : s.v ?? '') + (s.nasal ? 'n' : '');
  return out;
}

export function transliterate(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const t = /[ऀ-ॿ]/.test(w) ? translitWord(w) : w;
      return t ? t[0].toUpperCase() + t.slice(1) : t;
    })
    .join(' ');
}

// ---------- name / branch ----------
const NAME_FILLER = new Set(
  ['मेरा', 'मेरी', 'हमार', 'हमरा', 'हमर', 'नाम', 'है', 'हैं', 'बा', 'ह', 'हवे', 'बानी', 'हईं', 'हूं', 'हूँ', 'हई', 'जी', 'my', 'name', 'is', 'i', 'am', 'mera', 'naam', 'hai', 'ba'].map(norm),
);
const BRANCH_FILLER = new Set(
  ['शाखा', 'ब्रांच', 'ब्रांच', 'branch', 'में', 'मे', 'वाला', 'वाली', 'के', 'की', 'का', 'पास', 'है', 'बा', 'हमार', 'हमरा', 'मेरा', 'मेरी', 'खाता', 'बैंक', 'वाले', 'शाखा।', 'me', 'mein', 'wala', 'hai'].map(norm),
);

function keepWords(input: string, filler: Set<string>): string {
  const original = input.replace(/[।,.!?]/g, ' ').split(/\s+/).filter(Boolean);
  return original.filter((w) => !filler.has(norm(w))).join(' ').trim();
}

export function parseName(input: string): { hi: string; en: string } | null {
  const hi = keepWords(input, NAME_FILLER);
  if (!hi || hi.replace(/\s/g, '').length < 2) return null;
  return { hi, en: transliterate(hi) };
}

export function parsePlace(input: string): { hi: string; en: string } | null {
  const hi = keepWords(input, BRANCH_FILLER);
  if (!hi || hi.replace(/\s/g, '').length < 2) return null;
  return { hi, en: transliterate(hi) };
}

// ---------- banks ----------
export type Bank = { en: string; hi: string; aliases: string[] };
export const BANKS: Bank[] = [
  { en: 'State Bank of India', hi: 'स्टेट बैंक ऑफ़ इंडिया', aliases: ['एसबीआई', 'एस बी आई', 'स्टेट बैंक', 'स्टेट बैंक ऑफ इंडिया', 'sbi', 'state bank', 'state bank of india'] },
  { en: 'Punjab National Bank', hi: 'पंजाब नेशनल बैंक', aliases: ['पीएनबी', 'पी एन बी', 'पंजाब नेशनल', 'pnb', 'punjab national'] },
  { en: 'Bank of Baroda', hi: 'बैंक ऑफ़ बड़ौदा', aliases: ['बड़ौदा', 'बरोदा', 'baroda', 'bob'] },
  { en: 'Canara Bank', hi: 'केनरा बैंक', aliases: ['केनरा', 'कैनरा', 'canara'] },
  { en: 'Union Bank of India', hi: 'यूनियन बैंक', aliases: ['यूनियन', 'यूनियन बैंक ऑफ इंडिया', 'union bank', 'union bank of india'] },
  { en: 'Central Bank of India', hi: 'सेंट्रल बैंक', aliases: ['सेंट्रल', 'सेंट्रल बैंक ऑफ इंडिया', 'central bank', 'central bank of india'] },
  { en: 'Indian Overseas Bank', hi: 'इंडियन ओवरसीज़ बैंक', aliases: ['ओवरसीज', 'इंडियन ओवरसीज बैंक', 'आईओबी', 'iob', 'overseas', 'indian overseas bank'] },
  { en: 'Indian Bank', hi: 'इंडियन बैंक', aliases: ['इंडियन बैंक', 'indian bank'] },
  { en: 'Bank of India', hi: 'बैंक ऑफ़ इंडिया', aliases: ['बैंक ऑफ इंडिया', 'बैंक आफ इंडिया', 'bank of india'] },
  { en: 'India Post Payments Bank', hi: 'इंडिया पोस्ट पेमेंट्स बैंक', aliases: ['पोस्ट', 'डाकघर', 'डाक', 'post office', 'india post', 'ippb'] },
  { en: 'Airtel Payments Bank', hi: 'एयरटेल पेमेंट्स बैंक', aliases: ['एयरटेल', 'airtel'] },
  { en: 'HDFC Bank', hi: 'एचडीएफसी बैंक', aliases: ['एचडीएफसी', 'एच डी एफ सी', 'hdfc'] },
  { en: 'ICICI Bank', hi: 'आईसीआईसीआई बैंक', aliases: ['आईसीआईसीआई', 'आई सी आई सी आई', 'icici'] },
  { en: 'Axis Bank', hi: 'एक्सिस बैंक', aliases: ['एक्सिस', 'axis'] },
  { en: 'Kotak Mahindra Bank', hi: 'कोटक बैंक', aliases: ['कोटक', 'kotak'] },
  { en: 'Bandhan Bank', hi: 'बंधन बैंक', aliases: ['बंधन', 'bandhan'] },
  { en: 'UCO Bank', hi: 'यूको बैंक', aliases: ['यूको', 'uco'] },
  { en: 'Bank of Maharashtra', hi: 'बैंक ऑफ़ महाराष्ट्र', aliases: ['महाराष्ट्र', 'maharashtra'] },
];
/** Order used for the yes/no fallback ("Kya bank SBI hai?"). */
export const FALLBACK_BANKS = BANKS.slice(0, 5);

export function parseBank(input: string): Bank | null {
  const n = norm(input);
  const squashed = n.replace(/\s/g, '');
  let best: { bank: Bank; len: number } | null = null;
  for (const bank of BANKS) {
    for (const a of bank.aliases) {
      const na = norm(a);
      if (n.includes(na) || squashed.includes(na.replace(/\s/g, ''))) {
        if (!best || na.length > best.len) best = { bank, len: na.length };
      }
    }
  }
  return best?.bank ?? null;
}

// ---------- dates ----------
const MONTHS_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_ALIASES: Record<string, number> = {};
MONTHS_HI.forEach((m, i) => (MONTH_ALIASES[norm(m)] = i));
MONTHS_EN.forEach((m, i) => {
  MONTH_ALIASES[norm(m)] = i;
  MONTH_ALIASES[norm(m.slice(0, 3))] = i;
});
Object.assign(MONTH_ALIASES, {
  [norm('फरवरी')]: 1, [norm('सितम्बर')]: 8, [norm('अक्तूबर')]: 9, [norm('नवम्बर')]: 10, [norm('दिसम्बर')]: 11, [norm('अप्रेल')]: 3,
});
const WEEKDAYS: Record<string, number> = {};
['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'].forEach((d, i) => (WEEKDAYS[norm(d)] = i));
['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].forEach((d, i) => (WEEKDAYS[d] = i));
Object.assign(WEEKDAYS, { [norm('इतवार')]: 0, [norm('बृहस्पतिवार')]: 4, [norm('बिहफे')]: 4 });

export const toISODate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromISODate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** "आज सुबह", "कल रात", "परसों", "28 नवंबर", "अट्ठाईस तारीख", "सोमवार" -> yyyy-mm-dd */
export function parseDate(input: string, now: Date): string | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const t = tokens(dropNegated(input));
  const has = (...w: string[]) => w.some((x) => t.includes(norm(x)));
  let month: number | null = null;
  for (const w of t) if (w in MONTH_ALIASES) month = MONTH_ALIASES[w];
  const nums = numbersIn(t.join(' '));
  const days = nums.filter((n) => n >= 1 && n <= 31);
  const year = nums.find((n) => n >= 2000 && n <= 2100);
  if (days.length && (month !== null || has('तारीख', 'तारीक', 'तारिख', 'तरीख', 'date', 'tarikh'))) {
    const day = days[0];
    let m = month ?? today.getMonth();
    let y = year ?? today.getFullYear();
    if (month === null && day > today.getDate()) m -= 1;
    if (month !== null && year === undefined && month > today.getMonth()) y -= 1;
    return toISODate(new Date(y, m, day));
  }
  // "दो दिन पहले" / "3 din pahle" / "4 days ago"
  if (has('पहले', 'पहिले', 'pahle', 'pehle', 'ago') && has('दिन', 'din', 'days', 'day')) {
    const n = nums.find((x) => x >= 1 && x <= 60);
    if (n) return toISODate(addDays(today, -n));
  }
  if (has('परसों', 'परसो', 'parson', 'parso')) return toISODate(addDays(today, -2));
  if (has('कल', 'काल्ह', 'काल', 'kal', 'yesterday')) return toISODate(addDays(today, -1));
  if (has('आज', 'aaj', 'aj', 'today', 'अभी', 'abhi')) return toISODate(today);
  for (const w of t) {
    if (w in WEEKDAYS) {
      const diff = (today.getDay() - WEEKDAYS[w] + 7) % 7;
      return toISODate(addDays(today, -diff));
    }
  }
  return null;
}

export function dateEn(iso: string): string {
  const d = fromISODate(iso);
  return `${d.getDate()} ${MONTHS_EN[d.getMonth()]} ${d.getFullYear()}`;
}
export function dateHi(iso: string): string {
  const d = fromISODate(iso);
  return `${d.getDate()} ${MONTHS_HI[d.getMonth()]}`;
}
/** "आज" / "कल" / "परसों" label relative to now, for the confirmation question. */
export function relativeDayHi(iso: string, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((today.getTime() - fromISODate(iso).getTime()) / 86400000);
  return diff === 0 ? 'आज' : diff === 1 ? 'कल' : diff === 2 ? 'परसों' : '';
}
export function timeHi(d: Date): string {
  const h = d.getHours();
  const part = h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 20 ? 'शाम' : 'रात';
  const h12 = h % 12 || 12;
  return `${part} ${h12} बजकर ${d.getMinutes()} मिनट`;
}
export function timeEn(d: Date): string {
  const h12 = d.getHours() % 12 || 12;
  return `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}

// ---------- the complaint ----------
const DEBIT_WORDS = [
  'कट', 'कटा', 'कटे', 'कटी', 'कटल', 'कटि', 'निकल', 'निकाल', 'डेबिट', 'गायब', 'उड़', 'चला गया', 'चल गइल', 'ट्रांजैक्शन',
  'फ्रॉड', 'फ्राड', 'धोखा', 'ठगी', 'ठग', 'गया पैसा', 'पैसा गया', 'पैसे गए', 'debit', 'deducted', 'cut', 'fraud', 'transaction', 'gone', 'kat', 'kata', 'kat gaya',
].map(norm);

export type ComplaintKind = 'unauthorised_debit' | 'other';

export function classifyComplaint(input: string): ComplaintKind {
  const n = norm(input);
  return DEBIT_WORDS.some((w) => n.includes(w)) ? 'unauthorised_debit' : 'other';
}
