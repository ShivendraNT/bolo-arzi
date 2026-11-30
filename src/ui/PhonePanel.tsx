import type { Caps } from '../ai';
import type { Language } from '../engine/lang';
import type { UiText } from '../engine/lang/types';
import type { Say } from '../engine/types';

export type CallStatus = 'idle' | 'speaking' | 'listening' | 'thinking' | 'paused' | 'done';
export type Banner = { kind: 'mic' | 'support' | 'offline' | 'network' | 'deleted'; text: string; en: string } | null;
type Choice = Language & { live: boolean; sample: boolean };

type Props = {
  mode: 'idle' | 'live' | 'sample' | 'demo';
  status: CallStatus;
  stepLabel: Say;
  current: Say | null;
  interim: string;
  heard: { text: string; redacted: boolean } | null;
  yesNo: boolean;
  banner: Banner;
  hasSaved: boolean;
  liveSupported: boolean;
  ui: UiText;
  lang: Language;
  own: boolean;
  caps: Caps;
  languages: Choice[];
  sampleCaller?: string;
  onLang: (code: string) => void;
  onCall: () => void;
  onSample: () => void;
  onDemo: () => void;
  onResume: () => void;
  onEnd: () => void;
  onDelete: () => void;
};

function PhoneIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z" />
    </svg>
  );
}

