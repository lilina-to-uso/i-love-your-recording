import { formatTime } from './timeline.js';

/**
 * 레코드판 주변 랜덤한 위치에 하트 토스트를 띄운다.
 */
const HEART_SVG = `<svg class="toast-heart" viewBox="0 0 24 24" aria-hidden="true">
  <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.8 4.5 6.6 4.1c2.1-.2 3.9.9 5.4 2.8 1.5-1.9 3.3-3 5.4-2.8 3.8.4 5.7 4.3 4.2 7.7C19.5 16.4 12 21 12 21z"/>
</svg>`;

const MAX_TOASTS = 4;
const EDGE_GAP = 8; // 화면 가장자리 여백(px)

// 튀어나오듯 살짝 넘쳤다 돌아오는 곡선 / 빨려 들어가듯 사라지는 곡선
const EASE_OUT_BACK = 'cubic-bezier(.34, 1.56, .64, 1)';
const EASE_IN = 'cubic-bezier(.55, 0, .75, .2)';
const EASE_FLOAT = 'cubic-bezier(.37, 0, .63, 1)';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** 글자 수에 따라 표시 시간 조절 (기본 2초, 길면 조금 더, 최대 4.5초) */
function holdMs(text) {
  return Math.min(4500, 2000 + Math.max(0, text.length - 20) * 45);
}

export class ToastLayer {
  /** @param {HTMLElement} layer  레코드판(또는 임베드)을 덮는 .toast-layer */
  constructor(layer) {
    this.layer = layer;
    this.active = []; // { el, angle }
  }

  /**
   * @param {string} text 코멘트  @param {number} [time] 코멘트 시점(초) — 하트 아래에 표시
   * @param {() => void} [onDone] 토스트가 사라지기 시작할 때 (시간이 다 됐거나, 눌러서 터뜨렸거나)
   */
  show(text, time, onDone) {
    if (this.active.length >= MAX_TOASTS) this.#dismiss(this.active[0]);

    const el = document.createElement('div');
    el.className = 'toast';
    // 왼쪽: 하트 + 그 아래 timestamp / 오른쪽: 코멘트
    const side = document.createElement('span');
    side.className = 'toast-side';
    side.innerHTML = HEART_SVG;
    if (Number.isFinite(time)) {
      const ts = document.createElement('span');
      ts.className = 'toast-time';
      ts.textContent = formatTime(time);
      side.append(ts);
    }
    const span = document.createElement('span');
    span.className = 'toast-text';
    span.textContent = text;
    el.append(side, span);

    const angle = this.#pickAngle();
    const { width, height } = this.layer.getBoundingClientRect();
    const radius = (Math.min(width, height) / 2) * (0.82 + Math.random() * 0.28);
    el.style.left = `${width / 2 + radius * Math.sin(angle)}px`;
    el.style.top = `${height / 2 - radius * Math.cos(angle)}px`;
    this.layer.append(el);
    this.#keepInViewport(el);

    const toast = { el, angle, onDone };
    // 누르면 하트 비눗방울처럼 톡 터짐
    el.addEventListener('click', () => this.#pop(toast), { once: true });
    this.active.push(toast);

    if (reduceMotion.matches) {
      toast.timer = setTimeout(() => this.#dismiss(toast), holdMs(text));
      return;
    }

    const tilt = (Math.random() - 0.5) * 8;
    el.animate(
      [
        { opacity: 0, transform: `translate(-50%, -50%) scale(.4) rotate(${tilt * 2}deg)` },
        { opacity: 1, transform: `translate(-50%, -50%) scale(1) rotate(${tilt}deg)` },
      ],
      { duration: 520, easing: EASE_OUT_BACK, fill: 'forwards' },
    ).finished.then(() => {
      if (!this.active.includes(toast)) return; // 이미 사라지는 중
      // 떠 있는 동안 위로 살짝 둥실
      toast.float = el.animate(
        [
          { transform: `translate(-50%, -50%) rotate(${tilt}deg)` },
          { transform: `translate(-50%, calc(-50% - 10px)) rotate(${tilt * 0.4}deg)` },
        ],
        { duration: holdMs(text), easing: EASE_FLOAT, fill: 'forwards' },
      );
      toast.float.finished.then(() => this.#dismiss(toast)).catch(() => {});
    }).catch(() => {});

    // 하트가 콩 하고 뛰는 효과
    el.querySelector('.toast-heart').animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(.95)' }, { transform: 'scale(1)' }],
      { duration: 700, delay: 250, easing: 'ease-out' },
    );
  }

  /** 이미 떠 있는 토스트들과 최소 55° 이상 떨어진 각도를 고른다 */
  #pickAngle() {
    const MIN_GAP = (55 * Math.PI) / 180;
    let best = Math.random() * 2 * Math.PI;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 2 * Math.PI;
      const ok = this.active.every(({ angle }) => {
        const d = Math.abs(a - angle) % (2 * Math.PI);
        return Math.min(d, 2 * Math.PI - d) >= MIN_GAP;
      });
      if (ok) return a;
      best = a;
    }
    return best;
  }

