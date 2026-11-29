#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generate OG Image (1200x630), Representative Thumbnail (800x500), and databrew Integration Package
Strictly monochrome/neutral editorial typography style (white, black, gray).
"""

import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT / "public"
PUBLIC_DIR.mkdir(parents=True, exist_ok=True)


def load_korean_font(size: int, bold: bool = False):
    candidates = [
        "C:/Windows/Fonts/malgunbd.ttf" if bold else "C:/Windows/Fonts/malgun.ttf",
        "C:/Windows/Fonts/malgun.ttf",
        "C:/Windows/Fonts/gulim.ttc",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def load_mono_font(size: int):
    candidates = [
        "C:/Windows/Fonts/consolab.ttf",
        "C:/Windows/Fonts/consola.ttf",
        "C:/Windows/Fonts/malgunbd.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def make_og_image(out_path: Path, width: int = 1200, height: int = 630):
    img = Image.new("RGB", (width, height), "#ffffff")
    draw = ImageDraw.Draw(img)

    # Outer editorial border
    draw.rectangle([28, 28, width - 28, height - 28], outline="#0a0a0a", width=4)
    draw.rectangle([38, 38, width - 38, height - 38], outline="#d4d4d4", width=1)

    # Top header bar
    draw.rectangle([28, 28, width - 28, 96], fill="#0a0a0a")
    font_top = load_mono_font(20)
    draw.text((64, 52), "DATABREW INDEPENDENT DATA JOURNALISM  |  LEE GPT", fill="#ffffff", font=font_top)

    # Main Title
    font_h1 = load_korean_font(78, bold=True)
    font_en = load_mono_font(34)
    font_slogan = load_korean_font(34, bold=True)
    font_sub = load_korean_font(22, bold=False)

    draw.text((72, 138), "이재명GPT", fill="#0a0a0a", font=font_h1)
    draw.text((485, 168), "|  LEE GPT", fill="#525252", font=font_en)
    draw.text((72, 245), "대통령의 말에서 국정의 방향을 읽다.", fill="#171717", font=font_slogan)

    draw.line([(72, 315), (width - 72, 315)], fill="#0a0a0a", width=2)

    # Key Feature Boxes
    features = [
        ("ASK", "정책에 묻다", "자연어 질문·근거 인용"),
        ("SIGNAL", "정책 신호", "발언 비중·의제 변화"),
        ("TIMELINE", "발언의 흐름", "10대 정책 연대기"),
        ("TRACKER", "정책 이행", "지시→부처 후속 추적"),
        ("ARCHIVE", "발언 기록", "2,129건 원문·통계 검증"),
    ]
    box_w = (width - 144 - 4 * 16) // 5
    for idx, (code, ko, desc) in enumerate(features):
        bx = 72 + idx * (box_w + 16)
        by = 345
        draw.rectangle([bx, by, bx + box_w, by + 150], outline="#0a0a0a", width=2, fill="#fafafa")
        draw.rectangle([bx, by, bx + box_w, by + 38], fill="#0a0a0a")
        draw.text((bx + 14, by + 8), code, fill="#ffffff", font=load_mono_font(18))
        draw.text((bx + 14, by + 54), ko, fill="#0a0a0a", font=load_korean_font(22, bold=True))
        draw.text((bx + 14, by + 94), desc, fill="#525252", font=load_korean_font(15, bold=False))

    # Footer caption
    draw.text(
        (72, 535),
        "2025.06.04 취임 이후 공개 발언 2,129건 · 22,752문단 · 부처 후속 문서 1,179건 · 외부 생성형 AI 미사용",
        fill="#404040",
        font=font_sub,
    )

    img.save(out_path, "PNG", optimize=True)
    print(f"Saved OG image: {out_path}")


def make_thumbnail(out_path: Path, width: int = 800, height: int = 500):
    img = Image.new("RGB", (width, height), "#ffffff")
    draw = ImageDraw.Draw(img)

    draw.rectangle([18, 18, width - 18, height - 18], outline="#0a0a0a", width=3)
    draw.rectangle([18, 18, width - 18, 72], fill="#0a0a0a")
    draw.text((42, 35), "DATABREW · INTELLIGENCE & DATA ARCHIVE", fill="#ffffff", font=load_mono_font(16))

    draw.text((48, 108), "이재명GPT", fill="#0a0a0a", font=load_korean_font(58, bold=True))
    draw.text((355, 128), "LEE GPT", fill="#525252", font=load_mono_font(28))
    draw.text((48, 192), "대통령의 말에서 국정의 방향을 읽다.", fill="#171717", font=load_korean_font(26, bold=True))

    draw.line([(48, 246), (width - 48, 246)], fill="#0a0a0a", width=2)

    stats = [
        ("확보 공식 문서", "2,129건"),
        ("직접 발언·지시 문단", "22,752문단"),
        ("후속 정책·보도자료", "1,179건"),
        ("집중 이행 추적 과제", "20대 정책"),
    ]
    col_w = (width - 96 - 3 * 12) // 4
    for i, (lbl, val) in enumerate(stats):
        cx = 48 + i * (col_w + 12)
        cy = 270
        draw.rectangle([cx, cy, cx + col_w, cy + 115], outline="#262626", width=1, fill="#f5f5f5")
        draw.text((cx + 12, cy + 18), lbl, fill="#525252", font=load_korean_font(14))
        draw.text((cx + 12, cy + 54), val, fill="#0a0a0a", font=load_korean_font(24, bold=True))

    draw.text(
        (48, 422),
        "ASK · SIGNAL · TIMELINE · TRACKER · ARCHIVE · DATA",
        fill="#0a0a0a",
        font=load_mono_font(18),
    )
    img.save(out_path, "PNG", optimize=True)
    print(f"Saved thumbnail: {out_path}")


def make_databrew_manifest():
    manifest = {
        "service_name": "이재명GPT",
        "english_name": "LEE GPT",
        "slogan": "대통령의 말에서 국정의 방향을 읽다.",
        "one_line_intro": "2025년 6월 4일 취임 이후 이재명 대통령의 공개 발언 2,129건(22,752문단)을 수집·분류·분석하고 자연어 질문(ASK)부터 정책 신호(SIGNAL), 후속 정책 이행(TRACKER), 공식 통계까지 추적하는 독립 데이터저널리즘 플랫폼.",
        "description": (
            "대통령의 말투를 흉내 내는 챗봇이 아니라, 대통령의 공개 발언을 데이터로 읽는 독립 데이터저널리즘 웹서비스다. "
            "외부 생성형 AI API를 일절 사용하지 않고 한국어 형태소 분석(Kiwi)과 BM25·동의어 확장 엔진을 통해 "
            "대통령실 연설문·브리핑·대한민국 정책브리핑·공식 SNS 원문을 연결하며, 국무회의 지시 사항이 실제 부처 정책·법령·예산으로 이행되는 전 과정을 추적한다."
        ),
        "project_hub": "databrew",
        "category": "정치·정책 데이터저널리즘",
        "type": "INTELLIGENCE / DATA",
        "deployment_url": "https://raspos.github.io/lee-gpt/",
        "repository_url": "https://github.com/raspos/lee-gpt",
        "assets": {
            "thumbnail": "https://raspos.github.io/lee-gpt/thumbnail.png",
            "og_image": "https://raspos.github.io/lee-gpt/og-image.png",
            "logo": "https://raspos.github.io/lee-gpt/logo.svg",
        },
        "key_data_and_features": [
            "2025.06.04 취임 이후 공개 발언 2,129건(22,752문단) 및 부처 후속 정책 문서 1,179건 전수 구축 (취임 이전 자료 100% 배제)",
            "ASK (정책에 묻다): 외부 AI API 없이 BM25 + 형태소 분석 + 정책 동의어 사전으로 작동하는 리서치형 자연어 질의응답",
            "SIGNAL (정책 신호): 7일/30일/90일/180일/올해/전체 기간별 19대 정책 비중 변화, 스트림 그래프, 키워드 히트맵, 동시 언급 네트워크",
            "TIMELINE (발언의 흐름): 부동산·금융·자본시장·재정·AI·노동·기본사회 등 10대 분야별 전용 연대기 및 두 기간 발언 비교",
            "TRACKER (정책 이행): 대통령 공개 지시 → 부처 검토 → 정책 발표 → 입법·예산 → 시행 → 후속 결과 7단계 추적",
            "ARCHIVE & STATS: 11종 다차원 검색 아카이브 및 한국은행 ECOS·통계청 KOSIS 13대 공식 통계 대조 검증",
            "DATA: 수집 범위, 화자 분리·중복 병합 기준, 검색·지표 산식, 이용 조건 투명 공개"
        ]
    }
    (PUBLIC_DIR / "databrew-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("Saved databrew-manifest.json")


if __name__ == "__main__":
    make_og_image(PUBLIC_DIR / "og-image.png")
    make_thumbnail(PUBLIC_DIR / "thumbnail.png")
    make_databrew_manifest()
