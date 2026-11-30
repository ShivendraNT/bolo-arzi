import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Machine, freshState } from './engine/machine';
import type { MachineState, Say, Understood } from './engine/types';
import { LANGUAGES, languageOf, packFor } from './engine/lang';
import { dateEn, toISODate } from './engine/dates';
import { capabilities, newPersona, speakLines, understand, type Caps } from './ai';
import { BrowserAdapter, ScriptAdapter, SimAdapter, speechSupport, unlockAudio, type DemoLogEntry, type ListenResult, type Manifest, type Persona, type SpeechAdapter } from './speech/adapters';
import { BANKS } from './engine/banks';
import { SAMPLE_START, recordingClock, sampleClock, sampleRng, type Recording } from './speech/sampleScript';
import { clearCall, deleteEverything, loadCall, saveCall, savePrint, sealOf } from './storage';
import { PhonePanel, type Banner, type CallStatus } from './ui/PhonePanel';
import { CasePanel } from './ui/CasePanel';
import { PrintPage } from './ui/PrintPage';

const BASE = import.meta.env.BASE_URL;
const LANG_KEY = 'bolo-arzi:lang';

/** ?lang=ta, then the last choice, then the browser's language, then Hindi. */
function initialLang(): string {
  const q = new URLSearchParams(window.location.search).get('lang');
  if (languageOf(q)) return q!;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (languageOf(saved)) return saved!;
  } catch {
    /* private window */
  }
  const fromBrowser = (navigator.languages ?? []).map((l) => l.split('-')[0]).find((c) => c !== 'en' && languageOf(c));
  return fromBrowser ?? 'hi';
}

/** Show only the last four digits of an account number on screen. */
function maskAccount(text: string): string {
  const isDigit = (c: string) => /\p{Nd}/u.test(c);
  const digits = [...text].filter(isDigit).length;
  let seen = 0;
  return [...text].map((c) => (isDigit(c) ? (++seen <= digits - 4 ? '•' : c) : c)).join('');
}

declare global {
  interface Window {
    __boloLog?: (DemoLogEntry & { wall: number })[];
  }
}

function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHashRoute();
  if (hash.startsWith('#/print')) return <PrintPage />;
  return <CallApp />;
}

