/**
 * 직접 만든 플레이어의 보조 컨트롤: 반복 재생, 볼륨
 */

const VOLUME_KEY = 'ilyr:volume';

/** 반복 재생 토글 */
export function bindRepeat(button, audio) {
  const render = () => {
    button.setAttribute('aria-pressed', String(audio.loop));
    button.classList.toggle('on', audio.loop);
  };
  button.addEventListener('click', () => { audio.loop = !audio.loop; render(); });
  render();
}

/** 볼륨: 아이콘 클릭 = 음소거 토글, hover 시 아래로 슬라이더 */
export function bindVolume(button, range, audio) {
  const saved = Number(localStorage.getItem(VOLUME_KEY));
  if (localStorage.getItem(VOLUME_KEY) !== null && saved >= 0 && saved <= 1) audio.volume = saved;
  let lastVolume = audio.volume || 1;

  const render = () => {
    const v = audio.muted ? 0 : audio.volume;
    range.value = String(v);
    range.style.setProperty('--fill', `${v * 100}%`);
    button.dataset.level = v === 0 ? 'mute' : v < 0.5 ? 'low' : 'high';
    button.setAttribute('aria-label', v === 0 ? '음소거 해제' : '음소거');
  };

  button.addEventListener('click', () => {
    if (audio.muted || audio.volume === 0) {
      audio.muted = false;
      audio.volume = lastVolume || 1;
    } else {
      audio.muted = true;
    }
  });
  range.addEventListener('input', () => {
    const v = Number(range.value);
    audio.muted = v === 0;
    audio.volume = v;
    if (v > 0) lastVolume = v;
  });
  audio.addEventListener('volumechange', () => {
    render();
    if (!audio.muted) localStorage.setItem(VOLUME_KEY, String(audio.volume));
  });
  render();
}
