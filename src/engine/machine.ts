// The whole phone call as a pure state machine: text in, spoken lines out.
// No audio, no network, no DOM, so every path is unit-tested.
import {
  containsSecret, correctionPart, digitsInPairs, digitsSpoken, hindiNumberWords, isBareYesNo, isYesAlone, norm,
  parseAmount, parseDigits, parseYesNo,
} from './hindi';
import {
  FALLBACK_BANKS, classifyComplaint, dateEn, dateHi, parseBank, parseDate, parseName, parsePlace, relativeDayHi, toISODate,
} from './words';
import { buildLetter, type LetterUnit } from './letter';
import { caseTimeline } from './timeline';
import type { CaseData, Field, MachineEvent, MachineState, Say, Step, Turn } from './types';

export const GREETING: Say = {
  hi: 'नमस्ते, यह बोलो अर्ज़ी है। हम कभी OTP, PIN या पैसा नहीं माँगते। हिंदी या भोजपुरी में बताइए, क्या हुआ?',
  en: 'Namaste, this is Bolo Arzi. We never ask for an OTP, PIN or money. Tell me in Hindi or Bhojpuri, what happened?',
};
const SORRY: Say = { hi: 'माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए।', en: 'Sorry, I did not understand. Please say it again.' };
const NOISY: Say = {
  hi: 'शायद आसपास शोर है। किसी शांत जगह से फिर कॉल कीजिए। आपकी बात सेव है।',
  en: 'It may be noisy around you. Call again from a quieter place. Your progress is saved.',
};
const NO_VOICE: Say = {
  hi: 'आवाज़ नहीं आ रही। आपकी बात सेव है, बाद में फिर कॉल कीजिए।',
  en: 'I cannot hear you. Your progress is saved; please call again later.',
};
export const SECRET_WARNING: Say = {
  hi: 'रुकिए! यह किसी को मत बताइए, हमें भी नहीं। हम कभी OTP, PIN या कार्ड नंबर नहीं माँगते।',
  en: 'Stop! Do not tell this to anyone, not even us. We never ask for an OTP, PIN or card number.',
};

export const STEP_LABEL: Record<Step, { hi: string; en: string }> = {
  complaint: { hi: 'शिकायत', en: 'Your problem' },
  urgent: { hi: 'ज़रूरी कदम', en: 'Urgent steps' },
  screen: { hi: 'सुरक्षा सवाल', en: 'Safety questions' },
  screen_otp: { hi: 'सुरक्षा सवाल', en: 'Safety questions' },
  screen_link: { hi: 'सुरक्षा सवाल', en: 'Safety questions' },
  name: { hi: 'नाम', en: 'Name' },
  bank: { hi: 'बैंक', en: 'Bank' },
  branch: { hi: 'शाखा', en: 'Branch' },
  last4: { hi: 'खाते के आख़िरी चार अंक', en: 'Account (last 4 digits)' },
  last4_confirm: { hi: 'खाते के आख़िरी चार अंक', en: 'Account (last 4 digits)' },
  debitDate: { hi: 'तारीख़', en: 'Date of debit' },
  debitDate_confirm: { hi: 'तारीख़', en: 'Date of debit' },
  amount: { hi: 'रकम', en: 'Amount' },
  amount_confirm: { hi: 'रकम', en: 'Amount' },
  readback: { hi: 'अर्ज़ी पढ़कर सुनाना', en: 'Letter read-back' },
  correction: { hi: 'सुधार', en: 'Correction' },
  final: { hi: 'पक्का करना', en: 'Approval' },
  done: { hi: 'शिकायत फ़ाइल', en: 'Complaint file' },
  unsupported: { hi: 'अभी उपलब्ध नहीं', en: 'Not supported yet' },
};

const MONEY_WORDS = /(रुपय|रुपए|रूपय|रूपए|रुपिया|हजार|सौ|लाख|rupee|rs|hazar|hazaar)/;

export type MachineOptions = { now?: () => Date; rng?: () => number; state?: MachineState };

export function freshState(): MachineState {
  return { step: 'complaint', data: {}, attempts: 0, silences: 0, fallback: 0, line: 0, confirmed: [], paused: false, events: 0 };
}

export class Machine {
  s: MachineState;
  private now: () => Date;
  private rng: () => number;

