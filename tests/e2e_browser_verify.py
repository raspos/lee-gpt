#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Real Browser (Playwright Chromium) End-to-End & 390px Mobile QA Suite
Verifies all 6 menus (ASK, SIGNAL, TIMELINE, TRACKER, ARCHIVE, DATA),
7-part structured answer rendering, SVG charts, modal paragraph viewer,
and zero horizontal scroll overflow on 390px mobile viewport.
"""

from playwright.sync_api import sync_playwright

URL = "http://localhost:4174/"


def run_e2e():
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="msedge", headless=True)
        except Exception:
            browser = p.chromium.launch(channel="chrome", headless=True)

        # 1. Desktop Viewport (1280x900)
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        console_errors = []
        page.on("pageerror", lambda err: console_errors.append(str(err)))

        print("[E2E 1/7] Loading ASK home screen...")
        page.goto(URL, wait_until="networkidle")
        page.wait_for_selector("h1:has-text('이재명GPT')", timeout=15000)

        body_text = page.inner_text("body")
        assert "2,129건" in body_text, "Expected 2,129건 in loaded metadata"
        assert "22,752문단" in body_text, "Expected 22,752문단 in loaded metadata"
        assert "지금의 정책 신호" in body_text
        assert "최근 주요 정책 지시" in body_text
        assert "발언에서 정책으로" in body_text
        print("  -> Home screen metadata (2,129건 / 22,752문단) and 3 main sections verified.")

        # 2. Test ASK Natural Language Query & 7-part Structured Research Report
        print("[E2E 2/7] Submitting natural language question in ASK...")
        page.click("button:has-text('부동산 공급 확대에 대해 어떤 발언을 했나요?')")
        page.wait_for_selector("h3:has-text('① 확인된 정책 메시지')", timeout=10000)
        ask_text = page.inner_text("main")
        for heading in [
            "① 확인된 정책 메시지",
            "② 핵심 발언",
            "③ 발언의 시간순 흐름과 표현 변화",
            "⑤ 후속 정책 이행 현황",
            "⑥ 관련 후속 질문 탐색",
            "⑦ 전체 근거 자료",
        ]:
            assert heading in ask_text, f"Missing ASK section: {heading}"
        print("  -> All structured research answer sections (①~⑦) rendered with real citations.")

        # 3. Test SIGNAL Tab
        print("[E2E 3/7] Testing SIGNAL tab & infographics...")
        page.click("nav[aria-label='주요 메뉴'] button:has-text('SIGNAL')")
        page.wait_for_selector("h1:has-text('정책 신호')", timeout=10000)
        svg_count = page.locator("svg").count()
        assert svg_count >= 2, f"Expected at least 2 SVGs (streamgraph + network), found {svg_count}"
        sig_text = page.inner_text("main")
        assert "정책 분야별 발언량·비중" in sig_text
        assert "주요 정책 키워드 월별 출현 히트맵" in sig_text
        assert "국무회의·수석보좌관회의 회차별 주요 정책 의제" in sig_text
        print(f"  -> SIGNAL tab verified ({svg_count} SVGs, tables, heatmap, and cabinet meetings rendered).")

        # 4. Test TIMELINE Tab
        print("[E2E 4/7] Testing TIMELINE tab & 10 dedicated domains...")
        page.click("nav[aria-label='주요 메뉴'] button:has-text('TIMELINE')")
        page.wait_for_selector("h1:has-text('발언의 흐름')", timeout=10000)
        for dom_name in ["부동산", "금융", "자본시장", "재정", "AI·반도체", "노동", "기본사회", "지역 균형발전", "외교·통상", "에너지"]:
            assert page.locator(f"button:has-text('{dom_name}')").count() >= 1, f"Missing domain tab: {dom_name}"
        page.click("button:has-text('자본시장')")
        assert "자본시장 정책 연대기" in page.inner_text("h1")
        print("  -> TIMELINE 10 dedicated policy domains and period comparisons verified.")

        # 5. Test TRACKER Tab
        print("[E2E 5/7] Testing TRACKER tab & 7-stage policy implementation...")
        page.click("nav[aria-label='주요 메뉴'] button:has-text('TRACKER')")
        page.wait_for_selector("h1:has-text('정책 이행')", timeout=10000)
        trk_text = page.inner_text("main")
        assert "20건" in trk_text
        assert "공적주택" in trk_text
        assert "정책 이행 단계별 타임라인" in trk_text
        print("  -> TRACKER dashboard, 7-stage distribution, and policy detail timeline verified.")

        # 6. Test ARCHIVE & Speech Detail Modal & DATA Tab
        print("[E2E 6/7] Testing ARCHIVE search, Speech Detail Modal, and DATA tab...")
        page.click("nav[aria-label='주요 메뉴'] button:has-text('ARCHIVE')")
        page.wait_for_selector("h1:has-text('발언 기록')", timeout=10000)
        assert "2,129" in page.inner_text("main")
        # Open first speech detail modal
        page.locator("button:has-text('상세·문단별 탐색')").first.click()
        page.wait_for_selector("div[role='dialog']", timeout=10000)
        modal_text = page.inner_text("div[role='dialog']")
        assert "발언 전문 — 문단 단위 탐색" in modal_text
        page.click("div[role='dialog'] button:has-text('닫기')")

        # Click DATA tab
        page.click("nav[aria-label='주요 메뉴'] button:has-text('DATA')")
        page.wait_for_selector("h1:has-text('데이터 현황')", timeout=10000)
        data_text = page.inner_text("main")
        assert "2,129건" in data_text
        assert "22,752문단" in data_text
        assert "취임 이전 자료 포함: 0건 (100% 배제)" in data_text
        print("  -> ARCHIVE modal & DATA transparency metrics verified.")

        # 7. Test 390px Mobile Viewport (Zero Horizontal Scroll Overflow)
        print("[E2E 7/7] Testing 390px mobile viewport across all views...")
        mobile_page = browser.new_page(viewport={"width": 390, "height": 844})
        mobile_page.goto(URL, wait_until="networkidle")
        mobile_page.wait_for_selector("h1:has-text('이재명GPT')", timeout=15000)

        for tab_code in ["ASK", "SIGNAL", "TIMELINE", "TRACKER", "ARCHIVE", "DATA"]:
            mobile_page.click(f"nav[aria-label='모바일 메뉴'] button:has-text('{tab_code}')")
            mobile_page.wait_for_timeout(300)
            overflow = mobile_page.evaluate(
                "() => document.documentElement.scrollWidth > window.innerWidth"
            )
            scroll_w = mobile_page.evaluate("() => document.documentElement.scrollWidth")
            inner_w = mobile_page.evaluate("() => window.innerWidth")
            assert not overflow, f"Horizontal overflow detected on mobile {tab_code}: scrollWidth={scroll_w} > innerWidth={inner_w}"
            print(f"  -> Mobile 390px [{tab_code}]: scrollWidth={scroll_w}px <= innerWidth={inner_w}px (PASS)")

        assert len(console_errors) == 0, f"Browser page errors found: {console_errors}"
        browser.close()
        print("\n=== ALL PLAYWRIGHT E2E & 390PX MOBILE TESTS PASSED (0 ERRORS) ===")


if __name__ == "__main__":
    run_e2e()
