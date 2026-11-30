import { useEffect, useRef, useState } from 'react';
import { loadPrint, type PrintRecord } from '../storage';
import { Letter } from './Letter';

/** The print shop or CSC operator types the six-digit code she reads out. */
export function PrintPage() {
  const initial = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('code') ?? '';
  const [code, setCode] = useState(initial);
  const [record, setRecord] = useState<PrintRecord | null>(null);
  const [missing, setMissing] = useState(false);
  const latest = useRef('');

  const find = async (c: string) => {
    // A call in this browser files its letter on this device; a real phone call files it on the server.
    const digits = c.replace(/\D/g, '');
    latest.current = digits;
    const r =
      loadPrint(digits) ??
      (digits
        ? await fetch(`${import.meta.env.BASE_URL}api/print/${digits}`)
            .then((x) => (x.ok ? (x.json() as Promise<PrintRecord>) : null))
            .catch(() => null)
        : null);
    if (latest.current !== digits) return; // a slower, older lookup must never show someone else's letter
    setRecord(r);
    setMissing(!r);
  };
  useEffect(() => {
    if (initial) find(initial);
  }, [initial]);

  return (
    <div className="min-h-full">
      <header className="no-print border-b border-line bg-white/70">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <h1 className="text-lg font-bold">
            <span className="font-loc">बोलो अर्ज़ी</span> · Print shop
          </h1>
          <a href="#/" className="inline-flex min-h-11 items-center text-sm underline">
            ← Back to the call
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        <form
          className="no-print mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault();
            find(code);
          }}
        >
          <label className="flex flex-col text-sm">
            <span className="mb-1 font-medium">Six-digit print code from the customer</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              name="print-code"
              autoComplete="off"
              spellCheck={false}
              placeholder="472915"
              className="w-44 rounded-lg border border-line px-3 py-2 text-xl tracking-[0.3em]"
              aria-label="Print code"
              data-testid="code"
            />
          </label>
          <button className="min-h-11 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-85" type="submit">
            Find letter
          </button>
          {record && (
            <button type="button" onClick={() => window.print()} className="min-h-11 rounded-full bg-green px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90" data-testid="print">
              🖨 Print A4
            </button>
          )}
          <p className="w-full text-xs text-ink-2">
            Letters from a call in this browser are kept on this device. Letters approved on a real phone call are looked up on the Bolo Arzi server.
          </p>
        </form>
        {missing && (
          <p className="no-print rounded-lg bg-red-50 p-3 text-sm text-danger" role="alert">
            No letter found for this code, on this device or on the server.
          </p>
        )}
        {record && <Letter units={record.units} data={record.data} letterDate={record.letterDate} approvedAt={record.approvedAt} code={record.code} seal={record.seal} langName={record.langName} print />}
      </main>
    </div>
  );
}