  constructor(opts: MachineOptions = {}) {
    this.s = opts.state ? structuredClone(opts.state) : freshState();
    this.now = opts.now ?? (() => new Date());
    this.rng = opts.rng ?? Math.random;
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
    return buildLetter(this.s.data, this.letterDate);
  }
  get timeline() {
    return caseTimeline(this.s.data, this.letterDate);
  }
  /** How long to wait for speech before treating it as silence. */
  get listenMs() {
    return this.s.step === 'complaint' ? 12000 : 6000;
  }
  /** The step expects a yes/no answer (UI shows हाँ / ना hints). */
  get expectsYesNo() {
    const st = this.s.step;
    return st === 'urgent' || st.startsWith('screen') || st.endsWith('_confirm') || st === 'final' || (this.s.attempts >= 2 && (st === 'bank' || st === 'debitDate'));
  }

  handle(ev: MachineEvent): Turn {
    this.s.events++;
    if (ev.type === 'start') return { say: [GREETING] };
    if (ev.type === 'resume') {
      this.s.paused = false;
      this.s.attempts = 0;
      this.s.silences = 0;
      const label = STEP_LABEL[this.s.step];
      return {
        say: [{ hi: `पिछली बार हम ${label.hi} तक पहुँचे थे। वहीं से आगे बढ़ते हैं।`, en: `Last time we reached "${label.en}". Let us continue from there.` }, this.prompt()],
      };
    }
    if (ev.type === 'silence' || !ev.text.trim()) {
      this.s.silences++;
      if (this.s.silences >= 3) {
        this.s.paused = true;
        this.s.silences = 0;
        return { say: [NO_VOICE] };
      }
      return { say: [this.prompt()] };
    }
    this.s.silences = 0;
    if (containsSecret(ev.text, { allowLongDigits: this.s.step === 'last4' })) {
      return { say: [SECRET_WARNING, this.prompt()], redact: true };
    }
    return this.heard(ev.text);
  }

  /** The question for the current step. */
  prompt(): Say {
    const d = this.s.data;
    switch (this.s.step) {
      case 'complaint':
        return { hi: 'बताइए, क्या हुआ?', en: 'Tell me, what happened?' };
      case 'urgent':
        return {
          hi: 'सबसे पहले 1930 पर कॉल कीजिए, और बैंक को बताइए। क्या बैंक को बता दिया?',
          en: 'First, call 1930 and tell your bank. Have you told the bank?',
        };
      case 'screen':
        return { hi: 'क्या किसी को OTP या PIN बताया, या कोई लिंक दबाया?', en: 'Did you share an OTP or PIN with anyone, or click on a link?' };
      case 'screen_otp':
        return { hi: 'क्या आपने किसी को OTP या PIN बताया था?', en: 'Did you share an OTP or PIN?' };
      case 'screen_link':
        return { hi: 'क्या आपने कोई लिंक दबाया था?', en: 'Did you click on a link?' };
      case 'name':
        return { hi: 'आपका पूरा नाम क्या है?', en: 'What is your full name?' };
      case 'bank':
        if (this.s.attempts >= 2) return this.bankFallback();
        return {
          hi: `${d.nameHi ? d.nameHi + ' जी, ' : ''}आपका खाता किस बैंक में है?`,
          en: `${d.name ? d.name + ', w' : 'W'}hich bank is your account in?`,
        };
      case 'branch':
        return { hi: `${d.bankHi ? d.bankHi + '। ' : ''}किस शाखा में? जगह बताइए।`, en: `${d.bank ? d.bank + '. ' : ''}Which branch? Say the place.` };
      case 'last4':
        return { hi: 'खाते के सिर्फ़ आख़िरी चार अंक बताइए, पूरा नंबर नहीं।', en: 'Tell me only the last four digits of the account, not the full number.' };
      case 'last4_confirm':
        return { hi: `${digitsInPairs(d.last4!)}। सही है?`, en: `${d.last4!.slice(0, 2)} ${d.last4!.slice(2)}. Is that right?` };
      case 'debitDate':
        if (this.s.attempts >= 2) return this.dateFallback();
        return { hi: 'पैसा किस दिन कटा?', en: 'On which day was the money taken?' };
      case 'debitDate_confirm': {
        const rel = relativeDayHi(d.debitDate!, this.now());
        return { hi: `${dateHi(d.debitDate!)}${rel ? ', ' + rel : ''}। सही है?`, en: `${dateEn(d.debitDate!)}. Is that right?` };
      }
      case 'amount':
        if (this.s.attempts >= 2) return { hi: 'रकम एक-एक अंक बोलिए, जैसे आठ, शून्य, शून्य, शून्य।', en: 'Say the amount digit by digit, like 8, 0, 0, 0.' };
        return { hi: 'कितने रुपये कटे?', en: 'How many rupees were taken?' };
      case 'amount_confirm':
        return { hi: `${hindiNumberWords(d.amount!)} रुपये। सही है?`, en: `Rs. ${d.amount!.toLocaleString('en-IN')}. Is that right?` };
      case 'readback':
        return this.unitSay(this.s.line);
      case 'correction':
        return { hi: 'क्या बदलना है? सही बात बोलिए।', en: 'What should change? Say the correct detail.' };
      case 'final':
        return {
          hi: 'पूरी अर्ज़ी हो गई। नीचे आपके अँगूठे या साइन की जगह है। क्या मैं इसे पक्का कर दूँ?',
          en: 'That is the whole letter. There is space for your thumbprint or signature at the bottom. Shall I make it final?',
        };
      default:
        return { hi: 'धन्यवाद। आप फ़ोन रख सकते हैं।', en: 'Thank you. You can hang up now.' };
    }
  }

