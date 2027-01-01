'use strict';
importScripts('./inbox.js?v=JPM8a');
const BUILD = 'JPM8a';
const SHELL = 'japan-photo-map-shell-' + BUILD;
const here = path => new URL(path, self.location.href).href;
const scripts = ['local.js','reader.js','exif-gps.js', 'vault.js', 'inbox.js', 'device.js', 'app.js'].map(s => './' + s + '?v=' + BUILD);
const local = ['./manage.html', './index.html', './manifest.json', './japan-geo.js', ...scripts,
  './data.enc.json', './icons/icon-192.png', './icons/icon-512.png'];
const vendors = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js',
  'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js'
];
const members = new Set(local.map(here));
const VENDOR_CACHE = SHELL + '-vendor';

// Immutable per-release shell. Never look up resources in unrelated/older caches.
async function installShell() {
  const entries = await Promise.all([...members].map(async url => {
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error('配信ファイルが取得できません');
    if (url === here('./index.html')) {
      const html = await response.clone().text();
      const entry=scripts.filter(s=>/reader|local/.test(s));
      if (!entry.every(s => html.includes('src="' + s + '"'))) throw new Error('画面の版が不一致です');
    }
    if(url===here('./manage.html')){
      const html=await response.clone().text();
      if(!scripts.filter(s=>!s.includes('reader.js')).every(s=>html.includes('src="'+s+'"')))throw Error('管理画面の版が不一致です');
    }
    if (scripts.some(s => here(s) === url)) {
      const source = await response.clone().text();
      if (source.split(/\r?\n/, 1)[0] !== '// ' + BUILD) throw new Error('処理の版が不一致です');
    }
    return [url, response];
  }));
  const cache = await caches.open(SHELL);
  await Promise.all(entries.map(([url, res]) => cache.put(url, res)));
  await self.skipWaiting();
}
self.addEventListener('install', e => e.waitUntil(installShell()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('message', e => {
  if (e.data?.type === 'JPM_VERSION') e.ports[0]?.postMessage(BUILD);
});

// Optional third-party scripts must not block installation of the local shell.
async function serveVendor(request) {
  try {
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') {
      try {
        const cache = await caches.open(VENDOR_CACHE);
        await cache.put(request, response.clone());
      } catch (_) { /* best effort only */ }
      return response;
    }
  } catch (_) {}
  try {
    const cached = await caches.match(request, { cacheName: VENDOR_CACHE });
    if (cached) return cached;
  } catch (_) {}
  return failure('外部ライブラリを読み込めません。');
}

function failure(message, status = 503) {
  return new Response(message, {
    status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
async function acceptShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('photos');
    const field = name => String(form.get(name) || '');
    const title = field('title'), text = field('text'), url = field('url');
    if ((!files.length && !text.trim() && !url.trim()) ||
        files.some(f => !(f instanceof File) || !f.size)) {
      return failure('共有内容を読み取れません。元の写真やリンクを確認し、再度共有してください。', 400);
    }
    await self.JPMInboxReceiver({ files, title, text, url });
    return Response.redirect(here('./?shared=1'), 303);
  } catch (error) {
    return failure('共有を保存できませんでした。元の写真を残し、空き容量や保存設定を確認して再度共有してください。', 507);
  }
}
async function serve(url) {
  try {
    const cache = await caches.open(SHELL);
    const res = await cache.match(url);
    if (res) return res;
  } catch (_) {}
  return failure('現行版を読み込めません。データを消去せず、オンラインで更新を確認してください。');
}
self.addEventListener('fetch', e => {
  const { method, url } = e.request;
  const parsed = new URL(url);
  if (method === 'POST' && url === here('./share-target')) {
    e.respondWith(acceptShare(e.request));
    return;
  }
  if (method !== 'GET') return;
  if (vendors.includes(url)) {
    e.respondWith(serveVendor(e.request));
    return;
  }
  if (members.has(url)) {
    e.respondWith(serve(url));
    return;
  }
  parsed.search = '';
  parsed.hash = '';
  if (parsed.href === here('./') || parsed.href === here('./index.html')) {
    e.respondWith(serve(here('./index.html')));
  } else if(parsed.href===here('./manage.html')){
    e.respondWith(serve(here('./manage.html')));
  } else if (scripts.some(s => here(s.split('?')[0]) === parsed.href)) {
    e.respondWith(failure('アプリの版が異なります。再読み込みしてください。', 409));
  }
});