function CallApp() {
  const support = useMemo(speechSupport, []);
  const [code, setCode] = useState(initialLang);
  const lang = languageOf(code)!;
  const pack = packFor(code);
  const own = pack.code === code; // the on-device rules speak this language
  const [caps, setCaps] = useState<Caps>({ ai: false, voices: false, model: null });
  const [mode, setMode] = useState<'idle' | 'live' | 'sample' | 'demo'>('idle');
  const [persona, setPersona] = useState<Persona | null>(null);
  const [status, setStatus] = useState<CallStatus>('idle');
  const [snap, setSnap] = useState<MachineState>(() => freshState(code));
  const [current, setCurrent] = useState<Say | null>(null);
  const [interim, setInterim] = useState('');
  const [heard, setHeard] = useState<{ text: string; redacted: boolean } | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [seal, setSeal] = useState<string>();
  const [hasSaved, setHasSaved] = useState(() => !!loadCall());
  const run = useRef(0);
  const adapter = useRef<SpeechAdapter | null>(null);

  // Recorded AI calls (languages without their own pack), playable with no key.
  const [recorded, setRecorded] = useState<Record<string, { caller: string; from: string }>>({});
  const [sampleStart, setSampleStart] = useState(SAMPLE_START);
  useEffect(() => {
    capabilities().then(setCaps);
    fetch(`${BASE}audio/samples.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .then(setRecorded)
      .catch(() => {});
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, code);
    } catch {
      /* private window */
    }
    document.documentElement.lang = code;
  }, [code]);

  // A read-only view of the call for rendering (the sample call has a fixed date).
  const view = useMemo(
    () => new Machine({ state: snap, pack: packFor(snap.lang), lang: snap.lang, now: () => (mode === 'sample' ? sampleStart : new Date()) }),
    [snap, mode, sampleStart],
  );
  const ui = packFor(snap.lang).code === snap.lang ? packFor(snap.lang).ui : packFor('en').ui;
  const offline: Banner = { kind: 'offline', text: ui.offline, en: packFor('en').ui.offline };

  useEffect(() => {
    const off = () => setBanner(offline);
    const on = () => setBanner((b) => (b?.kind === 'offline' ? null : b));
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    if (!navigator.onLine) off();
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const end = useCallback(() => {
    run.current++;
    adapter.current?.stop();
    setMode('idle');
    setStatus('idle');
    setCurrent(null);
    setInterim('');
    setBanner(null);
    setHasSaved(!!loadCall());
  }, []);

  const start = useCallback(
    async (kind: 'live' | 'sample' | 'demo', resume = false) => {
      const id = ++run.current;
      const alive = () => run.current === id;
      adapter.current?.stop();
      unlockAudio(kind === 'demo'); // still inside the tap: iPhones play audio only after this
      setSeal(undefined);
      setHeard(null);
      setPersona(null);
      const saved = kind === 'live' && resume ? loadCall() : null;
      const callCode = saved?.lang ?? code;
      const L = packFor(callCode);
      const language = languageOf(callCode)!;
      const ownLang = L.code === callCode;
      const en = packFor('en');
      setBanner(navigator.onLine ? null : offline);
      if (saved && saved.lang !== code) setCode(saved.lang);

      let a: SpeechAdapter;
      let m: Machine;
      let rec: Recording | null = null; // a recorded AI call is replayed: her words, the AI's understanding, its lines
      let turnNo = 0;
      if (kind === 'sample') {
        let manifest: Manifest = {};
        try {
          manifest = await fetch(`${BASE}audio/${callCode}/manifest.json`).then((r) => r.json());
          if (!ownLang) rec = await fetch(`${BASE}audio/${callCode}/sample.json`).then((r) => r.json());
        } catch {
          /* no clips: falls back to the browser voice */
        }
        if (!alive()) return; // another call started while the clips loaded
        if (!ownLang && !rec) return setBanner({ kind: 'network', text: en.ui.offline, en: 'The recorded call could not be loaded.' });
        window.__boloLog = [];
        const speed = Number(new URLSearchParams(window.location.search).get('speed')) || 1;
        const script = rec ? rec.turns.map((t) => t.text) : L.sample.script;
        a = new ScriptAdapter(script, manifest, BASE, language.bcp47, (e) => window.__boloLog?.push({ ...e, wall: Date.now() }), speed);
        const start = rec ? new Date(rec.start) : SAMPLE_START;
        setSampleStart(start);
        const fixed = rec?.rng;
        m = new Machine({ pack: L, lang: callCode, now: rec ? recordingClock(start) : sampleClock(), rng: fixed !== undefined ? () => fixed : sampleRng });
      } else if (kind === 'demo') {
        // An AI caller: code chooses her facts at random, the model invents her name and town and plays her.
        setMode('demo');
        setStatus('thinking');
        const who = await newPersona({ lang: callCode, langName: language.nameEn });
        if (!alive()) return;
        if (!who) {
          setMode('idle');
          setStatus('idle');
          setBanner({ kind: 'network', text: en.ui.offline, en: 'The AI caller could not be created. Check the model settings, or try again.' });
          return;
        }
        const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
        const p: Persona = {
          ...who,
          bank: pick(BANKS.filter((b) => ['sbi', 'pnb', 'bob', 'canara', 'union', 'indian', 'hdfc', 'boi'].includes(b.id))).en,
          amount: pick([1999, 2500, 4500, 8000, 12500, 18000, 24999]),
          last4: String(Math.floor(Math.random() * 10000)).padStart(4, '0'),
          debitDate: toISODate(new Date(Date.now() - 86400000)),
          rightDay: `yesterday, ${dateEn(toISODate(new Date(Date.now() - 86400000))).replace(/ \d{4}$/, '')}`,
          wrongDay: 'today',
          toldBank: Math.random() < 0.6,
        };
        setPersona(p);
        a = new SimAdapter(callCode, language.nameEn, language.bcp47, BASE, p, caps.voices);
        m = new Machine({ pack: L, lang: callCode });
      } else {
        if (!support.recognition) {
          setBanner({ kind: 'support', text: (ownLang ? L : en).ui.noSupport, en: en.ui.noSupport });
          return;
        }
        a = new BrowserAdapter(language.bcp47, callCode, BASE, caps.voices);
        m = new Machine({ pack: L, lang: callCode, state: saved ?? undefined });
      }
      adapter.current = a;
      setMode(kind);
      const sync = () => {
        setSnap(structuredClone(m.s));
        if (kind === 'live') {
          if (m.done) clearCall(); // approved: nothing left to resume, even if she hangs up during the goodbye
          else saveCall(m.s);
        }
      };

      /** The machine's lines in the caller's language: as written for an own-language pack,
       *  otherwise said by the AI layer (letter paragraphs faithfully), or the English line if it fails. */
      let aiFailures = 0;
      const localise = async (lines: Say[], heardText?: string): Promise<Say[]> => {
        if (rec) return lines.map((s) => ({ ...s, text: rec!.lines[s.text] ?? s.text })); // as it was said when recorded
        if (ownLang || aiFailures >= 2) return lines; // after two failures in a row, English for the rest of this call
        const out = lines.map((s) => ({ ...s }));
        const groups = [false, true].map((faithful) => ({ faithful, items: lines.map((s, i) => ({ s, i })).filter(({ s }) => !!s.letter === faithful) }));
        await Promise.all(
          groups.map(async ({ faithful, items }) => {
            if (!items.length) return;
            const req = { lang: callCode, langName: language.nameEn, lines: items.map(({ s }) => s.text), faithful };
            // one request: the server already retries an answer that fails its checks, so a second try here only doubles a hang
            const got = await speakLines({ ...req, heard: faithful ? undefined : heardText });
            if (got) {
              items.forEach(({ i }, k) => (out[i].text = got[k]));
              aiFailures = 0;
            } else {
              aiFailures++;
              setBanner({ kind: 'network', text: en.ui.offline, en: 'The AI voice did not answer, so this line is in English.' });
            }
          }),
        );
        return out;
      };
      const sayAll = async (lines: Say[], heardText?: string) => {
        setStatus('thinking');
        const ready = await localise(lines, heardText);
        a.prepare?.(ready.map((s) => s.text));
        for (const s of ready) {
          if (!alive()) return;
          setCurrent(s);
          setStatus('speaking');
          await a.speak(s);
        }
      };

      let turn = m.handle({ type: resume && kind === 'live' ? 'resume' : 'start' });
      let lastHeard: string | undefined;
      sync();
      while (alive()) {
        await sayAll(turn.say, lastHeard);
        if (!alive()) return;
        if (m.done) {
          setStatus('done');
          if (kind === 'live') clearCall();
          return;
        }
        if (m.s.paused) {
          setStatus('paused');
          sync();
          return;
        }
        setStatus('listening');
        setInterim('');
        let r: ListenResult = await a.listen({ timeoutMs: m.listenMs, onInterim: (t) => alive() && setInterim(t) });
        // Network trouble: retry three times with growing gaps.
        for (let tries = 1; r.kind === 'error' && r.error === 'network' && tries <= 3 && alive(); tries++) {
          setBanner({ kind: 'network', text: (ownLang ? L : en).say.netRetry, en: en.say.netRetry });
          if (tries === 1) await sayAll([{ text: L.say.netRetry, en: en.say.netRetry }]);
          await new Promise((res) => setTimeout(res, 1000 * 2 ** (tries - 1)));
          if (!alive()) return;
          r = await a.listen({ timeoutMs: m.listenMs, onInterim: (t) => alive() && setInterim(t) });
        }
        if (!alive()) return;
        if (r.kind === 'error') {
          // An abort we did not ask for (another tab took the mic, the app went to the background) pauses the
          // call, so "Continue last call" can pick it up; it must never leave the screen stuck on "Listening".
          const u = (ownLang ? L : en).ui;
          if (r.error === 'not-allowed') setBanner({ kind: 'mic', text: u.micBlocked, en: en.ui.micBlocked });
          else if (r.error === 'no-support') setBanner({ kind: 'support', text: u.noSupport, en: en.ui.noSupport });
          else setBanner(offline);
          m.s.paused = true;
          sync();
          setStatus('paused');
          return;
        }
        setBanner((b) => (b?.kind === 'network' ? null : b));
        setStatus('thinking');
        const askedStep = m.s.step;
        let ai: Understood | undefined;
        // The AI never sees a secret: the machine's safety check runs first.
        if (r.kind === 'text' && kind !== 'sample' && caps.ai && !m.secret(r.text)) {
          let ask = !ownLang;
          if (ownLang) {
            // In a language the rules speak, the AI is asked only when the rules did not understand.
            const probe = new Machine({ pack: L, lang: callCode, state: m.s });
            const before = probe.s.attempts;
            probe.handle({ type: 'heard', text: r.text });
            ask = probe.s.attempts > before;
          }
          if (ask)
            ai =
              (await understand({ lang: callCode, langName: language.nameEn, step: askedStep, asked: m.prompt().en, utterance: r.text, today: toISODate(new Date()) })) ??
              undefined;
        }
        if (rec && r.kind === 'text') ai = rec.turns[turnNo++]?.ai ?? undefined; // what the AI understood when recorded
        if (!alive()) return;
        turn = r.kind === 'text' ? m.handle({ type: 'heard', text: r.text, ai }) : m.handle({ type: 'silence' });
        lastHeard = r.kind === 'text' && !turn.redact && askedStep !== 'last4' ? r.text : undefined; // never an account number
        setHeard(r.kind === 'text' ? { text: turn.redact ? '' : askedStep === 'last4' ? maskAccount(r.text) : r.text, redacted: !!turn.redact } : null);
        setInterim('');
        if (m.s.step === 'done' && m.s.printCode && m.s.approvedAt) {
          // Seal the exact text she approved, and file it for the print shop, before saying goodbye.
          const units = m.letter;
          const sealValue = await sealOf(units.map((u) => u.en).join('\n') + m.s.approvedAt);
          setSeal(sealValue);
          savePrint({ code: m.s.printCode, data: m.data, letterDate: m.letterDate, approvedAt: m.s.approvedAt, units, seal: sealValue, langName: language.nameEn });
        }
        sync();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [support.recognition, caps, code],
  );

  // Keep the screen on during a call, where the browser allows it (the lock drops when the page is hidden).
  const inCall = mode !== 'idle' && (status === 'speaking' || status === 'listening' || status === 'thinking');
  useEffect(() => {
    if (!inCall || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const take = () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (over) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', take);
      lock?.release().catch(() => {});
    };
  }, [inCall]);

  // Hide the live transcript the moment a secret is being read out; show only the last four account digits.
  const shownInterim = view.secret(interim, true) ? '🔒 …' : snap.step === 'last4' ? maskAccount(interim) : interim;
  const autoplay = useRef(false);
  useEffect(() => {
    // ?demo=1 starts the sample call straight away (used to record the demo video).
    if (!autoplay.current && new URLSearchParams(window.location.search).get('demo') === '1') {
      autoplay.current = true;
      setTimeout(() => start('sample'), 600);
    }
  }, [start]);

  const languages = LANGUAGES.map((l) => ({ ...l, live: !!l.pack || caps.ai, sample: !!l.pack || !!recorded[l.code] }));
  return (
    // On a phone the call screen comes first and fills the screen; this header moves to the bottom.
    <div className="flex min-h-full flex-col">
      <header className="no-print border-line bg-white/70 backdrop-blur max-sm:order-last max-sm:border-t sm:border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3">
          <div>
            <h1 className="text-lg font-bold" translate="no">
              <span className="font-loc">बोलो अर्ज़ी</span> · Bolo Arzi
            </h1>
            <p className="text-xs text-ink-2">Say your problem in your own language. Hear your bank application read back. Approve it by voice.</p>
          </div>
          <a href="#/print" className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-ink/20 px-4 text-xs font-medium transition-colors hover:bg-paper-2">
            Print shop
          </a>
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-6xl gap-6 sm:px-4 sm:py-6 lg:grid-cols-[380px_1fr]">
        <div className="lg:sticky lg:top-4 lg:h-[680px]">
          <PhonePanel
            mode={mode}
            status={status}
            stepLabel={view.stepLabel}
            current={current}
            interim={shownInterim}
            heard={heard}
            yesNo={view.expectsYesNo}
            banner={banner}
            hasSaved={hasSaved}
            liveSupported={support.recognition}
            ui={ui}
            lang={lang}
            own={own}
            caps={caps}
            languages={languages}
            sampleCaller={own ? pack.sample.caller : recorded[code]?.caller}
            onLang={(c) => mode === 'idle' && setCode(c)}
            onCall={() => start('live')}
            onSample={() => start('sample')}
            onDemo={() => start('demo')}
            onResume={() => start('live', true)}
            onEnd={end}
            onDelete={() => {
              deleteEverything();
              setHasSaved(false);
              setBanner({ kind: 'deleted', text: ui.deleted, en: packFor('en').ui.deleted });
            }}
          />
        </div>
        <div id="case" className="min-w-0 px-4 pt-4 pb-8 sm:p-0">
          {mode === 'idle' && status === 'idle' ? (
            <Intro />
          ) : (
            <CasePanel
              m={view}
              seal={seal}
              langName={languageOf(snap.lang)?.nameEn ?? 'Hindi'}
              readingText={current?.letter ? current.text : undefined}
              persona={status === 'done' ? persona : null}
            />
          )}
          {status === 'done' && view.s.printCode && (
            <a
              href={`#/print?code=${view.s.printCode}`}
              className="no-print mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-green px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
              data-testid="open-print"
            >
              Open the print-shop page
            </a>
          )}
        </div>
      </main>
    </div>
  );
}

