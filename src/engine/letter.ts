// The dispute letter: a fixed English template, and a spoken twin of every paragraph in the call's
// language pack. No model ever writes letter text; for languages without a pack the AI layer only
// says the English master twin aloud, and code checks it kept every number.
import { HI } from './lang/hi';
import type { LangPack } from './lang/types';
import { dateEn, timeEn, toISODate } from './dates';
import { digitsInPairs } from './parse';
import type { CaseData, Field } from './types';

export type LetterUnit = { id: string; en: string; text: string; fields: Field[] };

const blank = '__________';
const BLANK = '____';

export function buildLetter(d: CaseData, letterDateISO: string, L: LangPack = HI): LetterUnit[] {
  const bank = d.bank ?? blank;
  const branch = d.branch ?? blank;
  const name = d.name ?? blank;
  const amountEn = d.amount != null ? `Rs. ${d.amount.toLocaleString('en-IN')}` : blank;
  const amountLoc = d.amount != null ? L.numberWords(d.amount) : BLANK;
  const debitEn = d.debitDate ? dateEn(d.debitDate) : blank;
  const last4 = d.last4 ?? 'XXXX';
  const reported = d.reportedAt ? new Date(d.reportedAt) : null;

  let screeningEn: string;
  if (d.otpShared) {
    screeningEn = `I was deceived into sharing an OTP or PIN with a person who contacted me${
      d.clickedLink ? ', and I clicked on a link they sent' : ''
    }. I did not intend to authorise this payment.`;
  } else if (d.clickedLink) {
    screeningEn = 'I clicked on a link I received, but I did not share any OTP, PIN or password, and I did not authorise this payment.';
  } else {
    screeningEn = 'I did not share any OTP, PIN or password with anyone, and I did not click on any link.';
  }
  // She says she already told the bank; we only know when she said so, so the letter claims no more than that.
  const reportEn = reported
    ? `I have already reported this unauthorised transaction to the bank; this was recorded on ${dateEn(toISODate(reported))} at ${timeEn(reported)}.`
    : `I am reporting this unauthorised transaction to the bank through this letter, dated ${dateEn(letterDateISO)}.`;
  const requestEn = d.otpShared
    ? 'I request you to block further debits immediately, investigate this transaction, consider my case under the RBI circular on customer liability dated 6 July 2017 and your board-approved policy, and give me a written acknowledgement with a complaint number.'
    : `As per the RBI circular on limiting customer liability in unauthorised electronic banking transactions (dated 6 July 2017), I request you to credit ${amountEn} back to my account within 10 working days, block further debits, and give me a written acknowledgement with a complaint number.`;

  const t = L.letter;
  return [
    { id: 'to', fields: ['bank', 'branch'], en: `To,\nThe Branch Manager,\n${bank},\n${branch} Branch.`, text: t.to(d.bankLoc ?? d.bank ?? BLANK, d.branchLoc ?? d.branch ?? BLANK) },
    {
      id: 'who',
      fields: ['name', 'last4'],
      en: `Subject: Unauthorised debit from my savings account ending ${last4}.\n\nRespected Sir/Madam,\nI, ${name}, hold a savings account with your branch, ending in ${last4}.`,
      text: t.who(d.nameLoc ?? d.name ?? BLANK, d.last4 ? digitsInPairs(d.last4, L) : BLANK),
    },
    {
      id: 'what',
      fields: ['debitDate', 'amount'],
      en: `On ${debitEn}, ${amountEn} was debited from my account. I did not make or authorise this transaction.`,
      text: t.what(d.debitDate ? L.date(d.debitDate) : BLANK, amountLoc),
    },
    { id: 'how', fields: ['otpShared', 'clickedLink'], en: screeningEn, text: t.how(!!d.otpShared, !!d.clickedLink) },
    { id: 'when', fields: ['reportedAt'], en: reportEn, text: t.when(reported ? { date: L.date(toISODate(reported)), time: L.time(reported) } : null, L.date(letterDateISO)) },
    { id: 'ask', fields: ['amount'], en: requestEn, text: t.ask(!!d.otpShared, amountLoc) },
  ];
}

export function signatureBlock(d: CaseData): string {
  return `Yours faithfully,\n${d.name ?? blank}\nSignature / Thumb impression: ______________\nMobile: ______________`;
}
