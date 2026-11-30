// Real phone calls, proven without a phone: each test replays the form posts Twilio sends to the voice
// webhooks (telephony.mjs) and checks the TwiML that comes back. No network, no Twilio, no model.
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import * as engine from '../src/engine/server-entry';
import { EN } from '../src/engine/lang/en';
import { HI } from '../src/engine/lang/hi';
import { sampleClock, sampleRng } from '../src/speech/sampleScript';
import { telephony } from '../telephony.mjs';

const open: http.Server[] = [];
afterEach(() => open.splice(0).forEach((s) => s.close()));

async function serve(opts: Record<string, unknown> = {}) {
  const handle = telephony({ engine, now: sampleClock(), rng: sampleRng, env: {}, ...opts });
  const server = http.createServer((req, res) => handle(req, res));
  open.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, params: Record<string, string>, headers: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(params) });
    return { status: r.status, xml: await r.text() };
  };
  return { base, post };
}

/** Valid TwiML: the XML prolog, one <Response>, every tag closed in order, text escaped. */
function twiml(xml: string) {
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><Response>')).toBe(true);
  const stack: string[] = [];
  for (const [, close, name, self] of xml.slice(38).matchAll(/<(\/?)([A-Za-z]+)[^<>]*?(\/?)>/g)) {
    if (self) continue;
    if (close) expect(stack.pop()).toBe(name);
    else stack.push(name);
  }
  expect(stack).toEqual([]);
  expect(xml).not.toMatch(/&(?!#\d+;)/);
  return xml;
}

const OTP = 'मेरा ओटीपी चार पाँच छह सात आठ नौ है';

/** A whole call: the first webhook, then one /voice/turn per answer. Returns every TwiML reply. */
async function call(post: Awaited<ReturnType<typeof serve>>['post'], lang: string, answers: string[], sid = 'CA1', from = '+919900000001') {
  const replies = [(await post(`/voice?lang=${lang}`, { CallSid: sid, From: from, CallStatus: 'ringing' })).xml];
  for (const a of answers) replies.push((await post(`/voice/turn?lang=${lang}`, { CallSid: sid, From: from, SpeechResult: a, Confidence: '0.9' })).xml);
  return replies.map(twiml);
}

describe('real phone calls (Twilio webhooks)', () => {
  it('runs the Hindi sample call end to end and files the letter for the print shop', async () => {
    const { base, post } = await serve();
    const replies = await call(post, 'hi', HI.sample.script);
    const last = replies.pop()!;
    for (const x of replies) {
      expect(x).toContain('<Gather input="speech" language="hi-IN" speechTimeout="auto"');
      expect(x).toContain('action="/voice/turn?lang=hi"');
      expect(x).toContain('<Say language="hi-IN" voice="Google.hi-IN-Standard-A">'); // no PUBLIC_URL: Twilio's voice
    }
    expect(last).toContain('<Hangup/>');
    expect(last).not.toContain('<Gather');
    const all = replies.join('\n') + last;
    expect(all).toContain('1930');
    expect(all).toContain('ठीक से सुनाई नहीं दिया'); // the unclear answer
    expect(all).toContain('बदल दिया'); // the spoken correction in the read-back
    expect(all).toContain('वादा हम नहीं कर सकते'); // never promises an outcome

    const r = await (await fetch(`${base}/api/print/472915`)).json();
    expect(r).toMatchObject({ code: '472915', data: HI.sample.expect, langName: 'Hindi' });
    expect(r.units).toHaveLength(6);
    expect(r.seal).toBe(crypto.createHash('sha256').update(r.units.map((u: { en: string }) => u.en).join('\n') + r.approvedAt).digest('hex').slice(0, 12));
    expect((await fetch(`${base}/api/print/000000`)).status).toBe(404);
  });

  it('runs the English sample call end to end', async () => {
    const { base, post } = await serve();
    const replies = await call(post, 'en', EN.sample.script);
    expect(replies.at(-1)).toContain('<Hangup/>');
    expect(replies[0]).toContain('<Gather input="speech" language="en-IN"');
    expect(replies[0]).toContain('never ask for an OTP');
    expect((await (await fetch(`${base}/api/print/472915`)).json()).data).toMatchObject(EN.sample.expect);
  });

  it('interrupts an OTP read out, keeps it from the AI, and never stores it', async () => {
    const heardByAi: string[] = [];
    const understand = async (_: unknown, b: { utterance: string }) => (heardByAi.push(b.utterance), null);
    const { base, post } = await serve({ ai: { on: true }, understand });
    const s = HI.sample.script;
    const replies = await call(post, 'hi', [s[0], s[1], OTP, ...s.slice(2)]);
    expect(replies[3]).toContain('मत बताइए'); // "do not tell anyone"
    expect(replies[3]).toContain(HI.say.ask.screen); // then the question again
    expect(replies.at(-1)).toContain('<Hangup/>');
    expect(heardByAi.join(' ')).not.toContain('ओटीपी');
    expect(heardByAi.length).toBeGreaterThan(0); // the AI was asked when the rules did not understand
    const r = await (await fetch(`${base}/api/print/472915`)).text();
    expect(r).not.toMatch(/456789|ओटीपी/);
    expect(replies.join('')).not.toContain('ओटीपी');
  });

  it('re-prompts on silence, hangs up after three, and resumes when she calls again', async () => {
    const { post } = await serve();
    const [, ...silent] = await call(post, 'hi', [HI.sample.script[0]]);
    expect(silent[0]).toContain(HI.say.ask.urgent);
    const turn = () => post('/voice/turn?lang=hi', { CallSid: 'CA1', From: '+919900000001' }).then((r) => twiml(r.xml)); // no SpeechResult
    const again = await turn();
    expect(again).toContain(HI.say.ask.urgent);
    expect(again).toContain('<Redirect method="POST">/voice/turn?lang=hi</Redirect>');
    await turn();
    const bye = await turn();
    expect(bye).toContain(HI.say.noVoice);
    expect(bye).toContain('<Hangup/>');
    const back = twiml((await post('/voice', { CallSid: 'CA2', From: '+919900000001' })).xml);
    expect(back).toContain('फिर से स्वागत है');
    expect(back).toContain(HI.say.ask.urgent);
  });

  it('asks for the language when the number has no ?lang=', async () => {
    const { post } = await serve();
    const menu = twiml((await post('/voice', { CallSid: 'CA1' })).xml);
    expect(menu).toContain('<Gather input="dtmf speech" numDigits="1"');
    expect(menu).toContain('हिन्दी: 1');
    expect(menu).toContain('English: 2');
    expect(menu).not.toContain('বাংলা'); // other languages need the AI layer
    expect(twiml((await post('/voice', { CallSid: 'CA1', Digits: '2' })).xml)).toContain('language="en-IN"');
    expect(twiml((await post('/voice', { CallSid: 'CA3', SpeechResult: 'एक' })).xml)).toContain(HI.say.greeting);
    expect(twiml((await post('/voice?lang=ta', { CallSid: 'CA4' })).xml)).toContain('numDigits="1"'); // Tamil without a model: the menu
  });

  it('speaks other languages through the AI layer, and falls back to English if it fails', async () => {
    const speak = async (_: unknown, b: { lines: string[] }) => b.lines.map((l) => `தமிழ்: ${l}`);
    const { post } = await serve({ ai: { on: true }, understand: async () => null, speak });
    const x = twiml((await post('/voice?lang=ta', { CallSid: 'CA1' })).xml);
    expect(x).toContain('<Gather input="speech" language="ta-IN"');
    expect(x).toContain('<Say language="ta-IN" voice="Google.ta-IN-Standard-A">தமிழ்: Namaste');
    const down = await serve({ ai: { on: true }, understand: async () => null, speak: async () => Promise.reject(new Error('429')) });
    expect(twiml((await down.post('/voice?lang=ta', { CallSid: 'CA1' })).xml)).toContain('<Say language="en-IN" voice="Google.en-IN-Standard-A">Namaste');
  });

  it('plays the natural voice when PUBLIC_URL is set', async () => {
    const mp3 = Buffer.alloc(2000, 7);
    const { base, post } = await serve({ env: { PUBLIC_URL: 'https://bolo.example/' }, voicesOn: () => true, synthesize: async () => mp3 });
    const x = twiml((await post('/voice?lang=hi', { CallSid: 'CA1' })).xml);
    const url = x.match(/<Play>(https:\/\/bolo\.example\/voice\/clip\/[0-9a-f]{24}\.mp3)<\/Play>/)?.[1];
    expect(url).toBeTruthy();
    const r = await fetch(url!.replace('https://bolo.example', base));
    expect(r.headers.get('content-type')).toBe('audio/mpeg');
    expect(Buffer.from(await r.arrayBuffer()).equals(mp3)).toBe(true);
  });

  it('rejects requests without a valid Twilio signature when TWILIO_AUTH_TOKEN is set', async () => {
    const token = 'test-auth-token';
    const { base, post } = await serve({ env: { TWILIO_AUTH_TOKEN: token } });
    const params = { CallSid: 'CA1', From: '+919900000001', CallStatus: 'ringing' };
    const sign = (url: string, p: Record<string, string>) =>
      crypto.createHmac('sha1', token).update(url + Object.keys(p).sort().map((k) => k + p[k]).join('')).digest('base64');
    expect((await post('/voice?lang=hi', params)).status).toBe(403);
    expect((await post('/voice?lang=hi', params, { 'X-Twilio-Signature': sign(`${base}/voice?lang=en`, params) })).status).toBe(403);
    expect((await post('/voice?lang=hi', { ...params, From: '+910000000000' }, { 'X-Twilio-Signature': sign(`${base}/voice?lang=hi`, params) })).status).toBe(403);
    const ok = await post('/voice?lang=hi', params, { 'X-Twilio-Signature': sign(`${base}/voice?lang=hi`, params) });
    expect(ok.status).toBe(200);
    expect(twiml(ok.xml)).toContain(HI.say.greeting);
  });

  it('drops the call when Twilio reports it ended', async () => {
    const { post } = await serve();
    await call(post, 'hi', [HI.sample.script[0]]);
    expect(twiml((await post('/voice/status', { CallSid: 'CA1', CallStatus: 'completed' })).xml)).toBe('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    // A late turn for a dropped call starts afresh rather than failing.
    expect(twiml((await post('/voice/turn?lang=hi', { CallSid: 'CA1', SpeechResult: 'हाँ' })).xml)).toContain(HI.say.greeting);
  });
});
