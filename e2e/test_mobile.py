"""Phone checks on emulated devices, so the app is verified without a real phone:
Android = Pixel 7 in Chrome, iPhone = iPhone 14 in WebKit (Safari's engine).
Per device: the call screen fills the phone (no sideways scroll, 44 px touch targets), the app can be
installed (manifest, icons, iOS tags), the language picker, the sample call to the stamp with the screen
kept awake, the print page, and a live call through a fake microphone with server voice clips.
iOS plays audio only on an element first started inside a tap. Emulated WebKit does not enforce that
rule, so the test checks the fix itself: the tap that starts the call starts the shared audio element
(and speech synthesis), and every voice clip later plays on that same element, long after the tap.
Run:  uv run --with playwright python e2e/test_mobile.py [base_url] [android|iphone]
Once: uv run --with playwright python -m playwright install webkit
"""
import sys, os, json, struct
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000/"
SHOTS = os.path.join(os.path.dirname(__file__), "shots")
os.makedirs(SHOTS, exist_ok=True)


def wav(ms):
    """A silent 8 kHz WAV, standing in for the server's voice clips."""
    n = 8 * ms
    fmt = struct.pack("<IHHIIHH", 16, 1, 1, 8000, 8000, 1, 8)
    return b"RIFF" + struct.pack("<I", 36 + n) + b"WAVEfmt " + fmt + b"data" + struct.pack("<I", n) + bytes([128]) * n


CLIP = wav(250)

# Every page: a fake screen wake lock, and a record of every audio play(): which element, whether it
# ran inside a tap (transient user activation), and how it ended.
WATCH = """
window.__wake = { held: 0, asked: 0 };
try {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
    window.__wake.asked++; window.__wake.held++;
    const s = { released: false, release: async () => { if (!s.released) { s.released = true; window.__wake.held--; } } };
    return s;
  } } });
} catch (e) {}
window.__plays = [];
let elements = 0;
const realPlay = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function () {
  this.__id = this.__id || ++elements;
  const r = { el: this.__id, src: String(this.src).slice(0, 5), t: performance.now(), tap: !!(navigator.userActivation && navigator.userActivation.isActive) };
  window.__plays.push(r);
  const p = realPlay.call(this);
  p.then(() => { r.ok = true; }, (e) => { r.err = e.name; });
  return p;
};
"""

# The live call: a fake microphone that "hears" scripted Hindi lines (as in test_live_mock.py).
# Chrome has SpeechRecognition and webkitSpeechRecognition; Safari only the webkit one, so set both.
FAKE_MIC = """
window.__heard = %s;
class FakeRec {
  constructor() { this.lang = ''; }
  start() {
    setTimeout(() => {
      const t = window.__heard.shift();
      if (t === undefined || t === '') { this.onerror && this.onerror({ error: 'no-speech' }); return this.onend && this.onend(); }
      const res = [[{ transcript: t }]]; res[0].isFinal = true;
      this.onresult && this.onresult({ resultIndex: 0, results: res });
      this.onend && this.onend();
    }, 30);
  }
  abort() {} stop() {}
}
window.webkitSpeechRecognition = FakeRec;
window.SpeechRecognition = FakeRec;
window.__speaks = [];
// Patch the class, not the instance: WebKit may create window.speechSynthesis after this script runs.
const Synth = window.SpeechSynthesis || (window.speechSynthesis && window.speechSynthesis.constructor);
if (Synth) {
  Synth.prototype.speak = function (u) {
    window.__speaks.push({ text: u.text, tap: !!(navigator.userActivation && navigator.userActivation.isActive) });
    setTimeout(() => u.onend && u.onend(), 400);
  };
  Synth.prototype.cancel = function () {};
}
"""

