#!/usr/bin/env python3
"""reviews/*.json 중 "lock" 이 평문 문자열인 리뷰를 그 비밀번호로 암호화해서 덮어쓴다.

    "lock": "비밀번호"   →   "lock": { "v": 1, ..., "salt": "...", "iv": "...", "data": "..." }

비공개 항목(target-url, audio, track.cover_artist, contents)은 암호문 안으로 들어가고
평문 비밀번호는 파일에서 사라진다. js/lock.js 와 같은 방식(PBKDF2-SHA256 25만 회 + AES-GCM)이라
브라우저에서 같은 비밀번호로 열 수 있다.

push 하기 전에 로컬에서 실행할 것:  python3 scripts/lock_reviews.py
필요 패키지: cryptography  (pip install cryptography)
"""
import base64
import hashlib
import json
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

REVIEWS_DIR = Path(__file__).resolve().parent.parent / "reviews"
ITERATIONS = 250_000


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def lock_review(review: dict, password: str) -> dict:
    track = dict(review.get("track") or {})
    secret = {
        "target-url": review.get("target-url", ""),
        "audio": review.get("audio", ""),
        "cover_artist": track.pop("cover_artist", ""),
        "contents": review.get("contents", {}),
    }
    salt, iv = os.urandom(16), os.urandom(12)
    key = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, ITERATIONS, dklen=32)
    data = AESGCM(key).encrypt(iv, json.dumps(secret, ensure_ascii=False).encode("utf-8"), None)

    out = {k: v for k, v in review.items() if k not in ("lock", "target-url", "audio", "contents", "track")}
    if track:
        out["track"] = track
    out["lock"] = {"v": 1, "kdf": "PBKDF2-SHA256", "iter": ITERATIONS, "salt": b64(salt), "iv": b64(iv), "data": b64(data)}
    return out


def main() -> int:
    count = 0
    for path in sorted(REVIEWS_DIR.glob("*.json")):
        if path.name == "index.json":
            continue
        review = json.loads(path.read_text(encoding="utf-8"))
        password = review.get("lock")
        if not isinstance(password, str):
            continue
        if not password:
            print(f"{path.name}: lock 이 빈 문자열입니다 — 건너뜀", file=sys.stderr)
            continue
        path.write_text(json.dumps(lock_review(review, password), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"{path.name}: 암호화 완료")
        count += 1
    if count == 0:
        print("암호화할 리뷰가 없습니다 (평문 lock 없음)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
