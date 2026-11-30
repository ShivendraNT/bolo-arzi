// Every recorded AI call (public/audio/<lang>/sample.json) must still replay to the same letter: the engine is
// deterministic, so a change that breaks a recording shows up here, not in front of a judge.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packFor } from '../src/engine/lang';
import { Machine } from '../src/engine/machine';
import { recordingClock, type Recording } from '../src/speech/sampleScript';

const dir = path.join(__dirname, '..', 'public', 'audio');
const recorded = fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'sample.json'))) : [];

describe.skipIf(!recorded.length)('recorded AI calls replay to the same letter', () => {
  it.each(recorded)('%s', (code) => {
    const rec: Recording = JSON.parse(fs.readFileSync(path.join(dir, code, 'sample.json'), 'utf8'));
    const m = new Machine({ pack: packFor(code), lang: code, now: recordingClock(new Date(rec.start)), rng: () => rec.rng });
    m.handle({ type: 'start' });
    rec.turns.forEach((t) => m.handle({ type: 'heard', text: t.text, ai: t.ai ?? undefined }));
    expect(m.s.step).toBe('done');
    expect(m.data).toMatchObject(rec.expect);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, code, 'manifest.json'), 'utf8'));
    expect(Object.keys(manifest).length).toBeGreaterThan(20); // voiced
  });
});
