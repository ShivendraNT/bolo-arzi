import { describe, expect, it } from 'vitest';
import { HI } from '../src/engine/lang/hi';
import { digitsInPairs, digitsSpoken, parser } from '../src/engine/parse';

const P = parser(HI);
const { amount: parseAmount, digits: parseDigits, yesNo: parseYesNo, isYesAlone, dropNegated } = P;
const containsSecret = (t: string, o?: { allowLongDigits?: boolean }) => P.secret(t, o);
const hindiNumberWords = HI.numberWords;

describe('amounts', () => {
  it.each([
    ['आठ हजार', 8000],
    ['आठ हज़ार रुपये', 8000],
    ['₹8,000 कट गए', 8000],
    ['8000', 8000],
    ['साढ़े तीन हज़ार', 3500],
    ['डेढ़ सौ', 150],
    ['ढाई हजार', 2500],
    ['दो लाख पचास हज़ार', 250000],
    ['आठ हजार पाँच सौ', 8500],
    ['एक मैसेज आया कि आठ हजार कटे', 8000],
    ['saadhe teen hazaar', 3500],
    ['१२,५००', 12500],
  ])('%s -> %i', (text, n) => expect(parseAmount(text)).toBe(n));
  it('returns null with no number', () => expect(parseAmount('पता नहीं')).toBeNull());
});

describe('digits', () => {
  it.each([
    ['चार दो सात एक', '4271'],
    ['बयालीस इकहत्तर', '4271'],
    ['4271', '4271'],
    ['42 71', '4271'],
    ['डबल पाँच तीन एक', '5531'],
    ['double five three one', '5531'],
    ['पता ना', ''],
  ])('%s -> %s', (text, d) => expect(parseDigits(text)).toBe(d));
});

describe('yes / no', () => {
  it.each([
    ['हाँ', 'yes'],
    ['हां जी', 'yes'],
    ['ठीक बा', 'yes'],
    ['सही है', 'yes'],
    ['haan', 'yes'],
    ['ना, केहू के ना बतवनी', 'no'],
    ['नहीं', 'no'],
    ['गलत बा', 'no'],
    ['नाहीं', 'no'],
    ['पता नहीं हाँ', null],
    ['सुनीता देवी', null],
  ])('%s -> %s', (text, v) => expect(parseYesNo(text)).toBe(v));

  it('only a bare yes finalises', () => {
    expect(isYesAlone('हाँ')).toBe(true);
    expect(isYesAlone('हाँ, पक्का कर दीं')).toBe(true);
    expect(isYesAlone('ठीक है')).toBe(true);
    expect(isYesAlone('हाँ पर नाम गलत है')).toBe(false);
    expect(isYesAlone('पइसा कल रात कटल')).toBe(false);
  });
});

describe('spoken output', () => {
  it('numbers in Hindi words', () => {
    expect(hindiNumberWords(8000)).toBe('आठ हज़ार');
    expect(hindiNumberWords(12500)).toBe('बारह हज़ार पाँच सौ');
    expect(hindiNumberWords(250000)).toBe('दो लाख पचास हज़ार');
    expect(hindiNumberWords(28)).toBe('अट्ठाईस');
  });
  it('digits in pairs and codes', () => {
    expect(digitsInPairs('4271', HI)).toBe('चार दो, सात एक');
    expect(digitsSpoken('472915', HI)).toBe('चार सात दो, नौ एक पाँच');
  });
});

describe('safety', () => {
  it('catches an OTP or PIN being read out', () => {
    expect(containsSecret('मेरा ओटीपी चार पाँच छह सात आठ नौ है')).toBe(true);
    expect(containsSecret('PIN 4321')).toBe(true);
    expect(containsSecret('कार्ड नंबर 4111 1111 1111 1111')).toBe(true);
    expect(containsSecret('4111111111111111')).toBe(true);
  });
  it('does not flag safe answers', () => {
    expect(containsSecret('हाँ, OTP बताया था')).toBe(false);
    expect(containsSecret('आठ हजार कट गइल')).toBe(false);
    expect(containsSecret('चार दो सात एक')).toBe(false);
  });
  it('a full account number is allowed in the last-four step only', () => {
    expect(containsSecret('123456789012', { allowLongDigits: true })).toBe(false);
  });
  it('drops negated words', () => {
    expect(dropNegated('पइसा कल रात कटल रहे, आज ना')).not.toContain('आज');
  });
});