CALL = [
    "मेरे खाते से साढ़े तीन हजार कट गए, मैंने नहीं निकाले",
    "हाँ",
    "मेरा ओटीपी चार पाँच छह सात आठ नौ है",  # secret: must be interrupted and hidden
    "नहीं",
    "रमेश कुमार",
    "पंजाब नेशनल बैंक",
    "शकरपुर",
    "1234567890124271",  # full account number: keep last four only
    "हाँ",
    "कल",
    "हाँ",
    "हाँ",
    "ठीक", "ठीक", "ठीक", "ठीक", "ठीक", "ठीक",
    "हाँ",
]

DEVICES = [
    # label, Playwright device, engine, Chrome channel
    ("android", "Pixel 7", "chromium", "chrome"),
    ("iphone", "iPhone 14", "webkit", None),
]


class Checks:
    def __init__(self, label):
        self.label, self.n = label, 0

    def ok(self, cond, msg):
        self.n += 1
        assert cond, f"{self.label}: {msg}"

    def expect(self, loc):
        self.n += 1
        return expect(loc)


def png_size(b):
    assert b[:8] == b"\x89PNG\r\n\x1a\n", "not a PNG"
    return struct.unpack(">II", b[16:24])


def no_sideways_scroll(c, page, where):
    sw, iw = page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    c.ok(sw <= iw, f"{where}: the page scrolls sideways ({sw} > {iw})")


def big_enough(c, loc, name):
    b = loc.bounding_box()
    c.ok(b is not None and b["width"] >= 44 and b["height"] >= 44, f"touch target {name} is smaller than 44 px: {b}")


def in_view(c, page, loc, name):
    b, vh = loc.bounding_box(), page.viewport_size["height"]
    c.ok(b is not None and b["y"] >= 0 and b["y"] + b["height"] <= vh, f"{name} is not on the first screen: {b}")


