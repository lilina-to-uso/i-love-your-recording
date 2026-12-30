import { toEmbedUrl } from './smule.js';
import { buildTimeline, findActiveIndex, formatTime, parseRange } from './timeline.js';
import { ToastLayer } from './toast.js';
import { applyBackdrop } from './backdrop.js';
import { probeAudio, setupAudioPlayer } from './player.js';
import { isLocked, unlockSecret, mergeSecret } from './lock.js';

/** 코멘트를 timestamp보다 이만큼(초) 먼저 띄운다 ("재생할 즈음에") */
const LEAD_SECONDS = 0.3;

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const notesEl = $('notes');
const listEl = $('comment-list');
const audio = $('audio');

/**
 * 현재 재생 위치를 알려 주는 쪽 (<audio>). 임베드일 때는 null.
 * { time: number, playing: boolean, seek(seconds): void }
 */
let source = null;
let player = null; // 직접 플레이어일 때 setupAudioPlayer 결과

/* ───────────── 보기 옵션 (브라우저에 기억) ───────────── */

function bindOption(id, key, onChange) {
  const box = $(id);
  box.checked = localStorage.getItem(key) === '1';
  box.addEventListener('change', () => {
    localStorage.setItem(key, box.checked ? '1' : '0');
    onChange?.(box.checked);
  });
  // 모바일에서는 옵션이 숨겨져 있으므로 (PC 에서 켜 둔 값이 있어도) 적용하지 않음
  return () => box.checked && matchMedia('(min-width: 900px)').matches;
}
const noPeek = bindOption('opt-no-peek', 'ilyr:opt:no-peek', (on) => { if (on) player?.hidePeek(); });
const noToast = bindOption('opt-no-toast', 'ilyr:opt:no-toast');

function fail(message) {
  statusEl.hidden = false;
  statusEl.textContent = message;
  statusEl.classList.add('error');
}

