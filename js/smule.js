/**
 * Smule 녹음 URL → 공식 임베드(iframe) URL
 *   box: 정사각형 플레이어   .../<key>/frame/box
 *   bar: 가로 반응형 플레이어 .../<key>/frame   (폭 100%, 높이 125px)
 *
 * 녹음 URL 이나 이미 /frame, /frame/box 가 붙은 URL 모두 받는다.
 */
export function toEmbedUrl(targetUrl, variant = 'box') {
  let url;
  try {
    url = new URL(targetUrl);
  } catch {
    throw new Error(`잘못된 target-url 입니다: ${targetUrl}`);
  }
  if (url.protocol !== 'https:' || !/(^|\.)smule\.com$/.test(url.hostname) || !url.pathname.startsWith('/recording/')) {
    throw new Error(`Smule 녹음 URL이 아닙니다: ${targetUrl}`);
  }
  const base = url.pathname.replace(/\/+$/, '').replace(/\/frame(\/box)?$/, '');
  return `https://www.smule.com${base}/frame${variant === 'box' ? '/box' : ''}`;
}
