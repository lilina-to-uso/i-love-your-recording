/**
 * 리뷰 JSON 입력 페이지
 *  - 정보 입력 → Load → 레코드판 플레이어로 재생
 *  - 재생 중 Space → 일시정지 + 그 시점(소수점 5자리) 코멘트 팝업 → Enter 로 보관
 *  - 저장 → <파일 이름>.json 다운로드
 * 작성 중인 내용은 브라우저(localStorage)에 자동 보관된다.
 */
import { probeAudio, setupAudioPlayer } from './player.js';
import { applyBackdrop } from './backdrop.js';
import { parseTime, parseRange } from './timeline.js';
import { ToastLayer } from './toast.js';
import { isLocked, lockSecret, unlockSecret, mergeSecret, splitSecret } from './lock.js';

const DRAFT_KEY = 'ilyr:editor-draft';
const AUTOLOAD_KEY = 'ilyr:editor-autoload';
const PREVIEW_KEY = 'ilyr:editor-toast-preview';
const LOCK_PW_KEY = 'ilyr:editor-lock-password';
/** 리뷰 페이지와 같게: 코멘트를 timestamp 보다 이만큼 먼저 띄움 */
const LEAD_SECONDS = 0.3;
const FIELDS = ['title', 'target-url', 'audio', 'thumb-url', 'original_artist', 'cover_artist', 'date', 'bgr-color',
  'range-start', 'range-end', 'filename'];

const $ = (id) => document.getElementById(id);
const form = $('meta-form');
const audio = $('audio');
const statusEl = $('editor-status');
const listEl = $('comment-list');
const dialog = $('comment-dialog');
const input = $('comment-input');

/** 코멘트: { key: "62.12345", time: 62.12345, text } — 시간순 정렬 유지 */
let comments = [];
let player = null; // Load 후 setupAudioPlayer 결과

/* ───────────── 유틸 ───────────── */

/** 1:02.12345 형식 (소수점 아래 5자리) */
function formatPrecise(sec) {
  const m = Math.floor(sec / 60);
  const s = (sec - m * 60).toFixed(5).padStart(8, '0');
  return `${m}:${s}`;
}

function setStatus(message, kind = '') {
  statusEl.textContent = message;
  statusEl.className = `editor-status ${kind}`;
}

const field = (name) => form.elements.namedItem(name);
const value = (name) => field(name).value.trim();

/* ───────────── 리뷰 구간 ───────────── */

/** 입력칸의 구간 → { start, end } (비었으면 0 / Infinity) */
const currentRange = () => parseRange({ start: value('range-start'), end: value('range-end') });
const inRange = (time, { start, end } = currentRange()) => time >= start && time <= end;

/** "현재 위치" 버튼: 재생 위치를 그 칸에 넣기 */
document.querySelectorAll('[data-range-now]').forEach((btn) => {
  btn.addEventListener('click', () => {
    field(btn.dataset.rangeNow).value = formatPrecise(audio.currentTime);
    renderComments(); // 구간 밖 코멘트 표시 갱신 + 자동 보관
  });
});

/* ───────────── 자동 보관 ───────────── */

function saveDraft() {
  const data = Object.fromEntries(FIELDS.map((n) => [n, field(n).value]));
  data.comments = comments.map(({ key, text }) => ({ key, text }));
  localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
}

function restoreDraft() {
  try {
    const data = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (!data) return false;
    FIELDS.forEach((n) => { if (typeof data[n] === 'string') field(n).value = data[n]; });
    comments = (data.comments || []).map(({ key, text }) => ({ key, time: Number(key), text }))
      .filter((c) => Number.isFinite(c.time));
    sortComments();
    return true;
  } catch {
    return false;
  }
}

/* ───────────── 폼 ───────────── */

function syncColorPicker() {
  const v = value('bgr-color');
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
    $('bgr-picker').value = v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v;
  }
}

function updateLoadButton() {
  $('load-btn').disabled = !(value('audio') && value('thumb-url'));
}

/** 배경색·썸네일을 바꾸면 바로 배경에 반영 */
function refreshBackdrop() {
  applyBackdrop({ color: value('bgr-color'), imageUrl: value('thumb-url') });
}

form.addEventListener('input', (e) => {
  if (e.target.name === 'range-start' || e.target.name === 'range-end') markOutOfRange();
  updateLoadButton();
  syncColorPicker();
  refreshBackdrop();
  saveDraft();
});
$('bgr-picker').addEventListener('input', (e) => {
  field('bgr-color').value = e.target.value;
  refreshBackdrop();
  saveDraft();
});
// 폼 안에서 Enter 를 눌러도 제출(새로고침)되지 않게
form.addEventListener('submit', (e) => e.preventDefault());

