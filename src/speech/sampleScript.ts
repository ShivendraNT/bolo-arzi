// The sample calls' fixed clocks and dice, so their pre-recorded audio always matches what is said.
// Hindi and English: the caller's lines live in the language pack (sample.script).
// Other languages: a real AI-caller call, recorded by scripts/record-sample.ts (public/audio/<lang>/sample.json).
import type { CaseData, Understood } from '../engine/types';

export const SAMPLE_START = new Date(2026, 10, 29, 9, 12, 0); // Sun 29 Nov 2026, 9:12 am

/** A deterministic clock from a start time: 15 seconds per reading. Replays get the same dates as recordings. */
export function recordingClock(start: Date) {
  let ticks = 0;
  return () => new Date(start.getTime() + ticks++ * 15000);
}
export const sampleClock = () => recordingClock(SAMPLE_START);

/** Fixed randomness so the sample print code is always 472915. */
export const sampleRng = () => 0.414350001;

/** A recorded AI call: her words, what the AI understood each time, and every line said in her language. */
export type Recording = {
  caller: string;
  from: string;
  start: string;
  rng: number;
  turns: { text: string; ai: Understood | null }[];
  /** English master line -> the line as it was spoken in her language. */
  lines: Record<string, string>;
  expect: Partial<CaseData>;
};
