# बोलो अर्ज़ी · Bolo Arzi

**Say your problem. Hear your application before you sign.**

A voice-first tool for India's bank customers who cannot write, or read, the formal application ("arzi") a bank branch demands. Built for the *India Runs on Voice* hackathon (Scaler × Wispr Flow), theme: **civic services**.

> "Application likh ke laao." Most bank fixes in India start with a written letter. Millions of people pay a typist, then put their thumbprint on an English letter they cannot read.

Bolo Arzi turns a phone call into the dispute letter a bank needs after an **unauthorised debit**. The caller speaks Hindi or Bhojpuri, in any order. The app asks only what the bank needs, repeats every number back, writes the letter from a fixed template, then **reads it back in Hindi, line by line**. She can correct any line by voice, approves with "haan", and prints it at any print shop or CSC with a six-digit code.

## Run it

```bash
docker compose up
```

Open **http://localhost:3000**. No `.env` and no keys are needed.

- **▶ Play sample call (Sunita)**: a complete scripted call with pre-recorded Hindi audio. It works in any browser.
- **📞 Call** (live): uses your microphone with Chrome's Hindi speech recognition (`hi-IN`). Use Chrome on desktop or Android. Browsers allow the microphone only on `localhost` or HTTPS.
- **Print shop →**: the page a print shop or CSC operator uses to print the letter from the six-digit code.

Without Docker: `npm ci && npm run build && npm start`.

## What happens in a call

| Step | Sunita says (Bhojpuri/Hindi) | Bolo Arzi does |
|---|---|---|
| 1 | "हमरा खाता से आठ हजार कट गइल…" | Recognises an unauthorised debit and pre-fills ₹8,000 |
| 2 | — | Urgent steps first: call **1930** and the bank. Logs the reporting time |
| 3 | "ना, केहू के कुछ ना बतवनी" | Screening: did she share an OTP or PIN, or click a link? |
| 4 | name, bank, branch | Understands "स्टेट बैंक" → State Bank of India |
| 5 | "पता ना…" | Unclear: says sorry and asks again. Second miss: yes/no questions for bank and date, digit-by-digit for the amount, "speak slowly" otherwise. Third: suggests a quieter place and saves progress |
| 6 | "चार दो सात एक" | Keeps **only the last four digits** and reads them back in pairs |
| 7 | date, amount | Understands "आज सुबह", "कल रात", "साढ़े तीन हज़ार", "28 नवंबर" |
| 8 | "पइसा कल रात कटल रहे, आज ना" | Read-back: she corrects a line by voice, and that line is re-read |
| 9 | "हाँ, पक्का कर दीं" | Only a bare yes finalises. Seals the letter with a short SHA-256 fingerprint, gives a six-digit print code, shows RBI deadlines |

## Safety by design

- Never asks for an OTP, PIN, CVV, card number or money, and says so at the start of every call.
- If a caller says "OTP", "PIN", "CVV" or "card number" followed by digits, or reads out a card-length number, it **interrupts**, hides the transcript and never stores it. (A bare 6-digit number with no such word cannot be told apart from an amount, so the opening warning matters.)
- Keeps only the last four account digits, on screen and in storage. No audio is stored. "Delete everything" wipes the device.
- **The language model never writes letter text.** Letters come from fixed, reviewable templates with a fixed Hindi twin for every paragraph.
- Never promises the money will come back. An honest second template is used if the caller did share an OTP.
- Each approved letter carries a stamp: *"Read back to the customer in Hindi and approved by voice"*, the time, the print code and a voice seal (hash of the approved text) in a QR code.

## How it works

```
 voice in ──► SpeechAdapter ──► Machine (pure TypeScript state machine) ──► Say[] ──► SpeechAdapter ──► voice out
              ├ BrowserAdapter: Chrome hi-IN recognition + Hindi voice, half-duplex
              └ ScriptAdapter: Sunita's sample call + pre-recorded clips
 Machine ──► on-device Hindi parsers (numbers, digits, dates, banks, yes/no, names)
         ──► optional /api/extract (only if the rules fail AND a key is set)
         ──► fixed letter template + Hindi twins ──► read-back ──► seal ──► print code ──► print page
```

| Path | What it is |
|---|---|
| `src/engine/hindi.ts` | Hindi/Bhojpuri/Hinglish numbers (0–99 words, सौ/हज़ार/लाख, साढ़े/डेढ़/ढाई), digit strings, yes/no, secret detection |
| `src/engine/words.ts` | Banks, dates (आज/कल/परसों, month names, weekdays), names and Devanagari → Latin transliteration |
| `src/engine/machine.ts` | The whole call as a state machine: steps, fallbacks, corrections, approval |
| `src/engine/letter.ts` | The English template and its Hindi twins |
| `src/engine/timeline.ts` | RBI deadlines: 3 working days to report, 10 to credit, 30 days to the Ombudsman, 90 for a decision |
| `src/speech/adapters.ts` | Live microphone and scripted sample call behind one interface |
| `server.mjs` | Zero-dependency Node server: static app, `/api/health`, optional `/api/extract` |

## Optional AI fallback

Speech understanding runs **on the device with rules**. If they cannot understand an answer, and `LLM_API_KEY` is set, the app asks any OpenAI-compatible model to rewrite that single answer into a simple form the rules understand (for example "आठ हजार के करीब" → "8000"). It never sees an OTP (those are caught first) and never writes letter text. Without a key, `/api/extract` returns `501 key not set` and the app works the same. See `.env.example`.

## Tests

```bash
npm test                              # 100 unit tests: parsers, dates, banks, timeline, the full call, safety, review regressions
python3 e2e/test_e2e.py               # real Chrome: sample call → letter → stamp → timeline → print page (desktop + mobile)
python3 e2e/test_live_mock.py         # real Chrome, simulated microphone: live call, OTP redaction, mic blocked, pause and resume
```

## Honest limits of this prototype

- Live speech uses the browser's recogniser (Chrome, `hi-IN`). It has no Bhojpuri model, so strong Bhojpuri may be misheard. The read-back and yes/no fallbacks exist for exactly this.
- The real service is a missed call and call-back on any phone. Here, the call is simulated in the browser.
- Letters are stored on the device, so the print page works on the same device. In production the code would be looked up on a server.
- The sample call's audio uses a synthetic Hindi voice. Sunita's voice is simulated, and is labelled so in the app.
- Working days skip Sundays and 2nd/4th Saturdays, but not public or state bank holidays.
- Built for one letter type: unauthorised debits. The same speak → hear → approve pattern extends to dormant accounts, KYC updates and other arzis.

## Built with

React, TypeScript, Vite, Tailwind CSS, the Web Speech API, `qrcode`, Vitest and Playwright. The sample call's voice was recorded with macOS's Hindi voice (Lekha). Code was written with Claude Code as an AI pair-programmer.

MIT licence.