  /** 화면 밖으로 나가면 안쪽으로 밀어 넣기 */
  #keepInViewport(el) {
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.left < EDGE_GAP) dx = EDGE_GAP - r.left;
    else if (r.right > vw - EDGE_GAP) dx = vw - EDGE_GAP - r.right;
    if (dx) el.style.left = `${parseFloat(el.style.left) + dx}px`;
    if (r.top < EDGE_GAP) el.style.top = `${parseFloat(el.style.top) + (EDGE_GAP - r.top)}px`;
  }

  /** 비눗방울처럼 부풀었다 톡 터지면서 작은 하트들이 튀어 나감 */
  #pop(toast) {
    const i = this.active.indexOf(toast);
    if (i === -1) return;
    this.active.splice(i, 1);
    clearTimeout(toast.timer);
    toast.onDone?.();

    const { el } = toast;
    if (reduceMotion.matches) { el.remove(); return; }

    // 지금 보이는 위치(떠오른 상태 포함)를 기준으로
    const style = getComputedStyle(el);
    const current = style.transform === 'none' ? 'translate(-50%, -50%)' : style.transform;
    el.getAnimations().forEach((a) => a.cancel());
    el.style.opacity = style.opacity;
    el.style.transform = current;
    el.style.pointerEvents = 'none';

    const layerRect = this.layer.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2 - layerRect.left;
    const cy = r.top + r.height / 2 - layerRect.top;

    // 1) 살짝 눌렸다가 → 크게 부풀며 사라짐
    el.animate(
      [
        { transform: current, opacity: 1 },
        { transform: `${current} scale(.94)`, opacity: 1, offset: 0.3 },
        { transform: `${current} scale(1.22)`, opacity: 0 },
      ],
      { duration: 260, easing: 'cubic-bezier(.3, 0, .2, 1)', fill: 'forwards' },
    ).finished.then(() => el.remove(), () => el.remove());

    // 2) 터지는 순간 퍼지는 얇은 고리
    const ring = document.createElement('span');
    ring.className = 'toast-pop-ring';
    ring.style.left = `${cx}px`;
    ring.style.top = `${cy}px`;
    ring.style.width = `${r.width}px`;
    ring.style.height = `${r.height}px`;
    this.layer.append(ring);
    ring.animate(
      [
        { opacity: .7, transform: 'translate(-50%, -50%) scale(.9)' },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.45)' },
      ],
      { duration: 420, delay: 70, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'both' },
    ).finished.then(() => ring.remove(), () => ring.remove());

    // 3) 작은 하트 방울들이 사방으로
    const COUNT = 9;
    for (let k = 0; k < COUNT; k++) {
      const heart = document.createElement('span');
      heart.className = 'toast-pop-heart';
      heart.innerHTML = HEART_SVG;
      heart.style.left = `${cx}px`;
      heart.style.top = `${cy}px`;
      this.layer.append(heart);

      const a = (k / COUNT) * 2 * Math.PI + (Math.random() - 0.5) * 0.6;
      const dist = r.width * 0.35 + 20 + Math.random() * 36;
      const dx = Math.cos(a) * dist;
      const dy = Math.sin(a) * dist * 0.75 - 8; // 살짝 위로 떠오르게
      const size = 0.5 + Math.random() * 0.55;
      const rot = (Math.random() - 0.5) * 80;

      heart.animate(
        [
          { opacity: 0, transform: `translate(-50%, -50%) scale(${size * 0.4})` },
          { opacity: 1, transform: `translate(calc(-50% + ${dx * 0.55}px), calc(-50% + ${dy * 0.55}px)) scale(${size * 1.1}) rotate(${rot * 0.5}deg)`, offset: 0.35 },
          { opacity: 0, transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy - 14}px)) scale(${size * 0.7}) rotate(${rot}deg)` },
        ],
        {
          duration: 620 + Math.random() * 320,
          delay: 60 + Math.random() * 50,
          easing: 'cubic-bezier(.16, 1, .3, 1)',
          fill: 'both',
        },
      ).finished.then(() => heart.remove(), () => heart.remove());
    }
  }

  #dismiss(toast) {
    const i = this.active.indexOf(toast);
    if (i === -1) return;
    this.active.splice(i, 1);
    clearTimeout(toast.timer);
    toast.onDone?.();

    const { el } = toast;
    if (reduceMotion.matches) { el.remove(); return; }

    // 둥실 떠오른 "현재 위치"를 먼저 읽고 나서 떠오르기 애니메이션을 멈춘다.
    // (먼저 멈추면 원래 위치로 순간 내려갔다가 사라지는 것처럼 보임)
    const style = getComputedStyle(el);
    const current = style.transform;
    const opacity = style.opacity;
    toast.float?.cancel();
    el.animate(
      [
        { opacity, transform: current === 'none' ? 'translate(-50%, -50%)' : current },
        { opacity: 0, transform: `${current === 'none' ? 'translate(-50%, -50%)' : current} translateY(-14px) scale(.88)` },
      ],
      { duration: 380, easing: EASE_IN, fill: 'forwards' },
    ).finished.then(() => el.remove()).catch(() => el.remove());
  }
}
