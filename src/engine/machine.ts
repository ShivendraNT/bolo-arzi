// The whole phone call as a pure state machine: text in, spoken lines out. It decides what to ask
// next and enforces every safety rule, in every language. Understanding comes from the language
// pack's rules and, when a model is available, from the AI layer (ev.ai), whose facts are only
// accepted for the question just asked. No audio, no network, no DOM, so every path is unit-tested.
import { BANKS, bankEn, type BankId } from './banks';
import { daysAgo, toISODate } from './dates';
import { buildLetter, type LetterUnit } from './letter';
import { EN } from './lang/en';
import { HI } from './lang/hi';
import type { LangPack } from './lang/types';
import { digitsInPairs, digitsSpoken, parser, type Parser } from './parse';
import { norm } from './text';
import { caseTimeline } from './timeline';
import type { CaseData, Field, MachineEvent, MachineState, Say, Step, Turn, Understood } from './types';

export type MachineOptions = { now?: () => Date; rng?: () => number; state?: MachineState; pack?: LangPack; lang?: string };

export function freshState(lang = 'hi'): MachineState {
  return { lang, step: 'complaint', data: {}, attempts: 0, silences: 0, fallback: 0, line: 0, confirmed: [], paused: false, events: 0 };
}

const bankIdOf = (en: string) => BANKS.find((b) => b.en === en)?.id as BankId | undefined;

export class Machine {
  s: MachineState;
  readonly L: LangPack;
  private P: Parser;
  private now: () => Date;
  private rng: () => number;

  constructor(opts: MachineOptions = {}) {
    this.L = opts.pack ?? HI;
    this.s = opts.state ? structuredClone(opts.state) : freshState(opts.lang ?? this.L.code);
    this.P = parser(this.L);
    this.now = opts.now ?? (() => new Date());
    this.rng = opts.rng ?? Math.random;
  }

  /** The pack is the caller's own language (its rules understand her); otherwise the AI layer does. */
  private get own() {
    return this.L.code === this.s.lang;
  }

  get done() {
    return this.s.step === 'done' || this.s.step === 'unsupported';
  }
  get data(): CaseData {
    return this.s.data;
  }
  get letterDate(): string {
    return this.s.letterDate ?? toISODate(this.now());
  }
  get letter(): LetterUnit[] {
    return buildLetter(this.s.data, this.letterDate, this.L);
  }
  get timeline() {
    return caseTimeline(this.s.data, this.letterDate);
  }
  get stepLabel(): Say {
    return { text: this.L.steps[this.s.step], en: EN.steps[this.s.step] };
  }
  /** How long to wait for speech before treating it as silence. */
  get listenMs() {
    return this.s.step === 'complaint' ? 12000 : 6000;
  }
  /** The step expects a yes/no answer (UI shows a yes/no hint). */
  get expectsYesNo() {
    const st = this.s.step;
    return st === 'urgent' || st.startsWith('screen') || st.endsWith('_confirm') || st === 'final' || (this.s.attempts >= 2 && (st === 'bank' || st === 'debitDate'));
  }
  /** Secret check for any text (also used on the live transcript). */
  secret(text: string, partial = false) {
    return this.P.secret(text, { allowLongDigits: this.s.step === 'last4', partial });
  }

  /** One line in the call's pack and its English subtitle; names are given in the caller's script. */
  private t(f: (p: LangPack, v: { name?: string; bank?: string; branch?: string }) => string): Say {
    const d = this.s.data;
    return {
      text: f(this.L, { name: d.nameLoc ?? d.name, bank: d.bankLoc ?? d.bank, branch: d.branchLoc ?? d.branch }),
      en: f(EN, { name: d.name, bank: d.bank, branch: d.branch }),
    };
  }

  handle(ev: MachineEvent): Turn {
    this.s.events++;
    if (ev.type === 'start') return { say: [this.t((p) => p.say.greeting)] };
    if (ev.type === 'resume') {
      this.s.paused = false;
      this.s.attempts = 0;
      this.s.silences = 0;
      return { say: [this.t((p) => p.say.resume(p.steps[this.s.step])), this.prompt()] };
    }
    if (ev.type === 'silence' || !ev.text.trim()) {
      this.s.silences++;
      if (this.s.silences >= 3) {
        this.s.paused = true;
        this.s.silences = 0;
        return { say: [this.t((p) => p.say.noVoice)] };
      }
      return { say: [this.prompt()] };
    }
    this.s.silences = 0;
    // Safety runs before any understanding, so a secret never reaches the AI or the screen.
    if (this.secret(ev.text)) return { say: [this.t((p) => p.say.secretWarning), this.prompt()], redact: true };
    return this.heard(ev.text, ev.ai);
  }

