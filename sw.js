const CACHE_NAME = 'japan-photo-map-v2';
const SHARE_CACHE = 'japan-photo-map-share-v1';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './japan-geo.js',
  './exif-gps.js',
  './app.js',
  './data.enc.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const files = formData.getAll('photos').filter((f) => f && typeof f.arrayBuffer === 'function');
    const title = String(formData.get('title') || '');
    const text = String(formData.get('text') || '');
    const url = String(formData.get('url') || '');

    const shareCache = await caches.open(SHARE_CACHE);
    const oldKeys = await shareCache.keys();
    await Promise.all(oldKeys.map((k) => shareCache.delete(k)));

    const fileMeta = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const key = `./_shared/file-${i}`;
      await shareCache.put(
        key,
        new Response(f, {
          headers: {
            'Content-Type': f.type || 'image/jpeg',
            'X-File-Name': encodeURIComponent(f.name || `photo-${i + 1}.jpg`)
          }
        })
      );
      fileMeta.push({
        key,
        name: f.name || `photo-${i + 1}.jpg`,
        type: f.type || 'image/jpeg',
        lastModified: f.lastModified || Date.now()
      });
    }

    await shareCache.put(
      './_shared/meta.json',
      new Response(JSON.stringify({ title, text, url, files: fileMeta, ts: Date.now() }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      })
    );
  } catch (e) {
    // Redirect gracefully even if payload was empty
  }
  return Response.redirect('./?shared=1', 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Android Web Share Target (Google Photos -> Share -> 写真マップ)
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith(handleShareTarget(req));
    return;
  }

  if (req.method !== 'GET') return;

  const isSameOrigin = url.origin === self.location.origin;

  if (isSameOrigin) {
    // Network-first so deployed updates appear immediately when online, with offline fallback
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for CDN scripts & fonts
  if (
    url.hostname.includes('tailwindcss.com') ||
    url.hostname.includes('jsdelivr.net') ||
    url.hostname.includes('unpkg.com') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const fetched = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || fetched;
      })
    );
  }
});
