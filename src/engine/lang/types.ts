// The contract every language pack fills in. A pack is plain data plus a few formatting
// functions: the call logic (machine.ts), the parsers (parse.ts) and the English letter are shared.
// Write every spoken line the way a kind, patient call-centre helper would say it on the phone,
// in everyday spoken register (not textbook or news-reader style). Lines are spoken by a TTS voice.
import type { BankId } from '../banks';
import type { CaseData, Step } from '../types';

/** A language code, e.g. "hi" (see src/engine/lang/index.ts). */
export type LangCode = string;

/** Words the parsers listen for. All are matched after norm() (lower case, no nukta, chandrabindu = anusvara).
 *  List the spellings Chrome's recogniser is likely to output, including common colloquial forms. */
export interface Lexicon {
  /** Every single word that is a number: at least 0–99 if the language has distinct words for them, or 0–19 plus tens. */
  numbers: Record<string, number>;
  /** hundred, thousand, lakh, crore (and their inflected/joined forms). */
  multipliers: Record<string, number>;
  /** Words that are a whole number with a half: डेढ़ = 1.5, ढाई = 2.5. */
  wholeFractions?: Record<string, number>;
  /** Words before a number that add a fraction: साढ़े = +0.5, सवा = +0.25, पौने = -0.25. */
  prefixFractions?: Record<string, number>;
  /** "double five" -> 55. */
  repeat?: Record<string, number>;
  /** Splits one fused number word into number words, e.g. Tamil "எட்டாயிரம்" -> ["எட்டு", "ஆயிரம்"]. Return null if not a number. */
  splitNumber?: (token: string) => string[] | null;

  yes: string[];
  no: string[];
  /** Word endings that make a verb negative (Dravidian: Tamil "வில்லை", Kannada "ಲ್ಲ"). */
  noSuffixes?: string[];
  /** Words that are a yes only when said alone (Hindi "जी"; "जी नहीं" is a no). */
  yesAlone?: string[];
  /** Words that may surround a yes without changing it ("हाँ, पक्का कर दो"): is, do it, please, sister… */
  yesFiller: string[];
  /** Negation words, used to find the new value in a correction ("आठ हज़ार नहीं, नौ हज़ार"). */
  negations: string[];
  /** "but", "however": a mixed screening answer ("no OTP, but I clicked a link"). */
  but: string[];

  secretWords: string[];
  secretPhrases: string[];

  /** 12 entries, January first. The first spelling of each is the one we speak. */
  months: string[][];
  /** 7 entries, Sunday first. */
  weekdays: string[][];
  today: string[];
  yesterday: string[];
  dayBefore: string[];
  /** "ago" / "before" in "two days ago". */
  ago: string[];
  /** "day"/"days" in "two days ago". */
  days: string[];
  /** The word for a calendar date: "तारीख". */
  dateWords: string[];

  /** Words to strip from a name answer: my, name, is, am, I… */
  nameFiller: string[];
  /** Words to strip from a branch answer: branch, in, at, near, of, the… */
  placeFiller: string[];
  /** A read-back correction that mentions one of these is about the name / branch. */
  nameWords: string[];
  branchWords: string[];
  /** rupees, thousand, hundred: an amount correction must mention money. */
  moneyWords: string[];
  otpWords: string[];
  linkWords: string[];
  /** The complaint: money taken/cut/gone/fraud. Matched anywhere in the text (substring). */
  debitWords: string[];
}

