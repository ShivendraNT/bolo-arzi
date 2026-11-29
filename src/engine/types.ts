export type Say = { hi: string; en: string };

export type Field = 'name' | 'bank' | 'branch' | 'last4' | 'debitDate' | 'amount' | 'otpShared' | 'clickedLink' | 'reportedAt';

export interface CaseData {
  name?: string;
  nameHi?: string;
  bank?: string;
  bankHi?: string;
  branch?: string;
  branchHi?: string;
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
}

export type MachineEvent =
  | { type: 'start' }
  | { type: 'resume' }
  | { type: 'heard'; text: string }
  | { type: 'silence' };

export type Turn = {
  say: Say[];
  /** The transcript held a secret (OTP/PIN/card) and must not be shown or stored. */
  redact?: boolean;
};
