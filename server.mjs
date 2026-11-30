// Bolo Arzi server: serves the app, the optional AI layer, and natural voices.
// No npm dependencies. Starts and shows the app with no .env and no keys.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiAvailable, aiConfig, callerTurn, persona, speak, understand } from './ai.mjs';
import { ROLES, VOICES, probe, state, synthesize } from './voices.mjs';
import * as engine from './dist-server/engine.mjs'; // the call engine, built by `npm run build`
import { telephony } from './telephony.mjs';

const PORT = Number(process.env.PORT) || 3000;
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const AI = aiConfig();
// Real phone calls (Twilio-compatible TwiML webhooks), the same call as the web app: see telephony.mjs.
const phone = telephony({ engine, ai: AI, understand, speak, synthesize, voicesOn: () => state.ttsOn !== false });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readJson(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8'); // a letter split across two network chunks must not become \ufffd
    req.on('data', (c) => {
      data += c;
      if (data.length > limit) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

// ---------- requests ----------
const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch {
    // A malformed URL or request must never take the server down.
    if (!res.headersSent) send(res, 400, { error: 'bad request' });
    else res.destroy();
  }
});

const KEY_NOT_SET = { error: 'key not set', hint: 'Optional AI add-on: set LLM_BASE_URL, LLM_MODEL and LLM_API_KEY in .env (see .env.example) to turn it on. Hindi and English calls work without it.' };
const str = (v, max) => typeof v === 'string' && v.trim() && v.length <= max;

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const p = url.pathname;
  if (p === '/api/health')
    return send(res, 200, { ok: true, ai: aiAvailable(AI), quota: AI.on && !aiAvailable(AI), model: AI.on ? AI.model : null, local: AI.local, voices: state.ttsOn !== false });
  if (p === '/voice' || p.startsWith('/voice/') || p.startsWith('/api/print/')) return phone(req, res);
  if (p === '/api/understand' || p === '/api/speak' || p === '/api/tts' || p === '/api/caller') {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    if (p !== '/api/tts' && !AI.on) return send(res, 501, KEY_NOT_SET);
    let b;
    try {
      b = await readJson(req);
    } catch {
      return send(res, 400, { error: 'bad request' });
    }
    if (!str(b.lang, 5) || !(b.lang in VOICES)) return send(res, 400, { error: 'unknown language' });
    b.langName = engine.languageOf(b.lang)?.nameEn ?? 'English'; // from our own table, never from the request
    try {
      if (p === '/api/understand') {
        if (!str(b.utterance, 400) || !str(b.step, 30) || !str(b.langName, 30) || !str(b.today, 10)) return send(res, 400, { error: 'bad request' });
        // An account number: the model only needs the last four digits, so the rest never leaves the server.
        const utterance = b.step === 'last4' ? b.utterance.replace(/\p{Nd}(?=(?:\D*\p{Nd}){4})/gu, '•') : b.utterance;
        return send(res, 200, await understand(AI, { langName: b.langName, step: b.step, asked: String(b.asked || '').slice(0, 300), utterance, today: b.today }));
      }
      if (p === '/api/speak') {
        const lines = Array.isArray(b.lines) && b.lines.length <= 6 && b.lines.every((l) => str(l, 500)) ? b.lines : null;
        if (!lines || !str(b.langName, 30)) return send(res, 400, { error: 'bad request' });
        // her last words, only for a natural reaction; never a long number (an account number said by mistake)
        const heard = str(b.heard, 400) ? b.heard.replace(/\p{Nd}(?=(?:\D*\p{Nd}){4})/gu, '•') : undefined;
        return send(res, 200, { lines: await speak(AI, { lang: b.lang, langName: b.langName, lines, heard, faithful: !!b.faithful }) });
      }
      if (p === '/api/caller') {
        if (!str(b.langName, 30)) return send(res, 400, { error: 'bad request' });
        if (!b.p) return send(res, 200, await persona(AI, { langName: b.langName }));
        const q = b.p;
        const fine = [q.name, q.nameLocal, q.branch, q.branchLocal, q.bank, q.rightDay, q.wrongDay].every((v) => str(v, 60)) && /^\d{4}$/.test(q.last4) && Number.isFinite(q.amount);
        const history = Array.isArray(b.history) ? b.history.filter((h) => h && str(h.text, 500)).slice(-8) : [];
        if (!fine || !str(b.said, 600)) return send(res, 400, { error: 'bad request' });
        return send(res, 200, { say: await callerTurn(AI, { langName: b.langName, p: q, said: b.said, history }) });
      }
      if (!str(b.text, 600) || !(b.role in ROLES)) return send(res, 400, { error: 'bad request' });
      if (state.ttsOn === false) return send(res, 501, { error: 'voice not available', hint: 'Install edge-tts (pip install edge-tts); the browser voice is used meanwhile.' });
      const mp3 = await synthesize(b.lang, b.role, b.text);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'Content-Length': mp3.length });
      return res.end(mp3);
    } catch (e) {
      return send(res, 502, { error: String(e.message || e).slice(0, 200) });
    }
  }
  // Static files, with the app shell as the fallback.
  let file = path.join(DIST, path.normalize(decodeURIComponent(p)).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(DIST)) return send(res, 403, { error: 'forbidden' });
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(DIST, 'index.html');
  }
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(buf);
  });
}

probe();
// On a real phone line, a line voiced for the first time can take seconds, and Twilio would fill in with its own
// voice. So when the phone line is public, voice the common lines of every offline call once, at startup.
if (process.env.PUBLIC_URL)
  (async () => {
    for (const { code, pack } of engine.LANGUAGES.filter((l) => l.pack)) {
      const m = new engine.Machine({ pack, lang: code });
      const lines = [...m.handle({ type: 'start' }).say, ...pack.sample.script.flatMap((text) => m.handle({ type: 'heard', text }).say)];
      for (const s of lines) await synthesize(code, 'bot', s.text).catch(() => {});
    }
  })();
server.listen(PORT, () =>
  console.log(`Bolo Arzi running on http://localhost:${PORT} (AI layer ${AI.on ? `on: ${AI.model}` : 'off (optional): Hindi and English use on-device rules'})`),
);
