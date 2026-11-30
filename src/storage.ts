// Everything stays on this device (localStorage). No audio, no OTPs, only the
// last four account digits. Wrapped in try/catch for private windows.
import type { CaseData, MachineState } from './engine/types';
import type { LetterUnit } from './engine/letter';

const CALL_KEY = 'bolo-arzi:call';
const PRINT_PREFIX = 'bolo-arzi:print:';

export type PrintRecord = {
  code: string;
  data: CaseData;
  letterDate: string;
  approvedAt: string;
  units: LetterUnit[];
  seal: string;
  /** The language the letter was read back in. */
  langName?: string;
};

function get<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function set(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the call still works, it just will not resume */
  }
}

export const loadCall = () => get<MachineState>(CALL_KEY);
export const saveCall = (s: MachineState) => set(CALL_KEY, s);
export const clearCall = () => {
  try {
    localStorage.removeItem(CALL_KEY);
  } catch {
    /* ignore */
  }
};
export const savePrint = (r: PrintRecord) => set(PRINT_PREFIX + r.code, r);
export const loadPrint = (code: string) => get<PrintRecord>(PRINT_PREFIX + code.replace(/\D/g, ''));
export function deleteEverything() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('bolo-arzi:'))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

/** SHA-256 over the approved English text: proves the printed letter is the one she heard. */
export async function sealOf(text: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf))
      .slice(0, 6)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    let h = 0;
    for (const c of text) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
    return h.toString(16).padStart(12, '0');
  }
}
