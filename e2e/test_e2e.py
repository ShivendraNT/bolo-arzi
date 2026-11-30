"""End-to-end check in a real Chrome: the full sample call, then the print shop.
Run: python3 e2e/test_e2e.py [base_url]   (app must be running, e.g. docker compose up)
"""
import sys, re, os
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000/"
AI = "--ai" in sys.argv  # the server has a model configured
SHOTS = os.path.join(os.path.dirname(__file__), "shots")
os.makedirs(SHOTS, exist_ok=True)

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
        errors = []
        for label, viewport in [("desktop", {"width": 1280, "height": 800}), ("mobile", {"width": 375, "height": 812})]:
            page = browser.new_page(viewport=viewport)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(BASE)
            expect(page.get_by_test_id("call")).to_be_visible()
            expect(page.get_by_text("Say your problem. Hear your application before you sign.")).to_be_visible()
            page.screenshot(path=f"{SHOTS}/{label}-1-home.png", full_page=True)

            page.goto(BASE + "?demo=1&speed=25")
            expect(page.get_by_test_id("mode")).to_have_text("Sample call")
            expect(page.locator('[data-unit="what"]')).to_contain_text("8,000", timeout=30000)
            page.screenshot(path=f"{SHOTS}/{label}-2-midcall.png", full_page=True)
            expect(page.get_by_test_id("stamp")).to_be_visible(timeout=60000)
            expect(page.get_by_test_id("stamp")).to_contain_text("472915")
            expect(page.locator('[data-unit="what"]')).to_contain_text("On 28 November 2026, Rs. 8,000 was debited")
            expect(page.get_by_test_id("timeline")).to_contain_text("10 December 2026")
            for f in ["name", "bank", "branch", "last4", "debitDate", "amount"]:
                expect(page.locator(f'[data-field="{f}"]')).to_contain_text("✓")
            page.screenshot(path=f"{SHOTS}/{label}-3-done.png", full_page=True)

            page.get_by_test_id("open-print").click()
            expect(page.get_by_test_id("print")).to_be_visible()
            expect(page.get_by_text("Lakshmi Nagar Branch")).to_be_visible()
            page.screenshot(path=f"{SHOTS}/{label}-4-print.png", full_page=True)

            # A shopkeeper typing a wrong code
            page.get_by_test_id("code").fill("111111")
            page.get_by_role("button", name="Find letter").click()
            expect(page.get_by_role("alert")).to_contain_text("No letter found")

            # The English sample call, read back in English
            page.goto(BASE + "?demo=1&speed=25&lang=en")
            expect(page.get_by_test_id("stamp")).to_be_visible(timeout=60000)
            expect(page.get_by_test_id("stamp")).to_contain_text("Read back to the customer in English")
            expect(page.locator('[data-unit="to"]')).to_contain_text("HDFC Bank")
            expect(page.locator('[data-unit="what"]')).to_contain_text("On 28 November 2026, Rs. 12,500 was debited")

            # Every recorded AI call (the other 10 languages) replays to an approved letter, read back in its language
            if label == "desktop":
                recorded = page.evaluate("fetch('audio/samples.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))")
                names = {"bn": "Bengali", "mr": "Marathi", "te": "Telugu", "ta": "Tamil", "gu": "Gujarati", "ur": "Urdu", "kn": "Kannada", "or": "Odia", "ml": "Malayalam", "pa": "Punjabi"}
                for code in recorded:
                    page.goto(BASE + f"?demo=1&speed=25&lang={code}")
                    expect(page.get_by_test_id("stamp")).to_be_visible(timeout=90000)
                    expect(page.get_by_test_id("stamp")).to_contain_text(f"Read back to the customer in {names[code]}")
                print(f"recorded AI calls replayed: {', '.join(recorded) or 'none'}")

            # Every language is offered; without a model, Tamil says it needs the AI layer
            page.goto(BASE + "?lang=hi")
            expect(page.get_by_test_id("languages").get_by_role("radio")).to_have_count(12)
            page.get_by_test_id("lang-ta").click()
            expect(page.get_by_test_id("lang-ta")).to_have_attribute("aria-checked", "true")
            if not AI:
                expect(page.get_by_test_id("call")).to_be_disabled()
                expect(page.get_by_test_id("call-note")).to_contain_text("Hindi and English work")
            page.get_by_test_id("lang-hi").click()
            expect(page.get_by_test_id("call")).to_be_enabled()
            page.screenshot(path=f"{SHOTS}/{label}-5-languages.png", full_page=True)
            page.close()
        browser.close()
        assert not errors, errors
        print("E2E OK: Hindi + English sample calls, letter, stamp, timeline, print page, language picker (desktop + mobile)")

if __name__ == "__main__":
    main()
