import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Machine, STEP_LABEL, freshState } from './engine/machine';
import type { MachineState, Say } from './engine/types';
import { containsSecret } from './engine/hindi';
import { BrowserAdapter, ScriptAdapter, speechSupport, type DemoLogEntry, type ListenResult, type Manifest, type SpeechAdapter } from './speech/adapters';
import { SAMPLE_SCRIPT, SAMPLE_START, sampleClock, sampleRng } from './speech/sampleScript';
import { clearCall, deleteEverything, loadCall, saveCall, savePrint, sealOf } from './storage';
import { PhonePanel, type Banner, type CallStatus } from './ui/PhonePanel';
import { CasePanel } from './ui/CasePanel';
import { PrintPage } from './ui/PrintPage';

const BASE = import.meta.env.BASE_URL;
const NET_RETRY: Say = { hi: 'इंटरनेट धीमा है। फिर से कोशिश कर रही हूँ।', en: 'The internet is slow. Trying again.' };
const AI_STEPS: Record<string, string> = { name: 'name', bank: 'bank', branch: 'branch', last4: 'last4', debitDate: 'debitDate', amount: 'amount' };

/** Optional AI fallback: only when the server has a key, only for answers the rules missed. */
async function aiRewrite(field: string, text: string): Promise<string | null> {
  try {
    const r = await fetch(`${BASE}api/extract`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ field, text }) });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.value === 'string' && j.value.trim() ? j.value : null;
  } catch {
    return null;
  }
}

/** Show only the last four digits of an account number on screen. */
function maskAccount(text: string): string {
  const digits = [...text].filter((c) => /[0-9०-९]/.test(c)).length;
  let seen = 0;
  return [...text].map((c) => (/[0-9०-९]/.test(c) ? (++seen <= digits - 4 ? '•' : c) : c)).join('');
}

