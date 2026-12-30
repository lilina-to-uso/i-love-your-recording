import { formatTime } from './timeline.js';

/**
 * 링 위의 코멘트 점
 *  - 마우스 hover: 그 시점 ±2초 안의 코멘트 팝업 (터치 기기는 팝업 없음, isPeekEnabled() 가 false 면 안 띄움)
 *  - 클릭/탭: onPick(index) 로 그 시점으로 이동
 *  - setLit(i, on): 토스트가 떠 있는 동안 그 점을 흰 하트로 바꿈
 *  - setPlayhead(t): 재생 위치가 지난 점에 passed 표시 (재생 중엔 숨김, 일시정지하면 흰 점으로)
 *  - update(timeline): 점을 다시 그림 (입력 페이지에서 코멘트 추가 시)
 *
 * 팝업은 페이지 레이아웃에 영향을 주지 않도록 <body> 에 position: fixed 로 띄운다.
 * (레코드판 안에 absolute 로 두면 화면 밖으로 삐져나갈 때 페이지에 스크롤이 생김)
 */
const WINDOW_SECONDS = 2;
const HIDE_DELAY_MS = 220;
const EDGE_GAP = 8;
const SVG = 'http://www.w3.org/2000/svg';
const HEART_PATH = 'M12 20.5s-7.5-4.6-9.4-9C1.2 8.2 3.1 4.6 6.6 4.3c2-.2 3.8.9 5.4 2.8 1.6-1.9 3.4-3 5.4-2.8 3.5.3 5.4 3.9 4 7.2-1.9 4.4-9.4 9-9.4 9z';
const HEART_SIZE = 5.2; // 링 좌표계(100) 기준 하트 크기

