/**
 * 레코드판 플레이어 (리뷰 페이지와 입력 페이지가 함께 사용)
 * 필요한 마크업: #audio-player 안의 .platter, #ring, #ring-progress, #ring-markers,
 *               #vinyl, #ap-thumb, #ap-current, #ap-duration, #ap-toggle, #ap-repeat, #ap-mute, #ap-volume
 */
import { formatTime } from './timeline.js';
import { bindRepeat, bindVolume } from './controls.js';
import { setupMarkers } from './peek.js';

/** m4a 메타데이터를 이 시간 안에 못 받으면 실패로 봄 */
const AUDIO_TIMEOUT_MS = 10_000;
const $ = (id) => document.getElementById(id);

/** m4a 를 불러 본다. 메타데이터까지 받으면 true, 실패하거나 시간 초과면 false. */
export function probeAudio(audio, url) {
  return new Promise((resolve) => {
    const done = (ok) => {
      clearTimeout(timer);
      audio.removeEventListener('loadedmetadata', onOk);
      audio.removeEventListener('error', onErr);
      resolve(ok);
    };
    const onOk = () => done(true);
    const onErr = () => done(false);
    const timer = setTimeout(() => done(false), AUDIO_TIMEOUT_MS);
    audio.addEventListener('loadedmetadata', onOk);
    audio.addEventListener('error', onErr);
    audio.src = url;
  });
}

/**
 * @param {object} opts
 * @param {HTMLAudioElement} opts.audio  이미 probeAudio 로 불러온 오디오
 * @param {{time:number,text:string}[]} opts.timeline
 * @param {string} [opts.thumbUrl]
 * @param {(index:number) => void} opts.onPick   링의 코멘트 점/팝업에서 코멘트를 골랐을 때
 * @param {() => void} [opts.onFail]             재생 도중 음원 오류
 * @param {boolean} [opts.spaceToggles=true]     링에 포커스가 있을 때 스페이스로 재생/정지
 * @param {() => boolean} [opts.isPeekEnabled]   점 hover 팝업을 띄울지
 * @param {{start:number,end:number}} [opts.range] 리뷰 구간: 이 구간만 재생하고, 링 한 바퀴 = 구간
 * @returns {{ source: {time:number, playing:boolean, seek(t:number):void}, setTimeline(t): void, setLit(i, on): void }}
 */
