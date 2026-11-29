import type { Say } from '../engine/types';

export type CallStatus = 'idle' | 'speaking' | 'listening' | 'thinking' | 'paused' | 'done';
export type Banner = { kind: 'mic' | 'support' | 'offline' | 'network' | 'deleted'; hi: string; en: string } | null;

type Props = {
  mode: 'idle' | 'live' | 'sample';
  status: CallStatus;
  stepLabel: { hi: string; en: string };
  current: Say | null;
  interim: string;
  heard: { text: string; redacted: boolean } | null;
  yesNo: boolean;
  banner: Banner;
  hasSaved: boolean;
  liveSupported: boolean;
  onCall: () => void;
  onSample: () => void;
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
      <div className="ring relative mx-auto grid h-24 w-24 place-items-center rounded-full bg-listen text-listen" data-testid="mic">
        <svg viewBox="0 0 24 24" className="h-10 w-10 text-white" fill="currentColor" aria-hidden>
          <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2z" />
        </svg>
      </div>
    );
  if (status === 'speaking')
    return (
      <div className="bars mx-auto grid h-24 w-24 place-items-center rounded-full bg-green/10 text-green" aria-label="Speaking">
        <div>
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  return (
    <div className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-paper-2 text-ink-2">
      <span className="text-xs">{status === 'thinking' ? '…' : status === 'paused' ? 'Paused' : status === 'done' ? '✓' : ''}</span>
    </div>
  );
}

export function PhonePanel(p: Props) {
  const label = { speaking: 'बोल रही है · Speaking', listening: 'सुन रही है · Listening', thinking: 'समझ रही है · Thinking', paused: 'रुकी हुई · Paused', done: 'पूरा · Done', idle: '' }[p.status];
  return (
    <section className="mx-auto flex h-full w-full max-w-[380px] flex-col overflow-hidden rounded-[2.2rem] border-[10px] border-ink bg-white shadow-2xl" aria-label="Phone call">
      <header className="flex items-center justify-between bg-green px-5 py-3 text-white">
        <div>
          <p className="font-hi text-lg font-bold leading-tight">बोलो अर्ज़ी</p>
          <p className="text-[11px] opacity-80">Bolo Arzi · free call</p>
        </div>
        {p.mode !== 'idle' && (
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px]" data-testid="mode">
            {p.mode === 'sample' ? 'Sample call' : 'Live call'}
          </span>
        )}
      </header>

      {p.banner && (
        <div role="alert" className={`px-4 py-2 text-sm ${p.banner.kind === 'offline' || p.banner.kind === 'network' ? 'bg-saffron-soft' : 'bg-red-50 text-danger'}`}>
          <p className="font-hi">{p.banner.hi}</p>
          <p className="text-xs opacity-80">{p.banner.en}</p>
        </div>
      )}

      {p.mode === 'idle' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-8 text-center">
          <p className="font-hi text-xl font-semibold leading-snug">अपनी परेशानी बोलिए, अर्ज़ी सुनिए, फिर साइन कीजिए।</p>
          <p className="text-sm text-ink-2">Say your problem. Hear your application before you sign.</p>
          <button
            onClick={p.onCall}
            className="grid h-24 w-24 place-items-center rounded-full bg-green-2 text-white shadow-lg transition hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-green/40"
            aria-label="Call Bolo Arzi (uses your microphone)"
            data-testid="call"
          >
            <PhoneIcon className="h-10 w-10" />
          </button>
          <p className="-mt-2 text-xs text-ink-2">{p.liveSupported ? 'Live call uses your microphone (Chrome, Hindi)' : 'Live call needs Chrome. Try the sample call.'}</p>
          {p.hasSaved && (
            <button onClick={p.onResume} className="rounded-full border border-green px-4 py-2 text-sm font-medium text-green" data-testid="resume">
              ↻ पिछली कॉल जारी रखें · Continue last call
            </button>
          )}
          <button onClick={p.onSample} className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white" data-testid="sample">
            ▶ Play sample call (Sunita)
          </button>
          <button onClick={p.onDelete} className="text-xs text-ink-2 underline">
            Delete everything saved on this device
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 px-5 py-5">
          <div className="flex items-center justify-between text-xs">
            <span className="rounded-full bg-paper-2 px-2.5 py-1 font-medium" data-testid="step">
              <span className="font-hi">{p.stepLabel.hi}</span> · {p.stepLabel.en}
            </span>
            <span className="text-ink-2">{label}</span>
          </div>

          <div className="min-h-[148px] rounded-2xl bg-paper p-4" aria-live="polite" data-testid="prompt">
            {p.current && (
              <div key={p.current.hi} className="fadein">
                <p className="font-hi text-[19px] font-semibold leading-snug">{p.current.hi}</p>
                <p className="mt-2 text-xs leading-snug text-ink-2">{p.current.en}</p>
              </div>
            )}
          </div>

          <Indicator status={p.status} />
          {p.status === 'listening' && p.yesNo && <p className="-mt-2 text-center font-hi text-sm text-ink-2">हाँ · ना</p>}

          <div className="min-h-[64px] rounded-2xl border border-listen/30 bg-listen/5 p-3" data-testid="transcript">
            <p className="text-[11px] uppercase tracking-wide text-listen">{p.mode === 'sample' ? 'Sunita says (simulated voice)' : 'You said'}</p>
            <p className="font-hi text-[16px]">
              {p.status === 'listening' ? p.interim || '…' : p.heard ? (p.heard.redacted ? '🔒 hidden for your safety' : p.heard.text) : ''}
            </p>
          </div>

          <div className="mt-auto flex justify-center">
            <button onClick={p.onEnd} className="grid h-14 w-14 place-items-center rounded-full bg-danger text-white" aria-label="End call" data-testid="end">
              <PhoneIcon className="h-6 w-6 rotate-[135deg]" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