export function setupMarkers({ markersGroup, timeline: initial, start = 0, duration, onPick, isPeekEnabled = () => true }) {
  // start ~ start + duration 구간이 링 한 바퀴
  let timeline = initial;
  let groups = [];          // index → <g>
  const litCount = new Map(); // index → 떠 있는 토스트 수
  let passedK = 0;            // 앞에서부터 이만큼의 점이 지나감 (timeline 은 시간순)

  const pop = document.createElement('div');
  pop.className = 'peek';
  pop.hidden = true;
  document.body.append(pop);

  let hideTimer = 0;
  let openFor = -1; // 지금 팝업을 띄운 점의 index

  const hide = () => {
    clearTimeout(hideTimer);
    pop.classList.remove('show');
    openFor = -1;
    hideTimer = setTimeout(() => { pop.hidden = true; }, 200);
  };
  const scheduleHide = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, HIDE_DELAY_MS);
  };
  // 스크롤/크기 변경 시 위치가 어긋나므로 닫기
  addEventListener('scroll', () => { if (!pop.hidden) hide(); }, { passive: true });
  addEventListener('resize', () => { if (!pop.hidden) hide(); });

  const show = (i, dotEl, angle) => {
    if (!isPeekEnabled()) return;
    clearTimeout(hideTimer);
    if (openFor === i && !pop.hidden) return;
    openFor = i;

    // ±2초 안의 코멘트들
    const center = timeline[i].time;
    const rows = [];
    timeline.forEach(({ time, text }, j) => {
      if (Math.abs(time - center) > WINDOW_SECONDS) return;
      // 코멘트 한 줄 전체가 클릭 영역
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'peek-row' + (j === i ? ' current' : '');
      const ts = document.createElement('span');
      ts.className = 'timestamp';
      ts.textContent = formatTime(time);
      const p = document.createElement('span');
      p.className = 'peek-text';
      p.textContent = text;
      row.append(ts, p);
      row.addEventListener('click', () => { onPick(j); hide(); });
      rows.push(row);
    });
    pop.replaceChildren(...rows);

    // 점의 화면 좌표 기준, 바깥쪽 방향으로 펼치기 (오른쪽 점이면 오른쪽으로, 위쪽 점이면 위로)
    const d = dotEl.getBoundingClientRect();
    const sx = Math.sin(angle), sy = -Math.cos(angle);
    pop.style.setProperty('--tx', Math.abs(sx) < 0.35 ? '-50%' : sx > 0 ? '0%' : '-100%');
    pop.style.setProperty('--ty', Math.abs(sy) < 0.35 ? '-50%' : sy > 0 ? '0%' : '-100%');
    pop.style.setProperty('--gx', `${Math.round(sx * 14)}px`);
    pop.style.setProperty('--gy', `${Math.round(sy * 14)}px`);
    pop.style.setProperty('--nudge-x', '0px');
    pop.style.setProperty('--nudge-y', '0px');
    pop.style.left = `${d.left + d.width / 2}px`;
    pop.style.top = `${d.top + d.height / 2}px`;

    pop.hidden = false;
    keepInViewport(pop);
    requestAnimationFrame(() => pop.classList.add('show'));
  };

  pop.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  pop.addEventListener('pointerleave', scheduleHide);

  const render = () => {
    groups = [];
    markersGroup.replaceChildren(...timeline.map(({ time }, i) => {
      const pos = time - start;
      if (!(duration > 0) || pos < 0 || pos > duration) return null;
      const angle = (pos / duration) * 2 * Math.PI;
      const cx = 50 + 47 * Math.sin(angle);
      const cy = 50 - 47 * Math.cos(angle);

      const g = document.createElementNS(SVG, 'g');
      g.setAttribute('class', 'ring-marker-g');
      const hit = document.createElementNS(SVG, 'circle'); // 마우스가 잘 걸리도록 넓은 투명 영역
      hit.setAttribute('class', 'ring-marker-hit');
      const dot = document.createElementNS(SVG, 'circle');
      dot.setAttribute('class', 'ring-marker');
      for (const [el, r] of [[hit, 4.5], [dot, 1.15]]) {
        el.setAttribute('cx', String(cx));
        el.setAttribute('cy', String(cy));
        el.setAttribute('r', String(r));
      }

      // 토스트가 떠 있는 동안 보이는 흰 하트 (바깥 g 로 위치·크기, 안쪽 path 로 애니메이션)
      const place = document.createElementNS(SVG, 'g');
      const k = HEART_SIZE / 24;
      place.setAttribute('transform', `translate(${cx - HEART_SIZE / 2} ${cy - HEART_SIZE / 2 + 0.15}) scale(${k})`);
      const heart = document.createElementNS(SVG, 'path');
      heart.setAttribute('class', 'ring-heart');
      heart.setAttribute('d', HEART_PATH);
      place.append(heart);

      g.append(hit, dot, place);
      if (litCount.get(i)) g.classList.add('lit');
      if (i < passedK) g.classList.add('passed');
      // 일시정지/재생 전환 때 12시 방향부터 시계 방향으로 물결처럼 나타나고 사라지도록 지연
      g.style.setProperty('--d', `${Math.round((pos / duration) * 420)}ms`);

      g.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(i, dot, angle); });
      g.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') scheduleHide(); });
      // 클릭(터치는 탭)하면 그 코멘트 시점으로 정확히 이동. 팝업은 마우스 hover 에서만.
      g.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); // 링 드래그(누른 위치 기준 이동)는 시작하지 않음
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        onPick(i);
      });
      groups[i] = g;
      return g;
    }).filter(Boolean));
  };

  render();
  return {
    update(next) {
      timeline = next;
      litCount.clear();
      passedK = 0; // 다음 setPlayhead 에서 다시 계산
      hide();
      render();
    },
    /** 같은 코멘트 토스트가 여러 개 떠 있을 수 있으므로 개수로 관리 */
    setLit(i, on) {
      const n = Math.max(0, (litCount.get(i) ?? 0) + (on ? 1 : -1));
      if (n) litCount.set(i, n); else litCount.delete(i);
      groups[i]?.classList.toggle('lit', n > 0);
    },
    hidePeek: hide,
    /** 지난 점 표시 갱신 — 경계가 바뀐 구간만 건드림 */
    setPlayhead(t) {
      let k = 0;
      while (k < timeline.length && timeline[k].time <= t) k++;
      if (k === passedK) return;
      const [a, b, on] = k > passedK ? [passedK, k, true] : [k, passedK, false];
      for (let i = a; i < b; i++) groups[i]?.classList.toggle('passed', on);
      passedK = k;
    },
  };
}

/** 화면 밖으로 나가면 안쪽으로 밀어 넣기 (가로·세로) */
function keepInViewport(el) {
  const r = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  let dx = 0, dy = 0;
  if (r.left < EDGE_GAP) dx = EDGE_GAP - r.left;
  else if (r.right > vw - EDGE_GAP) dx = vw - EDGE_GAP - r.right;
  if (r.top < EDGE_GAP) dy = EDGE_GAP - r.top;
  else if (r.bottom > vh - EDGE_GAP) dy = vh - EDGE_GAP - r.bottom;
  el.style.setProperty('--nudge-x', `${dx}px`);
  el.style.setProperty('--nudge-y', `${dy}px`);
}