/* ───────────── Load ───────────── */

async function load() {
  const url = value('audio');
  const thumb = value('thumb-url');
  if (!url || !thumb) return;

  // 이미 한 번 불러왔으면 플레이어를 깨끗하게 새로 만들기 위해 새로고침 후 자동 Load
  if (player) {
    saveDraft();
    sessionStorage.setItem(AUTOLOAD_KEY, '1');
    // 비밀번호는 자동 보관하지 않으므로, 새로고침하는 동안만 이 탭에 잠깐 맡겨 둠
    sessionStorage.setItem(LOCK_PW_KEY, $('lock-password').value);
    location.reload();
    return;
  }

  setStatus('음원을 불러오는 중…');
  $('load-btn').disabled = true;
  const ok = await probeAudio(audio, url);
  updateLoadButton();
  if (!ok) {
    setStatus('m4a 를 불러오지 못했어요. 주소를 확인해 주세요.', 'error');
    return;
  }

  refreshBackdrop();
  player = setupAudioPlayer({
    audio,
    timeline: comments,
    thumbUrl: thumb,
    spaceToggles: false, // 스페이스는 아래에서 "코멘트 작성"으로 씀
    onPick: (i) => {
      audio.currentTime = comments[i].time;
      audio.play().catch(() => {});
    },
  });
  startToastPreview();
  document.querySelectorAll('[data-range-now]').forEach((btn) => { btn.disabled = false; });
  setStatus('준비 완료! 재생하다가 Space 를 눌러 코멘트를 남겨 보세요.', 'ok');
}

/* ───────────── 코멘트 토스트 미리보기 ───────────── */

const previewBox = $('toast-preview');
previewBox.checked = localStorage.getItem(PREVIEW_KEY) === '1';
previewBox.addEventListener('change', () => {
  localStorage.setItem(PREVIEW_KEY, previewBox.checked ? '1' : '0');
});

/** 리뷰 페이지처럼, 재생이 코멘트 시점을 지날 때 토스트를 띄움 (체크했을 때만) */
function startToastPreview() {
  const toasts = new ToastLayer($('audio-player').querySelector('.toast-layer'));
  let last = null;
  (function tick() {
    requestAnimationFrame(tick);
    const t = audio.currentTime + LEAD_SECONDS;
    const prev = last;
    // 멈춰 있을 땐 실제 위치를 기억 → 다시 재생하면 그 직후 코멘트부터 뜸
    // (Space 로 막 남긴 코멘트는 정확히 그 위치라 다시 뜨지 않음)
    // (0초에 멈춰 있으면 0초 코멘트도 뜨도록 -1, 그 외엔 반올림 오차만큼 여유)
    last = !audio.paused ? t : audio.currentTime === 0 ? -1 : audio.currentTime + 0.001;
    if (prev === null || audio.paused || !previewBox.checked) return;
    let from;
    if (t < prev - 0.05) {
      if (audio.currentTime >= 0.5) return; // 뒤로 이동
      from = -Infinity;                     // 처음으로 돌아감 (반복 재생 등)
    } else {
      if (t - prev > 1.5) return;           // 앞으로 크게 이동
      from = prev;
    }
    for (const c of comments) {
      if (c.time > from && c.time <= t) {
        const i = comments.indexOf(c);
        player?.setLit(i, true);
        toasts.show(c.text, c.time, () => player?.setLit(i, false));
      }
    }
  })();
}
$('load-btn').addEventListener('click', load);

/* ───────────── 코멘트 목록 ───────────── */

function sortComments() {
  comments.sort((a, b) => a.time - b.time);
}

function renderComments() {
  sortComments();
  $('comment-count').textContent = comments.length ? String(comments.length) : '';
  $('empty-notes').hidden = comments.length > 0;

  listEl.replaceChildren(...comments.map((c) => {
    const li = document.createElement('li');
    li.className = 'editor-comment';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'comment-item';
    btn.title = '이 시점으로 이동';
    const ts = document.createElement('span');
    ts.className = 'timestamp';
    ts.textContent = formatPrecise(c.time);
    const body = document.createElement('span');
    body.className = 'comment-text';
    body.textContent = c.text;
    btn.append(ts, body);
    btn.addEventListener('click', (e) => {
      if (nudgedJustNow) { e.preventDefault(); return; } // 타이밍 드래그 직후의 클릭은 무시
      if (!player) return;
      audio.currentTime = c.time;
    });
    bindNudge(ts, c);

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'row-action';
    edit.setAttribute('aria-label', '수정');
    edit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/></svg>';
    edit.addEventListener('click', () => openDialog({ time: c.time, edit: c }));

    li.append(btn, edit);
    return li;
  }));

  markOutOfRange();
  player?.setTimeline(comments);
  saveDraft();
}

