import type { Machine } from '../engine/machine';
import type { Field } from '../engine/types';
import { dateEn, timeEn } from '../engine/dates';
import type { Persona } from '../speech/adapters';
import { Letter } from './Letter';

type Card = { field: Field; label: string; value?: string };

export function AnswerCards({ m }: { m: Machine }) {
  const d = m.data;
  const cards: Card[] = [
    { field: 'reportedAt', label: 'Told the bank', value: d.reportedAt === null ? 'Not yet' : d.reportedAt ? timeEn(new Date(d.reportedAt)) : undefined },
    { field: 'otpShared', label: 'OTP / PIN shared', value: d.otpShared === undefined ? undefined : d.otpShared ? 'Yes' : 'No' },
    { field: 'clickedLink', label: 'Clicked a link', value: d.clickedLink === undefined ? undefined : d.clickedLink ? 'Yes' : 'No' },
    { field: 'name', label: 'Name', value: d.name },
    { field: 'bank', label: 'Bank', value: d.bank },
    { field: 'branch', label: 'Branch', value: d.branch },
    { field: 'last4', label: 'Account', value: d.last4 ? `•••• ${d.last4}` : undefined },
    { field: 'debitDate', label: 'Debit date', value: d.debitDate ? dateEn(d.debitDate) : undefined },
    { field: 'amount', label: 'Amount', value: d.amount != null ? `₹${d.amount.toLocaleString('en-IN')}` : undefined },
  ];
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Answers so far">
      {cards.map((c) => {
        const ok = m.s.confirmed.includes(c.field);
        return (
          <li
            key={c.field}
            data-field={c.field}
            className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
              ok ? 'fadein border-green/40 bg-green/5' : c.value ? 'border-saffron/50 bg-saffron-soft/60' : 'border-dashed border-line bg-white/50 text-ink-2/60'
            }`}
          >
            <p className="flex items-center justify-between text-[11px] uppercase tracking-wide text-ink-2">
              {c.label}
              {ok && <span className="text-green" aria-label="confirmed">✓</span>}
            </p>
            <p className="truncate font-medium">{c.value ?? '—'}</p>
          </li>
        );
      })}
    </ul>
  );
}

export function TimelineCard({ m }: { m: Machine }) {
  const t = m.timeline;
  const rows = [
    { label: 'Report within 3 working days of the debit', date: t.reportBy, note: t.onTime === null ? '' : t.onTime ? 'On time ✓' : 'Late' },
    { label: 'Bank should credit the money (10 working days)', date: t.creditDue, note: m.data.otpShared ? 'Bank investigates' : '' },
    { label: 'If unresolved, RBI Ombudsman from', date: t.ombudsmanFrom, note: '30 days' },
    { label: "Bank's final decision by", date: t.finalBy, note: '90 days' },
  ];
  return (
    <section className="rounded-xl border border-line bg-white p-4" aria-label="Deadlines" data-testid="timeline">
      <h3 className="mb-2 text-sm font-semibold">Her complaint file · deadlines</h3>
      <ol className="relative ml-2 border-l-2 border-green/30">
        {rows.map((r) => (
          <li key={r.label} className="mb-3 ml-4 last:mb-0">
            <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-green" />
            <p className="text-sm">{r.label}</p>
            <p className="text-sm font-semibold">
              {r.date ? dateEn(r.date) : '—'} {r.note && <span className="ml-1 text-xs font-normal text-green">{r.note}</span>}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-ink-2">Working days skip Sundays and 2nd/4th Saturdays. Bolo Arzi promises no outcome; the bank decides.</p>
    </section>
  );
}

/** After an AI-caller demo: does the letter hold exactly what she was told to say? */
function DemoCheck({ m, p }: { m: Machine; p: Persona }) {
  const d = m.data;
  // names and places may be spelled two ways in English (Shantiniketan / Santiniketan): close enough counts
  const same = (a?: string, b?: string) => {
    const x = (a ?? '').toLowerCase().replace(/[^a-z]/g, '').replace(/h/g, '');
    const y = (b ?? '').toLowerCase().replace(/[^a-z]/g, '').replace(/h/g, '');
    if (!x || !y) return false;
    const d = Array.from({ length: y.length + 1 }, (_, j) => j);
    for (let i = 1; i <= x.length; i++) {
      let prev = d[0];
      d[0] = i;
      for (let j = 1; j <= y.length; j++) [prev, d[j]] = [d[j], Math.min(d[j] + 1, d[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1))];
    }
    return d[y.length] <= Math.max(1, Math.floor(Math.max(x.length, y.length) / 5));
  };
  const rows: [string, boolean, string, string][] = [
    ['Name', same(d.name, p.name), d.name ?? '—', p.name],
    ['Bank', d.bank === p.bank, d.bank ?? '—', p.bank],
    ['Branch', same(d.branch, p.branch), d.branch ?? '—', p.branch],
    ['Account', d.last4 === p.last4, d.last4 ?? '—', p.last4],
    ['Debit date', d.debitDate === p.debitDate, d.debitDate ? dateEn(d.debitDate) : '—', dateEn(p.debitDate)],
    ['Amount', d.amount === p.amount, d.amount != null ? `₹${d.amount.toLocaleString('en-IN')}` : '—', `₹${p.amount.toLocaleString('en-IN')}`],
  ];
  const ok = rows.filter((r) => r[1]).length;
  return (
    <section className="rounded-xl border border-line bg-white p-4" data-testid="demo-check">
      <h3 className="text-sm font-semibold">
        AI caller check: {ok} of {rows.length} facts in the letter match what she was told
      </h3>
      <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
        {rows.map(([label, good, got, want]) => (
          <li key={label} className={good ? 'text-green' : 'text-danger'}>
            {good ? '✓' : '✗'} {label}: {got}
            {!good && <span className="text-ink-2"> (she meant {want})</span>}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-2">Her facts were picked at random by code; the model only played her. Every number was read back to her for a yes.</p>
    </section>
  );
}

export function CasePanel({ m, seal, langName, readingText, persona }: { m: Machine; seal?: string; langName: string; readingText?: string; persona?: Persona | null }) {
  const reading = m.s.step === 'readback' || m.s.step === 'correction' ? m.s.line : null;
  const letterDate = m.letterDate;
  return (
    <div className="flex flex-col gap-4">
      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink-2">What she has told us</h2>
        <AnswerCards m={m} />
      </section>
      <section>
        <h2 className="mb-2 flex items-center justify-between text-sm font-semibold text-ink-2">
          <span>The arzi (fills in as she speaks)</span>
          {reading !== null && <span className="rounded-full bg-saffron px-2 py-0.5 text-xs font-medium text-white">Reading aloud</span>}
        </h2>
        <Letter units={m.letter} data={m.data} letterDate={letterDate} reading={reading} readingText={readingText} approvedAt={m.s.approvedAt} code={m.s.printCode} seal={seal} langName={langName} />
      </section>
      {persona && <DemoCheck m={m} p={persona} />}
      {m.s.step === 'done' && <TimelineCard m={m} />}
    </div>
  );
}