  private unitSay(i: number): Say {
    const u = this.letter[i];
    return { hi: u.hi, en: u.en.replace(/\n+/g, ' ') };
  }

  private bankFallback(): Say {
    const b = FALLBACK_BANKS[this.s.fallback];
    return { hi: `क्या बैंक ${b.hi} है?`, en: `Is the bank ${b.en}?` };
  }

  private dateFallback(): Say {
    const opts = [
      ['आज', 'today'],
      ['कल', 'yesterday'],
      ['परसों', 'the day before yesterday'],
    ];
    const [hi, en] = opts[this.s.fallback] ?? opts[0];
    return { hi: `क्या पैसा ${hi} कटा?`, en: `Was the money taken ${en}?` };
  }

  private go(step: Step, pre: Say[] = []): Turn {
    this.s.step = step;
    this.s.attempts = 0;
    this.s.fallback = 0;
    return { say: [...pre, this.prompt()] };
  }

  private confirm(...f: Field[]) {
    for (const x of f) if (!this.s.confirmed.includes(x)) this.s.confirmed.push(x);
  }

  private unclear(): Turn {
    this.s.attempts++;
    if (this.s.attempts === 1) return { say: [SORRY] };
    if (this.s.attempts === 2) {
      const st = this.s.step;
      if (st === 'bank' || st === 'debitDate' || st === 'amount') return { say: [this.prompt()] };
      if (this.expectsYesNo) return { say: [{ hi: "बस 'हाँ' या 'ना' बोलिए।", en: 'Just say yes or no.' }] };
      return { say: [{ hi: 'धीरे और साफ़ बोलिए।', en: 'Please speak slowly and clearly.' }] };
    }
    this.s.paused = true;
    this.s.attempts = 0;
    return { say: [NOISY] };
  }

