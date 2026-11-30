// Records a language's sample call with natural voices: runs the real engine over the pack's sample
// script, voices every line (bot clear; caller lower, slower and through a phone line), and writes
// public/audio/<lang>/ + manifest.json. Needs edge-tts and ffmpeg.
// Usage: npx tsx scripts/make-audio.ts hi [en ...]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Machine } from '../src/engine/machine';
import { packFor } from '../src/engine/lang';
import { audioKey } from '../src/speech/audioKey';
import { recordingClock, sampleClock, sampleRng, type Recording } from '../src/speech/sampleScript';
// @ts-expect-error plain JS module shared with the server
import { synthesize } from '../voices.mjs';

// Edge voices hold 1-1.5 s at a full stop; a person on the phone pauses about half that.
const PAUSE_CAP = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05:stop_periods=-1:stop_duration=0.3:stop_threshold=-50dB:stop_silence=0.2';
// A mobile phone line: 300-3400 Hz band, light compression and saturation, 8 kHz.
const PHONE =
  'aformat=channel_layouts=mono,highpass=f=300:poles=2,highpass=f=300:poles=2,lowpass=f=3400:poles=2,lowpass=f=3400:poles=2,' +
  'equalizer=f=1700:t=q:w=1:g=3,acompressor=threshold=0.125:ratio=3:attack=5:release=60:makeup=2,volume=4dB,asoftclip=type=tanh:threshold=0.7,volume=-3dB,aresample=8000';

/** Every line a sample call speaks: a pack's scripted call, or (other languages) a recorded AI call replayed. */
export function linesOf(code: string) {
  const L = packFor(code);
  const own = L.code === code;
  const rec: Recording | null = own ? null : JSON.parse(fs.readFileSync(path.join('public', 'audio', code, 'sample.json'), 'utf8'));
  const m = rec
    ? new Machine({ pack: L, lang: code, now: recordingClock(new Date(rec.start)), rng: () => rec.rng })
    : new Machine({ pack: L, lang: code, now: sampleClock(), rng: sampleRng });
  const said = (t: string) => (rec ? (rec.lines[t] ?? t) : t);
  const lines: { who: 'bot' | 'user'; text: string }[] = [];
  const add = (who: 'bot' | 'user', text: string) => !lines.some((l) => l.who === who && l.text === text) && lines.push({ who, text });
  m.handle({ type: 'start' }).say.forEach((s) => add('bot', said(s.text)));
  const script = rec ? rec.turns.map((t) => t.text) : L.sample.script;
  script.forEach((text, i) => {
    add('user', text);
    m.handle({ type: 'heard', text, ai: rec?.turns[i].ai ?? undefined }).say.forEach((s) => add('bot', said(s.text)));
  });
  if (m.s.step !== 'done') throw new Error(`${code} sample call did not finish (stuck at ${m.s.step})`);
  return lines;
}

const seconds = (f: string) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

for (const code of process.argv[1]?.endsWith('make-audio.ts') ? process.argv.slice(2) : []) {
  const dir = path.join('public', 'audio', code);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.mp3') || f === 'manifest.json') fs.rmSync(path.join(dir, f)); // keep sample.json
  const manifest: Record<string, { file: string; ms: number }> = {};
  const lines = linesOf(code);
  for (const [i, l] of lines.entries()) {
    const name = `${l.who}-${audioKey(l.text)}`;
    const raw = path.join(dir, `${name}.raw.mp3`);
    const out = path.join(dir, `${name}.mp3`);
    fs.writeFileSync(raw, await synthesize(code, l.who === 'bot' ? 'bot' : 'caller', l.text));
    const af = l.who === 'bot' ? PAUSE_CAP : `${PAUSE_CAP},${PHONE}`;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', raw, '-af', `${af},apad=pad_dur=0.05`, '-ac', '1', '-b:a', '48k', out]);
    fs.rmSync(raw);
    manifest[name] = { file: `audio/${code}/${name}.mp3`, ms: Math.round(seconds(out) * 1000) };
    process.stdout.write(`\r${code}: ${i + 1}/${lines.length}`);
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 0));
  const total = Object.values(manifest).reduce((s, c) => s + c.ms, 0) / 1000;
  console.log(`\n${code}: ${lines.length} clips, ${total.toFixed(1)} s of speech -> ${dir}`);
}
