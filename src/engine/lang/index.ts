// The languages a caller can choose. Languages with a pack also work offline (on-device rules);
// the rest are understood and spoken by the AI layer from the English master lines.
import { EN } from './en';
import { HI } from './hi';
import type { LangPack } from './types';

export type Language = { code: string; name: string; nameEn: string; bcp47: string; rtl?: boolean; pack?: LangPack };

// Ordered by number of speakers in India (Census 2011).
export const LANGUAGES: Language[] = [
  { code: 'hi', name: 'हिन्दी', nameEn: 'Hindi', bcp47: 'hi-IN', pack: HI },
  { code: 'bn', name: 'বাংলা', nameEn: 'Bengali', bcp47: 'bn-IN' },
  { code: 'mr', name: 'मराठी', nameEn: 'Marathi', bcp47: 'mr-IN' },
  { code: 'te', name: 'తెలుగు', nameEn: 'Telugu', bcp47: 'te-IN' },
  { code: 'ta', name: 'தமிழ்', nameEn: 'Tamil', bcp47: 'ta-IN' },
  { code: 'gu', name: 'ગુજરાતી', nameEn: 'Gujarati', bcp47: 'gu-IN' },
  { code: 'ur', name: 'اردو', nameEn: 'Urdu', bcp47: 'ur-IN', rtl: true },
  { code: 'kn', name: 'ಕನ್ನಡ', nameEn: 'Kannada', bcp47: 'kn-IN' },
  { code: 'or', name: 'ଓଡ଼ିଆ', nameEn: 'Odia', bcp47: 'or-IN' },
  { code: 'ml', name: 'മലയാളം', nameEn: 'Malayalam', bcp47: 'ml-IN' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', nameEn: 'Punjabi', bcp47: 'pa-IN' },
  { code: 'en', name: 'English', nameEn: 'English', bcp47: 'en-IN', pack: EN },
];

export const languageOf = (code: string | null | undefined) => LANGUAGES.find((l) => l.code === code);

/** English master lines for languages without a pack. Numbers stay as digits, so the voice reads them
 *  in the caller's language and code can check the AI kept every one. */
export const MASTER: LangPack = { ...EN, numberWords: (n) => Math.round(n).toLocaleString('en-IN') };

/** The pack that drives a call in this language. */
export const packFor = (code: string): LangPack => languageOf(code)?.pack ?? MASTER;
