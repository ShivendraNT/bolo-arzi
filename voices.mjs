// Natural voices for every language, shared by the server (/api/tts) and scripts/make-audio.ts.
// Uses the edge-tts command (pip install edge-tts): free Microsoft neural voices, no key.
import { spawn } from 'node:child_process';

export const EDGE_TTS = process.env.EDGE_TTS_BIN || 'edge-tts';

// Free neural voices (Microsoft Edge read-aloud) per language. Punjabi and Odia have none, so their text is
// rewritten letter for letter into Devanagari / Bengali script (the scripts are parallel) for the nearest voice.
export const VOICES = {
  hi: ['hi-IN-SwaraNeural'], bn: ['bn-IN-TanishaaNeural'], mr: ['mr-IN-AarohiNeural'], ta: ['ta-IN-PallaviNeural'],
  te: ['te-IN-ShrutiNeural'], gu: ['gu-IN-DhwaniNeural'], kn: ['kn-IN-SapnaNeural'], ml: ['ml-IN-SobhanaNeural'],
  ur: ['ur-IN-GulNeural'], en: ['en-IN-NeerjaNeural'], pa: ['hi-IN-SwaraNeural', 0x0a00, 0x0900], or: ['bn-IN-TanishaaNeural', 0x0b00, 0x0980],
};
// The simulated caller: the same voice, lower and slower, so she sounds like a different person.
export const ROLES = { bot: { rate: '+0%', pitch: '+0Hz' }, caller: { rate: '-15%', pitch: '-20Hz' } };

/** null until the first try; false once edge-tts is found missing. */
export const state = { ttsOn: null };
const clips = new Map(); // lang|role|text -> mp3, so repeated lines are instant
function rescript(text, from, to) {
  return text.replace(/\u0a71(.)/g, '$1\u0a4d$1').replace(/./gu, (c) => {
    const cp = c.codePointAt(0);
    if (c === '\u0a70') return '\u0902';
    return cp >= from && cp < from + 0x80 ? String.fromCodePoint(cp - from + to) : c;
  });
}
const pending = new Map(); // the same line asked for twice at once shares one edge-tts process
export function synthesize(lang, role, text) {
  const key = `${lang}|${role}|${text}`;
  if (clips.has(key)) return Promise.resolve(clips.get(key));
  if (pending.has(key)) return pending.get(key);
  const p = voice(lang, role, text, key).finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}
function voice(lang, role, text, key) {
  const [voice, from, to] = VOICES[lang];
  const say = from ? rescript(text, from, to) : text;
  return new Promise((resolve, reject) => {
    const p = spawn(EDGE_TTS, ['--voice', voice, `--rate=${ROLES[role].rate}`, `--pitch=${ROLES[role].pitch}`, `--text=${say}`, '--write-media', '-']) // '=' form: values may start with '-';
    const chunks = [];
    const timer = setTimeout(() => p.kill(), 15000);
    p.stdout.on('data', (c) => chunks.push(c));
    p.on('error', (e) => {
      clearTimeout(timer);
      if (e.code === 'ENOENT') state.ttsOn = false;
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      const mp3 = Buffer.concat(chunks);
      if (code !== 0 || mp3.length < 500) return reject(new Error(`voice failed (${code})`));
      state.ttsOn = true;
      if (clips.size > 500) clips.delete(clips.keys().next().value);
      clips.set(key, mp3);
      resolve(mp3);
    });
  });
}

/** Checks once at startup whether edge-tts is installed, so /api/health is right from the first request. */
export function probe() {
  const p = spawn(EDGE_TTS, ['--version']);
  p.on('error', () => (state.ttsOn = false));
  p.on('close', (code) => (state.ttsOn = code === 0 ? (state.ttsOn ?? null) : false));
}
