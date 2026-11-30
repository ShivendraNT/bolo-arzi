import { describe, expect, it } from 'vitest';
import { HI } from '../src/engine/lang/hi';
import { parser } from '../src/engine/parse';
import { romanize as transliterate } from '../src/engine/text';

const P = parser(HI);
const { bank: parseBank, name: parseName, place: parsePlace, complaint: classifyComplaint } = P;
const parseDate = (t: string, now: Date) => P.date(t, now);
import { addWorkingDays, caseTimeline, isBankHoliday } from '../src/engine/timeline';

const NOW = new Date(2026, 10, 29, 9, 12); // Sunday 29 Nov 2026

describe('transliteration', () => {
  it.each([
    ['सुनीता देवी', 'Sunita Devi'],
    ['रमेश कुमार', 'Ramesh Kumar'],
    ['लक्ष्मी नगर', 'Lakshmi Nagar'],
    ['कमला', 'Kamla'],
    ['अरविंद', 'Arvind'],
    ['प्रकाश गुप्ता', 'Prakash Gupta'],
    ['शकरपुर', 'Shakarpur'],
  ])('%s -> %s', (hi, en) => expect(transliterate(hi)).toBe(en));
});

describe('names and places', () => {
  it('strips "my name is"', () => {
    expect(parseName('हमार नाम सुनीता देवी बा')).toEqual({ loc: 'सुनीता देवी', en: 'Sunita Devi' });
    expect(parseName('मेरा नाम')).toBeNull();
  });
  it('strips "branch"', () => expect(parsePlace('लक्ष्मी नगर शाखा में')?.en).toBe('Lakshmi Nagar'));
});

describe('banks', () => {
  it.each([
    ['स्टेट बैंक', 'State Bank of India'],
    ['एसबीआई', 'State Bank of India'],
    ['SBI में', 'State Bank of India'],
    ['पंजाब नेशनल बैंक', 'Punjab National Bank'],
    ['बैंक ऑफ़ बड़ौदा', 'Bank of Baroda'],
    ['बैंक ऑफ इंडिया', 'Bank of India'],
    ['पोस्ट ऑफिस वाला खाता', 'India Post Payments Bank'],
  ])('%s -> %s', (text, bank) => expect(parseBank(text)?.en).toBe(bank));
  it('unknown bank', () => expect(parseBank('पता नहीं')).toBeNull());
});

describe('dates', () => {
  it.each([
    ['आज सुबह', '2026-11-29'],
    ['कल रात', '2026-11-28'],
    ['परसों', '2026-11-27'],
    ['पइसा कल रात कटल रहे, आज ना', '2026-11-28'],
    ['28 नवंबर', '2026-11-28'],
    ['अट्ठाईस तारीख', '2026-11-28'],
    ['30 तारीख को', '2026-10-30'],
    ['शुक्रवार को', '2026-11-27'],
    ['15 दिसंबर', '2025-12-15'],
  ])('%s -> %s', (text, iso) => expect(parseDate(text, NOW)).toBe(iso));
  it('no date', () => expect(parseDate('पता ना', NOW)).toBeNull());
});

describe('complaint', () => {
  it('unauthorised debit', () => {
    expect(classifyComplaint('हमरा खाता से आठ हजार कट गइल')).toBe('unauthorised_debit');
    expect(classifyComplaint('मेरे पैसे निकल गए, मैंने नहीं निकाले')).toBe('unauthorised_debit');
  });
  it('anything else', () => expect(classifyComplaint('मुझे नया राशन कार्ड चाहिए')).toBe('other'));
});

describe('timeline', () => {
  it('2nd and 4th Saturdays are bank holidays', () => {
    expect(isBankHoliday(new Date(2026, 10, 14))).toBe(true); // 2nd Sat
    expect(isBankHoliday(new Date(2026, 10, 28))).toBe(true); // 4th Sat
    expect(isBankHoliday(new Date(2026, 11, 5))).toBe(false); // 1st Sat
    // Fri 13 Nov + 1 working day skips Sat 14 (2nd) and Sun 15 -> Mon 16
    expect(addWorkingDays(new Date(2026, 10, 13), 1).getDate()).toBe(16);
  });
  it('skips Sundays', () => {
    // Sat 28 Nov + 3 working days = Mon 30, Tue 1, Wed 2 Dec
    expect(addWorkingDays(new Date(2026, 10, 28), 3).getDate()).toBe(2);
  });
  it('deadlines from the reporting time', () => {
    const t = caseTimeline({ debitDate: '2026-11-28', reportedAt: new Date(2026, 10, 29, 9, 13).toISOString() }, '2026-11-29');
    expect(t.reportBy).toBe('2026-12-02');
    expect(t.onTime).toBe(true);
    expect(t.creditDue).toBe('2026-12-10');
    expect(t.ombudsmanFrom).toBe('2026-12-29');
    expect(t.finalBy).toBe('2027-02-27');
  });
  it('late report is flagged', () => {
    const t = caseTimeline({ debitDate: '2026-11-20', reportedAt: null }, '2026-11-29');
    expect(t.onTime).toBe(false);
  });
});