  private heard(text: string): Turn {
    const d = this.s.data;
    const yn = parseYesNo(text);
    const now = this.now();
    switch (this.s.step) {
      case 'complaint': {
        if (classifyComplaint(text) !== 'unauthorised_debit') {
          this.s.attempts++;
          if (this.s.attempts >= 2) {
            this.s.step = 'unsupported';
            return {
              say: [{ hi: 'अभी मैं सिर्फ़ बिना अनुमति कटे पैसों की अर्ज़ी लिख सकती हूँ। बाकी अर्ज़ियाँ जल्द आएँगी। धन्यवाद।', en: 'For now I can only write letters about money taken without permission. Other letters are coming soon. Thank you.' }],
            };
          }
          return {
            say: [{ hi: 'माफ़ कीजिए, अभी मैं सिर्फ़ बिना अनुमति कटे पैसों की अर्ज़ी लिख सकती हूँ। क्या आपके खाते से ऐसे पैसे कटे हैं?', en: 'Sorry, for now I can only write letters about money taken from your account without permission. Did that happen?' }],
          };
        }
        const amount = parseAmount(text);
        if (amount && amount >= 10) d.amount = amount;
        const date = parseDate(text, now);
        if (date && date <= toISODate(now)) d.debitDate = date;
        return this.go('urgent', [{ hi: 'समझ गई। आपके खाते से बिना अनुमति पैसे कटे हैं।', en: 'Understood. Money was taken from your account without your permission.' }]);
      }
      case 'urgent':
        if (yn === 'yes') {
          d.reportedAt = now.toISOString();
          this.confirm('reportedAt');
          return this.go('screen', [{ hi: 'अच्छा किया। मैंने समय लिख लिया।', en: 'Well done. I have noted the time.' }]);
        }
        if (yn === 'no') {
          d.reportedAt = null;
          this.confirm('reportedAt');
          return this.go('screen', [{ hi: 'ठीक है। इस कॉल के बाद 1930 और बैंक को ज़रूर बताइए।', en: 'Okay. After this call, be sure to tell 1930 and your bank.' }]);
        }
        return this.unclear();
      case 'screen':
        // A mixed answer ("OTP नहीं बताया पर लिंक दबाया") must never become "neither": ask one at a time.
        if (/(लिंक|link)/.test(norm(text)) && /(otp|ओटीपी|पिन|pin|पर|लेकिन|मगर|but)/.test(norm(text))) {
          return this.go('screen_otp', [{ hi: 'ठीक है, एक-एक करके पूछती हूँ।', en: 'Okay, let me ask one at a time.' }]);
        }
        if (yn === 'no') {
          d.otpShared = false;
          d.clickedLink = false;
          this.confirm('otpShared', 'clickedLink');
          return this.go('name');
        }
        if (yn === 'yes') return this.go('screen_otp', [{ hi: 'घबराइए मत, यह आपकी गलती नहीं है।', en: 'Do not worry, this is not your fault.' }]);
        return this.unclear();
      case 'screen_otp':
        if (!yn) return this.unclear();
        d.otpShared = yn === 'yes';
        this.confirm('otpShared');
        return this.go('screen_link');
      case 'screen_link':
        if (!yn) return this.unclear();
        d.clickedLink = yn === 'yes';
        this.confirm('clickedLink');
        return this.go('name');
      case 'name': {
        const n = isBareYesNo(text) ? null : parseName(text);
        if (!n) return this.unclear();
        d.name = n.en;
        d.nameHi = n.hi;
        this.confirm('name');
        return this.go('bank');
      }
      case 'bank': {
        const b = parseBank(text);
        if (b) return this.setBank(b);
        if (this.s.attempts >= 2) {
          if (yn === 'yes') return this.setBank(FALLBACK_BANKS[this.s.fallback]);
          if (yn === 'no') {
            this.s.fallback++;
            if (this.s.fallback >= FALLBACK_BANKS.length) {
              return this.go('branch', [{ hi: 'ठीक है, बैंक का नाम अर्ज़ी में खाली छोड़ देते हैं।', en: 'Okay, we will leave the bank name blank in the letter.' }]);
            }
            return { say: [this.prompt()] };
          }
        }
        return this.unclear();
      }
      case 'branch': {
        const p = isBareYesNo(text) ? null : parsePlace(text);
        if (!p) return this.unclear();
        d.branch = p.en;
        d.branchHi = p.hi;
        this.confirm('branch');
        return this.go('last4');
      }
      case 'last4': {
        const digits = parseDigits(text);
        if (digits.length < 4) return this.unclear();
        d.last4 = digits.slice(-4);
        const pre: Say[] = digits.length > 4 ? [{ hi: 'सिर्फ़ आख़िरी चार अंक रखे हैं, बाकी मिटा दिए।', en: 'I kept only the last four digits and deleted the rest.' }] : [];
        return this.go('last4_confirm', pre);
      }
      case 'last4_confirm':
        if (yn === 'yes') {
          this.confirm('last4');
          return d.debitDate ? this.go('debitDate_confirm') : this.go('debitDate');
        }
        if (yn === 'no') {
          d.last4 = undefined;
          return this.go('last4', [{ hi: 'ठीक है, फिर से बोलिए।', en: 'Okay, say it again.' }]);
        }
        return this.unclear();
      case 'debitDate': {
        let date: string | null = null;
        if (this.s.attempts >= 2 && yn) {
          if (yn === 'yes') date = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - this.s.fallback));
          else {
            this.s.fallback++;
            if (this.s.fallback >= 3) {
              this.s.fallback = 0;
              this.s.attempts = 0;
              return { say: [{ hi: 'कोई बात नहीं। तारीख़ बोलिए, जैसे अट्ठाईस नवंबर।', en: 'No problem. Say the date, like 28 November.' }] };
            }
            return { say: [this.prompt()] };
          }
        } else date = parseDate(text, now);
        if (!date) return this.unclear();
        if (date > toISODate(now)) return { say: [{ hi: 'यह तारीख़ आगे की है। पैसा किस दिन कटा?', en: 'That date is in the future. On which day was the money taken?' }] };
        d.debitDate = date;
        return this.go('debitDate_confirm');
      }
      case 'debitDate_confirm':
        if (yn === 'yes') {
          this.confirm('debitDate');
          return d.amount ? this.go('amount_confirm') : this.go('amount');
        }
        if (yn === 'no') {
          d.debitDate = undefined;
          return this.go('debitDate', [{ hi: 'ठीक है।', en: 'Okay.' }]);
        }
        return this.unclear();
      case 'amount': {
        const a = this.s.attempts >= 2 ? Number(parseDigits(text) || NaN) : parseAmount(text);
        if (a === 0) return { say: [{ hi: 'रकम शून्य नहीं हो सकती। कितने रुपये कटे?', en: 'The amount cannot be zero. How many rupees were taken?' }] };
        if (!a || !Number.isFinite(a)) return this.unclear();
        d.amount = a;
        return this.go('amount_confirm');
      }
      case 'amount_confirm':
        if (yn === 'yes') {
          this.confirm('amount');
          this.s.letterDate = toISODate(now);
          this.s.line = 0;
          return this.go('readback', [
            { hi: "अर्ज़ी तैयार है। एक-एक लाइन सुनिए। ठीक हो तो 'ठीक' बोलिए, नहीं तो सही बात बोलिए।", en: 'Your letter is ready. Listen line by line. Say "theek" if it is right, or say the correct detail.' },
          ]);
        }
        if (yn === 'no') {
          d.amount = undefined;
          return this.go('amount', [{ hi: 'ठीक है।', en: 'Okay.' }]);
        }
        return this.unclear();
      case 'readback': {
        if (isYesAlone(text)) return this.nextLine();
        if (this.applyCorrection(text)) return this.reread();
        if (yn === 'no') return this.go('correction');
        if (yn === 'yes') return this.nextLine();
        this.s.attempts++;
        if (this.s.attempts >= 3) {
          this.s.paused = true;
          this.s.attempts = 0;
          return { say: [NOISY] };
        }
        return { say: [{ hi: "माफ़ कीजिए, समझ नहीं आया। लाइन ठीक हो तो 'ठीक' बोलिए, नहीं तो सही बात बोलिए।", en: 'Sorry, I did not understand. Say "theek" if the line is right, or say the correct detail.' }] };
      }
      case 'correction':
        if (this.applyCorrection(text)) return this.reread();
        if (isYesAlone(text)) return this.nextLine();
        this.s.attempts++;
        if (this.s.attempts >= 2) return this.nextLine([{ hi: 'ठीक है, यह लाइन ऐसे ही रखते हैं।', en: 'Okay, we will keep this line as it is.' }]);
        return { say: [{ hi: 'माफ़ कीजिए, समझ नहीं आया। जो गलत है, उसकी सही बात बोलिए।', en: 'Sorry, I did not understand. Say the correct detail.' }] };
      case 'final':
        if (isYesAlone(text)) return this.approve();
        if (yn === 'no') {
          this.s.line = 0;
          return this.go('readback', [{ hi: 'ठीक है, फिर से शुरू से पढ़ती हूँ।', en: 'Okay, I will read it again from the start.' }]);
        }
        return { say: [{ hi: "पक्का करने के लिए सिर्फ़ 'हाँ' बोलिए।", en: 'To make it final, just say "haan".' }] };
      default:
        return { say: [this.prompt()] };
    }
  }

  private setBank(b: { en: string; hi: string }): Turn {
    this.s.data.bank = b.en;
    this.s.data.bankHi = b.hi;
    this.confirm('bank');
    return this.go('branch');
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
    return { say: [{ hi: 'ठीक है, बदल दिया।', en: 'Okay, changed.' }, this.unitSay(this.s.line)] };
  }

  /** Apply a spoken correction to the fields of the line just read. */
  private applyCorrection(text: string): boolean {
    const d = this.s.data;
    const now = this.now();
    const n = norm(text);
    const clean = correctionPart(text);
    const unit = this.letter[this.s.line];
    let changed = false;
    let dateChanged = false;
    for (const f of unit.fields) {
      if (f === 'bank') {
        const b = parseBank(clean);
        if (b && b.en !== d.bank) {
          d.bank = b.en;
          d.bankHi = b.hi;
          changed = true;
        }
      } else if (f === 'branch' && /(शाखा|ब्रांच|branch)/.test(n)) {
        const p = parsePlace(clean);
        if (p && p.en !== d.branch) {
          d.branch = p.en;
          d.branchHi = p.hi;
          changed = true;
        }
      } else if (f === 'name' && /(नाम|name)/.test(n)) {
        const p = parseName(clean);
        if (p && p.en !== d.name) {
          d.name = p.en;
          d.nameHi = p.hi;
          changed = true;
        }
      } else if (f === 'last4') {
        const digits = parseDigits(clean);
        if (digits.length >= 4 && digits.slice(-4) !== d.last4) {
          d.last4 = digits.slice(-4);
          changed = true;
        }
      } else if (f === 'debitDate') {
        const date = parseDate(clean, now) ?? parseDate(text, now);
        if (date && date <= toISODate(now) && date !== d.debitDate) {
          d.debitDate = date;
          changed = dateChanged = true;
        }
      } else if (f === 'amount') {
        if (dateChanged && !MONEY_WORDS.test(n)) continue;
        if (!MONEY_WORDS.test(n) && !/\d{3,}/.test(n)) continue;
        const a = parseAmount(clean);
        if (a && a > 0 && a !== d.amount) {
          d.amount = a;
          changed = true;
        }
      } else if (f === 'otpShared' && /(otp|ओटीपी|पिन|pin)/.test(n)) {
        const told = parseYesNo(text) !== 'no';
        if (told !== d.otpShared) {
          d.otpShared = told;
          changed = true;
        }
      } else if (f === 'clickedLink' && /(लिंक|link)/.test(n)) {
        const clicked = parseYesNo(text) !== 'no';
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
    const say: Say[] = [
      { hi: `अर्ज़ी पक्की हो गई। प्रिंट कोड है: ${digitsSpoken(this.s.printCode)}।`, en: `Your letter is final. Print code: ${this.s.printCode.slice(0, 3)} ${this.s.printCode.slice(3)}.` },
      { hi: 'यह कोड किसी भी प्रिंट दुकान या CSC पर बताइए, फिर अँगूठा या साइन लगाकर बैंक में दीजिए।', en: 'Give this code at any print shop or CSC, then add your thumbprint or signature and give it to the bank.' },
    ];
    if (this.s.data.otpShared) {
      say.push({ hi: 'बैंक जाँच करेगा। तीस दिन में हल न हो, तो RBI लोकपाल के पास जाइए।', en: 'The bank will investigate. If it is not resolved in 30 days, go to the RBI Ombudsman.' });
    } else {
      say.push({
        hi: `बैंक को ${dateHi(t.creditDue)} तक पैसा लौटाना चाहिए। तीस दिन में हल न हो, तो RBI लोकपाल के पास जाइए।`,
        en: `The bank should credit the money within 10 working days, by ${dateEn(t.creditDue)}. If it is not resolved in 30 days, go to the RBI Ombudsman.`,
      });
    }
    say.push({
      hi: `पैसा लौटने का वादा हम नहीं कर सकते, पर आपकी अर्ज़ी सही${t.onTime ? ' और समय पर' : ''} है। धन्यवाद।`,
      en: `We cannot promise the money will come back, but your letter is correct${t.onTime ? ' and on time' : ''}. Thank you.`,
    });
    return { say };
  }
}
