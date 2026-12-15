#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generate OG Image (1200x630), Representative Thumbnail (800x500), and DataBrew Integration Manifest
for 이재명GPT 3.0 — 대통령의 말, 일관성을 추적합니다. (판단보다 기록, 주장보다 근거.)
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

    draw.rectangle([28, 28, width - 28, height - 28], outline="#171717", width=3)
    draw.rectangle([28, 28, width - 28, 92], fill="#171717")
    draw.text((64, 50), "DATABREW INDEPENDENT DATA JOURNALISM  |  LEE GPT 3.0", fill="#ffffff", font=load_mono_font(19))

    draw.text((72, 130), "이재명GPT", fill="#171717", font=load_korean_font(74, bold=True))
    draw.text((465, 162), "|  판단보다 기록, 주장보다 근거.", fill="#525252", font=load_korean_font(24, bold=False))
    draw.text((72, 232), "대통령의 말, 일관성을 추적합니다.", fill="#171717", font=load_korean_font(38, bold=True))

    draw.line([(72, 304), (width - 72, 304)], fill="#171717", width=2)

    features = [
        ("01", "말의 변화", "POLICY SHIFT"),
        ("02", "말의 일관성", "CONSISTENCY"),
        ("03", "말의 온도차", "CONTEXT"),
        ("04", "언급 빈도 변화", "MENTION FREQUENCY"),
        ("05", "말과 행동", "WORDS & ACTIONS"),
    ]
    box_w = (width - 144 - 4 * 16) // 5
    for idx, (code, ko, en) in enumerate(features):
        bx = 72 + idx * (box_w + 16)
        by = 336
        draw.line([(bx, by), (bx + box_w, by)], fill="#171717", width=3)
        draw.rectangle([bx, by + 3, bx + box_w, by + 146], outline="#e5e5e5", width=1, fill="#fafafa")
        draw.text((bx + 14, by + 18), code, fill="#737373", font=load_mono_font(18))
        draw.text((bx + 14, by + 50), ko, fill="#171717", font=load_korean_font(22, bold=True))
        draw.text((bx + 14, by + 96), en, fill="#525252", font=load_mono_font(13))

    draw.text(
        (72, 530),
        "2025.06.04 취임 이후 공개 발언 원문 검증 · 주제별 타임라인 · 5대 일관성 분석 · 대통령실 공식 서비스 아님",
        fill="#525252",
        font=load_korean_font(20, bold=False),
    )

    img.save(out_path, "PNG", optimize=True)
    print(f"Saved OG image: {out_path}")


def make_thumbnail(out_path: Path, width: int = 800, height: int = 500):
    img = Image.new("RGB", (width, height), "#ffffff")
    draw = ImageDraw.Draw(img)

    draw.rectangle([18, 18, width - 18, height - 18], outline="#171717", width=3)
    draw.rectangle([18, 18, width - 18, 70], fill="#171717")
    draw.text((42, 34), "DATABREW · LEE GPT 3.0", fill="#ffffff", font=load_mono_font(16))

    draw.text((48, 104), "이재명GPT", fill="#171717", font=load_korean_font(56, bold=True))
    draw.text((48, 182), "대통령의 말, 일관성을 추적합니다.", fill="#171717", font=load_korean_font(28, bold=True))
    draw.text((48, 226), "판단보다 기록, 주장보다 근거.", fill="#525252", font=load_korean_font(18, bold=False))

    draw.line([(48, 268), (width - 48, 268)], fill="#171717", width=2)

    axes = [
        ("01 말의 변화", "초기 vs 최근"),
        ("02 말의 일관성", "지속 정책 원칙"),
        ("03 말의 온도차", "장소·청중 맥락"),
        ("04 언급 빈도 변화", "빈도 감소 추적"),
        ("05 말과 행동", "부처 후속 이행"),
    ]
    col_w = (width - 96 - 4 * 10) // 5
    for i, (lbl, sub) in enumerate(axes):
        cx = 48 + i * (col_w + 10)
        cy = 294
        draw.rectangle([cx, cy, cx + col_w, cy + 106], outline="#e5e5e5", width=1, fill="#fafafa")
        draw.line([(cx, cy), (cx + col_w, cy)], fill="#171717", width=2)
        draw.text((cx + 8, cy + 20), lbl, fill="#171717", font=load_korean_font(14, bold=True))
        draw.text((cx + 8, cy + 56), sub, fill="#525252", font=load_korean_font(12))

    draw.text(
        (48, 432),
        "TOPIC ANALYSIS · TIMELINE · SIGNAL · TRACKER · ARCHIVE",
        fill="#525252",
        font=load_mono_font(15),
    )
    img.save(out_path, "PNG", optimize=True)
    print(f"Saved thumbnail: {out_path}")


def make_databrew_manifest():
    manifest = {
        "service_name": "이재명GPT",
        "english_name": "LEE GPT",
        "slogan": "대통령의 말, 일관성을 추적합니다.",
        "editorial_principle": "판단보다 기록, 주장보다 근거.",
        "one_line_intro": "2025년 6월 4일 취임 이후 이재명 대통령의 공개 발언 원문을 주제별로 검증해 말의 변화·일관성·온도차·언급 빈도 변화·말과 행동을 추적하는 독립 데이터저널리즘 서비스.",
        "description": (
            "대통령 발언을 검색하는 챗봇에서 나아가, 주제별 데이터저널리즘 분석 페이지로 대통령의 말의 변화와 일관성을 원문과 데이터로 검증하는 독립 프로젝트다. "
            "모든 통계와 인용문은 발언자 검증·중복 제거를 거친 공개 원문에서 직접 계산되며, 5대 핵심 분석과 후속 심층 질문을 제공한다."
        ),
        "project_hub": "databrew",
        "category": "정치·정책 데이터저널리즘",
        "type": "INTELLIGENCE / DATA",
        "deployment_url": "https://leegpt.databrew.co.kr/",
        "repository_url": "https://github.com/raspos/lee-gpt",
        "assets": {
            "thumbnail": "https://leegpt.databrew.co.kr/thumbnail.png?v=3",
            "og_image": "https://leegpt.databrew.co.kr/og-image.png?v=3",
            "logo": "https://leegpt.databrew.co.kr/logo.svg",
        },
        "key_data_and_features": [
            "2025.06.04 취임 이후 공개 발언 원문 전수 수집·발언자 검증·교차 출처 중복 병합",
            "주제별 5대 일관성 분석 (01 말의 변화 · 02 말의 일관성 · 03 말의 온도차 · 04 언급 빈도 변화 · 05 말과 행동)",
            "주제별 월별 발언 빈도 그래프 및 전체 기간 균형 대표 발언 타임라인",
            "사전 생성 12대 핵심 주제 정적 JSON (AI OFF에서도 전체 분석 제공, 데이터 해시 기반 변경분만 재분석)",
            "주제 맥락 연계 후속 질문 및 AI ON/OFF 하이브리드 분석 엔진",
            "정책 신호(SIGNAL), 발언 타임라인(TIMELINE), 정책 이행 추적(TRACKER), 아카이브(ARCHIVE), 데이터 투명성(DATA)",
        ],
    }
    (PUBLIC_DIR / "databrew-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("Saved databrew-manifest.json")


if __name__ == "__main__":
    make_og_image(PUBLIC_DIR / "og-image.png")
    make_thumbnail(PUBLIC_DIR / "thumbnail.png")
    make_databrew_manifest()