function Intro() {
  const steps = [
    ['बोलिए', 'Speak', 'She calls and explains the problem in her own words, in her own language, in any order.'],
    ['सुनिए', 'Hear', 'Bolo Arzi asks only what the bank needs, repeats every number back, and reads the letter to her line by line.'],
    ['पक्का कीजिए', 'Approve', 'She corrects any line by voice, approves with a yes, and prints it at any CSC with a six-digit code.'],
  ];
  return (
    <section className="flex flex-col gap-5">
      <div className="rounded-2xl border border-line bg-white p-6">
        <p className="text-sm font-semibold text-saffron">“Application likh ke laao”</p>
        <h2 className="mt-1 text-2xl font-bold leading-tight">Most bank fixes in India start with a written application. Millions cannot write one, or read what they sign.</h2>
        <p className="mt-3 text-ink-2">
          Bolo Arzi turns a phone call into the dispute letter a bank demands after an unauthorised debit, then reads it back in her language so she knows exactly what she is signing. No typing, no reading, no app.
        </p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map(([hi, en, body], i) => (
          <li key={en} className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs text-ink-2">Step {i + 1}</p>
            <p className="font-loc text-xl font-bold">{hi}</p>
            <p className="text-sm font-semibold">{en}</p>
            <p className="mt-1 text-sm text-ink-2">{body}</p>
          </li>
        ))}
      </ol>
      <div className="rounded-2xl border border-green/30 bg-green/5 p-4 text-sm">
        <p className="font-semibold text-green">Safe by design</p>
        <p className="mt-1 text-ink-2">
          Never asks for an OTP, PIN, CVV or money, and stops you if you start reading one out, before any AI hears it. Shows and keeps only the last four account digits, and no audio. The letter comes from a fixed, reviewed template: AI helps understand and speak, never writes it. Every number is read back for a yes.
        </p>
      </div>
    </section>
  );
}
