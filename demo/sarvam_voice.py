"""Voices the demo video with Sarvam Bulbul v3 (the app itself uses free edge-tts voices).
The key comes from SARVAM_API_KEY in bolo-arzi/.env (git-ignored); it is never printed or stored here.
Credit rules: every line is generated once; no retries; the first error stops everything.

  python demo/sarvam_voice.py test <out_dir>                      two test lines (bot + caller)
  python demo/sarvam_voice.py line <lang> <speaker> <out.mp3> <text>   one line
"""
import base64, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def key():
    if os.environ.get("SARVAM_API_KEY"):
        return os.environ["SARVAM_API_KEY"]
    for line in open(os.path.join(HERE, "..", ".env"), encoding="utf-8"):
        if line.startswith("SARVAM_API_KEY="):
            return line.split("=", 1)[1].strip()
    sys.exit("SARVAM_API_KEY is not set in .env")


def say(text, lang, speaker, out):
    """One request, one mp3. Raises on any error (the caller stops)."""
    from sarvamai import SarvamAI
    client = SarvamAI(api_subscription_key=key())
    r = client.text_to_speech.convert(
        text=text, language_code=lang, speaker=speaker, model="bulbul:v3",
        output_audio_codec="mp3", speech_sample_rate=24000,
    )
    audio = b"".join(base64.b64decode(a) for a in r.audios)
    if len(audio) < 1000:
        raise RuntimeError(f"tiny audio ({len(audio)} bytes) for: {text[:40]}")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "wb") as f:
        f.write(audio)
    return len(text)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        if cmd == "test":
            out = sys.argv[2]
            n = say("नमस्ते जी, मैं बोलो अर्ज़ी से बोल रही हूँ। पहले एक ज़रूरी बात: हम कभी भी OTP, PIN या पैसे नहीं माँगते। अब आराम से, अपने शब्दों में बताइए, क्या हुआ?",
                    "hi-IN", "ishita", os.path.join(out, "test-bot-ishita.mp3"))
            n += say("दीदी, हमरा खाता से आठ हजार रुपया कट गइल। हम त निकलबे ना कइनी… रात में मैसेज आइल।",
                     "hi-IN", "shubh", os.path.join(out, "test-caller-shubh.mp3"))
            print(f"2 test lines, {n} characters (about Rs {n * 3 / 1000:.2f})")
        elif cmd == "line":
            lang, speaker, out, text = sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
            print(say(text, lang, speaker, out), "characters")
        else:
            sys.exit(__doc__)
    except Exception as e:  # credit rule: no retries, stop and report
        sys.exit(f"STOPPED on error: {type(e).__name__}: {str(e)[:300]}")
