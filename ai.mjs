// The AI layer: understands what the caller said, in any Indian language, and says the call's
// lines the way a kind person would on the phone. It never decides the flow, never writes the
// letter, and every answer is checked by code before it is used (see checkFacts / checkLines).
// Works with any OpenAI-compatible chat endpoint: a local model (Ollama) or a free API key.

export const BANK_NAMES = [
  'State Bank of India', 'Punjab National Bank', 'Bank of Baroda', 'Canara Bank', 'Union Bank of India', 'Central Bank of India',
  'Indian Overseas Bank', 'Indian Bank', 'Bank of India', 'UCO Bank', 'Bank of Maharashtra', 'Punjab & Sind Bank',
  'India Post Payments Bank', 'Airtel Payments Bank', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'IDBI Bank',
  'Yes Bank', 'Bandhan Bank', 'Federal Bank', 'South Indian Bank', 'Karnataka Bank', 'Karur Vysya Bank', 'Tamilnad Mercantile Bank',
  'City Union Bank',
];
// Words the model is asked to keep. Only numbers are enforced (an OTP written in Tamil script is fine for a
// Tamil voice); see checkLines.
const KEEP = ['OTP', 'PIN', 'CVV', 'RBI', 'CSC', '1930', 'Bolo Arzi'];
// The script each language is written in, named in the prompt (a model may write Urdu in Devanagari).
const SCRIPT_NAME = { hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', pa: 'Gurmukhi', gu: 'Gujarati', or: 'Odia', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', ur: 'Urdu (Perso-Arabic)' };
// The Unicode block each language is written in (for checking the model answered in the right script).
const SCRIPT = {
  hi: /[\u0900-\u097f]/g, mr: /[\u0900-\u097f]/g, bn: /[\u0980-\u09ff]/g, pa: /[\u0a00-\u0a7f]/g, gu: /[\u0a80-\u0aff]/g,
  or: /[\u0b00-\u0b7f]/g, ta: /[\u0b80-\u0bff]/g, te: /[\u0c00-\u0c7f]/g, kn: /[\u0c80-\u0cff]/g, ml: /[\u0d00-\u0d7f]/g,
  ur: /[\u0600-\u06ff]/g,
};

