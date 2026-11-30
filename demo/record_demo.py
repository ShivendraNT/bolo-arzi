"""Records the demo video: the real app running Sunita's sample call in Chrome.
The browser plays each Hindi clip; headless Chrome has no speakers, so we log when
each clip starts and lay the same clips onto the soundtrack at those moments.
Usage: python3 demo/record_demo.py http://localhost:3000/ demo/out
"""
import json, os, sys, time, glob
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000/"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "out")
W, H = 1920, 1080
ZOOM = '1.45'  # the app's column fills a 1080p frame, with large text
os.makedirs(OUT, exist_ok=True)
for f in glob.glob(os.path.join(OUT, "*.webm")):
    os.remove(f)

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
    ctx = browser.new_context(viewport={"width": W, "height": H}, record_video_dir=OUT, record_video_size={"width": W, "height": H}, device_scale_factor=1)
    page = ctx.new_page()
    t0 = time.time() * 1000
    page.goto(BASE + "?lang=hi")
    page.wait_for_load_state("networkidle")
    page.evaluate(f"document.documentElement.style.zoom = '{ZOOM}'")
    page.wait_for_timeout(4500)  # the problem statement, on screen
    page.get_by_test_id("sample").click()
    expect(page.get_by_test_id("stamp")).to_be_visible(timeout=300000)
    page.get_by_text("पूरा · Done").wait_for(timeout=120000)
    page.wait_for_timeout(1200)
    page.get_by_test_id("open-print").click()
    page.wait_for_timeout(2500)
    page.mouse.wheel(0, 700)
    page.wait_for_timeout(4000)
    log = page.evaluate("window.__boloLog")
    t_end = time.time() * 1000
    video_path = str(page.video.path())
    ctx.close()
    browser.close()

json.dump({"t0": t0, "t_end": t_end, "log": log, "video": video_path}, open(os.path.join(OUT, "timeline.json"), "w"), indent=1)
print("video", video_path, "seconds", round((t_end - t0) / 1000, 1), "clips", len(log))