const OFFLINE: Banner = { kind: 'offline', hi: 'इंटरनेट बंद है। आपकी बात सेव है।', en: 'You are offline. Your progress is saved; the letter and print still work.' };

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
  const [mode, setMode] = useState<'idle' | 'live' | 'sample'>('idle');
  const [status, setStatus] = useState<CallStatus>('idle');
  const [snap, setSnap] = useState<MachineState>(freshState);
  const [current, setCurrent] = useState<Say | null>(null);
  const [interim, setInterim] = useState('');
  const [heard, setHeard] = useState<{ text: string; redacted: boolean } | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [seal, setSeal] = useState<string>();
  const [hasSaved, setHasSaved] = useState(() => !!loadCall());
  const run = useRef(0);
  const adapter = useRef<SpeechAdapter | null>(null);
  const llmOn = useRef(false);
  useEffect(() => {
    fetch(`${BASE}api/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (llmOn.current = !!j?.llm))
      .catch(() => (llmOn.current = false));
  }, []);

  // A read-only view of the call for rendering (the sample call has a fixed date).
  const view = useMemo(() => new Machine({ state: snap, now: () => (mode === 'sample' ? SAMPLE_START : new Date()) }), [snap, mode]);

  useEffect(() => {
    const off = () => setBanner(OFFLINE);
    const on = () => setBanner((b) => (b?.kind === 'offline' ? null : b));
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    if (!navigator.onLine) off();
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  const end = useCallback(() => {
    run.current++;
    adapter.current?.stop();
    setMode('idle');
    setStatus('idle');
    setCurrent(null);
    setInterim('');
    setHasSaved(!!loadCall());
  }, []);

  const start = useCallback(async (kind: 'live' | 'sample', resume = false) => {
    const id = ++run.current;
    const alive = () => run.current === id;
    adapter.current?.stop();
    setBanner(navigator.onLine ? null : OFFLINE);
    setSeal(undefined);
    setHeard(null);

    let a: SpeechAdapter;
    let m: Machine;
    if (kind === 'sample') {
      let manifest: Manifest = {};
      try {
        manifest = await fetch(`${BASE}audio/manifest.json`).then((r) => r.json());
      } catch {
        /* no clips: falls back to the browser voice */
      }
      window.__boloLog = [];
      const speed = Number(new URLSearchParams(window.location.search).get('speed')) || 1;
      a = new ScriptAdapter(SAMPLE_SCRIPT, manifest, BASE, (e) => window.__boloLog?.push({ ...e, wall: Date.now() }), speed);
      m = new Machine({ now: sampleClock(), rng: sampleRng });
    } else {
      if (!support.recognition) {
        setBanner({ kind: 'support', hi: 'इस ब्राउज़र में आवाज़ पहचान नहीं है। Chrome खोलिए, या सैंपल कॉल चलाइए।', en: 'This browser cannot recognise speech. Open Chrome, or play the sample call.' });
        return;
      }
      a = new BrowserAdapter();
      const saved = resume ? loadCall() : null;
      m = new Machine({ state: saved ?? undefined });
    }
    adapter.current = a;
    setMode(kind);
    const sync = () => {
      setSnap(structuredClone(m.s));
      if (kind === 'live' && !m.done) saveCall(m.s);
    };

    let turn = m.handle({ type: resume && kind === 'live' ? 'resume' : 'start' });
    sync();
    while (alive()) {
      for (const s of turn.say) {
        if (!alive()) return;
        setCurrent(s);
        setStatus('speaking');
        await a.speak(s);
      }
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
        setBanner({ kind: 'network', hi: NET_RETRY.hi, en: NET_RETRY.en });
        if (tries === 1) await a.speak(NET_RETRY);
        await new Promise((res) => setTimeout(res, 1000 * 2 ** (tries - 1)));
        r = await a.listen({ timeoutMs: m.listenMs, onInterim: (t) => alive() && setInterim(t) });
      }
      if (!alive()) return;
      if (r.kind === 'error') {
        if (r.error === 'aborted') return;
        if (r.error === 'not-allowed') setBanner({ kind: 'mic', hi: 'माइक की अनुमति नहीं मिली। पता-पट्टी में माइक चालू कीजिए, या सैंपल कॉल चलाइए।', en: 'Microphone blocked. Allow it in the address bar, or play the sample call.' });
        else if (r.error === 'no-support') setBanner({ kind: 'support', hi: 'इस ब्राउज़र में आवाज़ पहचान नहीं है।', en: 'This browser cannot recognise speech. Use Chrome.' });
        else setBanner(OFFLINE);
        m.s.paused = true;
        sync();
        setStatus('paused');
        return;
      }
      setBanner((b) => (b?.kind === 'network' ? null : b));
      setStatus('thinking');
      const askedStep = m.s.step;
      let understood = r.kind === 'text' ? r.text : '';
      // Rules first. If they miss a data answer and a key is set, ask the AI to rewrite it.
      if (r.kind === 'text' && kind === 'live' && llmOn.current && AI_STEPS[m.s.step]) {
        const probe = new Machine({ state: m.s });
        const before = probe.s.attempts;
        const t = probe.handle({ type: 'heard', text: r.text });
        if (!t.redact && probe.s.attempts > before) understood = (await aiRewrite(AI_STEPS[m.s.step], r.text)) ?? r.text;
      }
      if (!alive()) return;
      turn = r.kind === 'text' ? m.handle({ type: 'heard', text: understood }) : m.handle({ type: 'silence' });
      setHeard(r.kind === 'text' ? { text: turn.redact ? '' : askedStep === 'last4' ? maskAccount(r.text) : r.text, redacted: !!turn.redact } : null);
      setInterim('');
      if (m.s.step === 'done' && m.s.printCode && m.s.approvedAt) {
        // Seal the exact text she approved, and file it for the print shop, before saying goodbye.
        const units = m.letter;
        const sealValue = await sealOf(units.map((u) => u.en).join('\n') + m.s.approvedAt);
        setSeal(sealValue);
        savePrint({ code: m.s.printCode, data: m.data, letterDate: m.letterDate, approvedAt: m.s.approvedAt, units, seal: sealValue });
      }
      sync();
    }
  }, [support.recognition]);

  // Hide the live transcript the moment a secret is being read out; show only the last four account digits.
  const shownInterim = containsSecret(interim, { allowLongDigits: snap.step === 'last4' })
    ? '🔒 …'
    : snap.step === 'last4'
      ? maskAccount(interim)
      : interim;
  const autoplay = useRef(false);
  useEffect(() => {
    // ?demo=1 starts the sample call straight away (used to record the demo video).
    if (!autoplay.current && new URLSearchParams(window.location.search).get('demo') === '1') {
      autoplay.current = true;
      setTimeout(() => start('sample'), 600);
    }
  }, [start]);

  return (
    <div className="min-h-full">
      <header className="no-print border-b border-line bg-white/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div>
            <h1 className="text-lg font-bold">
              <span className="font-hi">बोलो अर्ज़ी</span> · Bolo Arzi
            </h1>
            <p className="text-xs text-ink-2">Say your problem in Hindi or Bhojpuri. Hear your bank application read back. Approve it by voice.</p>
          </div>
          <a href="#/print" className="shrink-0 rounded-full border border-ink/20 px-3 py-1.5 text-xs font-medium">
            Print shop →
          </a>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[380px_1fr]">
        <div className="lg:sticky lg:top-4 lg:h-[640px]">
          <PhonePanel
            mode={mode}
            status={status}
            stepLabel={STEP_LABEL[snap.step]}
            current={current}
            interim={shownInterim}
            heard={heard}
            yesNo={view.expectsYesNo}
            banner={banner}
            hasSaved={hasSaved}
            liveSupported={support.recognition}
            onCall={() => start('live')}
            onSample={() => start('sample')}
            onResume={() => start('live', true)}
            onEnd={end}
            onDelete={() => {
              deleteEverything();
              setHasSaved(false);
              setBanner({ kind: 'deleted', hi: 'सब कुछ मिटा दिया गया।', en: 'Everything saved on this device was deleted.' });
            }}
          />
        </div>
        <div className="min-w-0">
          {mode === 'idle' && status === 'idle' ? <Intro /> : <CasePanel m={view} seal={seal} />}
          {status === 'done' && view.s.printCode && (
            <a
              href={`#/print?code=${view.s.printCode}`}
              className="no-print mt-4 inline-flex items-center gap-2 rounded-full bg-green px-5 py-2.5 text-sm font-medium text-white"
              data-testid="open-print"
            >
              Open the print-shop page →
            </a>
          )}
        </div>
      </main>
    </div>
  );
}

