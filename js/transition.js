/**
 * 페이지 이동 시 부드러운 fade 전환
 *  - 지원 브라우저(Chrome·Edge·Safari 최신): CSS 의 @view-transition 이 화면 전체를 crossfade
 *  - 그 외(Firefox 등): 링크를 누르면 내용을 흐리게 지운 뒤 이동, 새 페이지는 fade-in (css 의 html.fade-fallback)
 * <head> 에서 일반 스크립트로 불러온다 (첫 화면이 그려지기 전에 클래스를 붙여야 하므로).
 */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if ('CSSViewTransitionRule' in window) return; // CSS 가 알아서 처리

  const root = document.documentElement;
  root.classList.add('fade-fallback');
  const OUT_MS = 220;

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element && e.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    // 같은 페이지 안의 #이동은 그대로
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;

    e.preventDefault();
    root.classList.add('page-out');
    setTimeout(() => { location.href = url.href; }, OUT_MS);
  });

  // 뒤로 가기로 돌아왔을 때(bfcache) 흐려진 상태 그대로 남지 않게
  addEventListener('pageshow', (e) => { if (e.persisted) root.classList.remove('page-out'); });
})();
