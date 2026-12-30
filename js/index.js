const statusEl = document.getElementById('status');
const listEl = document.getElementById('review-list');

function lockIcon() {
  const span = el('span', 'lock-icon');
  span.setAttribute('aria-label', '잠금');
  span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>';
  return span;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** 배포본: scripts/build_index.py 가 만든 reviews/index.json */
async function fromIndexJson() {
  const res = await fetch('reviews/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`reviews/index.json 을 불러오지 못했습니다 (${res.status})`);
  return res.json();
}

/**
 * 로컬 개발용: 로컬 서버(python -m http.server, Live Server 등)가 보여 주는
 * reviews/ 디렉터리 목록을 읽어서, 스크립트를 다시 돌리지 않아도 새 리뷰가 바로 보이게 한다.
 * (GitHub Pages 는 디렉터리 목록을 제공하지 않으므로 배포본에서는 쓰지 않음)
 */
async function fromDirectoryListing() {
  const res = await fetch('reviews/', { cache: 'no-cache' });
  if (!res.ok) throw new Error('디렉터리 목록 없음');
  const html = await res.text();
  const ids = [...new Set(
    [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')]
      .map((a) => decodeURIComponent(a.getAttribute('href')).split('/').pop())
      .filter((name) => /^[\w-]+\.json$/.test(name) && name !== 'index.json')
      .map((name) => name.replace(/\.json$/, '')),
  )];
  if (ids.length === 0) throw new Error('목록에서 리뷰를 찾지 못함');

  const reviews = await Promise.all(ids.map(async (id) => {
    try {
      const r = await (await fetch(`reviews/${id}.json`, { cache: 'no-cache' })).json();
      const track = r.track ?? {};
      const locked = r.lock != null;
      return {
        id,
        title: r.title || '',
        original_artist: track.original_artist || '',
        cover_artist: locked ? '' : track.cover_artist || '',
        date: r.date || '',
        thumb: r['thumb-url'] || track.cover || '',
        ...(locked ? { locked: true } : {}),
      };
    } catch {
      console.warn(`reviews/${id}.json 을 읽지 못했습니다 (JSON 오류?)`);
      return null;
    }
  }));
  // build_index.py 와 같은 정렬: 날짜 최신순, 날짜 없는 항목은 뒤로
  return reviews.filter(Boolean).sort((a, b) =>
    (b.date !== '') - (a.date !== '') || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

async function loadReviews() {
  if (!location.hostname.endsWith('github.io')) {
    try { return await fromDirectoryListing(); } catch { /* 목록을 못 읽으면 index.json 으로 */ }
  }
  return fromIndexJson();
}

try {
  const reviews = await loadReviews();

  if (reviews.length === 0) {
    statusEl.textContent = '아직 리뷰가 없어요.';
  } else {
    statusEl.hidden = true;
    reviews.forEach((r) => {
      const li = el('li');
      const a = el('a', r.locked ? 'card locked' : 'card');
      a.href = `review.html?id=${encodeURIComponent(r.id)}`;

      const disc = el('span', 'thumb');
      if (r.thumb) {
        const img = el('img');
        img.src = r.thumb;
        img.alt = '';
        img.loading = 'lazy';
        disc.append(img);
      }

      const body = el('span', 'card-body');
      const title = el('span', 'card-title');
      if (r.locked) title.append(lockIcon());
      title.append(document.createTextNode(r.title || r.id));
      body.append(title);
      // 잠금 리뷰: 부른 사람은 '비공개'
      const meta = [r.original_artist, r.locked ? '비공개' : r.cover_artist, r.date].filter(Boolean).join(' · ');
      if (meta) body.append(el('span', 'card-meta', meta));

      a.append(disc, body);
      li.append(a);
      listEl.append(li);
    });
  }
} catch (err) {
  statusEl.textContent = err.message;
  statusEl.classList.add('error');
}