  /** The question for the current step. */
  prompt(): Say {
    const d = this.s.data;
    switch (this.s.step) {
      case 'complaint':
        return this.t((p) => p.say.ask.complaint);
      case 'urgent':
        return this.t((p) => p.say.ask.urgent);
      case 'screen':
        return this.t((p) => p.say.ask.screen);
      case 'screen_otp':
        return this.t((p) => p.say.ask.screenOtp);
      case 'screen_link':
        return this.t((p) => p.say.ask.screenLink);
      case 'name':
        return this.t((p) => p.say.ask.name);
      case 'bank':
        if (this.s.attempts >= 2) return this.bankFallback();
        return this.t((p, v) => p.say.ask.bank(v.name));
      case 'branch':
        return this.t((p, v) => p.say.ask.branch(v.bank));
      case 'last4':
        return this.t((p) => p.say.ask.last4);
      case 'last4_confirm':
        return this.t((p) => p.say.ask.last4Confirm(digitsInPairs(d.last4!, p)));
      case 'debitDate':
        if (this.s.attempts >= 2) {
          const i = Math.min(this.s.fallback, 2);
          return this.t((p) => p.say.ask.dateFallback(p.relDay[i]));
        }
        return this.t((p) => p.say.ask.debitDate);
      case 'debitDate_confirm': {
        const rel = daysAgo(d.debitDate!, this.now());
        const year = d.debitDate!.slice(0, 4);
        const other = Number(year) !== this.now().getFullYear(); // never let a wrong year pass unheard
        return this.t((p) => p.say.ask.debitDateConfirm(p.date(d.debitDate!) + (other ? ` ${year}` : ''), rel === null ? '' : p.relDay[rel]));
      }
      case 'amount':
        if (this.s.attempts >= 2) return this.t((p) => p.say.ask.amountDigits);
        return this.t((p) => p.say.ask.amount);
      case 'amount_confirm':
        return this.t((p) => p.say.ask.amountConfirm(p.numberWords(d.amount!)));
      case 'readback':
        return this.unitSay(this.s.line);
      case 'correction':
        return this.t((p) => p.say.ask.correction);
      case 'final':
        return this.t((p) => p.say.ask.final);
      default:
        return this.t((p) => p.say.ask.bye);
    }
  }

  private unitSay(i: number): Say {
    const u = this.letter[i];
    return { text: u.text, en: u.en.replace(/\n+/g, ' '), letter: true };
  }

  private bankFallback(): Say {
    const id = this.L.fallbackBanks[this.s.fallback];
    return this.t((p) => p.say.ask.bankFallback(p.banks[id].name));
  }

  private go(step: Step, pre: Say[] = []): Turn {
    this.s.step = step;
    this.s.attempts = 0;
    this.s.fallback = 0;
    return { say: [...pre, this.prompt()] };
  }

  /** The next thing still needed for the letter. Facts given early (an amount in the complaint,
   *  a branch with the bank) are not asked again; numbers are always read back for a yes. */
  private advance(pre: Say[] = []): Turn {
    const d = this.s.data;
    const c = this.s.confirmed;
    if (!d.name) return this.go('name', pre);
    if (!d.bank && !c.includes('bank')) return this.go('bank', pre);
    if (!d.branch) return this.go('branch', pre);
    if (!d.last4) return this.go('last4', pre);
    if (!c.includes('last4')) return this.go('last4_confirm', pre);
    if (!d.debitDate) return this.go('debitDate', pre);
    if (!c.includes('debitDate')) return this.go('debitDate_confirm', pre);
    if (d.amount == null) return this.go('amount', pre);
    if (!c.includes('amount')) return this.go('amount_confirm', pre);
    this.s.letterDate = toISODate(this.now());
    this.s.line = 0;
    return this.go('readback', [...pre, this.t((p) => p.say.reply.readbackIntro)]);
  }