export function aiConfig(env = process.env) {
  const baseUrl = (env.LLM_BASE_URL || '').replace(/\/$/, '');
  const model = env.LLM_MODEL || '';
  const key = /your-key/i.test(env.LLM_API_KEY || '') ? '' : env.LLM_API_KEY || ''; // the .env.example placeholder is not a key
  const local = /localhost|127\.0\.0\.1|host\.docker\.internal|ollama/.test(baseUrl);
  // Free tiers limit requests per minute per model, so each job may use its own model (and its own limit).
  const models = { understand: model, speak: env.LLM_MODEL_SPEAK || model, caller: env.LLM_MODEL_CALLER || model };
  // On when a model is named and it is either local (no key needed) or has a key.
  const fallbacks = (env.LLM_FALLBACK_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
  return { on: !!(baseUrl && model && (local || key)), baseUrl, model, models, fallbacks, key, local, rpm: Number(env.LLM_RPM) || 0 };
}

// A queue per model that keeps under the provider's requests-per-minute limit (LLM_RPM), so a busy call
// waits a few seconds instead of failing.
const sent = new Map(); // model -> times of recent requests
const queues = new Map(); // model -> the promise the next request waits for
function slot(model, rpm) {
  if (!rpm) return Promise.resolve();
  const turn = (queues.get(model) ?? Promise.resolve()).then(async () => {
    for (;;) {
      const now = Date.now();
      const recent = (sent.get(model) ?? []).filter((t) => now - t < 60000);
      if (recent.length < rpm) {
        sent.set(model, [...recent, now]);
        return;
      }
      await new Promise((r) => setTimeout(r, recent[0] + 60050 - now));
    }
  });
  queues.set(model, turn.catch(() => {}));
  return turn;
}

/** The AI layer can answer now: some model in its chain still has free quota today. */
export const aiAvailable = (cfg) => cfg.on && [cfg.model, ...Object.values(cfg.models ?? {}), ...(cfg.fallbacks ?? [])].some((m) => !(resting.get(m) > Date.now()));

let jsonMode = true; // some providers reject response_format; remember once a request works without it
const resting = new Map(); // model -> when to try it again (its daily free quota is used up)

/** One chat request, JSON answer. Free tiers fail in ordinary ways, and each is handled: over the per-minute
 *  limit -> wait as long as asked; daily quota used up -> rest that model until tomorrow and use the next one
 *  (LLM_FALLBACK_MODELS); overloaded (5xx) or garbled JSON -> try once more, then the next model. */
async function chat(cfg, messages, { temperature = 0, timeoutMs = 25000, job = 'understand' } = {}) {
  const chain = [...new Set([cfg.models?.[job] ?? cfg.model, ...(cfg.fallbacks ?? [])])].filter((m) => !(resting.get(m) > Date.now()));
  let last = 'no model available';
  for (const model of chain) {
    let useJson = jsonMode;
    for (let attempt = 0; attempt < 3; attempt++) {
      await slot(model, cfg.rpm);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const body = { model, temperature, messages, ...(useJson ? { response_format: { type: 'json_object' } } : {}) };
        const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}) },
          body: JSON.stringify(body),
        });
        if (r.ok) {
          if (!useJson) jsonMode = false;
          const text = (await r.json()).choices?.[0]?.message?.content ?? '';
          const m = text.match(/\{[\s\S]*\}/);
          try {
            if (m) return JSON.parse(m[0]);
          } catch {
            /* garbled JSON: ask again */
          }
          last = 'model did not return JSON';
          continue;
        }
        last = `model returned ${r.status}`;
        const said = await r.text().catch(() => '');
        if (r.status === 400 && useJson) {
          useJson = false; // maybe it is the JSON mode it rejects
          continue;
        }
        if (r.status === 429 && /per ?day/i.test(said)) {
          resting.set(model, Date.now() + 6 * 3600 * 1000);
          break; // the next model
        }
        if (r.status === 429 && attempt === 0) {
          const wait = Number(r.headers.get('retry-after')) || Number(said.match(/retry in ([\d.]+)s/i)?.[1]) || 6;
          await new Promise((res) => setTimeout(res, Math.min(30, wait) * 1000));
          continue;
        }
        if (r.status >= 500 && attempt === 0) {
          await new Promise((res) => setTimeout(res, 2000)); // overloaded: once more, then the next model
          continue;
        }
        break;
      } catch (e) {
        last = String(e.message || e);
        break; // timeout or network: the next model
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw new Error(last);
}

// ---------- A. understand ----------

