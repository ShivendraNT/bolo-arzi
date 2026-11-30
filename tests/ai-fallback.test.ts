// The free tier runs out in ordinary ways; the AI layer must keep answering by moving to the next model.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiConfig, understand } from '../ai.mjs';

const ok = (content: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 });
const fail = (status: number, message: string) => new Response(JSON.stringify([{ error: { code: status, message } }]), { status });
const ask = (cfg: ReturnType<typeof aiConfig>) => understand(cfg, { langName: 'Tamil', step: 'amount', asked: 'How much?', utterance: 'எட்டாயிரம்', today: '2026-11-30' });

afterEach(() => vi.unstubAllGlobals());

describe('model fallback on a free tier', () => {
  it('a model out of daily quota is rested, and the next model answers', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model;
      seen.push(model);
      return model === 'a' ? fail(429, 'Generate content requests per day limit exceeded on Free Tier') : ok({ answer: null, facts: { amount: 8000 } });
    });
    const cfg = aiConfig({ LLM_BASE_URL: 'https://x.test/v1', LLM_MODEL: 'a', LLM_API_KEY: 'k', LLM_FALLBACK_MODELS: 'b' });
    expect((await ask(cfg)).facts.amount).toBe(8000);
    expect((await ask(cfg)).facts.amount).toBe(8000);
    expect(seen).toEqual(['a', 'b', 'b']); // "a" is not tried again today
  });
  it('an overloaded model (503) is tried once more; garbled JSON is asked again', async () => {
    let n = 0;
    vi.stubGlobal('fetch', async () => (++n === 1 ? fail(503, 'overloaded') : n === 2 ? new Response(JSON.stringify({ choices: [{ message: { content: '{"facts": {"amount": 80' } }] })) : ok({ facts: { amount: 8000 } })));
    const cfg = aiConfig({ LLM_BASE_URL: 'https://x.test/v1', LLM_MODEL: 'c', LLM_API_KEY: 'k' });
    expect((await ask(cfg)).facts.amount).toBe(8000);
    expect(n).toBe(3);
  });
});