export function setupAudioPlayer({ audio, timeline, thumbUrl, onPick, onFail, spaceToggles = true, isPeekEnabled, range }) {
  const playerEl = $('audio-player');
  const toggle = $('ap-toggle');
  const vinyl = $('vinyl');
  const ring = $('ring');
  const progress = $('ring-progress');
  const cur = $('ap-current');

  const total = Number.isFinite(audio.duration) ? audio.duration : 0;
  // 구간: 시작 ~ 끝 (시간 표시는 원본 m4a 기준 그대로)
  let start = Math.min(Math.max(0, range?.start ?? 0), total);
  let end = Math.min(range?.end ?? total, total);
  if (!(end - start >= 1)) { start = 0; end = total; } // 너무 짧거나 잘못된 구간은 무시
  const duration = end - start; // 링 한 바퀴 길이
  const limited = start > 0 || end < total;
  const clamp = (t) => Math.min(end, Math.max(start, t));

  $('ap-duration').textContent = formatTime(end);
  ring.setAttribute('aria-valuemin', String(Math.round(start)));
  ring.setAttribute('aria-valuemax', String(Math.round(end)));
  if (start > 0) audio.currentTime = start;

  const thumb = $('ap-thumb');
  if (thumbUrl) { thumb.src = thumbUrl; thumb.hidden = false; }
  else thumb.hidden = true;

  // 링 위에 코멘트 위치 점 (12시 방향이 0, 시계 방향). hover 하면 ±2초 코멘트 팝업
  const markers = setupMarkers({
    markersGroup: $('ring-markers'),
    timeline,
    start,
    duration,
    onPick,
    isPeekEnabled,
  });

  // 진행률 표시
  let dragTime = null; // 드래그 중이면 미리보기 시간
  let shownSec = -1;   // 마지막으로 표시한 초
  const paint = () => {
    const t = dragTime ?? audio.currentTime;
    const pct = duration ? Math.min(100, Math.max(0, ((t - start) / duration) * 100)) : 0;
    progress.style.strokeDashoffset = (100 - pct).toFixed(3);
    // 글자·접근성 값은 초가 바뀔 때만 갱신 (매 프레임 DOM 을 건드리지 않게)
    const sec = Math.floor(t);
    if (sec !== shownSec) {
      shownSec = sec;
      cur.textContent = formatTime(t);
      ring.setAttribute('aria-valuenow', String(sec));
    }
  };

  // 재생 / 일시정지: 레코드판을 눌러도, 버튼을 눌러도 됨
  const togglePlay = () => (audio.paused ? audio.play().catch(() => {}) : audio.pause());
  toggle.addEventListener('click', togglePlay);
  vinyl.addEventListener('click', togglePlay);
  const syncState = () => {
    const playing = !audio.paused;
    playerEl.classList.toggle('playing', playing);
    toggle.setAttribute('aria-label', playing ? '일시정지' : '재생');
    vinyl.setAttribute('aria-label', playing ? '일시정지' : '재생');
  };
  audio.addEventListener('play', syncState);
  audio.addEventListener('pause', syncState);
  audio.addEventListener('ended', syncState);
  audio.addEventListener('timeupdate', paint);
  audio.addEventListener('seeked', paint);

  bindRepeat($('ap-repeat'), audio);
  bindVolume($('ap-mute'), $('ap-volume'), audio);

  // 링을 클릭/드래그해서 위치 이동
  const timeAt = (e) => {
    const r = ring.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let angle = Math.atan2(dx, -dy); // 12시 = 0, 시계 방향
    if (angle < 0) angle += 2 * Math.PI;
    return start + (angle / (2 * Math.PI)) * duration;
  };
  ring.addEventListener('pointerdown', (e) => {
    if (!duration) return;
    ring.setPointerCapture(e.pointerId);
    dragTime = timeAt(e);
    paint();
  });
  ring.addEventListener('pointermove', (e) => {
    if (dragTime === null) return;
    dragTime = timeAt(e);
    paint();
  });
  const endDrag = () => {
    if (dragTime === null) return;
    audio.currentTime = dragTime;
    dragTime = null;
    paint();
  };
  ring.addEventListener('pointerup', endDrag);
  ring.addEventListener('pointercancel', () => { dragTime = null; paint(); });

  // 키보드: ←/→ 5초 이동, 스페이스 재생
  ring.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') audio.currentTime = clamp(audio.currentTime + 5);
    else if (e.key === 'ArrowLeft') audio.currentTime = clamp(audio.currentTime - 5);
    else if (e.key === ' ' && spaceToggles) togglePlay();
    else return;
    e.preventDefault();
    paint();
  });

  if (onFail) audio.addEventListener('error', () => onFail(), { once: true });

  // 구간 끝에 닿은 상태에서 재생하면 구간 처음부터
  if (limited) {
    audio.addEventListener('play', () => {
      if (audio.currentTime >= end - 0.05 || audio.currentTime < start - 0.05) audio.currentTime = start;
    });
  }

  // 매 프레임: 구간 지키기 + 지난 점 표시 (timeupdate 는 초당 4회 정도라 늦음)
  (function trackPlayhead() {
    if (limited && dragTime === null) {
      const t = audio.currentTime;
      if (t < start - 0.05) {
        audio.currentTime = start;            // 원본 끝에서 반복되어 0초로 돌아간 경우 등
      } else if (!audio.paused && t >= end) {
        if (audio.loop) audio.currentTime = start; // 반복 재생: 구간 처음으로
        else { audio.pause(); audio.currentTime = end; }
      }
    }
    markers.setPlayhead(audio.currentTime);
    // 진행 바는 매 프레임 그림 (timeupdate 만으로는 초당 4번 정도라 뚝뚝 끊겨 보임)
    if (!audio.paused && dragTime === null) paint();
    requestAnimationFrame(trackPlayhead);
  })();

  spinWithInertia(thumb, audio);

  paint();
  syncState();
  playerEl.hidden = false;

  return {
    source: {
      get time() { return audio.currentTime; },
      get playing() { return !audio.paused; },
      seek(t) { audio.currentTime = clamp(t); audio.play().catch(() => {}); },
    },
    setTimeline: (t) => markers.update(t),
    setLit: (i, on) => markers.setLit(i, on),
    hidePeek: () => markers.hidePeek(),
  };
}

/**
 * 썸네일 회전: 실제 턴테이블처럼 재생하면 서서히 가속, 멈추면 서서히 감속.
 * 한 바퀴 시간은 CSS 변수 --spin-duration (기본 9s).
 */
const ACCEL_TAU = 0.45; // 가속 시간 상수(초): 약 1.3초 만에 정속
const DECEL_TAU = 0.6;  // 감속 시간 상수(초): 약 1.8초에 걸쳐 멈춤

function spinWithInertia(img, audio) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const secondsPerTurn = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spin-duration')) || 9;
  const fullSpeed = 360 / secondsPerTurn; // 도/초

  let angle = 0;
  let speed = 0; // 0 ~ 1 (정속 대비)
  let last = performance.now();

  (function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); // 탭 전환 후 복귀 시 튀지 않게
    last = now;
    const target = audio.paused ? 0 : 1;
    const tau = target > speed ? ACCEL_TAU : DECEL_TAU;
    speed += (target - speed) * (1 - Math.exp(-dt / tau));
    if (target === 0 && speed < 0.002) speed = 0;

    if (speed > 0) {
      angle = (angle + fullSpeed * speed * dt) % 360;
      img.style.transform = `rotate(${angle.toFixed(2)}deg)`;
    }
    requestAnimationFrame(frame);
  })(last);
}
