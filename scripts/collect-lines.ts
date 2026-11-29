// Runs the sample call through the engine and lists every line that is spoken,
// so each one can be pre-recorded (bot voice + Sunita's simulated voice).
// Usage: npx tsx scripts/collect-lines.ts > demo/lines.json
import { Machine } from '../src/engine/machine';
import { SAMPLE_SCRIPT, sampleClock, sampleRng } from '../src/speech/sampleScript';
import { audioKey } from '../src/speech/audioKey';

const m = new Machine({ now: sampleClock(), rng: sampleRng });
const lines: { who: 'bot' | 'user'; key: string; text: string }[] = [];
const add = (who: 'bot' | 'user', text: string) => {
  if (!lines.some((l) => l.who === who && l.text === text)) lines.push({ who, key: audioKey(text), text });
};
m.handle({ type: 'start' }).say.forEach((s) => add('bot', s.hi));
for (const text of SAMPLE_SCRIPT) {
  add('user', text);
  m.handle({ type: 'heard', text }).say.forEach((s) => add('bot', s.hi));
}
console.log(JSON.stringify(lines, null, 1));