function understandPrompt({ langName, step, asked, today }) {
  const d = new Date(today + 'T12:00:00');
  const weekday = d.toLocaleDateString('en-IN', { weekday: 'long' });
  return `You listen to callers on Bolo Arzi, a free Indian phone helpline that writes a bank complaint letter for people whose money was taken from their account without permission.
The caller speaks ${langName}. Their words come from speech recognition, so expect recognition errors, dialect (for example Bhojpuri for Hindi), colloquial speech and English words mixed in.
Today is ${today} (${weekday}).
The helpline just asked: "${asked}" (step: ${step}).

Return ONLY a JSON object:
{
  "answer": "yes" | "no" | null,   // the caller's answer if the question was a yes/no question or a "is this right?" check; a plain "ok"/"right"/"correct" is "yes"; a yes that adds a condition or a "but" is null; null if neither
  "unclear": true | false,          // true only if you cannot make out what they mean at all
  "facts": { ... }                  // ONLY facts the caller clearly stated in this utterance
}
Allowed keys in "facts" (leave a key out if it was not said):
  "complaint": "unauthorised_debit" (money was taken/cut/debited/stolen/a fraud) or "other" (any other request),
  "name": the caller's own full name in English letters, "nameLocal": the same name exactly as written in the caller's words,
  "bank": exactly one of ${JSON.stringify(BANK_NAMES)},
  "branch": the branch's place name in English letters, "branchLocal": the same place exactly as written in the caller's words,
  "last4": the last four digits of the account number, as a 4-digit string (if more digits are said, keep only the last four),
  "debitDate": the day the money was taken, "YYYY-MM-DD", resolving words like today, yesterday, last night, a weekday or "3 days ago" against today; ONLY if the caller says when (never assume today),
  "amount": the rupees taken, as a number,
  "toldBank": true/false, whether they already told the bank or called 1930,
  "otpShared": true/false, whether they told anyone an OTP or PIN,
  "clickedLink": true/false, whether they tapped a link.
Never output an OTP, PIN, CVV or card number. Do not guess.`;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Keep only well-formed facts. The call engine checks meaning (dates not in the future, etc.). */
export function checkFacts(raw) {
  const f = raw?.facts && typeof raw.facts === 'object' ? raw.facts : {};
  const out = {};
  const str = (v, max = 60) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);
  const words = (v) => (str(v) && !/\d/.test(v) ? v.trim() : undefined); // a name or a place has no digits
  const bool = (v) => (typeof v === 'boolean' ? v : undefined);
  if (f.complaint === 'unauthorised_debit' || f.complaint === 'other') out.complaint = f.complaint;
  out.name = words(f.name);
  out.nameLocal = words(f.nameLocal);
  out.bank = BANK_NAMES.includes(f.bank) ? f.bank : undefined;
  out.branch = words(f.branch);
  out.branchLocal = words(f.branchLocal);
  const last4 = String(f.last4 ?? '').replace(/\D/g, '');
  out.last4 = last4.length >= 4 ? last4.slice(-4) : undefined;
  out.debitDate = typeof f.debitDate === 'string' && ISO.test(f.debitDate) ? f.debitDate : undefined;
  // only a real number ("8000" or 8000), at least one rupee: not true, "0x1F4" or 0.4
  const amount = typeof f.amount === 'number' || (typeof f.amount === 'string' && /^\d+(\.\d+)?$/.test(f.amount)) ? Number(f.amount) : NaN;
  out.amount = Number.isFinite(amount) && amount >= 1 && amount < 1e9 ? Math.floor(amount) : undefined;
  out.toldBank = bool(f.toldBank);
  out.otpShared = bool(f.otpShared);
  out.clickedLink = bool(f.clickedLink);
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  const answer = raw?.answer === 'yes' || raw?.answer === 'no' ? raw.answer : null;
  return { answer, unclear: raw?.unclear === true, facts: out };
}

export async function understand(cfg, { langName, step, asked, utterance, today }) {
  const raw = await chat(cfg, [
    { role: 'system', content: understandPrompt({ langName, step, asked, today }) },
    { role: 'user', content: utterance.slice(0, 400) },
  ]);
  return checkFacts(raw);
}

// ---------- B. speak ----------

function speakPrompt({ lang, langName, n, heard, faithful }) {
  return `You are the voice of Bolo Arzi, a free phone helpline in India. You are a kind, patient woman helping someone who is worried because money was taken from their bank account. Many callers cannot read or write, so you speak simply.
Say each English line below in ${langName}${SCRIPT_NAME[lang] ? `, written in the ${SCRIPT_NAME[lang]} script` : ''}, the way a warm person really talks on the phone in everyday ${langName}: simple common words, short sentences, polite, gentle. Never formal, bookish or robotic. Always use the respectful form of "you" that people use with elders and strangers (for example आप, আপনি, நீங்க, మీరు, तुम्ही, તમે, ನೀವು, നിങ്ങൾ, ਤੁਸੀਂ, ଆପଣ, آپ), never the informal one. You are a woman: where the language marks the speaker's gender, use feminine forms for yourself.
${faithful ? 'These lines are read from the caller\'s complaint letter: translate them faithfully, with no reaction or extra words.' : `Keep the meaning exactly: the same facts, numbers, names and question. Add nothing new and promise nothing.${heard ? `\nThe caller just said: "${heard}". If it fits, you may begin the first line with a very short natural reaction (like "oh" or "okay").` : ''}`}
Write numbers as digits, exactly as in the English. Keep these exactly as written: ${KEEP.join(', ')}. Keep names of people, banks and places as given.
Return ONLY JSON: {"lines": [ ... exactly ${n} strings, in the same order ... ]}`;
}