export interface Phrases {
  greeting: string;
  sorry: string;
  noisy: string;
  noVoice: string;
  secretWarning: string;
  resume: (step: string) => string;
  netRetry: string;
  ask: {
    complaint: string;
    urgent: string;
    screen: string;
    screenOtp: string;
    screenLink: string;
    name: string;
    bank: (name?: string) => string;
    branch: (bank?: string) => string;
    last4: string;
    last4Confirm: (digits: string) => string;
    debitDate: string;
    debitDateConfirm: (date: string, relDay: string) => string;
    amount: string;
    amountDigits: string;
    amountConfirm: (amountWords: string) => string;
    correction: string;
    final: string;
    bye: string;
    bankFallback: (bank: string) => string;
    dateFallback: (relDay: string) => string;
  };
  reply: {
    understood: string;
    urgentYes: string;
    urgentNo: string;
    oneAtATime: string;
    dontWorry: string;
    screenClean: string;
    bankBlank: string;
    last4Trimmed: string;
    last4Again: string;
    dateExample: string;
    dateFuture: string;
    okay: string;
    amountZero: string;
    readbackIntro: string;
    readbackSorry: string;
    correctionSorry: string;
    keepLine: string;
    finalAgain: string;
    finalJustYes: string;
    changed: string;
    justYesNo: string;
    speakSlowly: string;
    unsupportedAsk: string;
    unsupported: string;
  };
  approve: {
    code: (codeSpoken: string) => string;
    howToPrint: string;
    otpNext: string;
    creditBy: (date: string) => string;
    noPromise: (onTime: boolean) => string;
  };
}

/** The spoken twin of each paragraph of the English letter, read back to the caller line by line.
 *  Missing values arrive as "____". Amounts arrive as words, without the currency word. */
export interface LetterTwins {
  to: (bank: string, branch: string) => string;
  who: (name: string, last4Spoken: string) => string;
  what: (date: string, amountWords: string) => string;
  how: (otpShared: boolean, clickedLink: boolean) => string;
  when: (reported: { date: string; time: string } | null, letterDate: string) => string;
  ask: (otpShared: boolean, amountWords: string) => string;
}

export interface UiText {
  /** Under the call button: "Say your problem, hear your application, then sign." */
  tagline: string;
  speaking: string;
  listening: string;
  thinking: string;
  paused: string;
  done: string;
  micBlocked: string;
  noSupport: string;
  offline: string;
  deleted: string;
}

export interface SampleCall {
  /** The simulated caller, e.g. "Sunita Devi". */
  caller: string;
  /** Where she is from, in English, e.g. "Siwan, Bihar". */
  from: string;
  /** What Chrome's recogniser would return for each of her answers, in order. Must include one unclear
   *  answer (the bot says sorry) and one spoken correction during the read-back (the bot says it changed). */
  script: string[];
  /** The facts the call must end with. */
  expect: Partial<CaseData>;
}

export interface LangPack {
  code: LangCode;
  /** In its own script: "हिन्दी". */
  name: string;
  nameEn: string;
  /** For speech recognition and synthesis: "hi-IN". */
  bcp47: string;
  /** Dialects understood on the same line, in English (shown in the UI): "Bhojpuri". */
  alsoUnderstands?: string;
  /** Match lexicon words as prefixes of a spoken word (for languages that join suffixes: Tamil, Telugu…). */
  prefixMatch?: boolean;
  /** The negation comes before what it negates ("not today"), as in English. Indian languages: leave unset ("आज नहीं"). */
  negationFirst?: boolean;
  /** Latin spelling of a name or place in the English letter. Default: romanize(). */
  romanize?: (text: string) => string;
  words: Lexicon;
  /** Every bank, as the caller would say it. `name` is spoken back; aliases are what she may say. */
  banks: Record<BankId, { name: string; aliases: string[] }>;
  /** Five most common banks in this region, for the yes/no fallback ("Is it SBI?"). */
  fallbackBanks: BankId[];
  say: Phrases;
  letter: LetterTwins;
  steps: Record<Step, string>;
  ui: UiText;
  /** A number in words, 0 to 99,99,99,999 ("आठ हज़ार पाँच सौ"). parse(numberWords(n)) must give n back. */
  numberWords: (n: number) => string;
  /** A date as spoken: "29 नवंबर". Must parse back to the same date. */
  date: (iso: string) => string;
  /** A time of day as spoken: "सुबह 9 बजकर 12 मिनट". */
  time: (d: Date) => string;
  /** today, yesterday, the day before yesterday. */
  relDay: [string, string, string];
  sample: SampleCall;
}