/** 리뷰 구간 밖의 코멘트는 흐리게 (리뷰 페이지에서는 보이지 않음) */
function markOutOfRange() {
  const range = currentRange();
  [...listEl.children].forEach((li, i) => {
    const out = comments[i] && !inRange(comments[i].time, range);
    li.classList.toggle('out-of-range', Boolean(out));
    li.title = out ? '리뷰 구간 밖이라 리뷰 페이지에서는 보이지 않아요' : '';
  });
}

/* ───────────── 타임스탬프 미세 조정 (좌우 드래그 ±0.5초) ───────────── */

const NUDGE_MAX = 0.5;          // 초
const NUDGE_PX_PER_SEC = 200;   // 100px 드래그 = 0.5초
const NUDGE_THRESHOLD_PX = 4;   // 이만큼 움직여야 드래그로 봄 (그 전엔 그냥 클릭)
let nudgedJustNow = false;

const nudgePop = document.createElement('div');
nudgePop.className = 'nudge-pop';
nudgePop.hidden = true;
nudgePop.innerHTML = `
  <div class="nudge-scale">
    <span class="nudge-tick" style="--at:0"></span><span class="nudge-tick" style="--at:.25"></span>
    <span class="nudge-tick zero" style="--at:.5"></span>
    <span class="nudge-tick" style="--at:.75"></span><span class="nudge-tick" style="--at:1"></span>
    <span class="nudge-fill"></span>
    <span class="nudge-knob"></span>
  </div>
  <div class="nudge-labels"><span>-0.5s</span><span>0</span><span>+0.5s</span></div>
  <div class="nudge-value"><b class="nudge-delta"></b><span class="nudge-time"></span></div>`;
document.body.append(nudgePop);

function bindNudge(ts, c) {
  ts.classList.add('nudgeable');
  ts.title = '좌우로 드래그해서 타이밍 조절 (±0.5초)';

  ts.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const x0 = e.clientX;
    let delta = 0;
    let dragging = false;

    const render = () => {
      const k = delta / NUDGE_MAX; // -1 ~ 1
      nudgePop.style.setProperty('--k', String(k));
      nudgePop.querySelector('.nudge-delta').textContent = `${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(2)}s`;
      nudgePop.querySelector('.nudge-time').textContent = formatPrecise(Math.max(0, c.time + delta));
      ts.textContent = formatPrecise(Math.max(0, c.time + delta));
    };

    const move = (ev) => {
      const dx = ev.clientX - x0;
      if (!dragging) {
        if (Math.abs(dx) < NUDGE_THRESHOLD_PX) return;
        dragging = true;
        ts.classList.add('nudging');
        const r = ts.getBoundingClientRect();
        nudgePop.style.left = `${x0}px`;
        nudgePop.style.top = `${r.top}px`;
        nudgePop.hidden = false;
        requestAnimationFrame(() => nudgePop.classList.add('show'));
      }
      delta = Math.max(-NUDGE_MAX, Math.min(NUDGE_MAX, dx / NUDGE_PX_PER_SEC));
      delta = Math.round(delta * 100) / 100; // 0.01초 단위
      render();
    };

    const finish = (apply) => {
      ts.removeEventListener('pointermove', move);
      ts.removeEventListener('pointerup', onUp);
      ts.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      if (!dragging) return;
      ts.classList.remove('nudging');
      nudgePop.classList.remove('show');
      setTimeout(() => { if (!nudgePop.classList.contains('show')) nudgePop.hidden = true; }, 160);
      // 드래그를 놓을 때 생기는 click 이 "이 시점으로 이동" 으로 처리되지 않게
      nudgedJustNow = true;
      setTimeout(() => { nudgedJustNow = false; }, 0);
      if (apply && delta !== 0) retime(c, c.time + delta);
      else ts.textContent = formatPrecise(c.time);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); finish(false); } };

    ts.setPointerCapture(e.pointerId);
    ts.addEventListener('pointermove', move);
    ts.addEventListener('pointerup', onUp);
    ts.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
  });
}

