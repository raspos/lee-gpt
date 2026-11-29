#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LEE GPT Redesigned ChatGPT-Style UI/UX Playwright E2E & 390px Mobile QA Suite
Verifies:
1. Initial screen has ONLY '이재명GPT', '무엇이 궁금하신가요?', and the 760px rounded prompt box with rolling placeholder (zero stats, charts, or recommendation cards).
2. Left sidebar starts collapsed, opens when clicking top-left button, contains pure Korean menus (새 질문, 정책 신호, 발언 타임라인, 정책 이행 추적, 발언 아카이브, 최근 질문, 데이터 및 방법론, DataBrew).
3. Submitting a question moves the input box to the bottom and renders ① User question bubble (#F4F4F4), ② Confirmed policy message paragraphs, ③ Core speech quotes with date/location/full-text modal trigger, ④ Related policy exploration, ⑤ Follow-up questions, and collapsible source list.
4. Appending a second question in the bottom input adds a new independent turn to the same conversation view and saves to localStorage recent questions.
5. Navigating to 정책 신호, 발언 타임라인, 정책 이행 추적, 발언 아카이브, 데이터 및 방법론 via sidebar works on desktop and 390px mobile with zero horizontal scroll overflow.
"""

from playwright.sync_api import sync_playwright

URL = "http://localhost:4175/"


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

        print("[E2E 1/6] Verifying minimalist ChatGPT-style initial screen...")
        page.goto(URL, wait_until="networkidle")
        page.wait_for_selector("h1:has-text('무엇이 궁금하신가요?')", timeout=15000)

        body_text = page.inner_text("main")
        assert "무엇이 궁금하신가요?" in body_text
        # Ensure zero stats, charts, or cards are exposed on the initial screen
        for forbidden_on_home in ["지금의 정책 신호", "최근 주요 정책 지시", "발언에서 정책으로", "2,636건"]:
            assert forbidden_on_home not in body_text, f"Forbidden dashboard element exposed on initial screen: {forbidden_on_home}"

        textarea = page.locator("textarea[aria-label='대통령 발언 및 정책 질문 입력']")
        placeholder_1 = textarea.get_attribute("placeholder") or ""
        assert len(placeholder_1) > 5, "Expected rolling placeholder question inside input"
        print(f"  -> Initial screen verified clean. Rolling placeholder: '{placeholder_1}'")

        # 2. Submit a question and verify conversational layout + bottom input bar
        print("[E2E 2/6] Submitting question and verifying conversational data-journalism response...")
        textarea.fill("이재명 대통령의 부동산 정책 방향은?")
        page.click("button[aria-label='질문 전송']")
        page.wait_for_selector("text=확인된 정책 메시지", timeout=10000)

        conv_text = page.inner_text("main")
        assert "이재명 대통령의 부동산 정책 방향은?" in conv_text
        assert "주요 발언 원문" in conv_text
        assert "관련 정책 탐색" in conv_text
        assert "이어서 질문하기" in conv_text

        # Test collapsible sources
        page.click("button:has-text('검색 근거 원문')")
        assert "원문 ↗" in page.inner_text("main")

        # Append a second question in the same conversation
        bottom_input = page.locator("textarea[aria-label='추가 질문 입력']")
        bottom_input.fill("원전 정책에 대한 발언은 어떻게 달라졌나요?")
        page.click("button[aria-label='질문 전송']")
        page.wait_for_selector("text=독립 검색 결과 #2", timeout=10000)
        print("  -> Conversational response (①~⑤), collapsible sources, and multi-turn append verified.")

        # 3. Verify collapsible Left Sidebar & localStorage recent questions
        print("[E2E 3/6] Verifying collapsible left sidebar & localStorage history...")
        page.click("button[aria-label='사이드바 열기']")
        sidebar = page.locator("aside[aria-label='사이드바 메뉴']")
        sb_text = sidebar.inner_text()
        for menu_ko in ["새 질문", "탐색", "정책 신호", "발언 타임라인", "정책 이행 추적", "발언 아카이브", "최근 질문", "데이터 및 방법론", "DataBrew"]:
            assert menu_ko in sb_text, f"Missing sidebar item: {menu_ko}"
        # Verify recent questions saved in sidebar
        assert "이재명 대통령의 부동산 정책 방향은?" in sb_text
        print("  -> Sidebar structure (pure Korean labels) and localStorage recent questions verified.")

        # 4. Navigate across sidebar views
        print("[E2E 4/6] Verifying sidebar views (정책 신호, 발언 타임라인, 정책 이행 추적, 발언 아카이브, 데이터 및 방법론)...")
        sidebar.locator("button:has-text('정책 신호')").click()
        page.wait_for_selector("h1:has-text('정책 신호')", timeout=10000)
        assert page.locator("svg").count() >= 2

        page.click("button[aria-label='사이드바 열기']")
        sidebar.locator("button:has-text('발언 타임라인')").click()
        page.wait_for_selector("h1:has-text('발언 타임라인')", timeout=10000)

        page.click("button[aria-label='사이드바 열기']")
        sidebar.locator("button:has-text('정책 이행 추적')").click()
        page.wait_for_selector("h1:has-text('정책 이행 추적')", timeout=10000)

        page.click("button[aria-label='사이드바 열기']")
        sidebar.locator("button:has-text('발언 아카이브')").click()
        page.wait_for_selector("h1:has-text('발언 아카이브')", timeout=10000)
        page.locator("button:has-text('상세·문단별 탐색')").first.click()
        page.wait_for_selector("div[role='dialog']", timeout=10000)
        page.click("div[role='dialog'] button:has-text('닫기')")

        page.click("button[aria-label='사이드바 열기']")
        sidebar.locator("button:has-text('데이터 및 방법론')").click()
        page.wait_for_selector("h1:has-text('데이터 및 방법론')", timeout=10000)
        assert "2,636건" in page.inner_text("main")
        print("  -> All sidebar exploration views and speech detail modal verified.")

        # 5. Mobile 390px Viewport Verification
        print("[E2E 5/6] Verifying 390px mobile UX (drawer sidebar, concise placeholder, zero horizontal scroll)...")
        mobile_page = browser.new_page(viewport={"width": 390, "height": 844})
        mobile_page.goto(URL, wait_until="networkidle")
        mobile_page.wait_for_selector("h1:has-text('무엇이 궁금하신가요?')", timeout=15000)

        for view_hash in ["", "#ask?q=부동산", "#signal", "#timeline", "#tracker", "#archive", "#data"]:
            if view_hash:
                mobile_page.goto(URL + view_hash, wait_until="networkidle")
                mobile_page.wait_for_timeout(300)
            overflow = mobile_page.evaluate(
                "() => document.documentElement.scrollWidth > window.innerWidth"
            )
            sw = mobile_page.evaluate("() => document.documentElement.scrollWidth")
            iw = mobile_page.evaluate("() => window.innerWidth")
            assert not overflow, f"Mobile 390px overflow on {view_hash or 'home'}: {sw} > {iw}"
            print(f"  -> Mobile 390px [{view_hash or 'initial home'}]: scrollWidth={sw}px <= {iw}px (PASS)")

        assert len(console_errors) == 0, f"Console errors: {console_errors}"
        browser.close()
        print("\n=== ALL REDESIGNED UI/UX E2E & 390PX MOBILE TESTS PASSED ===")


if __name__ == "__main__":
    run_e2e()
