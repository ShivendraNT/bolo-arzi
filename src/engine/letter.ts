// The dispute letter: fixed English template, one fixed Hindi twin per paragraph.
// The language model never writes letter text; only these templates do.
import { digitsInPairs, formatINR, hindiNumberWords } from './hindi';
import { dateEn, dateHi, timeEn, timeHi } from './words';
import type { CaseData, Field } from './types';

export type LetterUnit = { id: string; en: string; hi: string; fields: Field[] };

const blank = '__________';

export function buildLetter(d: CaseData, letterDateISO: string): LetterUnit[] {
  const bank = d.bank ?? blank;
  const branch = d.branch ?? blank;
  const name = d.name ?? blank;
  const amountEn = d.amount != null ? `Rs. ${formatINR(d.amount)}` : blank;
  const amountHi = d.amount != null ? `${hindiNumberWords(d.amount)} रुपये` : '____ रुपये';
  const debitEn = d.debitDate ? dateEn(d.debitDate) : blank;
  const debitHi = d.debitDate ? dateHi(d.debitDate) : '____';
  const last4 = d.last4 ?? 'XXXX';
  const reported = d.reportedAt ? new Date(d.reportedAt) : null;

  let screeningEn: string;
  let screeningHi: string;
  if (d.otpShared) {
    screeningEn = `I was deceived into sharing an OTP or PIN with a person who contacted me${
      d.clickedLink ? ', and I clicked on a link they sent' : ''
    }. I did not intend to authorise this payment.`;
    screeningHi = `मुझसे धोखे से OTP या PIN पूछा गया${d.clickedLink ? ', और मैंने एक लिंक दबाया' : ''}। मेरा यह पैसा देने का कोई इरादा नहीं था।`;
  } else if (d.clickedLink) {
    screeningEn = 'I clicked on a link I received, but I did not share any OTP, PIN or password, and I did not authorise this payment.';
    screeningHi = 'मैंने एक लिंक दबाया था, पर किसी को OTP या PIN नहीं बताया, और यह पैसा नहीं भेजा।';
  } else {
    screeningEn = 'I did not share any OTP, PIN or password with anyone, and I did not click on any link.';
    screeningHi = 'मैंने किसी को OTP या PIN नहीं बताया, और कोई लिंक नहीं दबाया।';
  }

  const reportEn = reported
    ? `I first reported this unauthorised transaction to the bank on ${dateEn(isoOf(reported))} at ${timeEn(reported)}.`
    : `I am reporting this unauthorised transaction to the bank through this letter, dated ${dateEn(letterDateISO)}.`;
  const reportHi = reported
    ? `बैंक को सूचना ${dateHi(isoOf(reported))}, ${timeHi(reported)} पर दी गई।`
    : `इसकी सूचना बैंक को इस अर्ज़ी से ${dateHi(letterDateISO)} को दी जा रही है।`;

  const requestEn = d.otpShared
    ? 'I request you to block further debits immediately, investigate this transaction, consider my case under the RBI circular on customer liability dated 6 July 2017 and your board-approved policy, and give me a written acknowledgement with a complaint number.'
    : `As per the RBI circular on limiting customer liability in unauthorised electronic banking transactions (dated 6 July 2017), I request you to credit ${amountEn} back to my account within 10 working days, block further debits, and give me a written acknowledgement with a complaint number.`;
  const requestHi = d.otpShared
    ? 'कृपया आगे के डेबिट तुरंत रोकें, इस लेन-देन की जाँच करें, और शिकायत संख्या के साथ लिखित पावती दें।'
    : `RBI के 2017 के नियम से, दस कामकाजी दिन में ${amountHi} वापस करें, आगे के डेबिट रोकें, और लिखित पावती दें।`;

  return [
    {
      id: 'to',
      fields: ['bank', 'branch'],
      en: `To,\nThe Branch Manager,\n${bank},\n${branch} Branch.`,
      hi: `यह अर्ज़ी ${d.bankHi ?? '____'}, ${d.branchHi ?? '____'} शाखा के मैनेजर के नाम है।`,
    },
    {
      id: 'who',
      fields: ['name', 'last4'],
      en: `Subject: Unauthorised debit from my savings account ending ${last4}.\n\nRespected Sir/Madam,\nI, ${name}, hold a savings account with your branch, ending in ${last4}.`,
      hi: `मेरा नाम ${d.nameHi ?? '____'} है। खाते के आख़िरी चार अंक ${d.last4 ? digitsInPairs(d.last4) : '____'} हैं।`,
    },
    {
      id: 'what',
      fields: ['debitDate', 'amount'],
      en: `On ${debitEn}, ${amountEn} was debited from my account. I did not make or authorise this transaction.`,
      hi: `${debitHi} को मेरे खाते से ${amountHi} कटे। यह लेन-देन मैंने नहीं किया।`,
    },
    { id: 'how', fields: ['otpShared', 'clickedLink'], en: screeningEn, hi: screeningHi },
    { id: 'when', fields: ['reportedAt'], en: reportEn, hi: reportHi },
    { id: 'ask', fields: ['amount'], en: requestEn, hi: requestHi },
  ];
}

export function signatureBlock(d: CaseData): string {
  return `Yours faithfully,\n${d.name ?? blank}\nSignature / Thumb impression: ______________\nMobile: ______________`;
}

function isoOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
