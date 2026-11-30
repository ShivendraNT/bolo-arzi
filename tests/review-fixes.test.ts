// Regression tests for issues found in the independent pre-submission review.
import { describe, expect, it } from 'vitest';
import { HI } from '../src/engine/lang/hi';
import { parser } from '../src/engine/parse';
import { Machine } from '../src/engine/machine';
import { sampleClock, sampleRng } from '../src/speech/sampleScript';

const P = parser(HI);
const { correctionPart, isBareYesNo, amount: parseAmount, yesNo: parseYesNo, bank: parseBank, name: parseName } = P;
const containsSecret = (t: string) => P.secret(t);
const parseDate = (t: string, now: Date) => P.date(t, now);
const SAMPLE_SCRIPT = HI.sample.script;

const NOW = new Date(2026, 10, 29, 9, 12);

describe('banks named in full', () => {
  it.each([
    ['स्टेट बैंक ऑफ इंडिया', 'State Bank of India'],
    ['स्टेट बैंक ऑफ़ इंडिया में', 'State Bank of India'],
    ['State Bank of India', 'State Bank of India'],
    ['यूनियन बैंक ऑफ इंडिया', 'Union Bank of India'],
    ['सेंट्रल बैंक ऑफ इंडिया', 'Central Bank of India'],
    ['बैंक ऑफ इंडिया', 'Bank of India'],
    ['इंडियन ओवरसीज बैंक', 'Indian Overseas Bank'],
  ])('%s -> %s', (t, b) => expect(parseBank(t)?.en).toBe(b));
});

describe('"जी"', () => {
  it('alone is yes, "जी नहीं" is no', () => {
    expect(parseYesNo('जी')).toBe('yes');
    expect(parseYesNo('जी हाँ')).toBe('yes');
    expect(parseYesNo('जी नहीं')).toBe('no');
    expect(parseYesNo('नहीं जी')).toBe('no');
  });
  it('does not block a name or a branch', () => {
    expect(isBareYesNo('जी, मेरा नाम सुनीता देवी है')).toBe(false);
    expect(parseName('जी, मेरा नाम सुनीता देवी है')?.en).toBe('Sunita Devi');
    expect(parseName('हमार नाम सुनीता देवी ह')?.en).toBe('Sunita Devi');
  });
});

describe('corrections take the new value', () => {
  it('amount after the negation', () => {
    expect(parseAmount(correctionPart('आठ हजार नहीं, नौ हजार रुपये'))).toBe(9000);
  });
  it('date when the negation comes last', () => {
    expect(parseDate(correctionPart('पइसा कल रात कटल रहे, आज ना'), NOW)).toBe('2026-11-28');
    expect(parseDate(correctionPart('आज नहीं, कल कटा'), NOW)).toBe('2026-11-28');
  });
  it('a spoken amount correction during read-back sets 9,000, not 17,000', () => {
    const m = new Machine({ now: sampleClock(), rng: sampleRng });
    m.handle({ type: 'start' });
    for (const t of SAMPLE_SCRIPT.slice(0, 14)) m.handle({ type: 'heard', text: t });
    expect(m.letter[m.s.line].id).toBe('what');
    m.handle({ type: 'heard', text: 'आठ हजार नहीं, नौ हजार रुपये' });
    expect(m.data.amount).toBe(9000);
  });
});

describe('screening never states something false', () => {
  it('a mixed answer is asked one question at a time', () => {
    const m = new Machine({ now: sampleClock(), rng: sampleRng });
    m.handle({ type: 'start' });
    m.handle({ type: 'heard', text: SAMPLE_SCRIPT[0] });
    m.handle({ type: 'heard', text: 'हाँ' });
    m.handle({ type: 'heard', text: 'OTP नहीं बताया पर एक लिंक दबाया था' });
    expect(m.s.step).toBe('screen_otp');
    m.handle({ type: 'heard', text: 'नहीं' });
    m.handle({ type: 'heard', text: 'हाँ' });
    expect(m.data).toMatchObject({ otpShared: false, clickedLink: true });
    expect(m.letter.find((u) => u.id === 'how')!.en).toContain('I clicked on a link');
  });
});

describe('secrets and smaller parsers', () => {
  it('a PIN code (postal) is not a PIN', () => expect(containsSecret('पिनकोड 841428')).toBe(false));
  it('an OTP read out is still caught', () => expect(containsSecret('ओटीपी है चार पाँच छह सात')).toBe(true));
  it('paanch sau is 500', () => expect(parseAmount('paanch sau')).toBe(500));
  it('paise are dropped', () => expect(parseAmount('2,500.50 rupaye')).toBe(2500));
  it('"दो दिन पहले"', () => expect(parseDate('दो दिन पहले', NOW)).toBe('2026-11-27'));
  it('"3 din pahle"', () => expect(parseDate('3 din pahle', NOW)).toBe('2026-11-26'));
});
