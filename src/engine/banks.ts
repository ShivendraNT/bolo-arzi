// Banks a caller may name. Each language pack gives every bank its spoken name and aliases;
// the Latin aliases here are accepted in every language (callers often say "SBI" in English).
export const BANKS = [
  { id: 'sbi', en: 'State Bank of India', latin: ['sbi', 'state bank', 'state bank of india'] },
  { id: 'pnb', en: 'Punjab National Bank', latin: ['pnb', 'punjab national', 'punjab national bank'] },
  { id: 'bob', en: 'Bank of Baroda', latin: ['baroda', 'bob', 'bank of baroda'] },
  { id: 'canara', en: 'Canara Bank', latin: ['canara'] },
  { id: 'union', en: 'Union Bank of India', latin: ['union bank', 'union bank of india'] },
  { id: 'central', en: 'Central Bank of India', latin: ['central bank', 'central bank of india'] },
  { id: 'iob', en: 'Indian Overseas Bank', latin: ['iob', 'overseas', 'indian overseas bank'] },
  { id: 'indian', en: 'Indian Bank', latin: ['indian bank'] },
  { id: 'boi', en: 'Bank of India', latin: ['bank of india'] },
  { id: 'uco', en: 'UCO Bank', latin: ['uco'] },
  { id: 'bom', en: 'Bank of Maharashtra', latin: ['bank of maharashtra'] },
  { id: 'psb', en: 'Punjab & Sind Bank', latin: ['punjab and sind', 'punjab sind', 'punjab & sind'] },
  { id: 'ippb', en: 'India Post Payments Bank', latin: ['post office', 'india post', 'ippb'] },
  { id: 'airtel', en: 'Airtel Payments Bank', latin: ['airtel'] },
  { id: 'hdfc', en: 'HDFC Bank', latin: ['hdfc'] },
  { id: 'icici', en: 'ICICI Bank', latin: ['icici'] },
  { id: 'axis', en: 'Axis Bank', latin: ['axis'] },
  { id: 'kotak', en: 'Kotak Mahindra Bank', latin: ['kotak'] },
  { id: 'idbi', en: 'IDBI Bank', latin: ['idbi'] },
  { id: 'yes', en: 'Yes Bank', latin: ['yes bank'] },
  { id: 'bandhan', en: 'Bandhan Bank', latin: ['bandhan'] },
  { id: 'federal', en: 'Federal Bank', latin: ['federal bank'] },
  { id: 'sib', en: 'South Indian Bank', latin: ['south indian bank'] },
  { id: 'karnataka', en: 'Karnataka Bank', latin: ['karnataka bank'] },
  { id: 'kvb', en: 'Karur Vysya Bank', latin: ['karur vysya', 'kvb'] },
  { id: 'tmb', en: 'Tamilnad Mercantile Bank', latin: ['tamilnad mercantile', 'tmb'] },
  { id: 'cub', en: 'City Union Bank', latin: ['city union', 'city union bank'] },
] as const;

export type BankId = (typeof BANKS)[number]['id'];
export const BANK_IDS = BANKS.map((b) => b.id) as BankId[];
export const bankEn = (id: BankId) => BANKS.find((b) => b.id === id)!.en;