async function loadReview(id) {
  // 경로 조작 방지: id는 파일명 문자만 허용
  if (!id || !/^[\w-]+$/.test(id)) throw new Error('잘못된 리뷰 id 입니다.');
  const res = await fetch(`reviews/${id}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`리뷰를 찾을 수 없습니다: ${id}`);
  return res.json();
}

function renderHeader(review) {
  const track = review.track ?? {};
  const title = review.title || '';
  $('review-title').textContent = title;
  $('review-meta').textContent = [track.original_artist, track.cover_artist, review.date]
    .filter(Boolean).join(' · ');
  if (title) document.title = `${title} · ⓣⓐⓚⓐⓡⓐⓜⓞⓝⓞ`;
  $('source-link').href = review['target-url'];
}

/* ───────────── 1순위: 직접 만든 플레이어 (js/player.js) ───────────── */

function startAudioPlayer(timeline, thumbUrl, onFail, range) {
  player = setupAudioPlayer({
    audio,
    timeline,
    thumbUrl,
    onFail,
    range,
    isPeekEnabled: () => !noPeek(),
    onPick: (j) => {
      audio.currentTime = timeline[j].time;
      audio.play().catch(() => {});
      sync.jumpTo(j);
    },
  });
  source = player.source;
  toasts = new ToastLayer($('audio-player').querySelector('.toast-layer'));
}

/* ───────────── 2순위: Smule 임베드 ───────────── */

// iframe 안의 재생 위치는 읽을 수 없으므로, 임베드일 때는
// 타이밍 연동(토스트 · 하이라이트 · 자동 스크롤)을 끄고 코멘트를 목록으로만 보여 준다.
function setupEmbed(targetUrl, { notice = false } = {}) {
  source = null;
  toasts = null;
  player = null;
  sync.reset();

  $('embed').src = toEmbedUrl(targetUrl);
  $('embed-notice').hidden = !notice;
  $('audio-player').hidden = true;
  $('embed-player').hidden = false;
  $('review').classList.add('embed-mode');
}

/* ───────────── 코멘트 ───────────── */

const desktop = matchMedia('(min-width: 900px)');
/** 사용자가 코멘트 목록을 직접 스크롤한 뒤 이 시간 동안은 자동 스크롤하지 않음 */
const MANUAL_SCROLL_GRACE_MS = 3000;
/** 프레임 사이에 시간이 이보다 많이 튀면 "이동(seek)"으로 보고 토스트를 건너뜀 */
const JUMP_SECONDS = 1.5;

let toasts = null; // 현재 플레이어의 ToastLayer
let lastManualScroll = 0;
['wheel', 'touchmove', 'keydown'].forEach((type) =>
  notesEl.addEventListener(type, () => { lastManualScroll = performance.now(); }, { passive: true }));

function renderCommentList(timeline) {
  const items = timeline.map(({ time, text }, i) => {
    // 코멘트 한 줄 전체가 클릭 영역
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'comment-item';
    const ts = document.createElement('span');
    ts.className = 'timestamp';
    ts.textContent = formatTime(time);
    const body = document.createElement('span');
    body.className = 'comment-text';
    body.textContent = text;
    btn.append(ts, body);
    btn.addEventListener('click', () => {
      if (!source) return;
      source.seek(time);
      sync.jumpTo(i); // 누른 코멘트는 바로 토스트로
    });
    li.append(btn);
    return li;
  });
  listEl.replaceChildren(...items);
  $('comment-count').textContent = timeline.length ? String(timeline.length) : '';
  return items;
}

/** 코멘트 토스트 띄우기: 떠 있는 동안 링의 그 점은 흰 하트로 */
function showToast(i) {
  if (!toasts || noToast()) return;
  const { text, time } = sync.timeline[i];
  player?.setLit(i, true);
  toasts.show(text, time, () => player?.setLit(i, false));
}

/** 목록에서 해당 코멘트를 잠깐 은은하게 강조 */
function flash(li) {
  li.classList.remove('flash');
  void li.offsetWidth; // 애니메이션 재시작
  li.classList.add('flash');
}

/** 코멘트 목록(오른쪽 칸) 안에서만, 해당 코멘트가 가운데 오도록 부드럽게 스크롤 */
function scrollToItem(li) {
  if (!desktop.matches) return;
  if (performance.now() - lastManualScroll < MANUAL_SCROLL_GRACE_MS) return;
  const top = li.offsetTop - listEl.clientHeight / 2 + li.offsetHeight / 2;
  listEl.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

const sync = {
  timeline: [],
  items: [],
  rangeStart: 0,   // 리뷰 구간 시작 (range.start)
  activeIndex: -2, // 최초 1회 반드시 갱신되도록
  firedIndex: -1,  // 토스트를 마지막으로 띄운 코멘트
  lastTime: null,

  /** 강조 상태를 모두 지우고 처음 상태로 */
  reset() {
    this.items.forEach((li) => li.classList.remove('active', 'flash'));
    this.activeIndex = -2;
    this.firedIndex = -1;
    this.lastTime = null;
  },

  start(timeline, items, rangeStart = 0) {
    this.timeline = timeline;
    this.items = items;
    this.rangeStart = rangeStart;
    const loop = () => { this.tick(); requestAnimationFrame(loop); };
    loop();
  },

  /** 목록에서 직접 누른 코멘트: 바로 토스트 + 강조 */
  jumpTo(i) {
    this.firedIndex = i;
    this.lastTime = this.timeline[i].time + LEAD_SECONDS;
    this.setActive(i);
    showToast(i);
  },

  setActive(idx) {
    if (idx === this.activeIndex) return;
    this.items[this.activeIndex]?.classList.remove('active');
    this.activeIndex = idx;
    if (idx < 0) return;
    const li = this.items[idx];
    li.classList.add('active');
    flash(li);
    scrollToItem(li);
  },

  tick() {
    if (!source) return;
    const t = source.time + LEAD_SECONDS;
    const idx = findActiveIndex(this.timeline, t);

    // 크게 이동(seek)했으면 지나친 코멘트들은 토스트 없이 건너뜀
    // (처음 시작할 때 이미 곡 중간이면 그것도 이동으로 취급)
    const jumped = this.lastTime === null
      ? source.time > this.rangeStart + 0.05
      : t < this.lastTime - 0.05 || t - this.lastTime > JUMP_SECONDS;
    // 처음(구간 시작)으로 돌아간 경우(반복 재생 등)는 다시 처음부터 토스트를 띄움
    if (jumped) this.firedIndex = source.time < this.rangeStart + 0.5 ? -1 : idx;
    this.lastTime = t;

    // 재생 중에 새로 도달한 코멘트만 토스트
    if (source.playing) {
      while (this.firedIndex < idx) {
        this.firedIndex++;
        showToast(this.firedIndex);
      }
    }
    this.setActive(idx);
  },
};

/* ───────────── 잠금 리뷰 ───────────── */

/** 잠금 화면을 보여 주고, 비밀번호가 맞으면 비공개 내용을 합친 리뷰를 돌려줌 (열 때마다 물어봄) */
async function unlock(review) {
  const track = review.track ?? {};
  const thumb = review['thumb-url'] || track.cover;
  const lockThumb = $('lock-thumb');
  if (thumb) lockThumb.src = thumb; else lockThumb.hidden = true;
  $('lock-title').textContent = review.title || '';
  $('lock-meta').textContent = [track.original_artist, '비공개', review.date].filter(Boolean).join(' · ');
  if (review.title) document.title = `${review.title} · ⓣⓐⓚⓐⓡⓐⓜⓞⓝⓞ`;

  statusEl.hidden = true;
  $('lock-screen').hidden = false;
  const input = $('lock-input');
  const errorEl = $('lock-error');
  input.focus();

  return new Promise((resolve) => {
    $('lock-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = input.value;
      if (!password) return;
      $('lock-submit').disabled = true;
      errorEl.textContent = '';
      const secret = await unlockSecret(review.lock, password);
      $('lock-submit').disabled = false;
      if (!secret) {
        errorEl.textContent = '비밀번호가 맞지 않아요';
        input.select();
        $('lock-form').animate(
          [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' },
           { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
          { duration: 320, easing: 'ease-out' },
        );
        return;
      }
      $('lock-screen').hidden = true;
      resolve(mergeSecret(review, secret));
    });
  });
}

/* ───────────── 시작 ───────────── */

try {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  // 테스트용: review.html?id=...&player=embed 로 열면 m4a 를 건너뛰고 임베드로 표시
  const forceEmbed = params.get('player') === 'embed';
  let review = await loadReview(id);
  if (isLocked(review)) {
    // 잠금 화면 뒤 배경도 (블러된) 썸네일로
    applyBackdrop({ color: review['bgr-color'], imageUrl: review['thumb-url'] || review.track?.cover });
    review = await unlock(review);
  }
  const targetUrl = review['target-url'];
  toEmbedUrl(targetUrl); // 형식 검증 (잘못되면 여기서 에러)
  // 리뷰 구간 밖의 코멘트는 보여 주지 않음
  const range = parseRange(review.range);
  const timeline = buildTimeline(review.contents).filter(({ time }) => time >= range.start && time <= range.end);

  const thumbUrl = review['thumb-url'] || review.track?.cover;
  applyBackdrop({ color: review['bgr-color'], imageUrl: thumbUrl });
  renderHeader(review);
  const items = renderCommentList(timeline);
  statusEl.hidden = true;
  $('review').hidden = false;

  let fellBack = false;
  const fallback = () => {
    if (fellBack) return;
    fellBack = true;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    setupEmbed(targetUrl, { notice: true });
  };

  if (forceEmbed) {
    setupEmbed(targetUrl);
  } else if (review.audio && await probeAudio(audio, review.audio)) {
    startAudioPlayer(timeline, thumbUrl, fallback, range);
  } else if (review.audio) {
    console.warn('음원을 불러오지 못해 임베드로 전환:', review.audio);
    fallback();
  } else {
    setupEmbed(targetUrl);
  }

  sync.start(timeline, items, range.start);
} catch (err) {
  console.error(err);
  fail(err.message);
}
