// Bolo Arzi server: serves the built app and one optional AI endpoint.
// No dependencies. Starts and shows the app with no .env and no keys.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 3000;
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const LLM_API_KEY = process.env.LLM_API_KEY || '';
const LLM_BASE_URL = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
const FIELDS = new Set(['name', 'bank', 'branch', 'last4', 'debitDate', 'amount']);

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let data = '';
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

// Rewrites an answer the on-device rules could not understand into a simple form they can.
// Never writes letter text, never sees anything but one short answer.
async function extract(field, text) {
  const system =
    'You help a voice app for Indian bank customers. The caller answered a question in Hindi, Bhojpuri or Hinglish. ' +
    'Rewrite ONLY the answer for the given field into a short canonical form: amount as digits (e.g. 8000); debitDate as ' +
    '"<day> <Hindi month name> <year>" (e.g. 28 नवंबर 2026); last4 as four digits; bank as the full English bank name; ' +
    'name and branch in Devanagari as spoken. If the answer does not contain the field, return null. ' +
    'Never output OTPs, PINs or card numbers. Reply as JSON: {"value": string|null}.';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM_API_KEY}` },
      body: JSON.stringify({
        model: LLM_MODEL,
        temperature: 0,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify({ field, answer: text }) },
        ],
      }),
    });
    if (!r.ok) return { error: `provider returned ${r.status}` };
    const j = await r.json();
    const content = j.choices?.[0]?.message?.content ?? '';
    const m = content.match(/\{[\s\S]*\}/);
    const value = m ? JSON.parse(m[0]).value : null;
    return { field, value: typeof value === 'string' && value.length <= 80 ? value : null };
  } catch (e) {
    return { error: String(e.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch {
    // A malformed URL or request must never take the server down.
    if (!res.headersSent) send(res, 400, { error: 'bad request' });
    else res.destroy();
  }
});

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, llm: !!LLM_API_KEY });
  if (url.pathname === '/api/extract') {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    if (!LLM_API_KEY) return send(res, 501, { error: 'key not set', hint: 'Set LLM_API_KEY in .env to enable the AI fallback. The app works without it.' });
    try {
      const { field, text } = JSON.parse(await readBody(req));
      if (!FIELDS.has(field) || typeof text !== 'string' || !text.trim()) return send(res, 400, { error: 'field and text required' });
      const out = await extract(field, text.slice(0, 300));
      return send(res, out.error ? 502 : 200, out);
    } catch {
      return send(res, 400, { error: 'bad request' });
    }
  }
  // Static files, with the app shell as the fallback.
  let file = path.join(DIST, path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ''));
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

server.listen(PORT, () => console.log(`Bolo Arzi running on http://localhost:${PORT} (AI fallback ${LLM_API_KEY ? 'on' : 'off: key not set'})`));
