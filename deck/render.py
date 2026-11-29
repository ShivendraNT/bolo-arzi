"""Renders deck.html to a 16:9 PDF with selectable text. Usage: python3 deck/render.py"""
import os
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__))
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    page = b.new_page(viewport={"width": 1280, "height": 720})
    page.goto("file://" + os.path.join(here, "deck.html"))
    page.wait_for_load_state("networkidle")
    page.pdf(path=os.path.join(here, "Bolo-Arzi-pitch-deck.pdf"), width="1280px", height="720px", print_background=True, prefer_css_page_size=True)
    b.close()
print("ok")