/** 코멘트 시점 변경 (같은 시점의 코멘트가 이미 있으면 이어 붙임) */
function retime(c, time) {
  const key = Math.max(0, time).toFixed(5);
  const same = comments.find((o) => o !== c && o.key === key);
  if (same) {
    same.text = `${same.text}\n${c.text}`;
    comments = comments.filter((o) => o !== c);
  } else {
    c.key = key;
    c.time = Number(key);
  }
  renderComments();
}

/* ───────────── 코멘트 입력 팝업 ───────────── */

let dialogState = null; // { time, edit?: comment, resume: boolean }

function openDialog({ time, edit = null, resume = false }) {
  dialogState = { time, edit, resume };
  $('dialog-time').textContent = formatPrecise(time);
  $('dialog-delete').hidden = !edit;
  input.value = edit ? edit.text : '';
  dialog.hidden = false;
  requestAnimationFrame(() => {
    dialog.classList.add('show');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
}

function closeDialog() {
  const { resume } = dialogState ?? {};
  dialogState = null;
  dialog.classList.remove('show');
  setTimeout(() => { if (!dialogState) dialog.hidden = true; }, 200);
  input.blur();
  if (resume) audio.play().catch(() => {});
}

function commitDialog() {
  if (!dialogState) return;
  const text = input.value.replace(/\s+$/, '');
  const { time, edit } = dialogState;

  if (edit) {
    if (text) edit.text = text;
    else comments = comments.filter((c) => c !== edit); // 비우고 저장하면 삭제
  } else if (text) {
    const key = time.toFixed(5);
    const same = comments.find((c) => c.key === key);
    if (same) same.text = `${same.text}\n${text}`; // 같은 시점이면 이어 붙임
    else comments.push({ key, time: Number(key), text });
  }
  renderComments();
  closeDialog();
}

input.addEventListener('keydown', (e) => {
  // 한글 조합 중 Enter 는 글자 확정용이므로 무시
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    commitDialog();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeDialog();
  }
});
$('dialog-save').addEventListener('click', commitDialog);
$('dialog-cancel').addEventListener('click', closeDialog);
$('dialog-delete').addEventListener('click', () => {
  if (!dialogState?.edit) return;
  comments = comments.filter((c) => c !== dialogState.edit);
  renderComments();
  closeDialog();
});
// 팝업 바깥(어두운 부분)을 누르면 취소
dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog) closeDialog(); });

// 이모지 버튼: 커서 위치에 넣기 (버튼을 눌러도 입력칸 포커스 유지)
document.querySelectorAll('.emoji-btn').forEach((btn) => {
  btn.addEventListener('pointerdown', (e) => e.preventDefault());
  btn.addEventListener('click', () => {
    input.setRangeText(btn.dataset.emoji, input.selectionStart, input.selectionEnd, 'end');
    input.focus();
  });
});

/* ───────────── Space: 일시정지 + 코멘트 ───────────── */

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' && e.key !== ' ') return;
  if (!player || dialogState) return; // 팝업이 열려 있으면 입력칸이 스페이스를 받음
  const t = e.target;
  if (t instanceof HTMLElement && (t.closest('input, textarea, select') || t.isContentEditable)) return;

  // 버튼에 포커스가 있어도 버튼이 눌리지 않도록 가로챔
  e.preventDefault();
  e.stopPropagation();
  if (e.repeat) return;

  if (audio.paused) {
    audio.play().catch(() => {});
  } else {
    audio.pause();
    openDialog({ time: audio.currentTime, resume: true });
  }
}, { capture: true });

/* ───────────── 저장 / 열기 / 새로 쓰기 ───────────── */

function buildReview() {
  const review = {};
  if (value('title')) review.title = value('title');
  if (value('date')) review.date = value('date');
  review['target-url'] = value('target-url');
  const track = {};
  if (value('original_artist')) track.original_artist = value('original_artist');
  if (value('cover_artist')) track.cover_artist = value('cover_artist');
  if (Object.keys(track).length) review.track = track;
  if (value('thumb-url')) review['thumb-url'] = value('thumb-url');
  if (value('bgr-color')) review['bgr-color'] = value('bgr-color');
  review.audio = value('audio');
  const { start, end } = currentRange();
  if (start > 0 || end < Infinity) {
    review.range = {};
    if (start > 0) review.range.start = Number(start.toFixed(5));
    if (end < Infinity) review.range.end = Number(end.toFixed(5));
  }
  sortComments();
  review.contents = Object.fromEntries(comments.map(({ key, text }) => [key, text]));
  return review;
}

