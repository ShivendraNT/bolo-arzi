// Regression tests for the 16 bugs found by the adversarial review of 29 Nov (engine + AI layer).
import { describe, expect, it } from 'vitest';
import { checkFacts, checkLines } from '../ai.mjs';
import { Machine } from '../src/engine/machine';
import { MASTER } from '../src/engine/lang';
import { EN } from '../src/engine/lang/en';
import { HI } from '../src/engine/lang/hi';
import { parser } from '../src/engine/parse';
import { sampleClock, sampleRng } from '../src/speech/sampleScript';
import type { Understood } from '../src/engine/types';

const NOW = new Date(2026, 10, 29, 9, 12);
const ai = (facts: Understood['facts'] = {}, answer: Understood['answer'] = null): Understood => ({ answer, unclear: false, facts });
const call = (pack = HI, lang = pack.code) => new Machine({ pack, lang, now: sampleClock(), rng: sampleRng });
function upTo(m: Machine, step: string, lines: [string, Understood?][]) {
  m.handle({ type: 'start' });
  for (const [text, u] of lines) {
    if (m.s.step === step) break;
    m.handle({ type: 'heard', text, ai: u });
  }
  expect(m.s.step).toBe(step);
}
const tamilTo = (step: string) => {
  const m = call(MASTER, 'ta');
  upTo(m, step, [
    ['பணம் போயிடுச்சு', ai({ complaint: 'unauthorised_debit' })],
    ['ஆமா', ai({}, 'yes')],
    ['இல்ல', ai({}, 'no')],
    ['லட்சுமி', ai({ name: 'Lakshmi', nameLocal: 'லட்சுமி' })],
    ['இந்தியன் பேங்க்', ai({ bank: 'Indian Bank' })],
    ['மதுரை', ai({ branch: 'Madurai', branchLocal: 'மதுரை' })],
    ['நாலு ரெண்டு ஏழு ஒண்ணு', ai({ last4: '4271' })],
    ['ஆமா', ai({}, 'yes')],
  ]);
  return m;
};
const hindiToReadback = () => {
  const m = call();
  upTo(m, 'readback', HI.sample.script.slice(0, 13).map((t) => [t] as [string]));
  return m;
};

describe('1. a "no" in another language never confirms a number', () => {
  it.each(['correct இல்ல', 'right இல்லம்மா'])('%s', (text) => {
    const m = tamilTo('last4_confirm');
    m.handle({ type: 'heard', text, ai: ai({}, 'no') });
    expect(m.s.confirmed).not.toContain('last4');
    expect(m.s.step).toBe('last4');
  });
});

describe('2. secrets are caught in every script', () => {
  const P = parser(MASTER);
  it.each(['माझा ओटीपी 456789 आहे', 'என் ஓடிபி 456789', 'আমার ওটিপি ৪৫৬৭৮৯', 'నా ఓటీపీ 456789', 'OTP ۴۵۶۷۸۹', '۴۱۱۱۱۱۱۱۱۱۱۱۱۱۱۱'])('%s', (t) => expect(P.secret(t)).toBe(true));
});

describe('3. in another language the AI reads the amount', () => {
  it('"5 हजार रुपये" in Marathi is 5000, not 5', () => {
    const m = new Machine({ pack: MASTER, lang: 'mr', now: sampleClock(), rng: sampleRng });
    m.handle({ type: 'start' });
    m.handle({ type: 'heard', text: 'माझ्या खात्यातून 5 हजार रुपये कापले गेले', ai: ai({ complaint: 'unauthorised_debit', amount: 5000 }) });
    expect(m.data.amount).toBe(5000);
  });
  it('a number rejected twice is asked digit by digit', () => {
    const m = call();
    upTo(m, 'amount_confirm', [['मेरे खाते से आठ हजार कट गए'], ['हाँ'], ['ना'], ['रमेश'], ['एसबीआई'], ['शकरपुर'], ['1234'], ['हाँ'], ['कल'], ['हाँ']]);
    m.handle({ type: 'heard', text: 'नहीं' });
    m.handle({ type: 'heard', text: 'आठ हजार' });
    const t = m.handle({ type: 'heard', text: 'नहीं' });
    expect(t.say.at(-1)!.text).toContain('एक-एक अंक');
  });
});

describe('4. a complaint during the read-back is not stored as the new value', () => {
  it.each(['नहीं, नाम गलत है', 'हाँ पर नाम गलत है'])('%s keeps the name', (text) => {
    const m = hindiToReadback();
    m.handle({ type: 'heard', text: 'ठीक' }); // line 1 (to) is fine
    m.handle({ type: 'heard', text });
    expect(m.data.name).toBe('Sunita Devi');
  });
  it('talking about the branch does not change the bank', () => {
    const m = hindiToReadback();
    m.handle({ type: 'heard', text: 'नहीं, ब्रांच सेंट्रल मार्केट वाली है' });
    expect(m.data.bank).toBe('State Bank of India');
  });
  it('a number that is not money does not change the amount', () => {
    const m = hindiToReadback();
    m.handle({ type: 'heard', text: 'ठीक' });
    m.handle({ type: 'heard', text: 'ठीक' });
    m.handle({ type: 'heard', text: 'हाँ, और मैंने 1930 पर भी बता दिया है' });
    expect(m.data.amount).toBe(8000);
  });
});

