# बोलो अर्ज़ी · Bolo Arzi

**Say your problem. Hear your application before you sign.**

A voice-first tool for India's bank customers who cannot write, or read, the formal application ("arzi") a bank branch demands. Built for the *India Runs on Voice* hackathon (Scaler × Wispr Flow), theme: **civic services**.

> "Application likh ke laao." Most bank fixes in India start with a written letter. Millions of people pay a typist, then put their thumbprint on an English letter they cannot read.

Bolo Arzi turns a phone call into the dispute letter a bank needs after an **unauthorised debit**. The caller speaks **in her own language: 11 Indian languages and English**, in her own words, in any order. The app asks only what the bank needs, repeats every number back, writes the letter from a fixed template, then **reads it back in her language, line by line**. She corrects any line by voice, approves with a yes, and prints it at any print shop or CSC with a six-digit code.

## Run it

```bash
docker compose up
```

Open **http://localhost:3000**. No `.env` and no keys are needed.

| | Out of the box (no keys, no `.env`) | Optional AI add-on (a free Gemini key, or a local model) |
|---|---|---|
| Languages for live calls | Hindi (and Bhojpuri), English: on-device rules | All 12: हिन्दी, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી, اردو, ಕನ್ನಡ, ଓଡ଼ିଆ, മലയാളം, ਪੰਜਾਬੀ, English |
| Understanding | Rules for numbers, dates, banks, names, yes/no | The AI layer, with rules first in Hindi and English |
| Voice | Natural neural voices (edge-tts, free, no key), or the browser's voice | Same |
| Demo | Sample calls in 9 languages: Hindi and English scripted; Bengali, Tamil, Telugu, Marathi, Gujarati, Malayalam and Punjabi are real AI calls, recorded once and replayed (Urdu, Kannada, Odia: live only) | Plus a live **AI caller** in any language, checked at the end |