/** The numbers in a line, comparable across scripts: native digits become ASCII, 12,500 is one number,
 *  and digits read one by one ("4 2, 7 1") are one number, so "4271" matches but "1 7, 2 4" does not.
 *  Whole numbers may change places (a translation may put the amount before the date). */
function numbersOf(s) {
  const ascii = s.replace(/\p{Nd}/gu, (d) => {
    const cp = d.codePointAt(0);
    return cp < 0x80 ? d : cp >= 0x0660 && cp <= 0x06f9 ? String((cp - 0x0660) % 0x90) : String((cp & 0x7f) - 0x66);
  });
  // digit groups separated only by spaces or commas are one number: "4 9 5, 8 9 5" = "495 895" = "495895"
  // (separators include the Arabic comma and thousands mark, and invisible direction marks, for Urdu)
  return ascii.replace(/(\d)[\s,\u060c\u066b\u066c\p{Cf}]+(?=\d)/gu, '$1').match(/\d+/g) ?? [];
}
// "the last four digits" may come back as "শেষ 4 টি": a numeral for a number word is fine.
const WORDS = Object.fromEntries('zero one two three four five six seven eight nine ten eleven twelve'.split(' ').map((w, i) => [w, String(i)]));
WORDS.thirty = '30';
function sameNumbers(source, line) {
  const want = numbersOf(source).sort();
  const got = numbersOf(line);
  const spare = (source.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((w) => (WORDS[w] ? [WORDS[w]] : []));
  for (const n of want) {
    const i = got.indexOf(n);
    if (i < 0) return false;
    got.splice(i, 1);
  }
  return got.every((n) => {
    const i = spare.indexOf(n);
    return i >= 0 && spare.splice(i, 1).length === 1;
  });
}

/** Reject answers that drop or change a number, drop a line, or are in the wrong script. Returns the problem, or ''. */
export function lineProblem(lang, source, lines) {
  if (!Array.isArray(lines) || lines.length !== source.length) return `expected ${source.length} lines`;
  for (const [i, l] of lines.entries()) {
    if (typeof l !== 'string' || !l.trim() || l.length > source[i].length * 4 + 80) return `line ${i + 1} empty or too long`;
    if (!sameNumbers(source[i], l)) return `line ${i + 1} numbers ${numbersOf(source[i]).join(' ')} -> ${numbersOf(l).join(' ')}`;
    const script = SCRIPT[lang];
    // a word slipping into a neighbouring Indian script ("ਕੱकल") would be misread by the voice
    const foreign = [...l].some((c) => {
      const cp = c.codePointAt(0);
      return cp >= 0x0900 && cp <= 0x0d7f && cp !== 0x0964 && cp !== 0x0965 && script && !c.match(new RegExp(script.source));
    });
    if (foreign) return `line ${i + 1} mixes in another Indian script`;
    if (script) {
      const letters = l.replace(/[\s\d\p{P}\p{S}]/gu, '').length || 1;
      if ((l.match(script) ?? []).length / letters < 0.5) return `line ${i + 1} not in the script of ${lang}`;
    }
  }
  return '';
}
export const checkLines = (lang, source, lines) => !lineProblem(lang, source, lines);

const spoken = new Map(); // lang|faithful|line -> line, for lines that do not depend on what the caller said

export async function speak(cfg, { lang, langName, lines, heard, faithful = false }) {
  if (lang === 'en') return lines;
  const key = (l) => `${lang}|${faithful}|${l}`;
  const todo = lines.filter((l) => heard || !spoken.has(key(l)));
  if (todo.length) {
    const raw = await chat(
      cfg,
      [
        { role: 'system', content: speakPrompt({ lang, langName, n: todo.length, heard, faithful }) },
        { role: 'user', content: JSON.stringify({ lines: todo }) },
      ],
      { temperature: faithful ? 0 : 0.6, job: 'speak' },
    );
    let lines2 = raw.lines;
    if (!checkLines(lang, todo, lines2)) {
      // One strict retry: no reaction, temperature 0. A wrong line is worse than a slower one.
      const again = await chat(
        cfg,
        [
          { role: 'system', content: speakPrompt({ lang, langName, n: todo.length, heard: undefined, faithful }) + '\nEvery digit in the English must appear unchanged, as digits.' },
          { role: 'user', content: JSON.stringify({ lines: todo }) },
        ],
        { temperature: 0, job: 'speak' },
      );
      const problem = lineProblem(lang, todo, again.lines);
      if (problem) throw new Error(`model answer failed the checks (${problem})`);
      lines2 = again.lines;
    }
    raw.lines = lines2;
    if (heard) return raw.lines; // a reaction to her words is never reused
    todo.forEach((l, i) => spoken.set(key(l), raw.lines[i]));
    while (spoken.size > 2000) spoken.delete(spoken.keys().next().value);
  }
  return lines.map((l) => spoken.get(key(l)));
}

// ---------- C. the AI caller (demo calls in any language) ----------
// Code chooses her facts at random; the model only invents a name and a town that fit the language,
// then plays her. The app checks the finished letter against her facts, so every demo is a real test.

export async function persona(cfg, { langName }) {
  const raw = await chat(
    cfg,
    [
      {
        role: 'system',
        content: `Invent a realistic ${langName}-speaking woman from a small town in India who will call a bank helpline. Return ONLY JSON: {"name": her common first and last name in English letters, "nameLocal": the same name in the ${langName} script, "branch": a real town or neighbourhood in her region in English letters (where her bank branch is), "branchLocal": the same place in the ${langName} script}.`,
      },
      { role: 'user', content: 'Invent her.' },
    ],
    { temperature: 1, job: 'caller' },
  );
  const ok = (v) => typeof v === 'string' && v.trim() && v.length <= 40;
  if (![raw.name, raw.nameLocal, raw.branch, raw.branchLocal].every(ok)) throw new Error('bad persona');
  return { name: raw.name.trim(), nameLocal: raw.nameLocal.trim(), branch: raw.branch.trim(), branchLocal: raw.branchLocal.trim() };
}

export async function callerTurn(cfg, { langName, p, said, history }) {
  const system = `You are role-playing a caller to a phone helpline in India, for a product demo. Stay in character.
You are ${p.name} (${p.nameLocal}) and your bank branch is in ${p.branch} (${p.branchLocal}). You speak ${langName} the way ordinary people really talk on the phone: short, simple, everyday words, a little worried, now and then an English word. Never formal.
Your situation: ${p.amount} rupees were taken from your ${p.bank} account ${p.rightDay}. You did not do it. ${p.toldBank ? 'You already called the bank about it.' : 'You have not told the bank yet.'} You did not tell anyone an OTP or PIN and you did not tap any link. The last four digits of your account are ${p.last4}.
How to behave:
- Answer only what the helpline asks, in one or two short sentences. Start by explaining that money was taken.
- The first time you are asked for the account digits, say you need to find your passbook, without any digits. The next time, say the four digits.
- If asked which day the money was taken, say "${p.wrongDay}". Then correct yourself once, either when she checks the day or when she reads back the line of your letter about the day: it was really ${p.rightDay}. Once it is corrected, just agree.
- When a line read back to you is right, agree in a word or two. When asked to make the letter final, agree.
- Never say an OTP, a PIN or a full account number.
Reply ONLY as JSON: {"say": "your words in ${langName}, written as speech recognition would write them"}`;
  const convo = history.slice(-8).map((h) => `${h.who === 'bot' ? 'Helpline' : 'You'}: ${h.text}`).join('\n');
  const raw = await chat(
    cfg,
    [
      { role: 'system', content: system },
      { role: 'user', content: `${convo ? `Conversation so far:\n${convo}\n\n` : ''}The helpline just said: "${said}"\nWhat do you say?` },
    ],
    { temperature: 0.7, job: 'caller' },
  );
  if (typeof raw.say !== 'string' || !raw.say.trim() || raw.say.length > 300) throw new Error('bad caller turn');
  return raw.say.trim();
}