describe('5-9, 12-14. words, numbers, dates, banks', () => {
  const P = parser(EN);
  const H = parser(HI);
  it("English contractions: haven't, that's", () => {
    expect(P.yesNo("I haven't told the bank yet")).toBe('no');
    expect(P.isYesAlone("Yes, that's right")).toBe(true);
  });
  it('UPI and a postal PIN code are not secrets; a UPI PIN is', () => {
    expect(H.secret('UPI से 5000 कट गए')).toBe(false);
    expect(P.secret('5000 rupees were debited through UPI')).toBe(false);
    expect(P.secret('pin code 560041')).toBe(false);
    expect(H.secret('पिन कोड 841428')).toBe(false);
    expect(P.secret('my upi pin is 1234')).toBe(true);
  });
  it('Chrome glues a number word to its zeros: दो000 is 2000', () => {
    expect(H.amount('कल मेरे दो000 कट गए')).toBe(2000);
    expect(H.amount('आठ000 रुपये')).toBe(8000);
    expect(H.numbersIn('सुबह 9:00 बजे')).toEqual([9, 0]); // written digits are left alone
    expect(H.amount('कल मेरे 2000 कट गए')).toBe(2000);
  });
  it('the live transcript hides a PIN from its first digit', () => {
    expect(H.secret('हमार एटीएम के पिन चार', { partial: true })).toBe(true);
    expect(H.secret('हमार एटीएम के पिन चार')).toBe(false); // a finished sentence needs 3 digits
    expect(H.secret('ना ना, केहू के कुछ ना बतवनी। ना ओटीपी, ना कवनो लिंक।', { partial: true })).toBe(false);
  });
  it('7. a yes to "did that happen to you?" goes on', () => {
    const m = call();
    m.handle({ type: 'start' });
    m.handle({ type: 'heard', text: 'मुझे राशन कार्ड चाहिए' });
    m.handle({ type: 'heard', text: 'हाँ' });
    expect(m.s.step).toBe('urgent');
  });
  it('8. a hesitation is not a yes', () => expect(H.isYesAlone('हम्म')).toBe(false));
  it('9. "सही नहीं है" and "not right" are a no', () => {
    expect(H.yesNo('सही नहीं है')).toBe('no');
    expect(H.yesNo('ठीक नहीं है')).toBe('no');
    expect(P.yesNo('not right')).toBe('no');
    expect(H.yesNo('पता नहीं हाँ')).toBe(null);
  });
  it('12. amounts', () => {
    expect(H.amount('2.5 लाख')).toBe(250000);
    expect(P.amount('1.5 lakh')).toBe(150000);
    expect(P.numbersIn('Not 12,500, 15,000')).toEqual([12500, 15000]);
    expect(P.amount('eight thousand nine hundred and ninety nine')).toBe(8999);
    expect(H.amount('2,500.50 रुपये')).toBe(2500);
  });
  it('13. English dates', () => {
    expect(P.date('It was 2 days ago, in the evening', NOW)).toBe('2026-11-27');
    expect(P.date('Not yesterday, today', NOW)).toBe('2026-11-29');
    expect(P.date('It may be 3 days ago', NOW)).toBe('2026-11-26');
    expect(P.date('No, yesterday', NOW)).toBe('2026-11-28');
  });
  it('14. banks: the one not negated; City Union Bank', () => {
    const m = call();
    upTo(m, 'bank', [['मेरे खाते से पैसे कट गए'], ['हाँ'], ['ना'], ['रमेश']]);
    m.handle({ type: 'heard', text: 'एसबीआई नहीं, पीएनबी में खाता है' });
    expect(m.data.bank).toBe('Punjab National Bank');
    expect(H.bank('City Union Bank')?.en).toBe('City Union Bank');
  });
});

describe('11. screening answers only what she said', () => {
  it('"OTP तो नहीं बताया" asks about the link', () => {
    const m = call();
    upTo(m, 'screen', [['मेरे खाते से पैसे कट गए'], ['हाँ']]);
    m.handle({ type: 'heard', text: 'OTP तो नहीं बताया' });
    expect(m.data.otpShared).toBe(false);
    expect(m.data.clickedLink).toBeUndefined();
    expect(m.s.step).toBe('screen_link');
  });
  it('a correction on the "how" line judges each part separately', () => {
    const m = hindiToReadback();
    for (const t of ['ठीक', 'ठीक', 'ठीक']) m.handle({ type: 'heard', text: t });
    m.handle({ type: 'heard', text: 'हाँ, OTP बताया था, लिंक नहीं दबाया' });
    expect(m.data).toMatchObject({ otpShared: true, clickedLink: false });
  });
});

