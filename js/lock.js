/**
 * 잠금(비공개) 리뷰 암호화
 *
 * JSON 파일은 누구나 주소로 열어 볼 수 있으므로, 비공개 내용은 비밀번호로 암호화해서 저장한다.
 *   - 비밀번호 → PBKDF2(SHA-256, 25만 회) → AES-GCM 256 키
 *   - 공개: 제목, 원곡 아티스트, 날짜, 썸네일, 배경색
 *   - 암호화: Smule URL, m4a URL, 부른 사람, 코멘트
 *
 * JSON 의 "lock" 필드 형태:
 *   { "v": 1, "kdf": "PBKDF2-SHA256", "iter": 250000, "salt": "...", "iv": "...", "data": "..." }
 */

const ITERATIONS = 250_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** 비공개 내용 객체 → lock 필드 */
export async function lockSecret(secret, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(secret)));
  return { v: 1, kdf: 'PBKDF2-SHA256', iter: ITERATIONS, salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
}

/** lock 필드 + 비밀번호 → 비공개 내용 객체. 비밀번호가 틀리면 null. */
export async function unlockSecret(lock, password) {
  try {
    const key = await deriveKey(password, fromB64(lock.salt), lock.iter || ITERATIONS);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(lock.iv) }, key, fromB64(lock.data));
    return JSON.parse(dec.decode(plain));
  } catch {
    return null; // AES-GCM 은 비밀번호가 틀리면 복호화 자체가 실패함
  }
}

/** 리뷰가 잠겨 있는지 (lock 필드가 있으면 잠금) */
export const isLocked = (review) => review != null && review.lock != null;

/** 잠긴 리뷰 + 복호화한 비공개 내용 → 일반 리뷰와 같은 모양 */
export function mergeSecret(review, secret) {
  const { lock, ...open } = review;
  return {
    ...open,
    'target-url': secret['target-url'],
    audio: secret.audio,
    track: { ...(open.track ?? {}), cover_artist: secret.cover_artist },
    contents: secret.contents ?? {},
  };
}

/** 일반 리뷰 → (공개 부분, 비공개 부분) */
export function splitSecret(review) {
  const { 'target-url': targetUrl, audio, contents, track = {}, ...open } = review;
  const { cover_artist: coverArtist, ...openTrack } = track;
  if (Object.keys(openTrack).length) open.track = openTrack;
  return {
    open,
    secret: { 'target-url': targetUrl, audio, cover_artist: coverArtist ?? '', contents: contents ?? {} },
  };
}
