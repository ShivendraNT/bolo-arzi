"""Builds the edit for the Remotion video: which parts of the real recording to keep, when each line is
heard in the final cut (with its English subtitle), and the callouts. Copies the media into public/.
Usage: python3 demo/video/prepare.py   (after demo/record_demo.py; then npm run render in demo/video)"""
import json, os, shutil, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
PUB = os.path.join(HERE, "public")
FPS = 30
HOOK_S, OUTRO_S = 13.0, 18.5

lines = {f"{l['who']}-{l['key']}": l for l in json.load(open(os.path.join(ROOT, "demo", "lines.json"), encoding="utf-8"))}
manifest = json.load(open(os.path.join(ROOT, "public", "audio", "hi", "manifest.json"), encoding="utf-8"))

# When each line was heard in the recording (the browser logs every clip it plays).
tl = json.load(open(os.path.join(ROOT, "demo", "out", "timeline.json"), encoding="utf-8"))
vdur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", tl["video"]]).decode())
shift = (tl["t_end"] - tl["t0"]) / 1000 - vdur  # the video starts a moment after the page clock
seg = {"video": tl["video"], "vdur": vdur, "segs": []}
for e in tl["log"]:
    who = "bot" if e["kind"] == "bot" else "user"
    name = f"{who}-{e['key']}"
    seg["segs"].append({"name": name, "who": who, "start": (e["wall"] - tl["t0"]) / 1000 - shift, "dur": manifest[name]["ms"] / 1000})

S = seg["segs"]
assert len(S) == 52, f"expected the 52 spoken lines of the Hindi sample call, got {len(S)}"
start = lambda i: S[i]["start"]
end = lambda i: S[i]["start"] + S[i]["dur"]

# Parts of the real call to keep, by spoken line (first, last), cut in the pauses around them.
RANGES = [
    (0, 8),    # greeting, her complaint, 1930 first, the time noted, safety questions
    (15, 15),  # "only the last four digits"
    (18, 23),  # she reads her ATM PIN: stopped and hidden; the four digits, read back
    (30, 30),  # the letter is ready: read back line by line
    (35, 39),  # she corrects the date by voice; the line is read again
    (46, 48),  # approval with a bare yes: stamp, seal, print code
]
KEEP = [(start(0) - 1.3 if a == 0 else start(a) - 0.3, end(b) + 0.2) for a, b in RANGES]
KEEP.append((end(len(S) - 1) + 0.5, seg["vdur"] - 0.05))  # the print-shop page

# Sunita's Bhojpuri lines in English (the bot's subtitles come from the app's own English lines).
CALLER_EN = {
    "दीदी, हमरा खाता से आठ हजार रुपया कट गइल। हम त निकलबे ना कइनी… रात में मैसेज आइल।": "Didi, eight thousand rupees were cut from my account. I never took it out… a message came at night.",
    "हाँ हाँ, बैंक में फोन कर दिहनी।": "Yes, yes, I've called the bank.",
    "ना ना, केहू के कुछ ना बतवनी। ना ओटीपी, ना कवनो लिंक।": "No, no, I told nobody anything. No OTP, no link.",
    "हमार नाम सुनीता देवी ह।": "My name is Sunita Devi.",
    "स्टेट बैंक में खाता बा।": "My account is in State Bank.",
    "लक्ष्मी नगर वाली ब्रांच में।": "In the Lakshmi Nagar branch.",
    "उ… पता ना, पासबुक देखत बानी।": "Umm… I don't know, I'm looking at my passbook.",
    "हमार एटीएम के पिन चार पाँच छह सात बा… इहे चाहीं का?": "My ATM PIN is… [hidden for her safety]. Is that what you need?",
    "हाँ मिल गइल… चार दो सात एक।": "Yes, found it… four two seven one.",
    "हाँ, सही बा।": "Yes, that's right.",
    "आज सबेरे।": "This morning.",
    "हाँ।": "Yes.",
    "ठीक बा।": "That's right.",
    "हाँ, ठीक।": "Yes, right.",
    "अरे ना, पइसा त कल रात कटल रहे, आज ना।": "Oh no, the money was cut last night, not today.",
    "हाँ, अब ठीक बा।": "Yes, now it's right.",
    "हँ, सही बा।": "Yes, correct.",
    "ठीक।": "Fine.",
    "हाँ दीदी, पक्का कर दीं।": "Yes didi, make it final.",
}

# Callouts at key moments: (line, seconds after it starts, seconds shown, title, subtitle).
CALLOUTS = [
    (2, 0.6, 4.5, "₹8,000 understood", "from her Bhojpuri, no typing"),
    (18, 1.0, 5.5, "Secret number hidden", "never shown, stored, or sent to any AI"),
    (30, 0.3, 5.0, "Letter built from a fixed template", "then read back to her, line by line"),
    (36, 0.3, 4.5, "Corrected by voice", "29 November → 28 November"),
    (48, 0.2, 6.0, "Approved by voice", "stamped, sealed, print code 472915"),
]


def out_time(t):
    """Recording time -> time in the final video (None if cut)."""
    acc = HOOK_S
    for a, b in KEEP:
        if a <= t <= b:
            return acc + (t - a)
        acc += b - a
    return None


os.makedirs(os.path.join(PUB, "hi"), exist_ok=True)
shutil.copy(seg["video"], os.path.join(PUB, "call.webm"))
for f in os.listdir(os.path.join(ROOT, "public", "audio", "hi")):
    if f.endswith(".mp3"):
        shutil.copy(os.path.join(ROOT, "public", "audio", "hi", f), os.path.join(PUB, "hi", f))
for src, dst in (("hook", "hook"), ("outro-v2", "outro")):
    shutil.copy(os.path.expanduser(f"~/Desktop/wispr/.work/sarvam/raw/narrator/{src}.mp3"), os.path.join(PUB, f"{dst}.mp3"))

spoken, missing_en = [], []
for s in seg["segs"]:
    t = out_time(s["start"])
    if t is None:
        continue
    l = lines[s["name"]]
    en = CALLER_EN.get(l["text"]) if s["who"] == "user" else l.get("en")
    if not en:
        missing_en.append(l["text"])
    spoken.append({"who": s["who"], "file": f"hi/{s['name']}.mp3", "from": round(t * FPS), "frames": max(1, round(s["dur"] * FPS)), "en": en or ""})

cuts, acc = [], HOOK_S
for a, b in KEEP:
    cuts.append({"from": round(acc * FPS), "frames": round((b - a) * FPS), "trimBefore": round(a * FPS)})
    acc += b - a
callouts = [{"from": round(out_time(start(i) + o) * FPS), "frames": round(d * FPS), "title": ti, "sub": su} for i, o, d, ti, su in CALLOUTS]
total = round((acc + OUTRO_S) * FPS)
json.dump({"fps": FPS, "hook": round(HOOK_S * FPS), "outroFrom": round(acc * FPS), "total": total, "cuts": cuts, "spoken": spoken, "callouts": callouts},
          open(os.path.join(PUB, "data.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
assert total / FPS <= 175, f"too long: {total / FPS:.1f} s"
print(f"middle {acc - HOOK_S:.1f} s, total {total / FPS:.1f} s, {len(spoken)} lines heard, subtitles missing for: {missing_en}")
