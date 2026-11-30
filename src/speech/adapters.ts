// Two ways to run a call through the same engine:
//  - BrowserAdapter: real microphone (Chrome speech recognition in the call's language), half-duplex,
//    speaking with the server's natural voice when available, else the browser's own voice.
//  - ScriptAdapter: a scripted sample call with pre-recorded clips (the caller's voice is simulated).
import type { Say } from '../engine/types';
import { audioKey } from './audioKey';

export type ListenResult =
  | { kind: 'text'; text: string }
  | { kind: 'silence' }
  | { kind: 'error'; error: 'not-allowed' | 'network' | 'no-support' | 'aborted' };

export interface SpeechAdapter {
  readonly name: 'browser' | 'script';
  /** Start fetching audio for lines that will be spoken next, so there is no gap between them. */
  prepare?(texts: string[]): void;
  speak(s: Say): Promise<void>;
  listen(opts: { timeoutMs: number; onInterim?: (t: string) => void }): Promise<ListenResult>;
  stop(): void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const w = (typeof window !== 'undefined' ? window : {}) as any;
const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;

export function speechSupport() {
  return { recognition: !!Recognition, synthesis: typeof w.speechSynthesis !== 'undefined' };
}

/** The most natural installed voice for a language: network/neural voices first. */
function browserVoice(bcp47: string): SpeechSynthesisVoice | undefined {
  const voices: SpeechSynthesisVoice[] = w.speechSynthesis?.getVoices?.() ?? [];
  const lang = bcp47.split('-')[0];
  const fits = voices.filter((v) => v.lang?.replace('_', '-') === bcp47 || v.lang?.startsWith(lang));
  return fits.find((v) => /natural|neural|google|online|premium|enhanced/i.test(v.name)) ?? fits.find((v) => !v.localService) ?? fits[0];
}

/** Speak with the browser's own voice; resolves when done (or after a safe timeout). */
export function speakWithBrowser(text: string, bcp47: string, rate = 0.95): Promise<void> {
  return new Promise((resolve) => {
    if (!w.speechSynthesis) return setTimeout(resolve, estimateMs(text));
    const u = new SpeechSynthesisUtterance(text);
    u.lang = bcp47;
    const v = browserVoice(bcp47);
    if (v) u.voice = v;
    u.rate = rate;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    u.onend = finish;
    u.onerror = finish;
    w.speechSynthesis.cancel();
    w.speechSynthesis.speak(u);
    setTimeout(finish, estimateMs(text) * 2 + 2000);
  });
}

export function estimateMs(text: string) {
  return Math.max(1200, text.split(/\s+/).length * 420);
}

/** Natural voices from the server (/api/tts). Resolves to null when the server has none, or when the clip
 *  takes longer than waitMs (the browser voice then says that line; the clip keeps loading and is reused later). */
export function serverVoice(base: string, lang: string, role: 'bot' | 'caller', waitMs = 6000) {
  const cache = new Map<string, Promise<string | null>>();
  return (text: string) => {
    if (!cache.has(text))
      cache.set(
        text,
        fetch(`${base}api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang, role, text }) })
          .then((r) => (r.ok ? r.blob() : null))
          .then((b) => (b ? URL.createObjectURL(b) : null))
          .catch(() => null),
      );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => (timer = setTimeout(resolve, waitMs, null)));
    return Promise.race([cache.get(text)!, late]).finally(() => clearTimeout(timer));
  };
}

// iPhones only let audio play if it was first started inside a tap, but the clips here start after
// network waits. So unlockAudio() runs inside the tap that starts a call: it primes two reusable audio
// elements, the phone-line audio context and speech synthesis, and every clip plays through those elements.
const SILENCE = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA' + 'gICA'.repeat(133); // 50 ms
let speaker: HTMLAudioElement | null = null; // the bot and recorded clips
let line: HTMLAudioElement | null = null; // the AI caller, through the phone-line filter
let phoneCtx: AudioContext | null = null;
let finishPlaying: (() => void) | null = null;

/** Call synchronously inside the tap that starts a call (before any await). phoneLine: the AI caller demo. */
export function unlockAudio(phoneLine = false) {
  speaker ??= new Audio();
  if (phoneLine) {
    try {
      phoneCtx ??= new AudioContext();
      if (!line) {
        // The caller sounds like a mobile line: 300-3400 Hz band and light compression.
        const el = new Audio();
        const hp = new BiquadFilterNode(phoneCtx, { type: 'highpass', frequency: 300, Q: 0.7 });
        const lp = new BiquadFilterNode(phoneCtx, { type: 'lowpass', frequency: 3400, Q: 0.7 });
        const comp = new DynamicsCompressorNode(phoneCtx, { threshold: -24, ratio: 3 });
        phoneCtx.createMediaElementSource(el).connect(hp).connect(lp).connect(comp).connect(phoneCtx.destination);
        line = el;
      }
      phoneCtx.resume().catch(() => {});
    } catch {
      /* no Web Audio: the caller plays without the filter */
    }
  }
  for (const el of [speaker, line]) {
    if (!el) continue;
    el.src = SILENCE;
    el.play().catch(() => {});
  }
  try {
    w.speechSynthesis?.speak(new SpeechSynthesisUtterance('')); // iOS speaks later only after a first utterance in a tap
  } catch {
    /* no speech synthesis */
  }
}

/** Plays a URL on a primed element; resolves when it ends or fails, when a newer clip or stopAudio() cuts it
 *  off, when something outside pauses it (an incoming phone call, an iOS audio interruption), or at the latest
 *  a little after its own length, so a call can never hang on one clip. */
function playOn(el: HTMLAudioElement, url: string): Promise<void> {
  finishPlaying?.();
  return new Promise((resolve) => {
    let guard: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(guard);
      el.removeEventListener('ended', finish);
      el.removeEventListener('error', finish);
      el.removeEventListener('pause', finish);
      el.removeEventListener('playing', watchPause);
      el.removeEventListener('loadedmetadata', arm);
      if (finishPlaying === finish) finishPlaying = null;
      resolve();
    };
    const arm = () => {
      clearTimeout(guard);
      guard = setTimeout(finish, (Number.isFinite(el.duration) ? el.duration * 1000 : 30000) + 3000);
    };
    // a pause counts only once this clip is playing (changing src can queue a pause from the previous clip)
    const watchPause = () => el.addEventListener('pause', finish);
    finishPlaying = finish;
    guard = setTimeout(finish, 60000);
    el.addEventListener('ended', finish);
    el.addEventListener('error', finish);
    el.addEventListener('playing', watchPause, { once: true });
    el.addEventListener('loadedmetadata', arm);
    el.src = url;
    el.play().catch(finish);
  });
}

/** Plays an audio URL; resolves when it ends (or fails). */
export function playUrl(url: string): Promise<void> {
  return playOn((speaker ??= new Audio()), url);
}

/** Plays the caller as if on a mobile line (unfiltered if Web Audio is not running). */
function playOnPhoneLine(url: string): Promise<void> {
  return line && phoneCtx?.state === 'running' ? playOn(line, url) : playUrl(url);
}

function stopAudio() {
  speaker?.pause();
  line?.pause();
  finishPlaying?.();
}

export class BrowserAdapter implements SpeechAdapter {
  readonly name = 'browser' as const;
  private rec: any = null;
  private stopped = false;
  private voice: ((text: string) => Promise<string | null>) | null;

  constructor(
    private bcp47: string,
    lang: string,
    base: string,
    serverVoices: boolean,
  ) {
    this.voice = serverVoices ? serverVoice(base, lang, 'bot') : null;
  }

  prepare(texts: string[]) {
    if (this.voice) texts.forEach((t) => this.voice!(t));
  }

  async speak(s: Say) {
    // Half-duplex: never listen while speaking, so the app cannot hear itself.
    this.rec?.abort?.();
    const url = this.voice ? await this.voice(s.text) : null;
    if (this.stopped) return;
    if (url) return playUrl(url);
    return speakWithBrowser(s.text, this.bcp47);
  }

  listen({ timeoutMs, onInterim }: { timeoutMs: number; onInterim?: (t: string) => void }): Promise<ListenResult> {
    const END_PAUSE_MS = 1600; // her turn ends after this much quiet once she has said something
    if (this.stopped) return Promise.resolve({ kind: 'error', error: 'aborted' }); // an ended call never reopens the mic
    if (!Recognition) return Promise.resolve({ kind: 'error', error: 'no-support' });
    return new Promise((resolve) => {
      const rec = new Recognition();
      this.rec = rec;
      rec.lang = this.bcp47;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '';
      let lastInterim = '';
      let settled = false;
      let heardAnything = false;
      let pause: ReturnType<typeof setTimeout> | undefined;
      const settle = (r: ListenResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(pause);
        try {
          rec.abort();
        } catch {
          /* already stopped */
        }
        resolve(r);
      };
      // Silence: nothing heard within the window. Once she starts talking, let her finish.
      const timer = setTimeout(() => {
        if (!heardAnything) settle({ kind: 'silence' });
      }, timeoutMs);
      rec.onresult = (e: any) => {
        heardAnything = true;
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        lastInterim = interim;
        onInterim?.((finalText + ' ' + interim).trim());
        if (finalText) settle({ kind: 'text', text: finalText.trim() });
        // Chrome can wait a long time (or forever, with background noise) to finalise. When she has
        // stopped talking for a moment, take what it heard as her answer.
        clearTimeout(pause);
        pause = setTimeout(() => {
          const text = (finalText + ' ' + lastInterim).trim();
          if (text) settle({ kind: 'text', text });
        }, END_PAUSE_MS);
      };
      rec.onerror = (e: any) => {
        const err = e.error;
        if (err === 'no-speech') settle({ kind: 'silence' });
        else if (err === 'not-allowed' || err === 'service-not-allowed') settle({ kind: 'error', error: 'not-allowed' });
        else if (err === 'network') settle({ kind: 'error', error: 'network' });
        else if (err === 'aborted') settle({ kind: 'error', error: 'aborted' });
        else settle({ kind: 'silence' });
      };
      // Chrome sometimes stops before finalising: keep what it already heard.
      rec.onend = () => {
        const text = (finalText || lastInterim).trim();
        settle(text ? { kind: 'text', text } : { kind: 'silence' });
      };
      try {
        rec.start();
      } catch {
        settle({ kind: 'error', error: 'no-support' });
      }
    });
  }

  stop() {
    this.stopped = true;
    try {
      this.rec?.abort();
    } catch {
      /* ignore */
    }
    stopAudio();
    w.speechSynthesis?.cancel?.();
  }
}

export type Clip = { file: string; ms: number };
export type Manifest = Record<string, Clip>;
export type DemoLogEntry = { t: number; kind: 'bot' | 'user'; key: string; file?: string; ms: number };

/** Plays a scripted sample call. The caller's voice is simulated; the engine is the real one. */
export class ScriptAdapter implements SpeechAdapter {
  readonly name = 'script' as const;
  private i = 0;
  private stopped = false;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private script: string[],
    private manifest: Manifest,
    private base: string,
    private bcp47: string,
    private log?: (e: DemoLogEntry) => void,
    /** >1 runs the script faster (automated tests); audio is skipped when not 1. */
    private speed = 1,
  ) {}

  async speak(s: Say) {
    const key = audioKey(s.text);
    const clip = this.manifest[`bot-${key}`];
    this.log?.({ t: performance.now(), kind: 'bot', key, file: clip?.file, ms: clip?.ms ?? 0 });
    if (clip) await this.play(clip);
    else if (this.speed === 1) await speakWithBrowser(s.text, this.bcp47);
    else await this.wait(estimateMs(s.text));
    await this.wait(350);
  }

  async listen({ onInterim }: { timeoutMs: number; onInterim?: (t: string) => void }): Promise<ListenResult> {
    if (this.stopped || this.i >= this.script.length) return { kind: 'silence' };
    const text = this.script[this.i++];
    const key = audioKey(text);
    const clip = this.manifest[`user-${key}`];
    const ms = clip?.ms ?? estimateMs(text);
    await this.wait(300);
    this.log?.({ t: performance.now(), kind: 'user', key, file: clip?.file, ms });
    // Reveal the words as they are "heard", like a live transcript.
    const words = text.split(/\s+/);
    words.forEach((_, n) => this.timers.push(setTimeout(() => onInterim?.(words.slice(0, n + 1).join(' ')), (ms * n) / words.length / this.speed)));
    if (clip) await this.play(clip);
    else await this.wait(ms);
    await this.wait(400);
    return this.stopped ? { kind: 'error', error: 'aborted' } : { kind: 'text', text };
  }

  private play(clip: Clip): Promise<void> {
    return new Promise((resolve) => {
      if (this.stopped) return resolve();
      if (this.speed !== 1) return this.timers.push(setTimeout(resolve, clip.ms / this.speed));
      playUrl(this.base + clip.file); // if autoplay is blocked or headless, timing still follows the clip length
      this.timers.push(setTimeout(resolve, clip.ms));
    });
  }

  private wait(ms: number) {
    return new Promise<void>((r) => this.timers.push(setTimeout(r, ms / this.speed)));
  }

  stop() {
    this.stopped = true;
    stopAudio();
    this.timers.forEach(clearTimeout);
  }
}

/** The AI caller's hidden facts. Code chooses them; the letter is checked against them at the end. */
export type Persona = {
  name: string;
  nameLocal: string;
  branch: string;
  branchLocal: string;
  bank: string;
  amount: number;
  last4: string;
  debitDate: string;
  rightDay: string;
  wrongDay: string;
  toldBank: boolean;
};

/** A demo call with an AI caller: she hears every line the bot says and answers in her language. */
export class SimAdapter implements SpeechAdapter {
  readonly name = 'script' as const;
  private stopped = false;
  private history: { who: 'bot' | 'caller'; text: string }[] = [];
  private pending: string[] = [];
  private bot: ((t: string) => Promise<string | null>) | null;
  private caller: ((t: string) => Promise<string | null>) | null;

  constructor(
    private lang: string,
    private langName: string,
    private bcp47: string,
    private base: string,
    private p: Persona,
    voices: boolean,
    private log?: (e: DemoLogEntry & { text: string; url?: string }) => void,
  ) {
    this.bot = voices ? serverVoice(base, lang, 'bot') : null;
    this.caller = voices ? serverVoice(base, lang, 'caller') : null;
  }

  prepare(texts: string[]) {
    if (this.bot) texts.forEach((t) => this.bot!(t));
  }

  async speak(s: Say) {
    this.pending.push(s.text);
    this.history.push({ who: 'bot', text: s.text });
    const url = this.bot ? await this.bot(s.text) : null;
    this.log?.({ t: performance.now(), kind: 'bot', key: audioKey(s.text), ms: 0, text: s.text, url: url ?? undefined });
    if (this.stopped) return;
    if (url) await playUrl(url);
    else await speakWithBrowser(s.text, this.bcp47);
  }

  async listen({ onInterim }: { timeoutMs: number; onInterim?: (t: string) => void }): Promise<ListenResult> {
    const said = this.pending.join(' ');
    this.pending = [];
    let say: string | null = null;
    try {
      const r = await fetch(`${this.base}api/caller`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: this.lang, langName: this.langName, p: this.p, said, history: this.history.slice(-8) }),
      });
      say = r.ok ? (await r.json()).say : null;
    } catch {
      /* network */
    }
    if (this.stopped) return { kind: 'error', error: 'aborted' };
    if (!say) return { kind: 'error', error: 'network' };
    this.history.push({ who: 'caller', text: say });
    const url = this.caller ? await this.caller(say) : null;
    if (this.stopped) return { kind: 'error', error: 'aborted' };
    this.log?.({ t: performance.now(), kind: 'user', key: audioKey(say), ms: 0, text: say, url: url ?? undefined });
    const words = say.split(/\s+/);
    words.forEach((_, n) => setTimeout(() => onInterim?.(words.slice(0, n + 1).join(' ')), n * 280));
    if (url) await playOnPhoneLine(url);
    else await new Promise((r) => setTimeout(r, words.length * 300));
    return this.stopped ? { kind: 'error', error: 'aborted' } : { kind: 'text', text: say };
  }

  stop() {
    this.stopped = true;
    stopAudio();
  }
}