function Indicator({ status }: { status: CallStatus }) {
  if (status === 'listening')
    return (
      <div className="ring relative mx-auto grid h-20 w-20 place-items-center rounded-full bg-listen text-listen" data-testid="mic">
        <svg viewBox="0 0 24 24" className="h-9 w-9 text-white" fill="currentColor" aria-hidden>
          <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2z" />
        </svg>
      </div>
    );
  if (status === 'speaking')
    return (
      <div className="bars mx-auto grid h-20 w-20 place-items-center rounded-full bg-green/10 text-green" aria-label="Speaking">
        <div>
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  return (
    <div className={`mx-auto grid h-20 w-20 place-items-center rounded-full bg-paper-2 text-ink-2 ${status === 'thinking' ? 'thinking' : ''}`}>
      <span className="text-xs">{status === 'thinking' ? '•••' : status === 'paused' ? 'Paused' : status === 'done' ? '✓' : ''}</span>
    </div>
  );
}

export function PhonePanel(p: Props) {
  const en = { speaking: 'Speaking', listening: 'Listening', thinking: 'Thinking', paused: 'Paused', done: 'Done', idle: '' }[p.status];
  const local = p.status === 'idle' ? '' : p.ui[p.status];
  const label = local && local !== en ? `${local} · ${en}` : en;
  const chosen = p.languages.find((l) => l.code === p.lang.code)!;
  const canCall = p.liveSupported && chosen.live;
  return (
    <section
      className="mx-auto flex w-full flex-col overflow-hidden bg-white max-sm:min-h-dvh sm:h-full sm:max-w-[380px] sm:rounded-[2.2rem] sm:border-[10px] sm:border-ink sm:shadow-2xl"
      aria-label="Phone call"
    >
      <header className="flex items-center justify-between bg-green px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white">
        <div>
          <p className="font-loc text-lg font-bold leading-tight">बोलो अर्ज़ी</p>
          <p className="text-[11px] opacity-80">Bolo Arzi · free call</p>
        </div>
        {p.mode !== 'idle' && (
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px]" data-testid="mode">
            {p.mode === 'sample' ? 'Sample call' : p.mode === 'demo' ? 'AI caller demo' : 'Live call'}
          </span>
        )}
      </header>

      {p.banner && (
        <div role="alert" className={`px-4 py-2 text-sm ${p.banner.kind === 'offline' || p.banner.kind === 'network' ? 'bg-saffron-soft' : 'bg-red-50 text-danger'}`}>
          {p.banner.text !== p.banner.en && <p className="font-loc">{p.banner.text}</p>}
          <p className="text-xs opacity-80">{p.banner.en}</p>
        </div>
      )}

      {p.mode === 'idle' ? (
        <div className="flex flex-1 flex-col items-center gap-4 overflow-y-auto px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
          <div>
            {p.own && p.ui.tagline !== 'Say your problem. Hear your application before you sign.' && (
              <p className="font-loc text-lg font-semibold leading-snug" dir="auto">
                {p.ui.tagline}
              </p>
            )}
            <p className="mt-1 text-sm text-ink-2">Say your problem. Hear your application before you sign.</p>
          </div>

          <fieldset className="w-full">
            <legend className="mb-2 text-xs font-medium text-ink-2">Choose your language</legend>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" data-testid="languages">
              {p.languages.map((l) => {
                const on = l.code === p.lang.code;
                return (
                  <button
                    key={l.code}
                    role="radio"
                    aria-checked={on}
                    lang={l.code}
                    onClick={() => p.onLang(l.code)}
                    className={`min-h-11 rounded-xl border px-1 py-1.5 leading-tight transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-green/50 ${
                      on ? 'border-green bg-green text-white' : l.live ? 'border-line bg-white hover:border-green/50' : 'border-dashed border-line bg-white text-ink-2'
                    }`}
                    data-testid={`lang-${l.code}`}
                  >
                    <span className="font-loc block text-[15px] font-semibold">{l.name}</span>
                    <span className={`block text-[10px] ${on ? 'text-white/80' : 'text-ink-2'}`}>{l.nameEn}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <button
            onClick={p.onCall}
            disabled={!canCall}
            className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-green-2 text-white shadow-lg transition hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-green/40 disabled:cursor-not-allowed disabled:bg-ink-2/40 disabled:hover:scale-100"
            aria-label={`Call Bolo Arzi in ${p.lang.nameEn} (uses your microphone)`}
            data-testid="call"
          >
            <PhoneIcon className="h-9 w-9" />
          </button>
          <p className="-mt-2 text-xs text-ink-2" data-testid="call-note">
            {!p.liveSupported
              ? 'Live calls need Chrome. Try the sample call.'
              : !chosen.live
                ? p.caps.quota
                  ? `The free AI quota for today is used up, so live calls in ${p.lang.nameEn} are paused. Hindi and English work without it.`
                  : !p.caps.server
                    ? `Live calls in ${p.lang.nameEn} use the optional AI add-on, which this web demo does not include. Hindi and English work live here${chosen.sample ? `, or play the ${p.lang.nameEn} sample call below` : ''}.`
                    : `Live calls in ${p.lang.nameEn} use the optional AI add-on (key not set: see .env.example). Hindi and English work right now${chosen.sample ? `, or play the ${p.lang.nameEn} sample call below` : ''}.`
                : p.own && !p.caps.ai
                  ? `Live call in ${p.lang.nameEn}, understood on this device`
                  : `Live call in ${p.lang.nameEn}${p.caps.ai ? ', understood with AI' : ''}`}
          </p>
          {p.hasSaved && (
            <button onClick={p.onResume} className="min-h-11 rounded-full border border-green px-4 py-2 text-sm font-medium text-green transition-colors hover:bg-green/5" data-testid="resume">
              ↻ Continue last call
            </button>
          )}
          {chosen.sample && (
            <button onClick={p.onSample} className="min-h-11 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-85" data-testid="sample">
              ▶ Play sample call{p.sampleCaller ? ` (${p.sampleCaller})` : ''}
            </button>
          )}
          {p.caps.ai && (
            <button onClick={p.onDemo} className="min-h-11 rounded-full border border-ink px-5 py-2.5 text-sm font-medium transition-colors hover:bg-paper-2" data-testid="demo">
              ▶ Demo: an AI caller in {p.lang.nameEn}
            </button>
          )}
          <button onClick={() => window.confirm('Delete every saved call and letter on this device? This cannot be undone.') && p.onDelete()} className="mt-auto min-h-11 px-2 text-xs text-ink-2 underline hover:text-danger">
            Delete everything saved on this device
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="rounded-full bg-paper-2 px-2.5 py-1 font-medium" data-testid="step">
              {p.stepLabel.text !== p.stepLabel.en && <span className="font-loc">{p.stepLabel.text} · </span>}
              {p.stepLabel.en}
            </span>
            <span className="text-right text-ink-2">{label}</span>
          </div>

          <div className="min-h-[148px] rounded-2xl bg-paper p-4" aria-live="polite" data-testid="prompt">
            {p.current && (
              <div key={p.current.text} className="fadein">
                <p className="font-loc text-[19px] font-semibold leading-snug" dir="auto" lang={p.lang.code}>
                  {p.current.text}
                </p>
                {p.current.text !== p.current.en && <p className="mt-2 text-xs leading-snug text-ink-2">{p.current.en}</p>}
              </div>
            )}
          </div>

          <Indicator status={p.status} />
          {p.status === 'listening' && p.yesNo && <p className="-mt-2 text-center text-sm text-ink-2">yes · no</p>}

          <div className="min-h-[64px] rounded-2xl border border-listen/30 bg-listen/5 p-3" data-testid="transcript">
            <p className="text-[11px] font-medium text-listen">{p.mode === 'sample' ? `${p.sampleCaller ?? 'The caller'} says (simulated voice)` : p.mode === 'demo' ? 'The AI caller says (simulated)' : 'You said'}</p>
            <p className="font-loc text-[16px]" dir="auto" lang={p.lang.code}>
              {p.status === 'listening' ? p.interim || '…' : p.heard ? (p.heard.redacted ? '🔒 hidden for your safety' : p.heard.text) : ''}
            </p>
          </div>

          <div className="mt-auto flex flex-col items-center gap-1">
            <button
              onClick={p.onEnd}
              className="grid h-16 w-16 place-items-center rounded-full bg-danger text-white shadow-lg transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-4 focus-visible:ring-danger/40"
              aria-label="End call"
              data-testid="end"
            >
              <PhoneIcon className="h-6 w-6 rotate-[135deg]" />
            </button>
            {/* On a phone the letter is below the call screen. */}
            <button
              type="button"
              onClick={() => document.getElementById('case')?.scrollIntoView()}
              className="min-h-11 px-3 text-xs text-ink-2 underline sm:hidden"
              data-testid="see-letter"
            >
              ↓ See the letter as it fills in
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