  /** Ask a number again after she said it was wrong. The second time, ask the slower way (yes/no for the
   *  date, digit by digit for the amount), so a misheard number cannot loop forever. */
  private redo(step: 'last4' | 'debitDate' | 'amount', pre: Say[]): Turn {
    const again = (this.s.redo ??= []).includes(step);
    if (!again) this.s.redo.push(step);
    this.s.step = step;
    this.s.attempts = again && step !== 'last4' ? 2 : 0;
    this.s.fallback = 0;
    return { say: [...pre, this.prompt()] };
  }

  private confirm(...f: Field[]) {
    for (const x of f) if (!this.s.confirmed.includes(x)) this.s.confirmed.push(x);
  }

  private unclear(): Turn {
    this.s.attempts++;
    if (this.s.attempts === 1) return { say: [this.t((p) => p.say.sorry)] };
    if (this.s.attempts === 2) {
      const st = this.s.step;
      if (st === 'bank' || st === 'debitDate' || st === 'amount') return { say: [this.prompt()] };
      if (this.expectsYesNo) return { say: [this.t((p) => p.say.reply.justYesNo)] };
      return { say: [this.t((p) => p.say.reply.speakSlowly)] };
    }
    this.s.paused = true;
    this.s.attempts = 0;
    return { say: [this.t((p) => p.say.noisy)] };
  }

  // ---------- understanding ----------
  // In her own language: the pack's rules first, the AI's facts for what they missed. In any other language
  // the rules only know English, so the AI comes first (rules would read "8 ஆயிரம்" as 8, or "correct இல்ல" as yes).
  private pick<T>(rule: T | null | undefined, ai: T | null | undefined): T | null {
    return (this.own ? (rule ?? ai) : (ai ?? rule)) ?? null;
  }

  // In her own language the pack's rules strip filler words best; the AI gives the English spelling.
  // In other languages only the AI understands her, so its spelling in her script is used, unless it
  // is clearly more than a name (models sometimes copy the whole answer: "my name is Lakshmi").
  private name(text: string, ai?: Understood) {
    return this.named(this.P.isBareYesNo(text) ? null : this.P.name(text), ai?.facts.name, ai?.facts.nameLocal);
  }
  private place(text: string, ai?: Understood) {
    return this.named(this.P.isBareYesNo(text) ? null : this.P.place(text), ai?.facts.branch, ai?.facts.branchLocal);
  }
  private named(r: { loc: string; en: string } | null, en?: string, local?: string) {
    if (!en) return this.own ? r : null;
    const words = (s: string) => s.trim().split(/\s+/).length;
    const loc = local && words(local) <= words(en) + 1 ? local : undefined;
    return { loc: this.own ? (r?.loc ?? loc ?? en) : (loc ?? en), en };
  }
  private bank(text: string, ai?: Understood) {
    // "एसबीआई नहीं, पीएनबी में है" / "Not SBI, it is PNB": the bank after (or, in English, around) the negation
    const r = this.P.bank(this.P.correctionPart(text)) ?? this.P.bank(text);
    const id = ai?.facts.bank ? bankIdOf(ai.facts.bank) : undefined;
    const fromAi = id ? { en: bankEn(id), loc: this.L.banks[id].name } : null;
    return this.pick(r && { en: r.en, loc: r.loc }, fromAi);
  }
  private amount(text: string, ai?: Understood, digitByDigit = false): number | null {
    const r = digitByDigit ? Number(this.P.digits(text) || NaN) : this.P.amount(text);
    return this.pick(r != null && Number.isFinite(r) ? r : null, ai?.facts.amount);
  }
  private date(text: string, ai?: Understood): string | null {
    // A model can resolve "yesterday" to the wrong year; a date more than about a year back is not taken from it.
    const fromAi = ai?.facts.debitDate && ai.facts.debitDate >= toISODate(new Date(this.now().getTime() - 400 * 86400000)) ? ai.facts.debitDate : null;
    return this.pick(this.P.date(text, this.now()), fromAi);
  }
  private yesNo(text: string, ai?: Understood) {
    return this.pick(this.P.yesNo(text), ai?.answer);
  }
  /** A branch said with the bank ("SBI, Lakshmi Nagar") is kept, so it is not asked again, but only if
   *  she really said it: models sometimes invent facts, so it must appear in her words. */
  private volunteeredBranch(text: string, ai?: Understood) {
    const f = ai?.facts;
    if (!f?.branch || !f.branchLocal || this.s.data.branch || !norm(text).includes(norm(f.branchLocal))) return;
    [this.s.data.branch, this.s.data.branchLoc] = [f.branch, f.branchLocal];
  }

