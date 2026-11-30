"""Tests the LIVE call path (BrowserAdapter) with a simulated microphone.
Chrome's speech recogniser is replaced by a fake that "hears" scripted Hindi lines,
so the real driver loop, safety redaction, errors and resume are all exercised.
Run: python3 e2e/test_live_mock.py [base_url]
"""
import sys, json
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000/"

FAKE = """
window.__heard = %s;
window.__mode = %s;
class FakeRec {
  constructor() { this.lang = ''; }
  start() {
    setTimeout(() => {
      if (window.__mode === 'deny') return this.onerror && this.onerror({ error: 'not-allowed' });
      const t = window.__heard.shift();
      if (t === undefined || t === '') { this.onerror && this.onerror({ error: 'no-speech' }); return this.onend && this.onend(); }
      if (window.__mode === 'hang') {  // Chrome hears her word by word but never finalises (background noise)
        const words = t.split(' '); let i = 0;
        const tick = () => {
          const res = [[{ transcript: words.slice(0, ++i).join(' ') }]]; res[0].isFinal = false;
          this.onresult && this.onresult({ resultIndex: 0, results: res });
          if (i < words.length) setTimeout(tick, 250);
        };
        return tick();
      }
      const res = [[{ transcript: t }]]; res[0].isFinal = true;
      this.onresult && this.onresult({ resultIndex: 0, results: res });
      this.onend && this.onend();
    }, 30);
  }
  abort() {} stop() {}
}
window.webkitSpeechRecognition = FakeRec;
window.SpeechRecognition = FakeRec;
window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 400);
window.speechSynthesis.cancel = () => {};
"""

CALL = [
    "मेरे खाते से साढ़े तीन हजार कट गए, मैंने नहीं निकाले",
    "हाँ",
    "मेरा ओटीपी चार पाँच छह सात आठ नौ है",   # secret: must be interrupted and hidden
    "नहीं",
    "रमेश कुमार",
    "पंजाब नेशनल बैंक",
    "शकरपुर",
    "1234567890124271",                       # full account number: keep last four only
    "हाँ",
    "कल",
    "हाँ",
    "हाँ",
    "ठीक", "ठीक", "ठीक", "ठीक", "ठीक", "ठीक",
    "हाँ",
]

def page_with(browser, heard, mode="ok"):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    ctx.add_init_script(FAKE % (json.dumps(heard, ensure_ascii=False), json.dumps(mode)))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE)
    return ctx, page, errors

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")

        # 1. A full live call, with an OTP read out midway.
        ctx, page, errors = page_with(b, CALL)
        page.get_by_test_id("call").click()
        expect(page.get_by_test_id("mode")).to_have_text("Live call")
        expect(page.get_by_test_id("transcript")).to_contain_text("hidden for your safety", timeout=20000)
        expect(page.get_by_test_id("transcript")).to_contain_text("••••••••••••4271", timeout=60000)
        expect(page.get_by_test_id("stamp")).to_be_visible(timeout=90000)
        body = page.content()
        assert "456789" not in body, "OTP digits leaked into the page"
        assert "12345678" not in body, "full account number leaked"
        expect(page.locator('[data-unit="what"]')).to_contain_text("Rs. 3,500")
        expect(page.locator('[data-unit="to"]')).to_contain_text("Punjab National Bank")
        expect(page.locator('[data-unit="who"]')).to_contain_text("Ramesh Kumar")
        expect(page.locator('[data-unit="who"]')).to_contain_text("4271")
        stored = page.evaluate("JSON.stringify(localStorage)")
        assert "456789" not in stored and "12345678" not in stored, "secret stored"
        assert not errors, errors
        ctx.close()

        # 2. Microphone blocked: clear message, offer the sample call.
        ctx, page, errors = page_with(b, [], mode="deny")
        page.get_by_test_id("call").click()
        expect(page.get_by_role("alert")).to_contain_text("Microphone blocked", timeout=15000)
        ctx.close()

        # 3. Silence three times: the call pauses, progress is kept, and it resumes.
        ctx, page, errors = page_with(b, ["मेरे पैसे कट गए", "हाँ", "", "", ""])
        page.get_by_test_id("call").click()
        expect(page.get_by_test_id("prompt")).to_contain_text("आवाज़ नहीं आ रही", timeout=30000)
        page.get_by_test_id("end").click()
        expect(page.get_by_test_id("resume")).to_be_visible()
        page.evaluate("window.__heard = ['नहीं']")
        page.get_by_test_id("resume").click()
        expect(page.get_by_test_id("prompt")).to_contain_text("नाम", timeout=15000)
        ctx.close()

        # 4. Chrome never finalises: her turn still ends after a short pause, and "दो000" (a number word
        #    glued to its zeros, as Chrome writes "do hazaar") is ₹2,000.
        ctx, page, errors = page_with(b, ["कल मेरे दो000 कट गए, मैंने नहीं निकाले"], mode="hang")
        page.get_by_test_id("call").click()
        expect(page.locator('[data-field="amount"]')).to_contain_text("₹2,000", timeout=20000)
        assert not errors, errors
        ctx.close()

        b.close()
        print("LIVE-PATH OK: full call, OTP redaction, account-number trimming, mic blocked, pause and resume, no-final turns, glued numbers")

if __name__ == "__main__":
    main()