$('save-btn').addEventListener('click', async () => {
  const problems = [];
  if (!/^https:\/\/(www\.)?smule\.com\/recording\//.test(value('target-url'))) problems.push('Smule URL');
  if (!value('audio').startsWith('https://')) problems.push('m4a URL');
  if (value('thumb-url') && !value('thumb-url').startsWith('https://')) problems.push('썸네일 URL');
  if (value('bgr-color') && !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value('bgr-color'))) problems.push('배경색');
  const badTime = (n) => value(n) && !Number.isFinite(parseTime(value(n)));
  if (badTime('range-start') || badTime('range-end')) problems.push('리뷰 구간 형식');
  else if (value('range-end') && parseTime(value('range-end')) <= parseTime(value('range-start') || '0')) problems.push('리뷰 구간(끝이 시작보다 앞)');
  const outside = comments.filter((c) => !inRange(c.time)).length;
  if (outside) problems.push(`구간 밖 코멘트 ${outside}개(리뷰 페이지에서 안 보임)`);
  const name = value('filename') || 'review';
  if (!/^[\w-]+$/.test(name)) problems.push('파일 이름(영문/숫자/_/-)');

  if (problems.length) {
    // 저장은 하되, 이대로 push 하면 배포 단계에서 막힐 항목을 알려 줌
    setStatus(`저장했지만 확인이 필요해요: ${problems.join(', ')}`, 'error');
  } else {
    setStatus(`${name}.json 을 ${$('lock-password').value ? '잠금(암호화)으로 ' : ''}저장했어요. reviews/ 폴더에 넣고 push 하면 돼요.`, 'ok');
  }

  // 잠금 비밀번호가 있으면 비공개 항목(Smule/m4a URL, 부른 사람, 코멘트)을 암호화
  let review = buildReview();
  const password = $('lock-password').value;
  if (password) {
    const { open, secret } = splitSecret(review);
    review = { ...open, lock: await lockSecret(secret, password) };
  }
  const blob = new Blob([JSON.stringify(review, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${/^[\w-]+$/.test(name) ? name : 'review'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('open-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    let review = JSON.parse(await file.text());
    let password = '';
    if (isLocked(review)) {
      if (typeof review.lock === 'string') {
        // 평문 lock: 그 값을 비밀번호로 사용 (저장하면 암호화됨)
        password = review.lock;
        const { lock, ...rest } = review;
        review = rest;
      } else {
        password = prompt('잠긴 리뷰예요. 비밀번호를 입력해 주세요.') ?? '';
        const secret = password && await unlockSecret(review.lock, password);
        if (!secret) { setStatus('비밀번호가 맞지 않아 열지 못했어요.', 'error'); return; }
        review = mergeSecret(review, secret);
      }
    }
    $('lock-password').value = password;
    const track = review.track ?? {};
    const values = {
      'title': review.title, 'target-url': review['target-url'], 'audio': review.audio,
      'thumb-url': review['thumb-url'], 'original_artist': track.original_artist,
      'cover_artist': track.cover_artist, 'date': review.date, 'bgr-color': review['bgr-color'],
      'range-start': review.range?.start != null ? formatPrecise(parseTime(review.range.start)) : '',
      'range-end': review.range?.end != null ? formatPrecise(parseTime(review.range.end)) : '',
      'filename': file.name.replace(/\.json$/i, ''),
    };
    FIELDS.forEach((n) => { field(n).value = values[n] ?? ''; });
    comments = Object.entries(review.contents ?? {}).map(([key, text]) => ({ key, time: parseTime(key), text: String(text) }))
      .filter((c) => Number.isFinite(c.time));
    renderComments();
    syncColorPicker();
    refreshBackdrop();
    updateLoadButton();
    setStatus(`${file.name} 을 열었어요. Load 를 눌러 재생해 보세요.`, 'ok');
  } catch {
    setStatus('JSON 파일을 읽지 못했어요.', 'error');
  }
});

$('clear-btn').addEventListener('click', () => {
  if ((comments.length || FIELDS.some((n) => n !== 'filename' && value(n))) &&
      !confirm('작성 중인 내용을 모두 지우고 새로 쓸까요?')) return;
  localStorage.removeItem(DRAFT_KEY);
  sessionStorage.removeItem(AUTOLOAD_KEY);
  location.reload();
});

/* ───────────── 시작 ───────────── */

if (!restoreDraft()) field('date').value = new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD
syncColorPicker();
refreshBackdrop();
updateLoadButton();
renderComments();

$('lock-password').value = sessionStorage.getItem(LOCK_PW_KEY) ?? '';
sessionStorage.removeItem(LOCK_PW_KEY);

if (sessionStorage.getItem(AUTOLOAD_KEY)) {
  sessionStorage.removeItem(AUTOLOAD_KEY);
  load();
}
