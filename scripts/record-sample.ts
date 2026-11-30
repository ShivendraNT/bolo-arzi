// Records a real AI-caller call for a language without its own pack, so it can be replayed with no key:
// the model invents a caller (code picks her facts), plays her, understands her and speaks every line;
// the real engine runs the call. Saved: her words, what the AI understood at each turn, and every line
// the bot said in her language. A recording is kept only if the finished letter matches her facts.
// Then `npx tsx scripts/make-audio.ts <lang>` voices it. Needs the AI layer (.env).
// Usage: npx tsx scripts/record-sample.ts ta bn ...
import fs from 'node:fs';
import path from 'node:path';
import { BANKS } from '../src/engine/banks';
import { dateEn, toISODate } from '../src/engine/dates';
import { languageOf, packFor } from '../src/engine/lang';
import { Machine } from '../src/engine/machine';
import type { Say, Understood } from '../src/engine/types';
import { recordingClock, type Recording } from '../src/speech/sampleScript';
// @ts-expect-error plain JS module shared with the server
import { aiConfig, callerTurn, persona, speak, understand } from '../ai.mjs';

process.loadEnvFile?.('.env');
const cfg = aiConfig(process.env);
if (!cfg.on) throw new Error('The AI layer is off: set LLM_* in .env');
const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

async function once(code: string): Promise<Recording | string> {
  const lang = languageOf(code)!;
  const pack = packFor(code);
  if (pack.code === code) throw new Error(`${code} has its own pack and recorded sample`);
  const start = new Date();
  start.setHours(10, 30, 0, 0); // a morning call today: "yesterday" is a real date
  const who = await persona(cfg, { langName: lang.nameEn });
  const yesterday = toISODate(new Date(start.getTime() - 86400000));
  const p = {
    ...who,
    bank: pick(BANKS.filter((b) => ['sbi', 'pnb', 'bob', 'canara', 'union', 'indian', 'boi'].includes(b.id))).en,
    amount: pick([2500, 4500, 8000, 12500, 18000]),
    last4: String(1000 + Math.floor(Math.random() * 9000)),
    debitDate: yesterday,
    rightDay: `yesterday, ${dateEn(yesterday).replace(/ \d{4}$/, '')}`,
    wrongDay: 'today',
    toldBank: true,
  };
  const rng = Math.random();
  const m = new Machine({ pack, lang: code, now: recordingClock(start), rng: () => rng });
  const lines: Record<string, string> = {};
  const turns: Recording['turns'] = [];
  const history: { who: 'bot' | 'caller'; text: string }[] = [];

  const localise = async (says: Say[], heard?: string) => {
    const out = says.map((s) => s.text);
    for (const faithful of [false, true]) {
      const idx = says.flatMap((s, i) => (!!s.letter === faithful ? [i] : []));
      if (!idx.length) continue;
      const got: string[] = await speak(cfg, { lang: code, langName: lang.nameEn, lines: idx.map((i) => says[i].text), heard: faithful ? undefined : heard, faithful });
      idx.forEach((i, k) => {
        lines[says[i].text] = got[k];
        out[i] = got[k];
      });
    }
    return out;
  };

  let said = await localise(m.handle({ type: 'start' }).say);
  for (let n = 0; n < 45 && !m.done && !m.s.paused; n++) {
    said.forEach((t) => history.push({ who: 'bot', text: t }));
    const text: string = await callerTurn(cfg, { langName: lang.nameEn, p, said: said.join(' '), history: history.slice(-8) });
    history.push({ who: 'caller', text });
    let ai: Understood | undefined;
    if (!m.secret(text)) ai = await understand(cfg, { langName: lang.nameEn, step: m.s.step, asked: m.prompt().en, utterance: text, today: toISODate(start) });
    turns.push({ text, ai: ai ?? null });
    const turn = m.handle({ type: 'heard', text, ai });
    said = await localise(turn.say, turn.redact ? undefined : text);
    process.stdout.write(`\r${code}: turn ${n + 1}, step ${m.s.step}      `);
  }
  const d = m.data;
  const wrong = [
    m.s.step !== 'done' && `ended at ${m.s.step}`,
    d.bank !== p.bank && `bank ${d.bank}`,
    d.last4 !== p.last4 && `account ${d.last4}`,
    d.debitDate !== p.debitDate && `date ${d.debitDate}`,
    d.amount !== p.amount && `amount ${d.amount}`,
    !d.name && 'no name',
    !d.branch && 'no branch',
  ].filter(Boolean);
  if (wrong.length) return wrong.join(', ');
  return { caller: p.name, from: p.branch, start: start.toISOString(), rng, turns, lines, expect: { bank: p.bank, last4: p.last4, debitDate: p.debitDate, amount: p.amount } };
}

const index = path.join('public', 'audio', 'samples.json');
const all: Record<string, { caller: string; from: string }> = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : {};
for (const code of process.argv.slice(2)) {
  let rec: Recording | string = 'not tried';
  for (let attempt = 1; attempt <= 3 && typeof rec === 'string'; attempt++) {
    rec = await once(code).catch((e) => `error: ${e.message}`);
    if (typeof rec === 'string') console.log(`\n${code}: attempt ${attempt} rejected (${rec})`);
    if (typeof rec === 'string' && /no model available|per day/.test(rec)) process.exit(1); // today's free quota is gone: stop spending
  }
  if (typeof rec === 'string') {
    console.log(`\n${code}: no good recording`);
    continue;
  }
  fs.mkdirSync(path.join('public', 'audio', code), { recursive: true });
  fs.writeFileSync(path.join('public', 'audio', code, 'sample.json'), JSON.stringify(rec, null, 1));
  all[code] = { caller: rec.caller, from: rec.from };
  fs.writeFileSync(index, JSON.stringify(all, null, 1));
  console.log(`\n${code}: recorded ${rec.turns.length} turns with ${rec.caller} (${rec.from})`);
}
