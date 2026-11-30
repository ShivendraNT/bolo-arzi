// English: the master copy of every line (the AI localises these into any language, and they are the
// on-screen subtitles), plus the English and Hinglish words that are understood on every call.
import { BANKS, type BankId } from '../banks';
import { fromISODate, timeEn } from '../dates';
import type { LangPack } from './types';

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS = 'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth'.split(' ');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function words(n: number): string {
  n = Math.round(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  const parts: string[] = [];
  for (const [u, w] of [[1e7, 'crore'], [1e5, 'lakh'], [1000, 'thousand'], [100, 'hundred']] as const) {
    if (n >= u) {
      parts.push(`${words(Math.floor(n / u))} ${w}`);
      n %= u;
    }
  }
  if (n > 0) parts.push(words(n));
  return parts.join(' ');
}

const numbers: Record<string, number> = {};
ONES.forEach((w, i) => (numbers[w] = i));
TENS.forEach((w, i) => w && (numbers[w] = i * 10));
ORDINALS.forEach((w, i) => (numbers[w] = i + 1));
Object.assign(numbers, {
  twentieth: 20, thirtieth: 30, oh: 0,
  // Hinglish (Chrome sometimes writes Hindi in Latin letters)
  ek: 1, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50,
});

export const EN: LangPack = {
  code: 'en',
  name: 'English',
  nameEn: 'English',
  bcp47: 'en-IN',
  negationFirst: true,
  words: {
    numbers,
    multipliers: { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, crore: 1e7, crores: 1e7, sau: 100, hazar: 1000, hazaar: 1000, hajar: 1000, hajaar: 1000 },
    wholeFractions: { dedh: 1.5, dhai: 2.5 },
    prefixFractions: { saadhe: 0.5, sadhe: 0.5, sava: 0.25, savaa: 0.25, paune: -0.25 },
    repeat: { double: 2, triple: 3 },
    yes: ['yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'correct', 'right', 'sure', 'fine', 'absolutely', 'exactly', 'true', 'haan', 'han', 'ha', 'haa', 'theek', 'thik', 'sahi'],
    no: ['no', 'nope', 'nah', 'wrong', 'incorrect', 'not', 'never', 'didnt', 'dont', 'havent', 'hasnt', 'wasnt', 'isnt', 'nothing', 'nobody', 'none', 'naa', 'na', 'nahi', 'nahin', 'naahi', 'galat'],
    yesAlone: ['ji'],
    yesFiller: ['it', 'is', 'its', 'that', 'thats', 'this', 'please', 'do', 'make', 'final', 'go', 'ahead', 'all', 'good', 'madam', 'maam', 'sir', 'hai', 'ba', 'kar', 'ji'],
    negations: ['not', 'no', 'didnt', 'dont', 'never', 'nahi', 'na'],
    but: ['but', 'however', 'though', 'although', 'lekin', 'par'],
    secretWords: ['otp', 'pin', 'cvv', 'password', 'mpin'], // not "upi": "money went through UPI" is the commonest complaint
    secretPhrases: ['o t p', 'card number', 'card no', 'one time password', 'upi pin'],
    months: MONTHS.map((m) => [m.toLowerCase(), m.slice(0, 3).toLowerCase(), ...(m === 'September' ? ['sept'] : [])]),
    weekdays: [['sunday'], ['monday'], ['tuesday'], ['wednesday'], ['thursday'], ['friday'], ['saturday']],
    today: ['today', 'this morning', 'this afternoon', 'this evening', 'tonight', 'just now', 'aaj', 'aj'],
    yesterday: ['yesterday', 'last night', 'kal'],
    dayBefore: ['day before yesterday', 'parson', 'parso'],
    ago: ['ago', 'back', 'before', 'pahle', 'pehle'],
    days: ['day', 'days', 'din'],
    dateWords: ['date', 'the', 'tarikh', 'tareekh'],
    nameFiller: ['my', 'name', 'is', 'i', 'am', 'im', 'this', 'the', 'its', 'it', 'mrs', 'mr', 'ms', 'miss', 'myself', 'here', 'speaking', 'mera', 'naam', 'hai', 'ba'],
    placeFiller: ['branch', 'the', 'in', 'at', 'near', 'it', 'is', 'its', 'my', 'account', 'bank', 'of', 'area', 'wala', 'me', 'mein', 'hai'],
    nameWords: ['name', 'naam'],
    branchWords: ['branch'],
    moneyWords: ['rupee', 'rupees', 'rs', 'inr', 'thousand', 'hundred', 'lakh', 'hazar', 'hazaar', 'sau'],
    otpWords: ['otp', 'pin', 'password'],
    linkWords: ['link', 'url'],
    debitWords: ['debit', 'debited', 'deducted', 'deduct', 'cut', 'fraud', 'transaction', 'gone', 'missing', 'stolen', 'taken', 'withdrawn', 'scam', 'cheated', 'kat', 'kata', 'kat gaya', 'nikal'],
  },
  banks: Object.fromEntries(BANKS.map((b) => [b.id, { name: b.en, aliases: [] }])) as unknown as Record<BankId, { name: string; aliases: string[] }>,
  fallbackBanks: ['sbi', 'pnb', 'bob', 'canara', 'union'],
  say: {
    greeting: 'Namaste, this is Bolo Arzi. One important thing first: we never ask for an OTP, PIN or money. Now, in your own words, tell me what happened.',
    sorry: 'Sorry, I could not hear that properly. Could you say it once more?',
    noisy: 'It sounds noisy around you. No problem, your progress is saved. Call again from a quieter place and we will continue from here.',
    noVoice: 'I cannot hear you. No problem, your progress is saved. Please call again in a little while.',
    secretWarning: 'Stop, stop! Do not tell this number to anyone, not even us. We never ask for an OTP, PIN or card number.',
    resume: (step) => `Welcome back. Last time we got to "${step}". Let us continue from there.`,
    netRetry: 'The internet is a little slow. One second, trying again.',
    ask: {
      complaint: 'Tell me, what happened?',
      urgent: 'The most urgent thing first: call 1930 and tell your bank right away. Have you already told the bank?',
      screen: 'Now two small questions. Did you tell anyone an OTP or PIN, or tap a link on your phone?',
      screenOtp: 'Did you tell anyone an OTP or PIN?',
      screenLink: 'And did you tap on any link?',
      name: 'For the letter, what is your full name?',
      bank: (name) => `${name ? `Thank you, ${name}. ` : ''}Which bank is your account in?`,
      branch: (bank) => `${bank ? `Okay, ${bank}. ` : ''}Which branch is the account in? Just say the place.`,
      last4: 'Now tell me only the last four digits of your account number, not the full number.',
      last4Confirm: (digits) => `${digits}. Is that right?`,
      debitDate: 'And on which day was the money taken?',
      debitDateConfirm: (date, rel) => `${date}${rel ? `, that is ${rel}` : ''}. Is that right?`,
      amount: 'How many rupees were taken?',
      amountDigits: 'Say the amount one digit at a time, like eight, zero, zero, zero.',
      amountConfirm: (amount) => `${amount} rupees. Is that right?`,
      correction: 'What should I change? Just tell me the correct detail.',
      final: 'That is the whole letter. There is space at the bottom for your thumbprint or signature. Shall I make it final?',
      bye: 'Thank you. Take care. You can hang up now.',
      bankFallback: (bank) => `Is your bank ${bank}?`,
      dateFallback: (rel) => `Was the money taken ${rel}?`,
    },
    reply: {
      understood: 'Oh, I am sorry to hear that. Do not worry, we will make the letter together right now.',
      urgentYes: 'You did the right thing. I have noted the time.',
      urgentNo: 'That is okay. Just be sure to tell 1930 and your bank after this call.',
      oneAtATime: 'Okay, let me ask one at a time.',
      dontWorry: 'Do not worry, this happens to many people. It is not your fault.',
      screenClean: 'That is good.',
      bankBlank: 'No problem, we will leave the bank name blank in the letter. You can fill it in later.',
      last4Trimmed: 'I kept only the last four digits and deleted the rest.',
      last4Again: 'Okay, please say it again.',
      dateExample: 'No problem. Say the date, like the twenty-eighth of November.',
      dateFuture: 'That date is still to come. On which day was the money taken?',
      okay: 'Okay.',
      amountZero: 'The amount cannot be zero. How many rupees were taken?',
      readbackIntro: 'Your letter is ready. I will now read it to you line by line. Say "okay" if a line is right, or tell me the correct detail.',
      readbackSorry: 'Sorry, I did not catch that. Say "okay" if the line is right, or tell me the correct detail.',
      correctionSorry: 'Sorry, I did not catch that. Tell me the correct detail for what is wrong.',
      keepLine: 'Okay, we will keep this line as it is.',
      finalAgain: 'Okay, I will read it again from the start.',
      finalJustYes: 'To make it final, just say "yes".',
      changed: 'Okay, I have changed it. Listen once more.',
      justYesNo: 'Just say yes or no.',
      speakSlowly: 'Please speak a little slowly and clearly.',
      unsupportedAsk: 'Sorry, for now I can only write letters about money taken from an account without permission. Did that happen to you?',
      unsupported: 'For now I can only write letters about money taken without permission. Other letters are coming soon. Thank you.',
    },
    approve: {
      code: (code) => `Done! Your letter is final. Note down the print code: ${code}.`,
      howToPrint: 'Give this code at any print shop or CSC. Then add your thumbprint or signature and hand the letter to the bank.',
      otpNext: 'The bank will investigate. If it is not resolved in thirty days, go to the RBI Ombudsman.',
      creditBy: (date) => `By the rules, the bank should return the money by ${date}. If it is not resolved in thirty days, go to the RBI Ombudsman.`,
      noPromise: (onTime) => `We cannot promise the money will come back, but your letter is correct${onTime ? ', and on time' : ''}. Take care.`,
    },
  },
  letter: {
    to: (bank, branch) => `This letter is to the Branch Manager of ${bank}, ${branch} branch.`,
    who: (name, last4) => `My name is ${name}. The last four digits of my account are ${last4}.`,
    what: (date, amount) => `On ${date}, ${amount} rupees were taken from my account. I did not make this transaction.`,
    how: (otp, link) =>
      otp
        ? `Someone tricked me into sharing an OTP or PIN${link ? ', and I tapped a link they sent' : ''}. I never meant to pay this money.`
        : link
          ? 'I tapped a link I received, but I did not tell anyone an OTP or PIN, and I did not send this money.'
          : 'I did not tell anyone an OTP or PIN, and I did not tap any link.',
    when: (reported, letterDate) => (reported ? `I have already told the bank about this. That was noted on ${reported.date}, at ${reported.time}.` : `I am telling the bank through this letter, dated ${letterDate}.`),
    ask: (otp, amount) =>
      otp
        ? 'Please stop any more debits right away, look into this transaction, and give me a written acknowledgement with a complaint number.'
        : `Under the RBI rules of 2017, please return ${amount} rupees within ten working days, stop any more debits, and give me a written acknowledgement.`,
  },
  steps: {
    complaint: 'Your problem', urgent: 'Urgent steps', screen: 'Safety questions', screen_otp: 'Safety questions', screen_link: 'Safety questions',
    name: 'Name', bank: 'Bank', branch: 'Branch', last4: 'Account (last 4 digits)', last4_confirm: 'Account (last 4 digits)',
    debitDate: 'Date of debit', debitDate_confirm: 'Date of debit', amount: 'Amount', amount_confirm: 'Amount', readback: 'Letter read-back',
    correction: 'Correction', final: 'Approval', done: 'Complaint file', unsupported: 'Not supported yet',
  },
  ui: {
    tagline: 'Say your problem. Hear your application before you sign.',
    speaking: 'Speaking', listening: 'Listening', thinking: 'Thinking', paused: 'Paused', done: 'Done',
    micBlocked: 'Microphone blocked. Allow it in the address bar, or play the sample call.',
    noSupport: 'This browser cannot recognise speech. Open Chrome, or play the sample call.',
    offline: 'You are offline. Your progress is saved; the letter and print still work.',
    deleted: 'Everything saved on this device was deleted.',
  },
  numberWords: words,
  date: (iso) => {
    const d = fromISODate(iso);
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  },
  time: timeEn,
  relDay: ['today', 'yesterday', 'the day before yesterday'],
  sample: {
    caller: 'Meera Iyer',
    from: 'Bengaluru, Karnataka',
    script: [
      'Hello, twelve thousand five hundred rupees got deducted from my account. I did not make any payment.',
      'Yes, I called the bank already.',
      'No, I did not share anything with anyone.',
      'My name is Meera Iyer.',
      'HDFC Bank.',
      'Jayanagar branch.',
      'Hmm, wait, let me check my passbook.',
      'Three zero five eight.',
      'Yes.',
      'This morning.',
      'Yes.',
      'Yes, correct.',
      'Okay.',
      "Yes, that's right.",
      'No, it happened last night, not today.',
      "Yes, now it's right.",
      'Okay.',
      'Correct.',
      'Fine.',
      'Yes, please make it final.',
    ],
    expect: { name: 'Meera Iyer', bank: 'HDFC Bank', branch: 'Jayanagar', last4: '3058', debitDate: '2026-11-28', amount: 12500, otpShared: false, clickedLink: false },
  },
};
