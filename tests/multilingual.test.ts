// The engine in every language: offline packs, AI-understood calls, and the guardrails around the AI.
import { describe, expect, it } from 'vitest';
import { checkFacts, checkLines } from '../ai.mjs';
import { Machine } from '../src/engine/machine';
import { EN } from '../src/engine/lang/en';
import { HI } from '../src/engine/lang/hi';
import { LANGUAGES, MASTER, packFor } from '../src/engine/lang';
import type { LangPack } from '../src/engine/lang/types';
import { parser, speakable } from '../src/engine/parse';
import { norm, romanize } from '../src/engine/text';
import { sampleClock, sampleRng } from '../src/speech/sampleScript';
import type { Understood } from '../src/engine/types';

const NOW = new Date(2026, 10, 29, 9, 12);

describe.each([HI, EN])('offline pack: $nameEn', (L: LangPack) => {
  const P = parser(L);
  it('runs its sample call to the end, with one unclear answer and one spoken correction', () => {
    const m = new Machine({ pack: L, now: sampleClock(), rng: sampleRng });
    const said = [m.handle({ type: 'start' }), ...L.sample.script.map((text) => m.handle({ type: 'heard', text }))].flatMap((t) => t.say.map((s) => s.text));
    expect(m.s.step).toBe('done');
    expect(m.data).toMatchObject(L.sample.expect);
    expect(said).toContain(L.say.sorry);
    expect(said).toContain(L.say.reply.changed);
  });
  it.each([7, 28, 99, 150, 999, 2500, 8000, 12500, 99999, 250000, 1234567])('reads back %i and understands it again', (n) => {
    expect(P.amount(L.numberWords(n))).toBe(n);
  });
  it('understands every month as spoken', () => {
    for (let mo = 0; mo < 12; mo++) {
      const iso = `2026-${String(mo + 1).padStart(2, '0')}-15`;
      if (iso > '2026-11-29') continue;
      expect(P.date(L.date(iso), NOW)).toBe(iso);
    }
  });
  it('relative days', () => {
    expect(P.date(L.relDay[0], NOW)).toBe('2026-11-29');
    expect(P.date(L.relDay[1], NOW)).toBe('2026-11-28');
    expect(P.date(L.relDay[2], NOW)).toBe('2026-11-27');
  });
  it('knows every bank by its spoken name', () => {
    for (const [id, b] of Object.entries(L.banks)) expect(P.bank(b.name)?.id).toBe(id);
  });
  it('no line is empty or leaks "undefined"', () => {
    const lines = [L.say.greeting, L.say.ask.bank('X'), L.say.approve.creditBy('Y'), ...Object.values(L.say.reply), L.letter.how(true, true), L.letter.when(null, 'Z')];
    for (const l of lines) expect(l).toMatch(/\S/), expect(l).not.toMatch(/undefined|null|NaN/);
  });
});

describe('English calls', () => {
  it('"not today" corrections keep the new value', () => {
    const P = parser(EN);
    expect(P.date(P.correctionPart('No, it happened last night, not today'), NOW)).toBe('2026-11-28');
    expect(P.amount('twelve thousand five hundred')).toBe(12500);
  });
});

describe('every Indian script', () => {
  it.each([
    ['सुनीता देवी', 'Sunita Devi'],
    ['সুনীতা দেবী', 'Sunita Debi'], // Bengali has no v
    ['સુનીતા', 'Sunita'],
    ['ਸੁਨੀਤਾ', 'Sunita'],
    ['ସୁନୀତା', 'Sunita'],
    ['ಸುನೀತಾ', 'Sunita'],
    ['സുനിത', 'Sunita'],
    ['సునీత', 'Sunita'],
  ])('%s -> %s', (text, latin) => expect(romanize(text)).toBe(latin));
  it.each([
    ['మదురై', 'Madurai'],
    ['மதுரை', 'Madurai'],
    ['முருகன்', 'Murugan'],
    ['செல்வம்', 'Selvam'],
    ['லக்ஷ்மி', 'Lakshmi'],
    ['பாண்டியன்', 'Pandiyan'],
    ['அப்பா', 'Appa'],
  ])('Dravidian: %s -> %s', (text, latin) => expect(romanize(text)).toBe(latin));
  it('native digits and attached suffixes', () => {
    expect(norm('৮,০০০ টাকা')).toBe('8000 টাকা');
    expect(norm('28ஆம் தேதி')).toBe('28 ஆம் தேதி');
    expect(norm('৫০০০')).toBe('5000');
  });
  it('each language picks a pack: its own, or the English master lines for the AI', () => {
    expect(packFor('hi')).toBe(HI);
    expect(packFor('ta')).toBe(MASTER);
    expect(LANGUAGES.length).toBeGreaterThanOrEqual(12);
  });
  it('numbers become words before a voice reads them', () => {
    expect(speakable('29 नवंबर, 1930', HI)).toBe('उनतीस नवंबर, एक नौ तीन शून्य');
  });
});

// A Tamil call: no Tamil rules exist; the AI layer understands her, the machine decides everything.
const ai = (facts: Understood['facts'] = {}, answer: Understood['answer'] = null): Understood => ({ answer, unclear: false, facts });
function tamilCall() {
  return new Machine({ pack: MASTER, lang: 'ta', now: sampleClock(), rng: sampleRng });
}

