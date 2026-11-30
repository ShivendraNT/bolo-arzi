"""Re-voices the Hindi sample call with Sarvam Bulbul v3: bot = ishita, caller (Sunita) = priya.
Credit rules: a line that already has a raw Sarvam mp3 is never generated again; one request per line;
the first error stops everything (nothing in public/audio is replaced until every line exists).
Raw Sarvam files are kept outside the repo; the app gets the same post-processing as before (long pauses
trimmed; the caller through a phone line) under the same file names, plus a fresh manifest.

  python demo/voice_call.py [raw_dir]          (after: npx tsx demo/lines.mts > demo/lines.json)
"""
import json, os, shutil, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sarvam_voice import say

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Desktop/wispr/.work/sarvam/raw/hi")
TEST_GREETING = os.path.expanduser("~/Desktop/wispr/.work/sarvam/test/test-bot-ishita.mp3")
OUT = os.path.join(ROOT, "public", "audio", "hi")
SPEAKER = {"bot": "ishita", "user": "priya"}
PAUSE_CAP = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05:stop_periods=-1:stop_duration=0.3:stop_threshold=-50dB:stop_silence=0.2"
PHONE = ("aformat=channel_layouts=mono,highpass=f=300:poles=2,highpass=f=300:poles=2,lowpass=f=3400:poles=2,lowpass=f=3400:poles=2,"
         "equalizer=f=1700:t=q:w=1:g=3,acompressor=threshold=0.125:ratio=3:attack=5:release=60:makeup=2,volume=4dB,asoftclip=type=tanh:threshold=0.7,volume=-3dB,aresample=8000")

lines = json.load(open(os.path.join(HERE, "lines.json"), encoding="utf-8"))
os.makedirs(RAW, exist_ok=True)
spent = 0
for i, l in enumerate(lines):
    raw = os.path.join(RAW, f"{l['who']}-{l['key']}.mp3")
    if os.path.exists(raw):
        continue  # already voiced by Sarvam: never again
    if i == 0 and os.path.exists(TEST_GREETING):
        shutil.copy(TEST_GREETING, raw)  # the tested greeting, same text, same voice
        continue
    try:
        spent += say(l["text"], "hi-IN", SPEAKER[l["who"]], raw)
    except Exception as e:
        sys.exit(f"STOPPED at line {i + 1}/{len(lines)} ({l['text'][:40]}): {type(e).__name__}: {str(e)[:300]}\n{spent} characters used this run")
    print(f"\r{i + 1}/{len(lines)}", end="", flush=True)
print(f"\nall {len(lines)} lines voiced by Sarvam; {spent} characters used this run (about Rs {spent * 3 / 1000:.2f})")

# Replace the app's Hindi clips only now that every line exists.
for f in os.listdir(OUT):
    if f.endswith(".mp3") or f == "manifest.json":
        os.remove(os.path.join(OUT, f))
manifest = {}
for l in lines:
    name = f"{l['who']}-{l['key']}"
    src, dst = os.path.join(RAW, name + ".mp3"), os.path.join(OUT, name + ".mp3")
    af = PAUSE_CAP if l["who"] == "bot" else f"{PAUSE_CAP},{PHONE}"
    subprocess.check_call(["ffmpeg", "-loglevel", "error", "-y", "-i", src, "-af", f"{af},apad=pad_dur=0.05", "-ac", "1", "-b:a", "48k", dst])
    secs = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", dst]).decode())
    manifest[name] = {"file": f"audio/hi/{name}.mp3", "ms": round(secs * 1000)}
json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), separators=(",", ":"))
missing = [l["text"] for l in lines if f"{l['who']}-{l['key']}" not in manifest]
total = sum(c["ms"] for c in manifest.values()) / 1000
print(f"manifest: {len(manifest)} clips, {total:.1f} s of speech, missing: {missing}")
sys.exit(1 if missing else 0)
