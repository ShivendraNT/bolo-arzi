/** One spoken line: `text` in the caller's language (or the English master line, for the AI layer
 *  to say in the caller's language), `en` as the on-screen English subtitle. */
export type Say = { text: string; en: string; letter?: boolean /* a paragraph of the letter, read back faithfully */ };

/** What the AI layer understood from one answer, after ai.mjs checked its shape. */
export type Understood = {
  answer: 'yes' | 'no' | null;
  unclear: boolean;
  facts: Partial<{
    complaint: 'unauthorised_debit' | 'other';
    name: string;
    nameLocal: string;
    bank: string;
    branch: string;
    branchLocal: string;
    last4: string;
    debitDate: string;
    amount: number;
    toldBank: boolean;
    otpShared: boolean;
    clickedLink: boolean;
  }>;
};

export type Field = 'name' | 'bank' | 'branch' | 'last4' | 'debitDate' | 'amount' | 'otpShared' | 'clickedLink' | 'reportedAt';

export interface CaseData {
  name?: string;
  /** Name, bank and branch as the caller said them, in her script (spoken back in the read-back). */
  nameLoc?: string;
  bank?: string;
  bankLoc?: string;
  branch?: string;
  branchLoc?: string;
  last4?: string;
  debitDate?: string; // yyyy-mm-dd
  amount?: number;
  otpShared?: boolean;
  clickedLink?: boolean;
  reportedAt?: string | null; // ISO datetime, null = not yet reported
}

export type Step =
  | 'complaint'
  | 'urgent'
  | 'screen'
  | 'screen_otp'
  | 'screen_link'
  | 'name'
  | 'bank'
  | 'branch'
  | 'last4'
  | 'last4_confirm'
  | 'debitDate'
  | 'debitDate_confirm'
  | 'amount'
  | 'amount_confirm'
  | 'readback'
  | 'correction'
  | 'final'
  | 'done'
  | 'unsupported';

export interface MachineState {
  /** The call's language code (see src/engine/lang). */
  lang: string;
  step: Step;
  data: CaseData;
  /** Failed attempts on the current step (unclear speech). */
  attempts: number;
  silences: number;
  /** Index into the yes/no fallback list (banks, dates). */
  fallback: number;
  /** Read-back position. */
  line: number;
  confirmed: Field[];
  letterDate?: string;
  approvedAt?: string;
  printCode?: string;
  paused: boolean;
  events: number;
  /** Numbers she already said were wrong once (the next try asks the slower way). */
  redo?: ('last4' | 'debitDate' | 'amount')[];
}

export type MachineEvent =
  | { type: 'start' }
  | { type: 'resume' }
  | { type: 'heard'; text: string; ai?: Understood }
  | { type: 'silence' };

export type Turn = {
  say: Say[];
  /** The transcript held a secret (OTP/PIN/card) and must not be shown or stored. */
  redact?: boolean;
};