describe('a call understood by the AI layer (Tamil)', () => {
  it('runs to the end and keeps every number as digits for the voice', () => {
    const m = tamilCall();
    m.handle({ type: 'start' });
    const steps: [string, Understood][] = [
      ['என் அக்கவுண்ட்ல இருந்து எட்டாயிரம் ரூபாய் போயிடுச்சு', ai({ complaint: 'unauthorised_debit', amount: 8000 })],
      ['ஆமா, பேங்க்ல சொல்லிட்டேன்', ai({}, 'yes')],
      ['இல்லம்மா, யாருக்கும் சொல்லல', ai({}, 'no')],
      ['என் பேரு லட்சுமி', ai({ name: 'Lakshmi', nameLocal: 'லட்சுமி' })],
      ['இந்தியன் பேங்க், மதுரை கிளை', ai({ bank: 'Indian Bank', branch: 'Madurai', branchLocal: 'மதுரை' })],
      ['நாலு ரெண்டு ஏழு ஒண்ணு', ai({ last4: '4271' })],
      ['ஆமா', ai({}, 'yes')],
      ['நேத்து', ai({ debitDate: '2026-11-28' })],
      ['ஆமா', ai({}, 'yes')],
      ['ஆமா', ai({}, 'yes')],
    ];
    const said: string[] = [];
    for (const [text, u] of steps) said.push(...m.handle({ type: 'heard', text, ai: u }).say.map((s) => s.text));
    expect(m.s.step).toBe('readback');
    expect(m.data).toMatchObject({ name: 'Lakshmi', nameLoc: 'லட்சுமி', bank: 'Indian Bank', branch: 'Madurai', branchLoc: 'மதுரை', last4: '4271', debitDate: '2026-11-28', amount: 8000 });
    expect(said.join(' ')).toContain('4 2, 7 1'); // digits, so the AI cannot quietly change them
    expect(said.join(' ')).toContain('8,000 rupees');
    for (let i = 0; i < 6; i++) m.handle({ type: 'heard', text: 'சரி', ai: ai({}, 'yes') });
    expect(m.s.step).toBe('final');
    m.handle({ type: 'heard', text: 'ஆமா', ai: ai({}, 'yes') });
    expect(m.s.step).toBe('done');
  });
  it('ignores facts the AI invents for a question that was not asked', () => {
    const m = tamilCall();
    m.handle({ type: 'start' });
    m.handle({ type: 'heard', text: 'பணம் போயிடுச்சு', ai: ai({ complaint: 'unauthorised_debit', last4: '0000', name: 'Didi' }) });
    expect(m.data.last4).toBeUndefined();
    expect(m.data.name).toBeUndefined();
  });
  it('a "no" with an AI fact saying an OTP was shared is asked again, never recorded as shared', () => {
    const m = tamilCall();
    m.handle({ type: 'start' });
    m.handle({ type: 'heard', text: 'பணம் போயிடுச்சு', ai: ai({ complaint: 'unauthorised_debit' }) });
    m.handle({ type: 'heard', text: 'ஆமா', ai: ai({}, 'yes') });
    m.handle({ type: 'heard', text: 'இல்லம்மா, யாருக்கும் சொல்லல', ai: ai({ otpShared: true }, 'no') });
    expect(m.data.otpShared).toBeUndefined();
    expect(m.s.step).toBe('screen_otp');
  });
  it('a branch the caller did not say is not kept', () => {
    const m = tamilCall();
    m.handle({ type: 'start' });
    for (const [text, u] of [
      ['பணம் போயிடுச்சு', ai({ complaint: 'unauthorised_debit' })],
      ['ஆமா', ai({}, 'yes')],
      ['இல்ல', ai({}, 'no')],
      ['லட்சுமி', ai({ name: 'Lakshmi', nameLocal: 'லட்சுமி' })],
      ['இந்தியன் பேங்க்', ai({ bank: 'Indian Bank', branch: 'Chennai', branchLocal: 'சென்னை' })],
    ] as const)
      m.handle({ type: 'heard', text, ai: u });
    expect(m.data.branch).toBeUndefined();
    expect(m.s.step).toBe('branch');
  });
  it('an OTP read out is stopped before the AI ever sees it', () => {
    const m = tamilCall();
    m.handle({ type: 'start' });
    expect(m.handle({ type: 'heard', text: 'OTP 4 5 6 7 8 9' }).redact).toBe(true);
  });
});

describe('checks on every AI answer', () => {
  it('keeps only well-formed facts', () => {
    const f = checkFacts({ answer: 'maybe', facts: { amount: '8000', last4: '1234 5678 4271', bank: 'Some Bank', debitDate: 'yesterday', otpShared: 'no' } });
    expect(f).toEqual({ answer: null, unclear: false, facts: { amount: 8000, last4: '4271' } });
  });
  it('rejects a spoken line that drops a number, a protected word, or is in the wrong script', () => {
    const src = ['8,000 rupees. Is that right?', 'Call 1930 first.'];
    expect(checkLines('ta', src, ['8,000 ரூபாய். சரியா?', 'முதல்ல 1930-க்கு கூப்பிடுங்க.'])).toBe(true);
    expect(checkLines('ta', src, ['எட்டாயிரம் ரூபாய். சரியா?', 'முதல்ல 1930-க்கு கூப்பிடுங்க.'])).toBe(false);
    expect(checkLines('ta', src, ['8,000 रुपये। सही है?', 'पहले 1930 पर कॉल करें।'])).toBe(false);
    expect(checkLines('hi', ['We never ask for an OTP.'], ['हम कभी ओटीपी नहीं माँगते।'])).toBe(true); // OTP in the caller's script is fine
    expect(checkLines('ta', src, ['8,000 ரூபாய். சரியா?', 'முதல்ல 1903-க்கு கூப்பிடுங்க.'])).toBe(false); // a changed number is not
    expect(checkLines('ta', src, ['8,000 ரூபாய். சரியா?'])).toBe(false);
  });
});
