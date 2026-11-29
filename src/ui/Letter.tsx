import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { LetterUnit } from '../engine/letter';
import { signatureBlock } from '../engine/letter';
import { dateEn, timeEn } from '../engine/words';
import type { CaseData } from '../engine/types';

type Props = {
  units: LetterUnit[];
  data: CaseData;
  letterDate: string;
  /** Index of the paragraph being read aloud, if any. */
  reading?: number | null;
  approvedAt?: string;
  code?: string;
  seal?: string;
  print?: boolean;
};

export function Letter({ units, data, letterDate, reading = null, approvedAt, code, seal, print = false }: Props) {
  const [qr, setQr] = useState<string>('');
  const activeRef = useRef<HTMLDivElement | null>(null);
  const stampRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!print && reading !== null) activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [reading, print]);
  useEffect(() => {
    if (!print && approvedAt) stampRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [approvedAt, print]);
  useEffect(() => {
    if (!code || !seal || !approvedAt) return setQr('');
    // The QR carries only the reference, never personal data.
    QRCode.toDataURL(`BOLO-ARZI|${code}|${seal}|${approvedAt}`, { margin: 0, width: 160, color: { dark: '#1d2a24', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [code, seal, approvedAt]);

  const approved = approvedAt ? new Date(approvedAt) : null;
  return (
    <article
      className={`print-sheet relative bg-white font-serif text-[15px] leading-relaxed text-ink ${
        print ? 'mx-auto w-full max-w-[210mm] border border-line p-10 shadow-sm' : 'rounded-xl border border-line p-6 shadow-sm'
      }`}
      aria-label="Application letter"
    >
      <p className="mb-4 text-right text-sm">Date: {dateEn(letterDate)}</p>
      {units.map((u, i) => {
        const active = reading === i;
        return (
          <div
            key={u.id}
            ref={active ? activeRef : undefined}
            className={`-mx-2 mb-3 whitespace-pre-line rounded-md px-2 py-1 transition-colors ${active ? 'bg-saffron-soft ring-2 ring-saffron' : ''}`}
            data-unit={u.id}
          >
            {u.en}
            {active && !print && (
              <p className="fadein mt-1 font-hi text-sm text-ink-2">
                <span aria-hidden>🔊 </span>
                {u.hi}
              </p>
            )}
          </div>
        );
      })}
      <p className="mt-6 whitespace-pre-line">{signatureBlock(data)}</p>
      {approved && (
        <div ref={stampRef} className="mt-6 flex items-center gap-4 rounded-lg border-2 border-green/70 bg-green/5 p-3 font-sans text-sm text-green" data-testid="stamp">
          {qr && <img src={qr} alt="Approval reference QR code" className="h-20 w-20" />}
          <div>
            <p className="font-semibold">✓ Read back to the customer in Hindi and approved by voice</p>
            <p>
              {dateEn(letterDate)}, {timeEn(approved)} · Print code <b className="tracking-widest">{code}</b>
            </p>
            <p className="text-xs opacity-80">Voice seal {seal} · Bolo Arzi · letters come from fixed templates</p>
          </div>
        </div>
      )}
    </article>
  );
}
