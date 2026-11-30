// Every line of the Hindi sample call, in order of first use, with its audio key and English subtitle.
// Usage: npx tsx demo/lines.mts > demo/lines.json
import { Machine } from '../src/engine/machine';
import { HI } from '../src/engine/lang/hi';
import { EN } from '../src/engine/lang/en';
import { buildLetter } from '../src/engine/letter';
import { audioKey } from '../src/speech/audioKey';
import { sampleClock, sampleRng } from '../src/speech/sampleScript';
const m = new Machine({ pack: HI, lang: 'hi', now: sampleClock(), rng: sampleRng });
const out: { who: 'bot' | 'user'; key: string; text: string; en?: string }[] = [];
const add = (who: 'bot' | 'user', text: string, en?: string) => !out.some((l) => l.who === who && l.text === text) && out.push({ who, key: audioKey(text), text, en });
// a letter line's subtitle is the English twin of what she hears, not the long formal paragraph
const en = (s: { text: string; en: string; letter?: boolean }) => {
  if (!s.letter) return s.en;
  const i = m.letter.findIndex((u) => u.text === s.text);
  return buildLetter(m.data, m.letterDate, EN)[i].text;
};
m.handle({ type: 'start' }).say.forEach((s) => add('bot', s.text, en(s)));
for (const text of HI.sample.script) {
  add('user', text);
  m.handle({ type: 'heard', text }).say.forEach((s) => add('bot', s.text, en(s)));
}
console.log(JSON.stringify(out, null, 1));
