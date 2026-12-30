#!/usr/bin/env python3
"""reviews/*.json 을 읽어 목차용 reviews/index.json 을 생성한다.

GitHub Pages는 디렉터리 목록을 제공하지 않으므로, 배포 시(또는 로컬에서) 이 스크립트로 만든다.
JSON 문법 오류나 필수 필드 누락이 있으면 실패해서 잘못된 배포를 막는다.
"""
import json
import re
import sys
from pathlib import Path

REVIEWS_DIR = Path(__file__).resolve().parent.parent / "reviews"
OUTPUT = REVIEWS_DIR / "index.json"
ID_PATTERN = re.compile(r"^[\w-]+$")
HEX_COLOR = re.compile(r"^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
SMULE_URL = re.compile(r"^https://(www\.)?smule\.com/recording/")


def valid_range(rng) -> bool:
    """리뷰 구간: start/end 는 0 이상의 초(숫자), 둘 다 있으면 start < end"""
    if not isinstance(rng, dict) or not set(rng) <= {"start", "end"}:
        return False
    vals = {k: v for k, v in rng.items() if v is not None}
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 for v in vals.values()):
        return False
    return not ("start" in vals and "end" in vals and vals["start"] >= vals["end"])


def main() -> int:
    entries, errors = [], []

    for path in sorted(REVIEWS_DIR.glob("*.json")):
        if path == OUTPUT:
            continue
        rid = path.stem
        if not ID_PATTERN.match(rid):
            errors.append(f"{path.name}: 파일명은 영문/숫자/_/- 만 사용할 수 있습니다")
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            errors.append(f"{path.name}: JSON 오류 - {e}")
            continue
        lock = data.get("lock")
        if lock is not None:
            # 잠금 리뷰: 비공개 내용은 암호화되어 있어야 함 (평문 비밀번호는 누구나 볼 수 있으므로 거부)
            if not (isinstance(lock, dict) and all(isinstance(lock.get(k), str) and lock[k] for k in ("salt", "iv", "data"))):
                errors.append(f'{path.name}: "lock" 은 작성 페이지(editor.html)에서 비밀번호로 암호화해 저장해야 합니다')
                continue
            leaked = [k for k in ("target-url", "audio", "contents") if k in data] + \
                     (["track.cover_artist"] if "cover_artist" in (data.get("track") or {}) else [])
            if leaked:
                errors.append(f'{path.name}: 잠금 리뷰인데 비공개 항목이 평문으로 들어 있습니다 - {", ".join(leaked)}')
                continue
        elif not SMULE_URL.match(data.get("target-url", "")):
            errors.append(f'{path.name}: "target-url" 이 Smule 녹음 URL이 아닙니다')
            continue
        bad = [k for k in ("audio", "thumb-url")
               if data.get(k) is not None and not str(data[k]).startswith("https://")]
        if bad:
            errors.append(f'{path.name}: {", ".join(bad)} 는 https:// 로 시작하는 URL이어야 합니다')
            continue
        color = data.get("bgr-color")
        if color is not None and not HEX_COLOR.match(str(color)):
            errors.append(f'{path.name}: "bgr-color" 는 #rgb / #rrggbb 형식이어야 합니다 - {color}')
            continue
        rng = data.get("range")
        if rng is not None and not valid_range(rng):
            errors.append(f'{path.name}: "range" 는 {{"start": 초, "end": 초}} 형식이고 start < end 여야 합니다')
            continue
        track = data.get("track") or {}
        entries.append({
            "id": rid,
            "title": data.get("title", ""),
            "original_artist": track.get("original_artist", ""),
            "cover_artist": "" if lock is not None else track.get("cover_artist", ""),
            "date": data.get("date", ""),
            "thumb": data.get("thumb-url") or track.get("cover", ""),
            **({"locked": True} if lock is not None else {}),
        })

    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1

    # 날짜 최신순, 날짜 없는 항목은 뒤로
    entries.sort(key=lambda e: (e["date"] != "", e["date"]), reverse=True)
    OUTPUT.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{OUTPUT.relative_to(REVIEWS_DIR.parent)}: {len(entries)}개 리뷰")
    return 0


if __name__ == "__main__":
    sys.exit(main())