  private heard(text: string, ai?: Understood): Turn {
    const d = this.s.data;
    const yn = this.yesNo(text, ai);
    const now = this.now();
    const L = this.L;
    switch (this.s.step) {
      case 'complaint': {
        // After "I can only write letters about money taken without permission. Did that happen?", a yes is a yes.
        const saidYes = this.s.attempts > 0 && yn === 'yes';
        const kind = this.P.complaint(text) === 'unauthorised_debit' || saidYes ? 'unauthorised_debit' : (ai?.facts.complaint ?? 'other');
        if (kind !== 'unauthorised_debit') {
          this.s.attempts++;
          if (this.s.attempts >= 2) {
            this.s.step = 'unsupported';
            return { say: [this.t((p) => p.say.reply.unsupported)] };
          }
          return { say: [this.t((p) => p.say.reply.unsupportedAsk)] };
        }
        const amount = this.amount(text, ai);
        if (amount && amount >= 10) d.amount = amount;
        const date = this.date(text, ai);
        if (date && date <= toISODate(now)) d.debitDate = date;
        return this.go('urgent', [this.t((p) => p.say.reply.understood)]);
      }
      case 'urgent':
        if (yn === 'yes') {
          d.reportedAt = now.toISOString();
          this.confirm('reportedAt');
          return this.go('screen', [this.t((p) => p.say.reply.urgentYes)]);
        }
        if (yn === 'no') {
          d.reportedAt = null;
          this.confirm('reportedAt');
          return this.go('screen', [this.t((p) => p.say.reply.urgentNo)]);
        }
        return this.unclear();
      case 'screen': {
        // Two questions in one: never let an answer about one of them decide the other.
        const f = ai?.facts;
        // The AI's yes/no and its facts disagree (a "no" but "OTP shared"): ask again, one at a time.
        const contradicts = (yn === 'no' && (f?.otpShared || f?.clickedLink)) || (yn === 'yes' && f?.otpShared === false && f?.clickedLink === false);
        if (contradicts) return this.go('screen_otp', [this.t((p) => p.say.reply.oneAtATime)]);
        const otp = this.P.mentionsOtp(text) || f?.otpShared !== undefined;
        const link = this.P.mentionsLink(text) || f?.clickedLink !== undefined;
        if (otp && link) {
          const o = f?.otpShared ?? this.saysYesAbout(text, (c) => this.P.mentionsOtp(c));
          const l = f?.clickedLink ?? this.saysYesAbout(text, (c) => this.P.mentionsLink(c));
          if (o !== null && l !== null && (o === l || !this.own || f)) {
            [d.otpShared, d.clickedLink] = [o, l];
            this.confirm('otpShared', 'clickedLink');
            return this.advance([this.t((p) => (o || l ? p.say.reply.dontWorry : p.say.reply.screenClean))]);
          }
          return this.go('screen_otp', [this.t((p) => p.say.reply.oneAtATime)]);
        }
        if (otp && (f?.otpShared !== undefined || yn)) {
          d.otpShared = f?.otpShared ?? yn === 'yes';
          this.confirm('otpShared');
          return this.go('screen_link');
        }
        if (link && (f?.clickedLink !== undefined || yn)) {
          d.clickedLink = f?.clickedLink ?? yn === 'yes';
          this.confirm('clickedLink');
          return this.go('screen_otp');
        }
        if (yn === 'no') {
          d.otpShared = false;
          d.clickedLink = false;
          this.confirm('otpShared', 'clickedLink');
          return this.advance([this.t((p) => p.say.reply.screenClean)]);
        }
        if (yn === 'yes') return this.go('screen_otp', [this.t((p) => p.say.reply.dontWorry)]);
        return this.unclear();
      }
      case 'screen_otp':
        if (!yn) return this.unclear();
        d.otpShared = yn === 'yes';
        this.confirm('otpShared');
        return this.s.confirmed.includes('clickedLink') ? this.advance() : this.go('screen_link');
      case 'screen_link':
        if (!yn) return this.unclear();
        d.clickedLink = yn === 'yes';
        this.confirm('clickedLink');
        return this.s.confirmed.includes('otpShared') ? this.advance() : this.go('screen_otp');
      case 'name': {
        const n = this.name(text, ai);
        if (!n) return this.unclear();
        [d.name, d.nameLoc] = [n.en, n.loc];
        this.confirm('name');
        return this.advance();
      }
      case 'bank': {
        const b = this.bank(text, ai);
        if (b) return this.setBank(b, text, ai);
        if (this.s.attempts >= 2 && yn) {
          if (yn === 'yes') {
            const id = L.fallbackBanks[this.s.fallback];
            return this.setBank({ en: bankEn(id), loc: L.banks[id].name });
          }
          this.s.fallback++;
          if (this.s.fallback >= L.fallbackBanks.length) {
            this.confirm('bank'); // left blank on purpose; asked no more
            return this.advance([this.t((p) => p.say.reply.bankBlank)]);
          }
          return { say: [this.prompt()] };
        }
        return this.unclear();
      }
      case 'branch': {
        const p = this.place(text, ai);
        if (!p) return this.unclear();
        [d.branch, d.branchLoc] = [p.en, p.loc];
        this.confirm('branch');
        return this.advance();
      }
      case 'last4': {
        let digits = this.P.digits(text);
        if (digits.length < 4 && ai?.facts.last4) digits = ai.facts.last4;
        if (digits.length < 4) return this.unclear();
        d.last4 = digits.slice(-4);
        const pre = digits.length > 4 ? [this.t((p) => p.say.reply.last4Trimmed)] : [];
        return this.go('last4_confirm', pre);
      }
      case 'last4_confirm': {
        // "No, 4272": a new value is a correction, read back again for a yes
        const fix = this.correctionOf('last4', text, ai);
        if (fix) {
          d.last4 = String(fix);
          return { say: [this.t((p) => p.say.reply.okay), this.prompt()] };
        }
        if (yn === 'yes') {
          this.confirm('last4');
          return this.advance();
        }
        if (yn === 'no') {
          d.last4 = undefined;
          return this.redo('last4', [this.t((p) => p.say.reply.last4Again)]);
        }
        return this.unclear();
      }
      case 'debitDate': {
        let date: string | null = null;
        if (this.s.attempts >= 2 && yn) {
          if (yn === 'yes') date = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - this.s.fallback));
          else {
            this.s.fallback++;
            if (this.s.fallback >= 3) {
              this.s.fallback = 0;
              this.s.attempts = 0;
              return { say: [this.t((p) => p.say.reply.dateExample)] };
            }
            return { say: [this.prompt()] };
          }
        } else date = this.date(text, ai);
        if (!date) return this.unclear();
        if (date > toISODate(now)) return { say: [this.t((p) => p.say.reply.dateFuture)] };
        d.debitDate = date;
        return this.go('debitDate_confirm');
      }
      case 'debitDate_confirm': {
        // "No, last night": a new date is a correction, read back again for a yes
        const fix = this.correctionOf('debitDate', text, ai);
        if (fix) {
          d.debitDate = String(fix);
          return { say: [this.t((p) => p.say.reply.okay), this.prompt()] };
        }
        if (yn === 'yes') {
          this.confirm('debitDate');
          return this.advance();
        }
        if (yn === 'no') {
          d.debitDate = undefined;
          return this.redo('debitDate', [this.t((p) => p.say.reply.okay)]);
        }
        return this.unclear();
      }
      case 'amount': {
        const a = this.amount(text, ai, this.s.attempts >= 2);
        if (a === 0) return { say: [this.t((p) => p.say.reply.amountZero)] };
        if (!a || !Number.isFinite(a)) return this.unclear();
        d.amount = a;
        return this.go('amount_confirm');
      }
      case 'amount_confirm': {
        // "No, nine thousand": a new amount is a correction, read back again for a yes
        const fix = this.correctionOf('amount', text, ai);
        if (fix) {
          d.amount = Number(fix);
          return { say: [this.t((p) => p.say.reply.okay), this.prompt()] };
        }
        if (yn === 'yes') {
          this.confirm('amount');
          return this.advance();
        }
        if (yn === 'no') {
          d.amount = undefined;
          return this.redo('amount', [this.t((p) => p.say.reply.okay)]);
        }
        return this.unclear();
      }
      case 'readback': {
        if (this.P.isYesAlone(text)) return this.nextLine();
        if (this.applyCorrection(text, ai)) return this.reread();
        if (yn === 'no') return this.go('correction');
        if (yn === 'yes') return this.nextLine();
        this.s.attempts++;
        if (this.s.attempts >= 3) {
          this.s.paused = true;
          this.s.attempts = 0;
          return { say: [this.t((p) => p.say.noisy)] };
        }
        return { say: [this.t((p) => p.say.reply.readbackSorry)] };
      }
      case 'correction':
        if (this.applyCorrection(text, ai)) return this.reread();
        if (this.P.isYesAlone(text) || (!this.own && ai?.answer === 'yes')) return this.nextLine();
        this.s.attempts++;
        if (this.s.attempts >= 2) return this.nextLine([this.t((p) => p.say.reply.keepLine)]);
        return { say: [this.t((p) => p.say.reply.correctionSorry)] };
      case 'final':
        // Only a bare yes finalises. Offline rules check that exactly; for other languages the AI is told
        // a yes with any condition is not a yes, and a long answer is never taken as one.
        if (this.P.isYesAlone(text) || (!this.own && ai?.answer === 'yes' && text.trim().split(/\s+/).length <= 4)) return this.approve();
        if (yn === 'no') {
          this.s.line = 0;
          return this.go('readback', [this.t((p) => p.say.reply.finalAgain)]);
        }
        return { say: [this.t((p) => p.say.reply.finalJustYes)] };
      default:
        return { say: [this.prompt()] };
    }
  }

  private setBank(b: { en: string; loc: string }, text = '', ai?: Understood): Turn {
    [this.s.data.bank, this.s.data.bankLoc] = [b.en, b.loc];
    this.confirm('bank');
    this.volunteeredBranch(text, ai);
    return this.advance();
  }

  private nextLine(pre: Say[] = []): Turn {
    this.s.line++;
    if (this.s.line >= this.letter.length) return this.go('final', pre);
    this.s.step = 'readback';
    this.s.attempts = 0;
    return { say: [...pre, this.unitSay(this.s.line)] };
  }

  private reread(): Turn {
    this.s.step = 'readback';
    this.s.attempts = 0;
    return { say: [this.t((p) => p.say.reply.changed), this.unitSay(this.s.line)] };
  }

  /** A different value said while confirming a number ("29 November, right?" "No, last night"), or null. */
  private correctionOf(field: 'last4' | 'debitDate' | 'amount', text: string, ai?: Understood): string | number | null {
    const d = this.s.data;
    const now = this.now();
    if (field === 'last4') {
      const digits = this.P.digits(this.P.correctionPart(text));
      const v = this.pick(digits.length >= 4 ? digits.slice(-4) : null, ai?.facts.last4);
      return v && v !== d.last4 ? v : null;
    }
    if (field === 'debitDate') {
      const v = this.date(this.P.correctionPart(text), ai) ?? this.date(text, ai);
      return v && v !== d.debitDate && v <= toISODate(now) ? v : null;
    }
    // an amount needs money words, or the AI's reading: "हाँ, 1930 पर भी बताया" is not an amount
    if (!this.P.mentionsMoney(text) && ai?.facts.amount == null) return null;
    const v = this.pick(this.P.amount(this.P.correctionPart(text)), ai?.facts.amount);
    return v && v > 0 && v !== d.amount ? v : null;
  }

  /** Yes or no for one thing in an answer about two: "OTP नहीं बताया पर लिंक दबाया" -> link: yes, OTP: no.
   *  Naming the thing without a no means yes ("लिंक दबाया था"). */
  private saysYesAbout(text: string, about: (s: string) => boolean): boolean | null {
    const clause = this.P.clauseAbout(text, about);
    if (!clause) return null;
    return this.P.yesNo(clause) !== 'no';
  }

  /** Apply a spoken correction to the fields of the line just read. */
  private applyCorrection(text: string, ai?: Understood): boolean {
    const d = this.s.data;
    const now = this.now();
    const P = this.P;
    const clean = P.correctionPart(text);
    const f = ai?.facts ?? {};
    const unit = this.letter[this.s.line];
    let changed = false;
    let dateChanged = false;
    for (const field of unit.fields) {
      if (field === 'bank') {
        if (P.mentionsBranch(text) && !f.bank) continue; // "नहीं, ब्रांच सेंट्रल मार्केट वाली है" is about the branch
        const b = this.bank(clean, f.bank ? ai : undefined);
        if (b && b.en !== d.bank) {
          [d.bank, d.bankLoc] = [b.en, b.loc];
          changed = true;
        }
      } else if (field === 'branch' && (P.mentionsBranch(text) || f.branch)) {
        const p = f.branch ? this.place(clean, ai) : P.place(clean);
        if (p && p.en !== d.branch) {
          [d.branch, d.branchLoc] = [p.en, p.loc];
          changed = true;
        }
      } else if (field === 'name' && (P.mentionsName(text) || f.name)) {
        const p = f.name ? this.name(clean, ai) : P.name(clean);
        if (p && p.en !== d.name) {
          [d.name, d.nameLoc] = [p.en, p.loc];
          changed = true;
        }
      } else if (field === 'last4') {
        const digits = P.digits(clean).length >= 4 ? P.digits(clean) : (f.last4 ?? '');
        if (digits.length >= 4 && digits.slice(-4) !== d.last4) {
          d.last4 = digits.slice(-4);
          changed = true;
        }
      } else if (field === 'debitDate') {
        const date = P.date(clean, now) ?? P.date(text, now) ?? f.debitDate ?? null;
        if (date && date <= toISODate(now) && date !== d.debitDate) {
          d.debitDate = date;
          changed = dateChanged = true;
        }
      } else if (field === 'amount') {
        if (dateChanged && !P.mentionsMoney(text) && f.amount == null) continue;
        // a number alone is not an amount ("मैंने 1930 पर भी बता दिया"): it must be said as money, or understood so by the AI
        if (!P.mentionsMoney(text) && f.amount == null) continue;
        // The new value is the one that differs from the old: "8,000 nahi, 9,000" or "8,500, not 8,000".
        const candidates = P.numbersIn(text).filter((n) => n > 0 && n !== d.amount);
        const a = P.amount(clean) !== d.amount ? P.amount(clean) : (candidates.at(-1) ?? f.amount ?? null);
        if (a && a > 0 && a !== d.amount) {
          d.amount = a;
          changed = true;
        }
      } else if (field === 'otpShared' && (P.mentionsOtp(text) || f.otpShared !== undefined)) {
        const told = f.otpShared ?? this.saysYesAbout(text, (c) => P.mentionsOtp(c)) ?? true;
        if (told !== d.otpShared) {
          d.otpShared = told;
          changed = true;
        }
      } else if (field === 'clickedLink' && (P.mentionsLink(text) || f.clickedLink !== undefined)) {
        const clicked = f.clickedLink ?? this.saysYesAbout(text, (c) => P.mentionsLink(c)) ?? true;
        if (clicked !== d.clickedLink) {
          d.clickedLink = clicked;
          changed = true;
        }
      }
    }
    return changed;
  }

  private approve(): Turn {
    const now = this.now();
    this.s.approvedAt = now.toISOString();
    this.s.printCode = String(100000 + Math.floor(this.rng() * 900000));
    this.s.step = 'done';
    const t = this.timeline;
    const code = this.s.printCode;
    const L = this.L;
    const say: Say[] = [
      { text: L.say.approve.code(digitsSpoken(code, L)), en: EN.say.approve.code(`${code.slice(0, 3)} ${code.slice(3)}`) },
      this.t((p) => p.say.approve.howToPrint),
      this.s.data.otpShared ? this.t((p) => p.say.approve.otpNext) : this.t((p) => p.say.approve.creditBy(p.date(t.creditDue))),
      this.t((p) => p.say.approve.noPromise(t.onTime === true)),
    ];
    return { say };
  }
}
