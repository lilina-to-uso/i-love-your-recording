/**
 * "contents" 키를 초 단위로 변환한다.
 * 허용 형식: 83, "83", "83.5", "1:23", "1:02:03"
 * 잘못된 형식이면 NaN.
 */
export function parseTime(key) {
  const s = String(key).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(s)) {
    return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
  }
  return NaN;
}

export function formatTime(sec) {
  if (!Number.isFinite(sec)) return '--:--';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** contents 오브젝트 → 시간순 정렬된 [{ time, text }] */
export function buildTimeline(contents) {
  const timeline = [];
  for (const [key, text] of Object.entries(contents ?? {})) {
    const time = parseTime(key);
    if (Number.isNaN(time)) {
      console.warn(`잘못된 timestamp 키 무시: "${key}"`);
      continue;
    }
    timeline.push({ time, text: String(text) });
  }
  return timeline.sort((a, b) => a.time - b.time);
}

/** time 이하인 마지막 항목의 index. 없으면 -1. (이진 탐색) */
export function findActiveIndex(timeline, time) {
  let lo = 0, hi = timeline.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timeline[mid].time <= time) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}

/**
 * 리뷰 구간 "range": { "start": 초, "end": 초 } (둘 다 생략 가능, "1:23.5" 형식도 허용)
 * → { start, end } (없으면 start 0, end Infinity). 잘못된 값은 무시.
 */
export function parseRange(range) {
  const pick = (v) => {
    const t = v == null || v === '' ? NaN : parseTime(v);
    return Number.isFinite(t) && t >= 0 ? t : NaN;
  };
  let start = pick(range?.start);
  let end = pick(range?.end);
  if (Number.isNaN(start)) start = 0;
  if (Number.isNaN(end) || end <= start) end = Infinity;
  return { start, end };
}