To turn on the AI layer, copy `.env.example` to `.env` and add a free key from [Google AI Studio](https://aistudio.google.com/apikey), or point it at a local [Ollama](https://ollama.com) model. Any OpenAI-compatible endpoint works. Gemini's free tier allows 15 requests a minute per model, so understanding, speaking and the AI caller each use their own model (`gemini-3.5-flash-lite`, `gemini-flash-lite-latest`, `gemini-3.1-flash-lite`) and the server paces itself (`LLM_RPM`). Free daily quotas are small too: when a model's runs out, or it is overloaded, the server moves on to the next model in `LLM_FALLBACK_MODELS` and tries the first one again the next day. Measured on 13 real call turns in Hindi/Bhojpuri, Tamil, Bengali and Telugu: 12 of 13 right (the 13th a spelling variant), about 0.7 s each.

- **Call** (live): your microphone, through Chrome's speech recognition in the chosen language. Browsers allow the microphone only on `localhost` or HTTPS.
- **▶ Play sample call**: a recorded call through the real engine, in every language. Hindi (Sunita, Bhojpuri) and English (Meera) are scripted; Bengali, Tamil, Telugu, Marathi, Gujarati, Malayalam and Punjabi are real AI-caller calls recorded with `scripts/record-sample.ts` (her words, what the AI understood each turn, every line it said) and replayed with no key. A recording is kept only if the finished letter matched her facts, and `tests/samples.test.ts` checks every recording still replays to the same letter.
- **▶ Demo: an AI caller**: code picks a caller's facts at random (amount, account digits, bank, day); the model invents her name and town and plays her, in her language, against the real app. At the end the app checks the letter against her facts.
- **Print shop**: the page a print shop or CSC operator uses to print the letter from the six-digit code.
- **On a phone**: open the app in Chrome (Android) or Safari (iPhone) and "Add to Home Screen": it installs like an app and the call fills the screen. iPhones only play sound started by a tap, so the tap that starts a call unlocks one audio player that every line then plays through; the screen stays awake during a call. Tested on emulated Pixel 7 (Chrome) and iPhone 14 (WebKit): `e2e/test_mobile.py`. Not yet tried on a real iPhone.
- **On any phone, by calling a number**: see [Real phone calls](#real-phone-calls) below.

Without Docker: `npm ci && npm run build && npm start` (`pip install edge-tts` for the natural voices).

## Real phone calls

The same call also runs on a real phone number, so anyone can call from any phone: Android, iPhone or a basic feature phone, no app and no internet. `telephony.mjs` answers Twilio's voice webhooks with TwiML: Twilio's speech recognition hears the caller, the same engine runs the call (secret check first, rules first in Hindi and English, the AI layer for other languages), and the line is spoken by the natural voice or Twilio's own.

1. Run the server where Twilio can reach it over HTTPS (a server, or a tunnel such as `ngrok http 3000` while testing).
2. Twilio console → Phone Numbers → your number → Voice: **A call comes in** → Webhook, `HTTP POST`, `https://<your-host>/voice?lang=hi`. Use one number per language (`lang=` is any code in `src/engine/lang/index.ts`, e.g. `en`, `ta`); leave `?lang=` out for a spoken menu (press or say 1 for Hindi, 2 for English, more with a model). Optional: **Call status changes** → `https://<your-host>/voice/status`, so a finished call is dropped at once (otherwise after 30 minutes).
3. Set, in `.env` or the environment (all optional):
   - `PUBLIC_URL=https://<your-host>`: lines are played in the natural voice (edge-tts) from `/voice/clip/<id>.mp3`; without it, Twilio's `<Say>` speaks with its Google voices.
   - `TWILIO_AUTH_TOKEN=...`: every webhook must carry a valid `X-Twilio-Signature`, or it gets a 403.
   - The model settings above, for languages other than Hindi and English.

Calls are kept in memory per call. A call paused for silence or noise resumes when the same number calls again within 30 minutes. An approved letter is filed on the server under its print code for 3 days (`GET /api/print/<code>` returns it as JSON). As in the web app, a secret read out is never sent to a model, logged or stored by Bolo Arzi (Twilio keeps its own call logs).

Honest note: no live phone call was placed while building this. It is tested by replaying the exact form posts Twilio sends, for whole Hindi and English calls, an OTP read out, silence, the language menu, the AI layer and signature checks (`tests/telephony.test.ts`). Twilio's Indian numbers need regulatory documents; any Twilio-compatible TwiML provider should work too.

## What happens in a call

| Step | Sunita says (Bhojpuri/Hindi) | Bolo Arzi does |
|---|---|---|
| 1 | "दीदी, हमरा खाता से आठ हजार रुपया कट गइल…" | Recognises an unauthorised debit, pre-fills ₹8,000, says sorry and reassures her |
| 2 | — | Urgent steps first: call **1930** and the bank. Logs the reporting time |
| 3 | "ना ना, केहू के कुछ ना बतवनी। ना ओटीपी, ना कवनो लिंक।" | Screening: did she share an OTP or PIN, or tap a link? Each part of her answer decides only its own question |
| 4 | name, bank, branch | Understands "स्टेट बैंक" → State Bank of India. A branch said with the bank is not asked again |
| 5 | "उ… पता ना, पासबुक देखत बानी" | Unclear: says sorry and asks again. Second miss: yes/no questions for bank and date, digit-by-digit for the amount. Third: suggests a quieter place and saves progress |
| 6 | "चार दो सात एक" | Keeps **only the last four digits** and reads them back in pairs |
| 7 | date, amount | "आज सबेरे", "कल रात", "साढ़े तीन हज़ार", "28 नवंबर" |
| 8 | "अरे ना, पइसा त कल रात कटल रहे, आज ना" | Read-back: she corrects a line by voice, and that line is re-read |
| 9 | "हाँ दीदी, पक्का कर दीं" | Only a bare yes finalises. Seals the letter (SHA-256), gives a six-digit print code, shows RBI deadlines |

## Safety by design

- Never asks for an OTP, PIN, CVV, card number or money, and says so at the start of every call.
- If a caller reads out an OTP, PIN, CVV or card number, it **interrupts**, hides the transcript and never stores it. This check runs **before** anything is sent to an AI model, so a model never hears a secret.
- Keeps only the last four account digits, on screen and in storage. No audio is stored. "Delete everything" wipes the device.
- **The model never writes the letter.** The letter comes from a fixed, reviewable English template. The AI layer only (a) understands an answer and (b) says the call's lines in the caller's language.
- **Every AI answer is checked by code** before it is used: facts are accepted only for the question just asked (models invent facts; local models we tested invented account digits), a branch must appear in her words, every number is read back for a yes, a spoken line is rejected if it drops, changes or reorders a number or is in the wrong script (the model gets one strict retry, then the line is spoken in English), and letter lines are translated faithfully with numbers kept as digits. If the model's yes/no and its facts disagree, the question is asked again.
- Never promises the money will come back. An honest second template is used if the caller did share an OTP.
- Each approved letter carries a stamp: *"Read back to the customer in her language and approved by voice"*, the time, the print code and a voice seal (hash of the approved text) in a QR code.

## How it works

```
 voice in ──► speech recognition (Chrome, 12 languages)
          ──► safety check (secrets never go further)
          ──► understanding: on-device rules ─┬─ or the AI layer (checked facts)
          ──► call engine: a deterministic state machine decides every question, confirmation and the letter
          ──► lines: the language pack, or the AI layer says them in her language (checked lines)
          ──► natural voice (edge-tts) ──► voice out
 approved letter ──► fixed English template ──► read-back ──► seal ──► print code ──► print page
```

| Path | What it is |
|---|---|
| `src/engine/machine.ts` | The whole call as a state machine: steps, fallbacks, corrections, approval, and the guardrails on AI facts |
| `src/engine/parse.ts` | Numbers (0–99 words, सौ/हज़ार/लाख, साढ़े/डेढ़/ढाई), digits, dates, banks, names, yes/no, secrets: driven by a language pack's lexicon |
| `src/engine/text.ts` | Normalisation and romanisation for all nine Indian scripts (they share parallel Unicode blocks; Tamil voicing rules included) |
| `src/engine/lang/` | `hi.ts` (Hindi + Bhojpuri) and `en.ts` (English master lines and subtitles); `index.ts` lists the 12 languages |
| `src/engine/letter.ts` | The English template and the spoken twin of every paragraph |
| `src/engine/timeline.ts` | RBI deadlines: 3 working days to report, 10 to credit, 30 days to the Ombudsman, 90 for a decision |
| `ai.mjs` | The AI layer: understand, speak, the AI caller, and the code checks on every answer |
| `voices.mjs` | Natural voices per language (Punjabi and Odia are read by the nearest voice via script conversion) |
| `server.mjs` | Zero-dependency Node server: the app, `/api/health`, `/api/understand`, `/api/speak`, `/api/caller`, `/api/tts` |
| `telephony.mjs` | Real phone calls: Twilio-compatible voice webhooks running the same engine |

## Tests

```bash
npm test                              # 208 unit tests: parsers, scripts, dates, banks, timeline, full calls, AI guardrails, phone calls, recorded calls
python3 e2e/test_e2e.py               # real Chrome: sample calls → letter → stamp → timeline → print page; language picker (desktop + mobile)
python3 e2e/test_live_mock.py         # real Chrome, simulated microphone: live call, OTP redaction, mic blocked, pause and resume
python3 e2e/test_ai_call.py           # real Chrome, a Tamil call through the AI layer (needs a model configured)
python3 e2e/test_mobile.py            # emulated Pixel 7 (Chrome) and iPhone 14 (WebKit): layout, sample call, live call, print page
npx tsx scripts/make-audio.ts en      # re-record the English sample call with natural voices
python demo/voice_call.py            # the Hindi sample's voices (Sarvam Bulbul v3; only to re-record them, never to run the app)
```

## Honest limits of this prototype

- Speech recognition is the browser's (Chrome). It has no Bhojpuri model, so strong Bhojpuri may be misheard; the read-back and yes/no fallbacks exist for exactly this.
- The real service is a missed call and call-back on any phone. Here, the call is simulated in the browser.
- Languages other than Hindi and English need the AI layer. We tested small local models (Llama 3.2 3B, Llama 3.1 8B, Gemma 3 4B): they got 8–9 of 13 test turns right and invented facts, so a hosted model is recommended; code checks catch invented facts either way.
- The natural voices use Microsoft's free Edge read-aloud service (no key, no SLA). If it is unavailable, the browser's voice is used. Punjabi and Odia have no voice there and are read by the Hindi and Bengali voices.
- Letters from the web app are stored on the device, so the print page works on the same device; letters from a phone call are kept on the server for 3 days and found by their six-digit code; each address gets 20 tries per 10 minutes, so the codes cannot be swept (a production service would also ask for the last four account digits).
- On a phone call, a line voiced for the first time can arrive late, and Twilio's own voice fills in; common lines are voiced at startup to keep this rare.
- The letter says she "already reported" the debit and when we recorded that; it does not ask when exactly she told the bank.
- The sample callers' voices are synthetic and labelled so. Working days skip Sundays and 2nd/4th Saturdays, but not public or state bank holidays.
- Built for one letter type: unauthorised debits. The same speak → hear → approve pattern extends to dormant accounts, KYC updates and other arzis.

## Built with

React, TypeScript, Vite, Tailwind CSS, the Web Speech API, edge-tts, `qrcode`, Vitest and Playwright. The Hindi sample call's two voices were recorded once with Sarvam Bulbul v3, and the demo video is built with Remotion (`demo/video`). The AI layer works with any OpenAI-compatible model. Code was written with Claude Code as an AI pair-programmer.

MIT licence.