function Intro() {
  const steps = [
    ['बोलिए', 'Speak', 'She gives a missed call and explains the problem in her own words: Hindi, Bhojpuri, any order.'],
    ['सुनिए', 'Hear', 'Bolo Arzi asks only what the bank needs, repeats every number back, and reads the letter line by line in Hindi.'],
    ['पक्का कीजिए', 'Approve', 'She corrects any line by voice, approves with "haan", and prints it at any CSC with a six-digit code.'],
  ];
  return (
    <section className="flex flex-col gap-5">
      <div className="rounded-2xl border border-line bg-white p-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-saffron">"Application likh ke laao"</p>
        <h2 className="mt-1 text-2xl font-bold leading-tight">Most bank fixes in India start with a written application. Millions cannot write one, or read what they sign.</h2>
        <p className="mt-3 text-ink-2">
          Bolo Arzi turns a phone call into the dispute letter a bank demands after an unauthorised debit, then reads it back in Hindi so she knows exactly what she is signing. No typing, no reading, no app.
        </p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map(([hi, en, body], i) => (
          <li key={en} className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs text-ink-2">Step {i + 1}</p>
            <p className="font-hi text-xl font-bold">{hi}</p>
            <p className="text-sm font-semibold">{en}</p>
            <p className="mt-1 text-sm text-ink-2">{body}</p>
          </li>
        ))}
      </ol>
      <div className="rounded-2xl border border-green/30 bg-green/5 p-4 text-sm">
        <p className="font-semibold text-green">Safe by design</p>
        <p className="mt-1 text-ink-2">
          Never asks for an OTP, PIN, CVV or money, and stops you if you start reading one out. Shows and keeps only the last four account digits, and no audio. Letters come from fixed templates, never from an AI model. Everything stays on this device.
        </p>
      </div>
    </section>
  );
}
