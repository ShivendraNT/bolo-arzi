"""A live call in Tamil through the AI layer, with a simulated microphone.
No Tamil rules exist in the app: the model understands her, code checks every answer, and the
machine decides the flow. Needs a server with a model configured (LLM_* in .env).
Run: python3 e2e/test_ai_call.py [base_url]
"""
import sys, json, time
from datetime import date, timedelta
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000/"

FAKE = """
window.__heard = %s;
class FakeRec {
  start() {
    setTimeout(() => {
      const t = window.__heard.shift();
      if (t === undefined) { this.onerror && this.onerror({ error: 'no-speech' }); return this.onend && this.onend(); }
      const res = [[{ transcript: t }]]; res[0].isFinal = true;
      this.onresult && this.onresult({ resultIndex: 0, results: res });
      this.onend && this.onend();
    }, 30);
  }
  abort() {} stop() {}
}
window.webkitSpeechRecognition = FakeRec;
window.SpeechRecognition = FakeRec;
window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 100);
window.speechSynthesis.cancel = () => {};
HTMLMediaElement.prototype.play = function () { setTimeout(() => this.onended && this.onended(), 100); return Promise.resolve(); };
"""

CALL = [
    "என் அக்கவுண்ட்ல இருந்து எட்டாயிரம் ரூபாய் போயிடுச்சு, நான் எடுக்கவே இல்ல",
    "ஆமா, பேங்க்ல சொல்லிட்டேன்",
    "இல்லம்மா, யாருக்கும் சொல்லல, எந்த லிங்கும் தொடல",
    "என் பேரு லட்சுமி",
    "இந்தியன் பேங்க், மதுரை கிளை",
    "நாலு ரெண்டு ஏழு ஒண்ணு",
    "ஆமா",
    "நேத்து ராத்திரி",
    "ஆமா",
    "ஆமா",
    "சரி", "சரி", "சரி", "சரி", "சரி", "சரி",
    "ஆமா",
]

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    ctx.add_init_script(FAKE % json.dumps(CALL, ensure_ascii=False))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    spoken = []
    page.on("request", lambda r: r.url.endswith("/api/tts") and spoken.append(json.loads(r.post_data)["text"]))
    t0 = time.time()
    page.goto(BASE + "?lang=ta")
    expect(page.get_by_test_id("call")).to_be_enabled(timeout=10000)
    page.get_by_test_id("call").click()
    try:
        expect(page.get_by_test_id("stamp")).to_be_visible(timeout=600000)
    finally:
        page.screenshot(path="e2e/shots/ai-tamil-call.png", full_page=True)
        print(f"{time.time() - t0:.0f}s, {len(spoken)} lines spoken; first three:")
        for s in spoken[:3]:
            print("  ", s)
    y = date.today() - timedelta(days=1)  # she said "last night"
    for unit, text in [("to", "Indian Bank"), ("to", "Madurai"), ("who", "4271"), ("what", "Rs. 8,000"), ("what", f"{y.day} {y.strftime('%B')}")]:
        expect(page.locator(f'[data-unit="{unit}"]')).to_contain_text(text)
    assert not errors, errors
    tamil = [s for s in spoken if any("஀" <= c <= "௿" for c in s)]
    assert len(tamil) >= len(spoken) - 1, f"lines not in Tamil: {[s for s in spoken if s not in tamil]}"
    print("AI CALL OK: Tamil call understood and spoken by the AI layer, letter correct")
    b.close()
