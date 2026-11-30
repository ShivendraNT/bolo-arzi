// Everything the call understands, for any language pack: numbers, digits, yes/no, secrets,
// corrections, dates, banks, names, places and the complaint. All on-device rules, no AI.
// English and Hinglish words (the English pack's lexicon) are understood on every line.
import { BANKS, type BankId } from './banks';
import { addDays, toISODate } from './dates';
import { EN } from './lang/en';
import type { LangPack, Lexicon } from './lang/types';
import { isLatin, norm, romanize, tokens } from './text';

type ListKey = { [K in keyof Lexicon]-?: NonNullable<Lexicon[K]> extends string[] ? K : never }[keyof Lexicon];
type MapKey = 'numbers' | 'multipliers' | 'wholeFractions' | 'prefixFractions' | 'repeat';
export type YesNo = 'yes' | 'no' | null;
export type Parser = ReturnType<typeof build>;

const cache = new WeakMap<LangPack, Parser>();
export function parser(L: LangPack): Parser {
  let p = cache.get(L);
  if (!p) cache.set(L, (p = build(L)));
  return p;
}

function build(L: LangPack) {
  const packs = L === EN ? [EN] : [EN, L]; // the pack's own words win over English ones
  const list = (k: ListKey) => [...new Set(packs.flatMap((p) => p.words[k] ?? []).map(norm).filter(Boolean))];
  const map = (k: MapKey) => {
    const m = new Map<string, number>();
    for (const p of packs) for (const [w, v] of Object.entries(p.words[k] ?? {})) m.set(norm(w), v);
    return m;
  };
  /** A word matcher: exact, or (for joining languages) a native word followed by a suffix. */
  const words = (k: ListKey, prefix = !!L.prefixMatch) => {
    const all = list(k);
    const exact = new Set(all);
    const stems = prefix ? all.filter((w) => w.length >= 3 && !isLatin(w)) : [];
    return (t: string) => exact.has(t) || stems.some((w) => t.startsWith(w));
  };
  /** Like words(), but entries may be phrases ("day before yesterday"). */
  const phrases = (k: ListKey) => {
    const multi = list(k).filter((w) => w.includes(' '));
    const single = words(k);
    return (t: string[]) => t.some(single) || multi.some((w) => ` ${t.join(' ')} `.includes(` ${w} `));
  };
  /** Mentioned anywhere: native words as substrings (they take suffixes), Latin words as whole words. */
  const mentions = (k: ListKey) => {
    const all = list(k);
    return (input: string) => {
      const n = norm(input);
      return all.some((w) => (isLatin(w) ? ` ${n} `.includes(` ${w} `) : n.includes(w)));
    };
  };

  // ---------- numbers ----------
  const NUM = map('numbers');
  const MULT = map('multipliers');
  const WHOLE = map('wholeFractions');
  const PREFIX = map('prefixFractions');
  const REPEAT = map('repeat');
  const DIGITS = /^\d+(\.\d+)?$/;
  const split = (t: string) =>
    DIGITS.test(t) || NUM.has(t) || MULT.has(t) ? [t] : (L.words.splitNumber?.(t)?.flatMap((x) => tokens(x)) ?? [t]);
  const numTokens = (input: string) => tokens(input).flatMap(split);
  const isNum = (t: string) => DIGITS.test(t) || NUM.has(t) || MULT.has(t) || WHOLE.has(t) || PREFIX.has(t);

  function evalRun(run: string[]): number {
    let total = 0;
    let cur = 0;
    let frac = 0;
    for (let i = 0; i < run.length; i++) {
      const t = run[i];
      // Chrome glues a spoken number word to its zeros: "दो000" is 2 × 1000, not 2 + 0.
      if (/^0{2,}$/.test(t) && i > 0 && NUM.has(run[i - 1])) cur *= 10 ** t.length;
      else if (DIGITS.test(t)) cur += Number(t);
      else if (NUM.has(t)) cur += NUM.get(t)!;
      else if (WHOLE.has(t)) cur += WHOLE.get(t)!;
      else if (PREFIX.has(t)) frac = PREFIX.get(t)!;
      else if (MULT.has(t)) {
        const m = MULT.get(t)!;
        const base = (cur || 1) + frac;
        frac = 0;
        if (m === 100) cur = base * 100;
        else {
          total += base * m;
          cur = 0;
        }
      }
    }
    return Math.floor(total + cur + 1e-9); // paise are dropped: 2,500.50 -> 2500
  }

  /** All numbers spoken in the text, one per contiguous run of number words. Two written numbers in a row
   *  are two numbers ("not 12,500, 15,000"); "and" may join words ("eight thousand nine hundred and ninety nine"). */
  function numbersIn(input: string): number[] {
    const out: number[] = [];
    let run: string[] = [];
    const t = numTokens(input);
    for (let i = 0; i < t.length; i++) {
      const w = t[i];
      if (isNum(w) && DIGITS.test(w) && run.length && DIGITS.test(run[run.length - 1])) {
        out.push(evalRun(run));
        run = [w];
      } else if (isNum(w)) run.push(w);
      else if (w === 'and' && run.length && i + 1 < t.length && isNum(t[i + 1])) continue;
      else if (run.length) {
        out.push(evalRun(run));
        run = [];
      }
    }
    if (run.length) out.push(evalRun(run));
    return out.filter((n) => Number.isFinite(n));
  }

  /** "आठ हज़ार", "साढ़े तीन हज़ार", "₹8,000" -> rupees. The largest number wins. */
  function amount(input: string): number | null {
    const nums = numbersIn(input);
    return nums.length ? Math.max(...nums) : null;
  }

  /** Digit by digit: "चार दो सात एक", "बयालीस इकहत्तर", "डबल पाँच" -> "4271", "55". */
  function digits(input: string): string {
    let out = '';
    let repeat = 1;
    for (const t of numTokens(input)) {
      if (REPEAT.has(t)) {
        repeat = REPEAT.get(t)!;
        continue;
      }
      let d = '';
      if (/^\d+$/.test(t)) d = t;
      else if (NUM.has(t) && NUM.get(t)! < 100) d = String(NUM.get(t));
      else continue;
      out += d.repeat(repeat);
      repeat = 1;
    }
    return out;
  }

  // ---------- yes / no ----------
  const YES = words('yes');
  const NO_WORD = words('no');
  const noSuffixes = (L.words.noSuffixes ?? []).map(norm).filter(Boolean);
  const NO = (t: string) => NO_WORD(t) || noSuffixes.some((s) => t.length > s.length && t.endsWith(s));
  const JI = words('yesAlone');
  const FILLER = words('yesFiller');

  function yesNo(input: string): YesNo {
    const t = tokens(input);
    const y = t.some(YES);
    const n = t.some(NO);
    if (y && !n) return 'yes';
    if (n && !y) return 'no';
    // "सही नहीं", "ठीक नहीं" (the negation follows), "not right" (in English it comes first): a negated yes is a no.
    if (y && n && t.some((w, i) => NO(w) && YES(t[L.negationFirst ? i + 1 : i - 1] ?? ''))) return 'no';
    if (!y && !n && t.length > 0 && t.every((w) => JI(w) || FILLER(w)) && t.some(JI)) return 'yes';
    return null;
  }
  /** The whole answer is only yes/no words ("हाँ जी", "ना"): not a name or a place. */
  function isBareYesNo(input: string): boolean {
    const t = tokens(input);
    return t.length > 0 && t.every((w) => YES(w) || NO(w) || JI(w) || FILLER(w));
  }
  /** Only a bare approval: "हाँ", "ठीक बा", "हाँ पक्का कर दो". */
  function isYesAlone(input: string): boolean {
    const t = tokens(input);
    return t.length > 0 && t.some((w) => YES(w) || JI(w)) && t.every((w) => YES(w) || JI(w) || FILLER(w));
  }

  // ---------- safety ----------
  const SECRET = words('secretWords', false); // exact only: a postal "पिनकोड" is not a PIN
  const SECRET_PHRASES = list('secretPhrases');
  // "OTP" and "PIN" are English words in every Indian language, written in its own script: ओटीपी, ஓடிபி, ওটিপি.
  // Spelled in English letters they all come back to the same few forms.
  const SECRET_SOUNDS = new Set(['otipi', 'odibi', 'otibi', 'odipi', 'otp', 'pin', 'pinn', 'sivivi', 'cvv', 'empin', 'pasvard', 'pasward']);
  const isSecretWord = (w: string) => SECRET(w) || (!isLatin(w) && SECRET_SOUNDS.has(romanize(w).toLowerCase()));
  /** An OTP / PIN / CVV / card number being read out. Never stored, never shown.
   *  `partial`: a transcript still being spoken; the digits arrive one by one, so hide at the first. */
  function secret(input: string, opts: { allowLongDigits?: boolean; partial?: boolean } = {}): boolean {
    const n = norm(input);
    const d = digits(input);
    const longestRun = Math.max(0, ...(n.match(/\d+/g) ?? []).map((r) => r.length));
    const t = tokens(input);
    // "pin code 560041" is a postal code
    const said = t.some((w, i) => isSecretWord(w) && !/^(code|kod|कोड)$/.test(t[i + 1] ?? ''));
    const mentioned = said || SECRET_PHRASES.some((p) => ` ${n} `.includes(` ${p} `) || (!isLatin(p) && n.includes(p)));
    if (mentioned && d.length >= (opts.partial ? 1 : 3)) return true;
    if (!opts.allowLongDigits && (longestRun >= 12 || d.length >= 12)) return true;
    return false;
  }

  // ---------- corrections ----------
  const NEG = words('negations');
  /** Drop what is negated: "कल रात कटा, आज नहीं" -> "कल रात कटा"; English "not today" -> "". */
  function dropNegated(input: string): string {
    const t = tokens(input);
    const out: string[] = [];
    for (let i = 0; i < t.length; i++) {
      if (!L.negationFirst && i + 1 < t.length && NEG(t[i + 1]) && !NEG(t[i])) i++;
      else if (!L.negationFirst && NEG(t[i]) && out.length && i > 0) continue;
      // In English a "no" that opens the answer is only "no," ("No, it was yesterday"), not a negation.
      else if (L.negationFirst && NEG(t[i]) && i + 1 < t.length && !(i === 0 && t[i] === 'no')) i++;
      else out.push(t[i]);
    }
    return out.join(' ');
  }
  /** The part of a correction that holds the new value: "आठ हज़ार नहीं, नौ हज़ार" -> "नौ हज़ार". */
  function correctionPart(input: string): string {
    const t = tokens(input);
    let last = -1;
    t.forEach((w, i) => NEG(w) && (last = i));
    if (last < 0) return dropNegated(input);
    const part = L.negationFirst ? t.slice(0, last) : t.slice(last + 1);
    return part.join(' ').trim() || dropNegated(input);
  }

  // ---------- dates ----------
  const months = packs.flatMap((p) => p.words.months.flatMap((spellings, i) => spellings.map((s) => [norm(s), i] as const)));
  const weekdays = packs.flatMap((p) => p.words.weekdays.flatMap((spellings, i) => spellings.map((s) => [norm(s), i] as const)));
  const indexOf = (table: (readonly [string, number])[], t: string) => {
    const hit = table.find(([w]) => w === t) ?? (L.prefixMatch ? table.find(([w]) => w.length >= 3 && !isLatin(w) && t.startsWith(w)) : undefined);
    return hit ? hit[1] : null;
  };
  const TODAY = phrases('today');
  const YESTERDAY = phrases('yesterday');
  const DAY_BEFORE = phrases('dayBefore');
  const AGO = words('ago');
  const DAYS = words('days');
  const DATE_WORD = words('dateWords');

  /** "आज सुबह", "कल रात", "परसों", "28 नवंबर", "अट्ठाईस तारीख", "सोमवार" -> yyyy-mm-dd */
  function date(input: string, now: Date): string | null {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const t = tokens(dropNegated(input));
    let month: number | null = null;
    for (const w of t) month = indexOf(months, w) ?? month;
    const nums = numbersIn(t.join(' '));
    const days = nums.filter((n) => n >= 1 && n <= 31);
    const year = nums.find((n) => n >= 2000 && n <= 2100);
    // "2 days ago, in the evening" is a count of days, not the 2nd ("may" and "the" are not dates here)
    if (t.some(AGO) && t.some(DAYS)) {
      const n = nums.find((x) => x >= 1 && x <= 60);
      if (n) return toISODate(addDays(today, -n));
    }
    if (days.length && (month !== null || t.some(DATE_WORD))) {
      const day = days[0];
      let m = month ?? today.getMonth();
      let y = year ?? today.getFullYear();
      if (month === null && day > today.getDate()) m -= 1;
      if (month !== null && year === undefined && month > today.getMonth()) y -= 1;
      return toISODate(new Date(y, m, day));
    }
    if (DAY_BEFORE(t)) return toISODate(addDays(today, -2));
    if (YESTERDAY(t)) return toISODate(addDays(today, -1));
    if (TODAY(t)) return toISODate(today);
    for (const w of t) {
      const wd = indexOf(weekdays, w);
      if (wd !== null) return toISODate(addDays(today, -((today.getDay() - wd + 7) % 7)));
    }
    return null;
  }

  // ---------- banks ----------
  const bankAliases = BANKS.map((b) => ({
    b,
    aliases: [...b.latin, ...(L.banks[b.id]?.aliases ?? []), L.banks[b.id]?.name ?? ''].map(norm).filter(Boolean),
  }));
  /** "स्टेट बैंक", "SBI", "एस बी आई" -> State Bank of India. The longest matching alias wins. */
  function bank(input: string): { id: BankId; en: string; loc: string } | null {
    const n = norm(input);
    const squashed = n.replace(/\s/g, '');
    const spelled = n.replace(/\b(\w) (?=\w\b)/g, '$1'); // "s b i" -> "sbi"
    let best: { id: BankId; en: string; len: number } | null = null;
    for (const { b, aliases } of bankAliases) {
      for (const a of aliases) {
        const hit = isLatin(a) ? ` ${n} `.includes(` ${a} `) || ` ${spelled} `.includes(` ${a} `) : n.includes(a) || squashed.includes(a.replace(/\s/g, ''));
        if (hit && (!best || a.length > best.len)) best = { id: b.id, en: b.en, len: a.length };
      }
    }
    return best && { id: best.id, en: best.en, loc: L.banks[best.id].name };
  }

  // ---------- names and places ----------
  // A name or place answer may carry "no", "wrong", "yes", "but": never part of the name ("नहीं, नाम गलत है").
  const BUT = words('but');
  const notAName = (w: string) => YES(w) || NO(w) || JI(w) || NEG(w) || BUT(w);
  const nameFiller = words('nameFiller');
  const placeFiller = words('placeFiller');
  const NAME_FILLER = (w: string) => nameFiller(w) || notAName(w);
  const PLACE_FILLER = (w: string) => placeFiller(w) || notAName(w);
  const toLatin = L.romanize ?? romanize;
  const keep = (input: string, filler: (t: string) => boolean) =>
    input
      .replace(/[।॥,.!?]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !filler(norm(w)))
      .join(' ')
      .trim();
  const named = (loc: string) => (loc.replace(/\s/g, '').length < 2 ? null : { loc, en: toLatin(loc) });

  return {
    numbersIn,
    amount,
    digits,
    yesNo,
    isBareYesNo,
    isYesAlone,
    secret,
    dropNegated,
    correctionPart,
    date,
    bank,
    name: (input: string) => named(keep(input, NAME_FILLER)),
    place: (input: string) => named(keep(input, PLACE_FILLER)),
    complaint: (input: string): 'unauthorised_debit' | 'other' => (mentions('debitWords')(input) ? 'unauthorised_debit' : 'other'),
    mentionsName: mentions('nameWords'),
    mentionsBranch: mentions('branchWords'),
    mentionsMoney: mentions('moneyWords'),
    mentionsOtp: mentions('otpWords'),
    mentionsLink: mentions('linkWords'),
    saysBut: (input: string) => tokens(input).some(BUT),
    /** The part of the answer about one thing: "OTP नहीं बताया पर लिंक दबाया" -> "लिंक दबाया". */
    clauseAbout(input: string, about: (s: string) => boolean): string | null {
      const parts = input.split(/[,،।.;!?]+/).flatMap((c) => {
        const out: string[][] = [[]];
        for (const w of c.split(/\s+/).filter(Boolean)) {
          if (BUT(norm(w))) out.push([]);
          else out[out.length - 1].push(w);
        }
        return out.map((x) => x.join(' '));
      });
      return parts.find((c) => c.trim() && about(c)) ?? null;
    },
  };
}

// ---------- spoken output ----------
/** "4271" -> "चार दो, सात एक": digits read in pairs. */
export function digitsInPairs(d: string, L: LangPack): string {
  const w = [...d].map((c) => L.numberWords(Number(c)));
  const out: string[] = [];
  for (let i = 0; i < w.length; i += 2) out.push(w.slice(i, i + 2).join(' '));
  return out.join(', ');
}
/** "472915" -> "चार सात दो, नौ एक पाँच": a code read one digit at a time, in threes. */
export function digitsSpoken(d: string, L: LangPack): string {
  const w = [...d].map((c) => L.numberWords(Number(c)));
  const out: string[] = [];
  for (let i = 0; i < w.length; i += 3) out.push(w.slice(i, i + 3).join(' '));
  return out.join(', ');
}
/** Numerals -> words before a voice speaks them: up to 99 as a number, longer ones digit by digit (1930). */
export function speakable(text: string, L: LangPack): string {
  return text.replace(/\d+/g, (r) => (r.length <= 2 ? L.numberWords(Number(r)) : [...r].map((c) => L.numberWords(Number(c))).join(' ')));
}
