// The browser side of the AI layer (server: ai.mjs). Every call can fail or time out;
// callers then fall back to the on-device rules or the English master line.
import type { Understood } from './engine/types';

const BASE = import.meta.env.BASE_URL;

async function post<T>(path: string, body: unknown, timeoutMs: number): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${BASE}${path}`, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type Caps = {
  ai: boolean;
  voices: boolean;
  model: string | null;
  /** a model is set, but its free quota for today is used up */
  quota?: boolean;
  /** false on static hosting (the GitHub Pages web demo): no server, so no AI */
  server?: boolean;
};

/** What this server can do: the AI layer (a model is configured) and natural voices. */
export async function capabilities(): Promise<Caps> {
  try {
    const r = await fetch(`${BASE}api/health`);
    const j = r.ok ? await r.json() : null;
    return { ai: !!j?.ai, voices: !!j?.voices, model: j?.model ?? null, quota: !!j?.quota, server: !!j };
  } catch {
    return { ai: false, voices: false, model: null, server: false }; // static hosting (GitHub Pages): no server
  }
}

export const understand = (b: { lang: string; langName: string; step: string; asked: string; utterance: string; today: string }) =>
  post<Understood>('api/understand', b, 25000); // ~1 s normally; the server may wait a few seconds for a free-tier slot

/** An invented caller (name and town only; code chooses her facts). */
export const newPersona = (b: { lang: string; langName: string }) =>
  post<{ name: string; nameLocal: string; branch: string; branchLocal: string }>('api/caller', b, 30000);

export const speakLines = (b: { lang: string; langName: string; lines: string[]; heard?: string; faithful?: boolean }) =>
  post<{ lines: string[] }>('api/speak', b, 25000).then((j) => j?.lines ?? null);
