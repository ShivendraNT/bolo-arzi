// Deadlines from the RBI rules the letter relies on.
// 3 working days to report (zero liability), 10 working days for the bank to
// credit the money, 30 days before the RBI Ombudsman, 90 days for a final decision.
// Bank working days skip Sundays and the 2nd and 4th Saturdays (public holidays are not modelled).
import { fromISODate, toISODate } from './words';
import type { CaseData } from './types';

export function isBankHoliday(d: Date): boolean {
  if (d.getDay() === 0) return true;
  if (d.getDay() !== 6) return false;
  const nth = Math.ceil(d.getDate() / 7);
  return nth === 2 || nth === 4;
}

export function addWorkingDays(start: Date, n: number): Date {
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let left = n;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (!isBankHoliday(d)) left--;
  }
  return d;
}

export function addDays(start: Date, n: number): Date {
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
}

export type Timeline = {
  debit?: string;
  reportBy?: string;
  reportedOn?: string;
  onTime: boolean | null;
  creditDue: string;
  ombudsmanFrom: string;
  finalBy: string;
};

export function caseTimeline(d: CaseData, letterDateISO: string): Timeline {
  const reportBy = d.debitDate ? toISODate(addWorkingDays(fromISODate(d.debitDate), 3)) : undefined;
  const reportedOn = d.reportedAt ? toISODate(new Date(d.reportedAt)) : undefined;
  const base = fromISODate(reportedOn ?? letterDateISO);
  const effectiveReport = reportedOn ?? letterDateISO;
  return {
    debit: d.debitDate,
    reportBy,
    reportedOn,
    onTime: reportBy ? effectiveReport <= reportBy : null,
    creditDue: toISODate(addWorkingDays(base, 10)),
    ombudsmanFrom: toISODate(addDays(base, 30)),
    finalBy: toISODate(addDays(base, 90)),
  };
}
