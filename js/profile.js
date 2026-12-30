/**
 * 목차 왼쪽 칸: 프로필 사진 + 닉네임 + 소개글
 *  - profile/profile.png (정사각형 사진), profile/profile.json { nickname, account: { x, litlink, smule }, desc_list: string[] }
 *  - 첫 화면의 소개글은 desc_list[0]
 *  - 사진을 누르면: 통통 튀는 bounce + 누른 곳에서 흰 하트가 퐁퐁 + 소개글이 desc_list 중 하나로 랜덤 변경
 */
const $ = (id) => document.getElementById(id);
const pic = $('profile-pic');
const img = pic.querySelector('img');
const nameEl = $('profile-name');
const descBox = $('profile-desc');
// 보이는 글은 이 span 하나. 같은 칸에 모든 소개글을 투명하게 겹쳐 두어,
// 칸 높이가 항상 "가장 긴 소개글" 기준으로 고정됨 → 글이 바뀌어도 레이아웃이 덜컹거리지 않음
const descEl = document.createElement('span');
descEl.className = 'profile-desc-text';
descBox.append(descEl);

function reserveSpace(list) {
  descBox.querySelectorAll('.profile-desc-sizer').forEach((el) => el.remove());
  for (const text of list) {
    const sizer = document.createElement('span');
    sizer.className = 'profile-desc-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    sizer.textContent = text;
    descBox.prepend(sizer);
  }
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const HEART_PATH = 'M12 20.5s-7.5-4.6-9.4-9C1.2 8.2 3.1 4.6 6.6 4.3c2-.2 3.8.9 5.4 2.8 1.6-1.9 3.4-3 5.4-2.8 3.5.3 5.4 3.9 4 7.2-1.9 4.4-9.4 9-9.4 9z';
const HEARTS_PER_CLICK = 7;

let messages = [];
let current = -1;

// 사진이 아직 없으면 빈 자리(은은한 색)로
img.addEventListener('error', () => pic.classList.add('empty'), { once: true });

/** 지금과 다른 메시지 하나를 랜덤으로 */
function pickMessage() {
  if (!messages.length) return;
  let i = Math.floor(Math.random() * messages.length);
  if (messages.length > 1 && i === current) i = (i + 1 + Math.floor(Math.random() * (messages.length - 1))) % messages.length;
  current = i;
  return messages[i];
}

function setDesc(text, animate) {
  if (text == null) return;
  if (!animate || reduceMotion.matches) { descEl.textContent = text; return; }
  // 살짝 내려가며 사라졌다가, 새 글이 위에서 올라오며 나타남
  descEl.getAnimations().forEach((a) => a.cancel());
  const out = descEl.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px)' }],
    { duration: 140, easing: 'ease-in', fill: 'forwards' });
  out.finished.then(() => {
    descEl.textContent = text;
    // 사라지는 애니메이션을 지우고 바로 나타나는 애니메이션 시작 (같은 프레임이라 깜빡이지 않음)
    // ※ 남겨 두면 나타나기가 끝난 뒤 opacity 0 이 다시 적용되어 글이 사라짐
    out.cancel();
    descEl.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }],
      { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }).catch(() => {});
}

/** 젤리처럼 통통 */
function bounce() {
  pic.getAnimations().forEach((a) => a.cancel());
  pic.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(.9, .86)', offset: .18 },
    { transform: 'scale(1.07, 1.1)', offset: .42 },
    { transform: 'scale(.97, .95)', offset: .64 },
    { transform: 'scale(1.015, 1.02)', offset: .82 },
    { transform: 'scale(1)' },
  ], { duration: 620, easing: 'ease-out' });
}

/** 누른 위치(x, y: 사진 기준 px)에서 흰 하트가 위로 퐁퐁 */
function burstHearts(x, y) {
  for (let i = 0; i < HEARTS_PER_CLICK; i++) {
    const h = document.createElement('span');
    h.className = 'profile-heart';
    h.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;
    const size = 12 + Math.random() * 12;
    h.style.width = h.style.height = `${size}px`;
    h.style.left = `${x - size / 2}px`;
    h.style.top = `${y - size / 2}px`;
    pic.append(h);

    const dx = (Math.random() - .5) * 110;          // 좌우로 퍼짐
    const rise = 70 + Math.random() * 90;           // 위로 솟는 높이
    const rot = (Math.random() - .5) * 50;
    const delay = i * 35 + Math.random() * 40;
    const duration = 900 + Math.random() * 500;
    h.animate([
      { transform: 'translate(0, 0) scale(.2) rotate(0deg)', opacity: 0 },
      { transform: `translate(${dx * .35}px, ${-rise * .3}px) scale(1.1) rotate(${rot * .5}deg)`, opacity: 1, offset: .18 },
      { transform: `translate(${dx * .8}px, ${-rise * .8}px) scale(1) rotate(${rot}deg)`, opacity: .9, offset: .7 },
      { transform: `translate(${dx}px, ${-rise}px) scale(.8) rotate(${rot}deg)`, opacity: 0 },
    ], { duration, delay, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'backwards' })
      .finished.then(() => h.remove(), () => h.remove());
  }
}

pic.addEventListener('click', (e) => {
  if (!reduceMotion.matches) {
    bounce();
    const r = pic.getBoundingClientRect();
    // 키보드(Enter/Space)로 누르면 위치가 없으므로 가운데에서
    const keyboard = e.detail === 0;
    burstHearts(keyboard ? r.width / 2 : e.clientX - r.left, keyboard ? r.height / 2 : e.clientY - r.top);
  }
  setDesc(pickMessage(), true);
});

/**
 * 계정 링크: "@name" / "name" 이면 base 뒤에 붙이고, https:// 로 시작하는 전체 주소면 그대로 사용
 */
function setLink(id, value, base) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return;
  let href;
  if (/^https:\/\//i.test(v)) href = v;
  else if (/^@?[\w.-]+$/.test(v)) href = base + encodeURIComponent(v.replace(/^@/, ''));
  else { console.warn(`profile.json 의 링크 값이 올바르지 않습니다: ${v}`); return; }
  const a = $(id);
  a.href = href;
  a.hidden = false;
}

try {
  const res = await fetch('profile/profile.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(res.status);
  const data = await res.json();
  if (data.nickname) {
    nameEl.textContent = data.nickname;
    pic.setAttribute('aria-label', `${data.nickname} 프로필 사진`);
  }
  const account = data.account ?? {};
  setLink('link-x', account.x, 'https://x.com/');
  setLink('link-smule', account.smule, 'https://www.smule.com/');
  setLink('link-lit', account.litlink, 'https://lit.link/');
  messages = (Array.isArray(data.desc_list) ? data.desc_list : []).map(String).filter((s) => s.trim());
  reserveSpace(messages);
  // 첫 화면은 항상 desc_list 의 첫 번째 글 (클릭할 때부터 랜덤, 이 글과 다른 것으로)
  if (messages.length) { current = 0; setDesc(messages[0], false); }
} catch {
  console.warn('profile/profile.json 을 읽지 못했습니다');
}
