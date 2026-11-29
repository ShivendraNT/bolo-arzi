// Two ways to run a call through the same engine:
//  - BrowserAdapter: real microphone + voice (Chrome Web Speech API, hi-IN), half-duplex.
//  - ScriptAdapter: Sunita's scripted sample call, with pre-recorded Hindi clips.
import type { Say } from '../engine/types';
import { audioKey } from './audioKey';

export type ListenResult =
  | { kind: 'text'; text: string }
  | { kind: 'silence' }
  | { kind: 'error'; error: 'not-allowed' | 'network' | 'no-support' | 'aborted' };

export interface SpeechAdapter {
  readonly name: 'browser' | 'script';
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

function hindiVoice(): SpeechSynthesisVoice | undefined {
  const voices: SpeechSynthesisVoice[] = w.speechSynthesis?.getVoices?.() ?? [];
  return voices.find((v) => v.lang === 'hi-IN') ?? voices.find((v) => v.lang?.startsWith('hi'));
}

/** Speak with the browser's own Hindi voice; resolves when done (or after a safe timeout). */
export function speakWithBrowser(text: string, rate = 0.95): Promise<void> {
  return new Promise((resolve) => {
    if (!w.speechSynthesis) return setTimeout(resolve, estimateMs(text));
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'hi-IN';
    const v = hindiVoice();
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

export class BrowserAdapter implements SpeechAdapter {
  readonly name = 'browser' as const;
  private rec: any = null;

  speak(s: Say) {
    // Half-duplex: never listen while speaking, so the app cannot hear itself.
    this.rec?.abort?.();
    return speakWithBrowser(s.hi);
  }

  listen({ timeoutMs, onInterim }: { timeoutMs: number; onInterim?: (t: string) => void }): Promise<ListenResult> {
    if (!Recognition) return Promise.resolve({ kind: 'error', error: 'no-support' });
    return new Promise((resolve) => {
      const rec = new Recognition();
      this.rec = rec;
      rec.lang = 'hi-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '';
      let lastInterim = '';
      let settled = false;
      let heardAnything = false;
      const settle = (r: ListenResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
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
    try {
      this.rec?.abort();
    } catch {
      /* ignore */
    }
    w.speechSynthesis?.cancel?.();
  }
}

export type Clip = { file: string; ms: number };
export type Manifest = Record<string, Clip>;
export type DemoLogEntry = { t: number; kind: 'bot' | 'user'; key: string; file?: string; ms: number };

/** Plays Sunita's scripted call. Her voice is simulated; the engine is the real one. */
export class ScriptAdapter implements SpeechAdapter {
  readonly name = 'script' as const;
  private i = 0;
  private stopped = false;
  private audio: HTMLAudioElement | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private script: string[],
    private manifest: Manifest = {},
    private base = '',
    private log?: (e: DemoLogEntry) => void,
    /** >1 runs the script faster (automated tests); audio is skipped when not 1. */
    private speed = 1,
  ) {}

  async speak(s: Say) {
    const key = audioKey(s.hi);
    const clip = this.manifest[`bot-${key}`];
    this.log?.({ t: performance.now(), kind: 'bot', key, file: clip?.file, ms: clip?.ms ?? 0 });
    if (clip) await this.play(clip);
    else if (this.speed === 1) await speakWithBrowser(s.hi);
    else await this.wait(estimateMs(s.hi));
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
      const a = new Audio(this.base + clip.file);
      this.audio = a;
      a.play().catch(() => {
        /* autoplay blocked or headless: timing still follows the clip length */
      });
      this.timers.push(setTimeout(resolve, clip.ms));
    });
  }

  private wait(ms: number) {
    return new Promise<void>((r) => this.timers.push(setTimeout(r, ms / this.speed)));
  }

  stop() {
    this.stopped = true;
    this.audio?.pause();
    this.timers.forEach(clearTimeout);
  }
}
