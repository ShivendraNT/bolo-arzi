// Hindi / Bhojpuri / Hinglish text understanding, all on-device.
// Chrome's hi-IN recogniser returns Devanagari, sometimes with ASCII digits or
// English words, so every parser accepts all three.

const DEV_DIGITS = '०१२३४५६७८९';

/** Lower-case, unify nukta/chandrabindu variants, strip punctuation. */
export function norm(input: string): string {
  let s = input.normalize('NFC');
  s = s.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
  s = s.replace(/(\d),(?=\d)/g, '$1'); // 8,000 -> 8000
  s = s.replace(/(\d+)\.\d+/g, '$1'); // paise are dropped: 2500.50 -> 2500
  s = s.toLowerCase();
  s = s.replace(/़/g, ''); // nukta: ज़ -> ज, ड़ -> ड
  s = s.replace(/ँ/g, 'ं'); // chandrabindu -> anusvara: हाँ -> हां
  s = s.replace(/₹/g, ' ');
  s = s.replace(/[।॥,.!?;:"'“”‘’()[\]{}…/\\–—_-]+/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

export function tokens(input: string): string[] {
  const n = norm(input);
  return n ? n.split(' ') : [];
}

// 0..99 have their own words in Hindi.
const HI_0_99 = (
  'शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस ' +
  'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस ' +
  'पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस ' +
  'अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ ' +
  'चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर ' +
  'अठहत्तर उनासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे ' +
  'बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'
).split(' ');

const NUM_WORDS = new Map<string, number>();
HI_0_99.forEach((w, i) => NUM_WORDS.set(norm(w), i));
const EXTRA: Record<string, number> = {
  पांच: 5, छः: 6, छे: 6, छ: 6, सुन्ना: 0, जीरो: 0, एगो: 1, दुगो: 2,
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, chah: 6, saat: 7,
  aath: 8, ath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50,
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  फाइव: 5, वन: 1, टू: 2, थ्री: 3, फोर: 4, सिक्स: 6, सेवन: 7, एट: 8, नाइन: 9,
};
for (const [w, v] of Object.entries(EXTRA)) NUM_WORDS.set(norm(w), v);

const MULT = new Map<string, number>(
  Object.entries({
    सौ: 100, sau: 100, hundred: 100, सै: 100,
    हजार: 1000, हज़ार: 1000, hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000, thousand: 1000, हजारे: 1000,
    लाख: 100000, lakh: 100000, lac: 100000,
    करोड: 10000000, करोड़: 10000000, crore: 10000000,
  }).map(([k, v]) => [norm(k), v]),
);
const WHOLE_FRACTION = new Map<string, number>(
  Object.entries({ डेढ़: 1.5, डेढ: 1.5, dedh: 1.5, ढाई: 2.5, dhai: 2.5, अढ़ाई: 2.5 }).map(([k, v]) => [norm(k), v]),
);
const PREFIX_FRACTION = new Map<string, number>(
  Object.entries({ साढ़े: 0.5, साढे: 0.5, saadhe: 0.5, sadhe: 0.5, सवा: 0.25, sava: 0.25, savaa: 0.25, पौने: -0.25, paune: -0.25 }).map(
    ([k, v]) => [norm(k), v],
  ),
);
const REPEAT = new Map<string, number>(
  Object.entries({ डबल: 2, double: 2, ट्रिपल: 3, triple: 3 }).map(([k, v]) => [norm(k), v]),
);

function isNumericToken(t: string): boolean {
  return /^\d+(\.\d+)?$/.test(t) || NUM_WORDS.has(t) || MULT.has(t) || WHOLE_FRACTION.has(t) || PREFIX_FRACTION.has(t);
}

function evalRun(run: string[]): number {
  let total = 0;
  let cur = 0;
  let frac = 0;
  for (const t of run) {
    if (/^\d+(\.\d+)?$/.test(t)) cur += Number(t);
    else if (NUM_WORDS.has(t)) cur += NUM_WORDS.get(t)!;
    else if (WHOLE_FRACTION.has(t)) cur += WHOLE_FRACTION.get(t)!;
    else if (PREFIX_FRACTION.has(t)) frac = PREFIX_FRACTION.get(t)!;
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
  return Math.round(total + cur);
}

/** All numbers spoken in the text, one per contiguous run of number words. */
export function numbersIn(input: string): number[] {
  const out: number[] = [];
  let run: string[] = [];
  for (const t of tokens(input)) {
    if (isNumericToken(t)) run.push(t);
    else if (run.length) {
      out.push(evalRun(run));
      run = [];
    }
  }
  if (run.length) out.push(evalRun(run));
  return out.filter((n) => Number.isFinite(n));
}

/** "आठ हज़ार", "साढ़े तीन हज़ार", "₹8,000", "8000" -> rupees. Largest number wins. */
export function parseAmount(input: string): number | null {
  const nums = numbersIn(input);
  return nums.length ? Math.max(...nums) : null;
}

/** Digit-by-digit reading: "चार दो सात एक", "बयालीस इकहत्तर", "डबल पाँच" -> "4271", "55". */
export function parseDigits(input: string): string {
  let out = '';
  let repeat = 1;
  for (const t of tokens(input)) {
    if (REPEAT.has(t)) {
      repeat = REPEAT.get(t)!;
      continue;
    }
    let d = '';
    if (/^\d+$/.test(t)) d = t;
    else if (NUM_WORDS.has(t) && NUM_WORDS.get(t)! < 100) d = String(NUM_WORDS.get(t));
    else continue;
    out += d.repeat(repeat);
    repeat = 1;
  }
  return out;
}

// ---------- yes / no ----------
const YES = new Set(
  ['हां', 'हाँ', 'हा', 'हं', 'ठीक', 'सही', 'बिल्कुल', 'बिलकुल', 'एकदम', 'ओके', 'हांजी', 'haan', 'han', 'ha', 'haa', 'ji', 'theek', 'thik', 'sahi', 'yes', 'ok', 'okay', 'yeah', 'हम्म'].map(norm),
);
// "जी" alone means yes, but "जी नहीं" means no, so it is only a yes on its own.
const JI = new Set(['जी', 'ji', 'जी।'].map(norm)
);
const NO = new Set(
  ['नहीं', 'नही', 'ना', 'नाहीं', 'नाही', 'गलत', 'ग़लत', 'नो', 'मत', 'नइखे', 'naa', 'na', 'nahi', 'nahin', 'naahi', 'galat', 'no', 'nope', 'wrong'].map(norm),
);
// Words that may surround a yes without changing it ("हाँ, पक्का कर दो").
const YES_FILLER = new Set(
  ['है', 'हैं', 'बा', 'बाटे', 'जी', 'पक्का', 'कर', 'दो', 'दीजिए', 'दिजिए', 'कीजिए', 'करो', 'दीं', 'दिहीं', 'भैया', 'दीदी', 'बहन', 'हे', 'आप', 'please', 'hai', 'ba', 'kar', 'do', 'it'].map(norm),
);

export type YesNo = 'yes' | 'no' | null;

export function parseYesNo(input: string): YesNo {
  const t = tokens(input);
  const y = t.some((w) => YES.has(w));
  const n = t.some((w) => NO.has(w));
  if (y && !n) return 'yes';
  if (n && !y) return 'no';
  if (!y && !n && t.length > 0 && t.every((w) => JI.has(w) || YES_FILLER.has(w)) && t.some((w) => JI.has(w))) return 'yes';
  return null;
}

/** The whole answer is just yes/no words ("हाँ जी", "ना"): not a name or a place. */
export function isBareYesNo(input: string): boolean {
  const t = tokens(input);
  return t.length > 0 && t.every((w) => YES.has(w) || NO.has(w) || JI.has(w) || YES_FILLER.has(w));
}

/** True only for a bare approval such as "हाँ", "ठीक बा", "हाँ पक्का कर दो". */
export function isYesAlone(input: string): boolean {
  const t = tokens(input);
  return t.length > 0 && (t.some((w) => YES.has(w)) || t.some((w) => JI.has(w))) && t.every((w) => YES.has(w) || JI.has(w) || YES_FILLER.has(w));
}

// ---------- spoken Hindi output ----------
export function hindiNumberWords(n: number): string {
  if (!Number.isFinite(n)) return '';
  n = Math.round(n);
  if (n < 100) return HI_0_99[n];
  const parts: string[] = [];
  const units: [number, string][] = [
    [10000000, 'करोड़'],
    [100000, 'लाख'],
    [1000, 'हज़ार'],
    [100, 'सौ'],
  ];
  for (const [u, w] of units) {
    if (n >= u) {
      parts.push(`${hindiNumberWords(Math.floor(n / u))} ${w}`);
      n %= u;
    }
  }
  if (n > 0) parts.push(HI_0_99[n]);
  return parts.join(' ');
}

/** "4271" -> "चार दो, सात एक" (digits read in pairs). */
export function digitsInPairs(d: string): string {
  const words = d.split('').map((c) => HI_0_99[Number(c)]);
  const pairs: string[] = [];
  for (let i = 0; i < words.length; i += 2) pairs.push(words.slice(i, i + 2).join(' '));
  return pairs.join(', ');
}

/** Read a code one digit at a time, in groups of three: "472 915". */
export function digitsSpoken(d: string): string {
  const words = d.split('').map((c) => HI_0_99[Number(c)]);
  const groups: string[] = [];
  for (let i = 0; i < words.length; i += 3) groups.push(words.slice(i, i + 3).join(' '));
  return groups.join(', ');
}

export function formatINR(n: number): string {
  return n.toLocaleString('en-IN');
}

// ---------- safety ----------
const SECRET_TOKENS = new Set(['otp', 'ओटीपी', 'pin', 'पिन', 'cvv', 'सीवीवी', 'पासवर्ड', 'password', 'mpin', 'एमपिन', 'upi'].map(norm));
const SECRET_PHRASES = ['ओ टी पी', 'कार्ड नंबर', 'card number', 'card no', 'यूपीआई पिन'].map(norm);
function mentionsSecret(input: string): boolean {
  const n = norm(input);
  return tokens(input).some((w) => SECRET_TOKENS.has(w)) || SECRET_PHRASES.some((p) => n.includes(p));
}

/** OTP / PIN / CVV / card number being read out. Never stored, never shown. */
export function containsSecret(input: string, opts: { allowLongDigits?: boolean } = {}): boolean {
  const n = norm(input);
  const digits = parseDigits(input);
  const longestRun = Math.max(0, ...(n.match(/\d+/g) ?? []).map((r) => r.length));
  if (mentionsSecret(input) && digits.length >= 3) return true;
  if (!opts.allowLongDigits && (longestRun >= 12 || digits.length >= 12)) return true;
  return false;
}

const NEGATIONS = new Set(['नहीं', 'नही', 'ना', 'नाहीं', 'नाही', 'nahi', 'na', 'not'].map(norm));

/** For a correction, the part that holds the new value: "आठ हज़ार नहीं, नौ हज़ार" -> "नौ हज़ार". */
export function correctionPart(input: string): string {
  const t = tokens(input);
  let last = -1;
  t.forEach((w, i) => NEGATIONS.has(w) && (last = i));
  const after = last >= 0 ? t.slice(last + 1).join(' ').trim() : '';
  return after || dropNegated(input);
}

/** Remove "X नहीं" so that "कल रात कटा, आज नहीं" keeps only "कल रात कटा". */
export function dropNegated(input: string): string {
  return tokens(input)
    .join(' ')
    .replace(/(\S+) (नहीं|नही|ना|नाहीं|nahi|na|not)(?= |$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
