// Real phone calls: Twilio-compatible voice webhooks (TwiML). A caller on any phone, even a basic feature
// phone, gets the same call as the web app: the same engine (machine.ts), the same safety (a secret is
// caught before any AI hears it), rules first in Hindi/English and the AI layer for other languages.
// Twilio's speech recognition hears her (<Gather input="speech">); the server's natural voice (<Play>,
// needs PUBLIC_URL) or Twilio's own voice (<Say>) speaks. Calls live in memory, per CallSid.
import crypto from 'node:crypto';

const MIN = 60000;
// The spoken menu (when the webhook URL has no ?lang=): Hindi, English, then the most spoken languages,
// which need the AI layer. Every language is reachable with its own number: /voice?lang=ta.
const MENU = ['hi', 'en', 'bn', 'mr', 'te', 'ta'];
const ENDED = ['completed', 'busy', 'failed', 'no-answer', 'canceled'];

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const twiml = (body) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
/** The value, or null if it fails or takes longer than ms (Twilio waits 15 s for each webhook). */
const timed = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(r, ms, null).unref())]);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** Time left for one more slow step before the webhook's own deadline (each step at most 5 s). */
const left = (until) => Math.max(300, Math.min(5000, until - Date.now()));
// An account number: the model only needs the last four digits.
const lastFourOnly = (s) => s.replace(/\p{Nd}(?=(?:\D*\p{Nd}){4})/gu, '•');

function readBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c) => {
      data += c;
      if (data.length > limit) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

export function telephony({ engine, ai = { on: false }, understand, speak, synthesize, voicesOn = () => false, env = process.env, now = () => new Date(), rng = Math.random }) {
  const { Machine, packFor, languageOf, toISODate, tokens } = engine;
  const publicUrl = (env.PUBLIC_URL || '').replace(/\/$/, '');
  const token = env.TWILIO_AUTH_TOKEN || '';
  const calls = new Map(); // CallSid -> { lang, s, menu, t }
  const saved = new Map(); // hash of the caller's number -> a paused call ("call again, we continue from here")
  const clips = new Map(); // random id -> { key, mp3 }
  const clipIds = new Map(); // lang|text -> id
  const prints = new Map(); // print code -> { r: PrintRecord, t }
  const lookups = new Map(); // address -> { n, t }: print-code guesses allowed per 10 minutes

  const usable = (code) => !!languageOf(code) && (!!languageOf(code).pack || ai.on);
  const machine = (c) => new Machine({ pack: packFor(c.lang), lang: c.lang, state: c.s, now, rng });
  const caller = (from) => (/^\+?\d{6,15}$/.test(from || '') ? sha(from) : null);

  /** Twilio signs every webhook: HMAC-SHA1 over the full URL plus the sorted POST params, base64. */
  function signed(req, params) {
    const base = publicUrl || `${String(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`;
    const data = base + req.url + Object.keys(params).sort().map((k) => k + params[k]).join('');
    const want = crypto.createHmac('sha1', token).update(data).digest();
    const got = Buffer.from(String(req.headers['x-twilio-signature'] || ''), 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  }

  /** One line, spoken by the server's natural voice if Twilio can fetch it, else by Twilio's voice. */
  async function voice({ text, lang }, until = Date.now() + 5000) {
    if (publicUrl && voicesOn()) {
      const key = `${lang}|${text}`;
      let id = clipIds.get(key);
      const mp3 = id ? null : await timed(synthesize(lang, 'bot', text), left(until));
      if (mp3) {
        id = crypto.randomBytes(12).toString('hex');
        if (clips.size >= 300) {
          const [old, v] = clips.entries().next().value;
          clips.delete(old);
          clipIds.delete(v.key);
        }
        clips.set(id, { key, mp3 });
        clipIds.set(key, id);
      }
      if (id) return `<Play>${esc(`${publicUrl}/voice/clip/${id}.mp3`)}</Play>`;
    }
    const { code, bcp47 } = languageOf(lang);
    return `<Say language="${bcp47}"${code === 'or' ? '' : ` voice="Google.${bcp47}-Standard-A"`}>${esc(text)}</Say>`;
  }
  const voices = async (items, until) => (await Promise.all(items.map((i) => voice(i, until)))).join('');

  /** The machine's lines in her language: as written for a language with a pack, otherwise said by the
   *  AI layer (letter paragraphs faithfully), or the English master line if that fails. Unlike the web
   *  app, no reaction to her words is asked for: those lines are never cached, and the phone must be quick. */
  async function localise(lang, says, until = Date.now() + 10000) {
    if (packFor(lang).code === lang) return says.map((s) => ({ text: s.text, lang }));
    const out = says.map((s) => ({ text: s.text, lang: 'en' }));
    if (!ai.on) return out;
    await Promise.all(
      [false, true].map(async (faithful) => {
        const idx = says.flatMap((s, i) => (!!s.letter === faithful ? [i] : []));
        if (!idx.length) return;
        const got = await timed(speak(ai, { lang, langName: languageOf(lang).nameEn, lines: idx.map((i) => says[i].text), faithful }), left(until - 2000));
        if (got) idx.forEach((i, k) => (out[i] = { text: got[k], lang }));
      }),
    );
    return out;
  }

  /** Say the turn, then listen (Gather), or hang up when the call is done or paused. */
  async function reply(sid, from, c, m, turn, until = Date.now() + 10000) {
    c.s = m.s;
    c.t = Date.now();
    const speech = await voices(await localise(c.lang, turn.say, until), until);
    if (m.done || m.s.paused) {
      calls.delete(sid);
      const k = caller(from);
      if (m.s.paused && k) saved.set(k, c);
      return twiml(`${speech}<Hangup/>`);
    }
    const action = esc(`/voice/turn?lang=${c.lang}`);
    const gather = `<Gather input="speech" language="${languageOf(c.lang).bcp47}" speechTimeout="auto" timeout="${m.listenMs / 1000}" action="${action}" method="POST">`;
    // No speech: Twilio moves past the Gather, and the redirect comes back as silence.
    return twiml(`${gather}${speech}</Gather><Redirect method="POST">${action}</Redirect>`);
  }

  function start(sid, from, lang) {
    const c = { lang, t: Date.now() };
    calls.set(sid, c);
    const m = machine(c);
    return reply(sid, from, c, m, m.handle({ type: 'start' }));
  }

  /** The language menu's answer: a key, or a spoken number or language name. */
  function chosen(p, opts) {
    const d = Number(p.Digits);
    if (d >= 1 && d <= opts.length) return opts[d - 1];
    for (const w of tokens(p.SpeechResult || '')) {
      const n = /^\d+$/.test(w) ? Number(w) : (packFor('hi').words.numbers[w] ?? packFor('en').words.numbers[w]);
      if (n >= 1 && n <= opts.length) return opts[n - 1];
      const named = opts.find((o) => [languageOf(o).name, languageOf(o).nameEn].some((x) => tokens(x)[0] === w));
      if (named) return named;
    }
    return null;
  }

  async function incoming(p, q) {
    const sid = p.CallSid;
    const k = caller(p.From);
    const old = k && saved.get(k);
    if (old) {
      saved.delete(k);
      calls.set(sid, old);
      const m = machine(old);
      return reply(sid, p.From, old, m, m.handle({ type: 'resume' }));
    }
    if (usable(q)) return start(sid, p.From, q);
    const opts = MENU.filter(usable);
    const lang = chosen(p, opts);
    if (lang) return start(sid, p.From, lang);
    const c = calls.get(sid) ?? { menu: 0 };
    c.menu++;
    c.t = Date.now();
    calls.set(sid, c);
    if (c.menu > 3) return start(sid, p.From, 'hi');
    const lines = [
      { lang: 'hi', text: 'नमस्ते, बोलो अर्ज़ी में आपका स्वागत है। अपनी भाषा का नंबर दबाइए या बोलिए।' },
      { lang: 'en', text: 'Welcome to Bolo Arzi. Press or say the number for your language.' },
      ...opts.map((o, i) => ({ lang: o, text: `${languageOf(o).name}: ${i + 1}` })),
    ];
    const gather = `<Gather input="dtmf speech" numDigits="1" language="hi-IN" speechTimeout="auto" timeout="6" action="/voice" method="POST">`;
    return twiml(`${gather}${await voices(lines)}</Gather><Redirect method="POST">/voice</Redirect>`);
  }

  async function heard(p, q) {
    const sid = p.CallSid;
    const c = calls.get(sid);
    if (!c?.s) return usable(q) ? start(sid, p.From, q) : incoming(p, null); // e.g. the server restarted mid-call
    const m = machine(c);
    const L = packFor(c.lang);
    const own = L.code === c.lang;
    const until = Date.now() + 10000; // Twilio waits 15 s for an answer; keep a margin
    const text = (p.SpeechResult || '').trim();
    let understood;
    // The same loop as the web app. The AI never hears a secret: the machine's safety check runs first.
    if (text && ai.on && !m.secret(text)) {
      let ask = !own;
      if (own) {
        // In a language the rules speak, the AI is asked only when the rules did not understand.
        const probe = machine(c);
        const before = probe.s.attempts;
        probe.handle({ type: 'heard', text });
        ask = probe.s.attempts > before;
      }
      if (ask) {
        const lang = languageOf(c.lang);
        const utterance = (m.s.step === 'last4' ? lastFourOnly(text) : text).slice(0, 400);
        understood = (await timed(understand(ai, { langName: lang.nameEn, step: m.s.step, asked: m.prompt().en.slice(0, 300), utterance, today: toISODate(now()) }), left(until - 6000))) ?? undefined;
      }
    }
    const turn = text ? m.handle({ type: 'heard', text, ai: understood }) : m.handle({ type: 'silence' });
    if (m.s.step === 'done' && m.s.printCode && m.s.approvedAt) {
      // File the approved letter for the print shop, sealed like the web app's (SHA-256, first 6 bytes).
      const units = m.letter;
      const seal = sha(units.map((u) => u.en).join('\n') + m.s.approvedAt).slice(0, 12);
      const r = { code: m.s.printCode, data: m.data, letterDate: m.letterDate, approvedAt: m.s.approvedAt, units, seal, langName: languageOf(c.lang).nameEn };
      prints.set(r.code, { r, t: Date.now() });
    }
    return reply(sid, p.From, c, m, turn, until);
  }

  function sweep() {
    const t = Date.now();
    for (const map of [calls, saved]) for (const [k, c] of map) if (t - c.t > 30 * MIN) map.delete(k);
    for (const [k, v] of prints) if (t - v.t > 72 * 60 * MIN) prints.delete(k);
  }

  const send = (res, status, body, type) => {
    res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...(Buffer.isBuffer(body) ? { 'Content-Length': body.length } : {}) });
    res.end(body);
  };

  /** Handles POST /voice, /voice/turn, /voice/status, GET /voice/clip/<id>.mp3 and /api/print/<code>. */
  return async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    sweep();
    if (req.method === 'GET' && path.startsWith('/voice/clip/')) {
      const clip = clips.get(path.slice(12).replace(/\.mp3$/, ''));
      return clip ? send(res, 200, clip.mp3, 'audio/mpeg') : send(res, 404, 'Not found', 'text/plain');
    }
    if (req.method === 'GET' && path.startsWith('/api/print/')) {
      // A six-digit code is easy to guess at speed, so each address gets a few tries per 10 minutes.
      const who = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const l = lookups.get(who);
      if (l && Date.now() - l.t < 10 * MIN && l.n >= 20) return send(res, 429, '{"error":"too many tries, wait a few minutes"}', 'application/json; charset=utf-8');
      lookups.set(who, l && Date.now() - l.t < 10 * MIN ? { n: l.n + 1, t: l.t } : { n: 1, t: Date.now() });
      if (lookups.size > 10000) lookups.clear();
      const v = prints.get(path.slice(11).replace(/\D/g, ''));
      return v ? send(res, 200, JSON.stringify(v.r), 'application/json; charset=utf-8') : send(res, 404, '{"error":"no letter for this code"}', 'application/json; charset=utf-8');
    }
    if (req.method !== 'POST') return send(res, 405, 'POST only', 'text/plain');
    let params;
    try {
      params = Object.fromEntries(new URLSearchParams(await readBody(req)));
    } catch {
      return send(res, 400, 'bad request', 'text/plain');
    }
    if (token && !signed(req, params)) return send(res, 403, 'forbidden', 'text/plain');
    if (!params.CallSid) return send(res, 400, 'bad request', 'text/plain');
    const q = url.searchParams.get('lang');
    let xml;
    if (path === '/voice') xml = await incoming(params, q);
    else if (path === '/voice/turn') xml = await heard(params, q);
    else if (path === '/voice/status') {
      if (ENDED.includes(params.CallStatus)) calls.delete(params.CallSid);
      xml = twiml('');
    } else return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, xml, 'text/xml; charset=utf-8');
  };
}
