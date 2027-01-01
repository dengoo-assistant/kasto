/* Kasto service worker — offline shell for the app, never caches API calls. */
const CACHE = 'kasto-v10';
// only the shell document is precached: assets are cached at runtime under their real,
// versioned URLs, so a new deploy can never be served from an old precache list
const SHELL = ['./', './index.html', './manifest.json'];

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', (e) => {
  // no skipWaiting here on purpose: the update button in the UI decides when to switch
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function offline(reason) {
  return new Response('', { status: 504, statusText: reason || 'offline' });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;          // supabase, fonts, cdn: always network
  if (url.pathname.endsWith('/sw.js')) return;

  // navigations: network first, then the cached shell, never a script/json fallback
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() =>
        caches.match(req, { ignoreSearch: true })
          .then(hit => hit || caches.match('./index.html'))
          .then(hit => hit || offline('offline'))
      )
    );
    return;
  }

  // everything else: cache first (assets are versioned by ?v=), refresh in the background
  e.respondWith(
    caches.match(req).then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => null);
      if (hit) { net.catch(() => {}); return hit; }
      return net.then(res => res || offline('asset missing'));
    })
  );
});
