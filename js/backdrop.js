/**
 * 리뷰 페이지 배경: bgr-color 를 깔고, 그 위에 썸네일을 꽉 채워 블러 + 투명도 30%.
 * 배경색이 어두우면 글자를 밝은 테마로 바꾼다.
 * 값이 비었거나 잘못되면 기본 배경으로 되돌린다 (입력 페이지에서 실시간으로 바꿀 때를 위해).
 */
export function applyBackdrop({ color, imageUrl }) {
  const root = document.documentElement;

  if (color && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) {
    root.style.setProperty('--page-bg', color);
    root.dataset.theme = isDark(color) ? 'dark' : 'light';
  } else {
    root.style.removeProperty('--page-bg');
    delete root.dataset.theme;
  }

  // url() 안에 들어가므로 따옴표/괄호가 섞인 값은 쓰지 않는다
  const img = document.getElementById('backdrop-img');
  img.style.backgroundImage = imageUrl && /^https:\/\/[^"'()\s\\]+$/.test(imageUrl) ? `url("${imageUrl}")` : '';
}

/** 브라우저가 계산한 rgb 값으로 상대 휘도를 구해 어두운 색인지 판단 */
function isDark(color) {
  const probe = document.createElement('span');
  probe.style.color = color;
  document.body.append(probe);
  const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
  probe.remove();
  const lin = (c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return luminance < 0.18;
}