def run(p, label, device, engine, channel):
    c = Checks(label)
    dev = p.devices[device]
    bt = getattr(p, engine)
    browser = bt.launch(channel=channel) if channel else bt.launch()
    errors = []
    h = p.request.new_context().get(BASE + "api/health")
    ai = h.ok and h.json().get("ai", False)  # static hosting (GitHub Pages) has no server

    def new_page(init=""):
        ctx = browser.new_context(**dev)
        ctx.add_init_script(WATCH + init)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        return ctx, page

    # 1. Home: a full-screen call screen, no sideways scroll, big touch targets, installable.
    ctx, page = new_page()
    page.goto(BASE + "?lang=hi")
    c.expect(page.get_by_test_id("call")).to_be_visible()
    c.expect(page.get_by_text("Say your problem. Hear your application before you sign.")).to_be_visible()
    vw, vh = page.viewport_size["width"], page.viewport_size["height"]
    panel = page.locator('section[aria-label="Phone call"]').bounding_box()
    c.ok(panel["x"] == 0 and panel["y"] == 0 and panel["width"] == vw and panel["height"] >= vh - 1, f"call screen does not fill the phone: {panel} vs {vw}x{vh}")
    no_sideways_scroll(c, page, "home")
    in_view(c, page, page.get_by_test_id("call"), "the call button")
    big_enough(c, page.get_by_test_id("call"), "call")
    big_enough(c, page.get_by_test_id("sample"), "sample")
    for radio in page.get_by_test_id("languages").get_by_role("radio").all():
        big_enough(c, radio, radio.get_attribute("data-testid"))
    big_enough(c, page.get_by_role("button", name="Delete everything saved on this device"), "delete")
    big_enough(c, page.get_by_role("link", name="Print shop"), "print shop link")
    page.screenshot(path=f"{SHOTS}/{label}-1-home.png")
    page.screenshot(path=f"{SHOTS}/{label}-1-home-full.png", full_page=True)

    # Installable: manifest (relative URLs, so it also works under /bolo-arzi/), icons, iOS tags.
    murl = urljoin(page.url, page.locator('link[rel="manifest"]').get_attribute("href"))
    r = ctx.request.get(murl)
    c.ok(r.ok, f"manifest {murl}: {r.status}")
    man = json.loads(r.body())
    c.ok(man["display"] == "standalone" and man["short_name"] == "Bolo Arzi" and man["start_url"] == ".", f"manifest: {man}")
    c.ok(any(i.get("purpose") == "maskable" for i in man["icons"]), "no maskable icon")
    for icon in man["icons"]:
        ir = ctx.request.get(urljoin(murl, icon["src"]))
        c.ok(ir.ok and "%dx%d" % png_size(ir.body()) == icon["sizes"], f"icon {icon}")
    apple = ctx.request.get(urljoin(page.url, page.locator('link[rel="apple-touch-icon"]').get_attribute("href")))
    c.ok(apple.ok and png_size(apple.body()) == (180, 180), "apple-touch-icon")
    c.ok(page.locator('meta[name="apple-mobile-web-app-capable"]').get_attribute("content") == "yes", "apple-mobile-web-app-capable")
    c.ok("viewport-fit=cover" in page.locator('meta[name="viewport"]').get_attribute("content"), "viewport-fit=cover (safe areas)")
    if engine == "chromium":
        # Chrome's own verdict; Playwright pages are incognito, which is the only thing allowed to stop the install.
        cdp = ctx.new_cdp_session(page)
        c.ok(cdp.send("Page.getAppManifest").get("errors") == [], "Chrome found errors in the manifest")
        blockers = {e["errorId"] for e in cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]}
        c.ok(blockers <= {"in-incognito"}, f"Chrome says not installable: {blockers}")

    # 2. The language picker, by touch.
    page.get_by_test_id("lang-en").tap()
    c.expect(page.get_by_test_id("lang-en")).to_have_attribute("aria-checked", "true")
    c.expect(page.get_by_test_id("sample")).to_contain_text("Meera")
    page.get_by_test_id("lang-ta").tap()
    c.expect(page.get_by_test_id("lang-ta")).to_have_attribute("aria-checked", "true")
    if not ai:
        c.expect(page.get_by_test_id("call")).to_be_disabled()
        c.expect(page.get_by_test_id("call-note")).to_contain_text("Hindi and English work")
    page.get_by_test_id("lang-hi").tap()
    c.expect(page.get_by_test_id("call")).to_be_enabled()
    c.expect(page.get_by_test_id("sample")).to_contain_text("Sunita")
    no_sideways_scroll(c, page, "languages")
    page.screenshot(path=f"{SHOTS}/{label}-2-languages.png")

    # 3. The sample call to the stamp; the screen stays on during the call and is let go at the end.
    page.goto(BASE + "?demo=1&speed=25&lang=hi")
    c.expect(page.get_by_test_id("mode")).to_have_text("Sample call")
    page.wait_for_function("window.__wake.held === 1", timeout=10000)
    c.ok(True, "wake lock held during the call")
    c.expect(page.locator('[data-unit="what"]')).to_contain_text("8,000", timeout=30000)
    no_sideways_scroll(c, page, "mid-call")
    in_view(c, page, page.get_by_test_id("end"), "the end-call button")
    big_enough(c, page.get_by_test_id("end"), "end call")
    big_enough(c, page.get_by_test_id("see-letter"), "see the letter")
    page.screenshot(path=f"{SHOTS}/{label}-3-midcall.png")
    c.expect(page.get_by_test_id("stamp")).to_be_visible(timeout=60000)
    c.expect(page.get_by_test_id("stamp")).to_contain_text("472915")
    c.expect(page.get_by_test_id("timeline")).to_contain_text("10 December 2026")
    c.expect(page.get_by_test_id("open-print")).to_be_visible(timeout=30000)
    page.wait_for_function("window.__wake.held === 0 && window.__wake.asked >= 1", timeout=10000)
    c.ok(True, "wake lock released at the end")
    page.wait_for_timeout(600)  # the smooth scroll to the stamp
    page.screenshot(path=f"{SHOTS}/{label}-4-done.png")

    # 4. The print page.
    page.get_by_test_id("open-print").tap()
    c.expect(page.get_by_test_id("print")).to_be_visible()
    c.expect(page.get_by_text("Lakshmi Nagar Branch")).to_be_visible()
    no_sideways_scroll(c, page, "print page")
    big_enough(c, page.get_by_role("button", name="Find letter"), "find letter")
    big_enough(c, page.get_by_test_id("print"), "print")
    page.screenshot(path=f"{SHOTS}/{label}-5-print.png", full_page=True)
    ctx.close()

    # 5. A live call with a fake microphone and (faked) server voice clips.
    ctx, page = new_page(FAKE_MIC % json.dumps(CALL, ensure_ascii=False))
    page.route("**/api/health", lambda r: r.fulfill(json={"ok": True, "ai": False, "model": None, "voices": True}))
    page.route("**/api/tts", lambda r: r.fulfill(status=200, content_type="audio/wav", body=CLIP))
    page.goto(BASE + "?lang=hi")
    page.get_by_test_id("call").tap()
    c.expect(page.get_by_test_id("mode")).to_have_text("Live call")
    page.wait_for_function("window.__wake.held === 1", timeout=10000)
    c.expect(page.get_by_test_id("transcript")).to_contain_text("hidden for your safety", timeout=30000)
    c.expect(page.get_by_test_id("transcript")).to_contain_text("••••••••••••4271", timeout=60000)
    page.screenshot(path=f"{SHOTS}/{label}-6-live.png")
    c.expect(page.get_by_test_id("stamp")).to_be_visible(timeout=120000)
    c.expect(page.locator('[data-unit="what"]')).to_contain_text("Rs. 3,500")
    c.expect(page.locator('[data-unit="who"]')).to_contain_text("Ramesh Kumar")
    body = page.content()
    c.ok("456789" not in body and "12345678" not in body, "a secret leaked into the page")
    page.wait_for_function("window.__wake.held === 0", timeout=30000)
    plays = page.evaluate("window.__plays")
    clips = [x for x in plays if x["src"] == "blob:"]
    played = [x for x in clips if x.get("ok")]
    late = [x for x in played if x["t"] - plays[0]["t"] > 5000]  # past any browser's tap window (Chrome's is 5 s)
    c.ok(plays and plays[0]["tap"] and plays[0]["src"] == "data:", f"the tap did not start the audio element: {plays[:2]}")
    c.ok(all(x["el"] == plays[0]["el"] for x in clips), f"a clip played on an element the tap did not unlock: {plays}")
    c.ok(len(played) >= 10 and len(late) >= 5, f"the bot's voice clips did not play after the tap: {plays[:12]}")
    c.ok(not [x for x in plays if x.get("err") == "NotAllowedError"], f"audio refused: {plays}")
    speaks = page.evaluate("window.__speaks")
    c.ok(speaks and speaks[0]["tap"] and speaks[0]["text"] == "", f"speech synthesis was not started inside the tap: {speaks[:2]}")
    page.screenshot(path=f"{SHOTS}/{label}-7-live-done.png")
    ctx.close()

    browser.close()
    c.ok(not errors, f"page errors: {errors}")
    print(f"{label} ({device}, {engine}): {c.n} checks OK; {len(played)} voice clips played on the element unlocked by the tap, {len(late)} of them more than 5 s after the tap")


def main():
    with sync_playwright() as p:
        only = sys.argv[2:]  # optional: android / iphone
        ran = [d[1] for d in DEVICES if not only or d[0] in only]
        for d in DEVICES:
            if d[1] in ran:
                run(p, *d)
    print(f"MOBILE OK: home, install, languages, sample call, print page, live call ({' + '.join(ran)})")


if __name__ == "__main__":
    main()
