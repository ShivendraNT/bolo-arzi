// Sunita's sample call. Each line is what Chrome's hi-IN recogniser would return.
// Her voice is simulated; the demo date is fixed so the pre-recorded audio matches.
export const SAMPLE_START = new Date(2026, 10, 29, 9, 12, 0); // Sun 29 Nov 2026, 9:12 am

/** Deterministic clock for the sample call: 15 seconds per event. */
export function sampleClock() {
  let ticks = 0;
  return () => new Date(SAMPLE_START.getTime() + ticks++ * 15000);
}

/** Fixed randomness so the sample print code is always 472915. */
export const sampleRng = () => 0.414350001;

export const SAMPLE_SCRIPT: string[] = [
  'हमरा खाता से आठ हजार कट गइल, हम ना निकालनी। रात में मैसेज आइल।',
  'हाँ, बैंक में फोन कर दिहनी।',
  'ना, केहू के कुछ ना बतवनी।',
  'सुनीता देवी',
  'स्टेट बैंक',
  'लक्ष्मी नगर',
  'पता ना, पासबुक देखत बानी',
  'चार दो सात एक',
  'हाँ',
  'आज सुबह',
  'हाँ',
  'हाँ, सही बा',
  'ठीक',
  'ठीक बा',
  'पइसा कल रात कटल रहे, आज ना',
  'हाँ, अब ठीक बा',
  'ठीक',
  'सही',
  'ठीक बा',
  'हाँ, पक्का कर दीं',
];