describe('15. a date in another year is read with its year', () => {
  it('2025 is said aloud before she confirms', () => {
    const m = tamilTo('debitDate');
    const t = m.handle({ type: 'heard', text: 'நேத்து', ai: ai({ debitDate: '2025-11-28' }) });
    expect(t.say.at(-1)!.text).toContain('2025');
  });
});

describe('16. the checks on AI answers', () => {
  it('numbers must keep their order; Urdu must be Urdu', () => {
    expect(checkLines('ta', ['4 2, 7 1. Is that right?'], ['1 7, 2 4. சரியா?'])).toBe(false);
    expect(checkLines('ta', ['4 2, 7 1. Is that right?'], ['4 2, 7 1. சரியா?'])).toBe(true);
    expect(checkLines('ur', ['Is that right?'], ['Is that right?'])).toBe(false);
  });
  it('facts must be real numbers and names without digits', () => {
    expect(checkFacts({ facts: { amount: true } }).facts.amount).toBeUndefined();
    expect(checkFacts({ facts: { amount: '0x1F4' } }).facts.amount).toBeUndefined();
    expect(checkFacts({ facts: { amount: 0.4 } }).facts.amount).toBeUndefined();
    expect(checkFacts({ facts: { name: 'Sunita 4271' } }).facts.name).toBeUndefined();
  });
  it('a too-long local name falls back to the English one, not her whole sentence', () => {
    const m = tamilTo('bank');
    expect(m.data.nameLoc).toBe('லட்சுமி');
    const m2 = call(MASTER, 'ta');
    upTo(m2, 'name', [['பணம் போயிடுச்சு', ai({ complaint: 'unauthorised_debit' })], ['ஆமா', ai({}, 'yes')], ['இல்ல', ai({}, 'no')]]);
    m2.handle({ type: 'heard', text: 'என் பேரு லட்சுமி தான் அம்மா', ai: ai({ name: 'Lakshmi', nameLocal: 'என் பேரு லட்சுமி தான் அம்மா' }) });
    expect(m2.data.nameLoc).toBe('Lakshmi');
  });
});

describe('a new value while confirming is a correction (found in the first real Gemini run)', () => {
  const toAmountConfirm = () => {
    const m = call();
    upTo(m, 'amount_confirm', [['मेरे खाते से आठ हजार कट गए'], ['हाँ'], ['ना'], ['रमेश'], ['एसबीआई'], ['शकरपुर'], ['1234'], ['हाँ'], ['कल'], ['हाँ']]);
    return m;
  };
  it('"नहीं, नौ हज़ार" changes the amount and asks again', () => {
    const m = toAmountConfirm();
    const t = m.handle({ type: 'heard', text: 'नहीं, नौ हज़ार रुपये' });
    expect(m.data.amount).toBe(9000);
    expect(m.s.step).toBe('amount_confirm');
    expect(t.say.at(-1)!.text).toContain('नौ हज़ार');
  });
  it('"हाँ, आठ हज़ार" is just a yes', () => {
    const m = toAmountConfirm();
    m.handle({ type: 'heard', text: 'हाँ, आठ हज़ार' });
    expect(m.s.confirmed).toContain('amount');
  });
  it('Tamil: "last night" when asked "today, right?" sets yesterday and asks again', () => {
    const m = tamilTo('debitDate');
    m.handle({ type: 'heard', text: 'இன்னைக்கு', ai: ai({ debitDate: '2026-11-29' }) });
    expect(m.s.step).toBe('debitDate_confirm');
    m.handle({ type: 'heard', text: 'நேத்து ராத்திரி', ai: ai({ debitDate: '2026-11-28' }, 'no') });
    expect(m.data.debitDate).toBe('2026-11-28');
    expect(m.s.step).toBe('debitDate_confirm');
  });
});

describe('a spoken line must stay in one script (found in the recorded Punjabi call)', () => {
  it('rejects a word that slips into a neighbouring Indian script, accepts the shared danda', () => {
    expect(checkLines('pa', ['29 November, that is yesterday.'], ['29 ਨਵੰਬਰ, ਯਾਨੀ ਕੱकल।'])).toBe(false);
    expect(checkLines('pa', ['29 November, that is yesterday.'], ['29 ਨਵੰਬਰ, ਯਾਨੀ ਕੱਲ੍ਹ।'])).toBe(true);
    expect(checkLines('te', ['Shall I make it final?'], ['ఖరಾರು చేయమంటారా?'])).toBe(false);
  });
});
