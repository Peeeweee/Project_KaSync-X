// Replaced by the build plugin with a digest of this release's output.
const CACHE_NAME = 'kasync-shell-__KASYNC_BUILD_ID__';
const SHELL_URLS = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg'];
const TRACKING_URLS = [
  '/hand-tracking.worker.js',
  '/chord-synth.worklet.js',
  '/hand_landmarker.task',
  '/wasm/vision_wasm_internal.js',
  '/wasm/vision_wasm_internal.wasm',
  '/wasm/vision_wasm_nosimd_internal.js',
  '/wasm/vision_wasm_nosimd_internal.wasm',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_URLS.map(url => new Request(url, { cache: 'reload' })));

    const requiredUrls = [...TRACKING_URLS];
    const manifestResponse = await fetch('/.vite/manifest.json', { cache: 'no-store' });
    if (!manifestResponse.ok) throw new Error('Release asset list unavailable.');
    const manifest = await manifestResponse.json();
    Object.values(manifest).forEach(entry => {
      if (entry.file) requiredUrls.push(`/${entry.file}`);
      (entry.css || []).forEach(file => requiredUrls.push(`/${file}`));
      (entry.assets || []).forEach(file => requiredUrls.push(`/${file}`));
    });
    // A partial offline release must not replace the previous working release.
    await cache.addAll([...new Set(requiredUrls)].map(url => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    // No skipWaiting: activation waits until the old release's tabs close.
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('kasync-shell-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      // Keep the shell and fixed-name worker/model on the same release.
      // Registration update checks install the next release in the background.
      caches.open(CACHE_NAME).then(async cache =>
        (await cache.match('/index.html')) || (await cache.match('/')) || fetch(request)),
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
