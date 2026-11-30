import { describe, expect, it } from 'vitest';
import { Machine } from '../src/engine/machine';
import { HI } from '../src/engine/lang/hi';
import { sampleClock, sampleRng } from '../src/speech/sampleScript';

const SAMPLE_SCRIPT = HI.sample.script;
import type { Turn } from '../src/engine/types';

function newMachine() {
  return new Machine({ now: sampleClock(), rng: sampleRng });
}
function run(m: Machine, lines: string[]): Turn[] {
  const turns = [m.handle({ type: 'start' })];
  for (const text of lines) turns.push(m.handle({ type: 'heard', text }));
  return turns;
}
const spoken = (turns: Turn[]) => turns.flatMap((t) => t.say.map((s) => s.text)).join('\n');

describe('the sample call', () => {
  it('runs end to end with no typing and no LLM', () => {
    const m = newMachine();
    const turns = run(m, SAMPLE_SCRIPT);
    expect(m.s.step).toBe('done');
    expect(m.data).toMatchObject({
      name: 'Sunita Devi',
      bank: 'State Bank of India',
      branch: 'Lakshmi Nagar',
      last4: '4271',
      debitDate: '2026-11-28', // corrected by voice during read-back
      amount: 8000,
      otpShared: false,
      clickedLink: false,
    });
    expect(m.s.printCode).toMatch(/^\d{6}$/);
    expect(m.s.approvedAt).toBeTruthy();
    const all = spoken(turns);
    expect(all).toContain('1930');
    expect(all).toContain('ठीक से सुनाई नहीं दिया'); // the unclear-speech step
    expect(all).toContain('बदल दिया'); // the spoken correction
    expect(all).toContain('चार दो, सात एक');
    expect(all).toContain('आठ हज़ार रुपये');
    expect(all).toContain('वादा हम नहीं कर सकते'); // never promises an outcome
  });

  it('letter carries the corrected facts and cites RBI', () => {
    const m = newMachine();
    run(m, SAMPLE_SCRIPT);
    const en = m.letter.map((u) => u.en).join('\n');
    expect(en).toContain('State Bank of India');
    expect(en).toContain('Lakshmi Nagar Branch');
    expect(en).toContain('On 28 November 2026, Rs. 8,000 was debited');
    expect(en).toContain('RBI circular');
    expect(en).toContain('ending in 4271');
    expect(m.letter).toHaveLength(6);
    expect(m.letter.every((u) => u.text.length > 10)).toBe(true);
  });
});

describe('safety', () => {
  it('interrupts an OTP and redacts the transcript', () => {
    const m = newMachine();
    run(m, SAMPLE_SCRIPT.slice(0, 2));
    const t = m.handle({ type: 'heard', text: 'मेरा ओटीपी चार पाँच छह सात आठ नौ है' });
    expect(t.redact).toBe(true);
    expect(t.say[0].text).toContain('मत बताइए');
    expect(JSON.stringify(m.s)).not.toContain('456789');
  });
  it('keeps only the last four digits of a full account number', () => {
    const m = newMachine();
    run(m, SAMPLE_SCRIPT.slice(0, 6));
    expect(m.s.step).toBe('last4');
    const t = m.handle({ type: 'heard', text: '1234 5678 9012 4271' });
    expect(t.redact).toBeFalsy();
    expect(m.data.last4).toBe('4271');
    expect(JSON.stringify(m.s)).not.toContain('12345678');
  });
  it('uses the honest template when an OTP was shared', () => {
    const m = newMachine();
    run(m, [SAMPLE_SCRIPT[0], 'हाँ', 'हाँ', 'हाँ', 'हाँ']);
    expect(m.data.otpShared).toBe(true);
    expect(m.letter.map((u) => u.en).join(' ')).toContain('deceived into sharing an OTP');
  });
});

describe('unclear speech and noise', () => {
  it('sorry, then yes/no fallback for the bank, then pause', () => {
    const m = newMachine();
    run(m, SAMPLE_SCRIPT.slice(0, 4));
    expect(m.s.step).toBe('bank');
    expect(m.handle({ type: 'heard', text: 'उम्म' }).say[0].text).toContain('सुनाई नहीं दिया');
    expect(m.handle({ type: 'heard', text: 'वो वाला' }).say[0].text).toContain('क्या आपका बैंक स्टेट बैंक');
    m.handle({ type: 'heard', text: 'ना' });
    m.handle({ type: 'heard', text: 'हाँ' }); // second fallback bank
    expect(m.data.bank).toBe('Punjab National Bank');
  });
  it('three silences pause the call and keep progress', () => {
    const m = newMachine();
    run(m, SAMPLE_SCRIPT.slice(0, 3));
    m.handle({ type: 'silence' });
    m.handle({ type: 'silence' });
    const t = m.handle({ type: 'silence' });
    expect(m.s.paused).toBe(true);
    expect(t.say[0].text).toContain('सेव');
    const resumed = new Machine({ state: m.s, now: sampleClock() });
    expect(resumed.handle({ type: 'resume' }).say[0].text).toContain('पिछली बार');
    expect(resumed.s.step).toBe('name');
  });
  it('rejects a future date and a zero amount', () => {
    const m = newMachine();
    run(m, ['मेरे खाते से पैसे कट गए', 'हाँ', 'ना', 'रमेश', 'एसबीआई', 'शकरपुर', '1234', 'हाँ']);
    expect(m.s.step).toBe('debitDate');
    expect(m.handle({ type: 'heard', text: '15 जनवरी 2027' }).say[0].text).toBeTruthy();
    expect(m.handle({ type: 'heard', text: 'कल' }).say[0].text).toContain('सही है');
    m.handle({ type: 'heard', text: 'हाँ' });
    expect(m.s.step).toBe('amount');
    expect(m.handle({ type: 'heard', text: 'शून्य' }).say[0].text).toContain('शून्य नहीं');
  });
  it('only a bare yes finalises the letter', () => {
    const m = newMachine();
    run(m, SAMPLE_SCRIPT.slice(0, -1));
    expect(m.s.step).toBe('final');
    m.handle({ type: 'heard', text: 'हाँ पर एक बात' });
    expect(m.s.step).toBe('final');
    m.handle({ type: 'heard', text: 'हाँ' });
    expect(m.s.step).toBe('done');
  });
  it('politely declines other kinds of letters', () => {
    const m = newMachine();
    run(m, ['मुझे राशन कार्ड चाहिए', 'स्कूल का सर्टिफिकेट']);
    expect(m.s.step).toBe('unsupported');
  });
});
