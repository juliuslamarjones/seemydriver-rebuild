// ==========================================
// SEEMYDRIVER - PWA SERVICE WORKER (v79)
// Always the newest version when online. The saved copies are ONLY used when there's no internet.
// ==========================================
const CACHE_NAME = 'seemydriver-v79';
const ASSETS_TO_CACHE = ['/', '/index.html', '/fleet.html', '/manifest.json'];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => Promise.all(ASSETS_TO_CACHE.map((url) =>
                cache.add(new Request(url, { cache: 'reload' })).catch((err) => console.warn('Precache failed:', url, err))
            )))
            .then(() => self.skipWaiting()) // new version takes over right away
    );
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : null))))
            .then(() => self.clients.claim()) // and controls the pages that are already open
    );
});

self.addEventListener('message', (e) => {
    if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

function isPage(req, url) {
    return req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html');
}

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    let url; try { url = new URL(req.url); } catch (x) { return; }
    if (url.origin !== self.location.origin) return;   // maps, Firebase, Stripe: never touched
    if (url.pathname.startsWith('/api/')) return;      // server calls: never cached

    if (isPage(req, url)) {
        // Pages: skip the phone's HTTP cache completely, always ask the server for the newest copy.
        // Keep a copy for offline use.
        e.respondWith(
            fetch(req, { cache: 'no-store' })
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
                    }
                    return res;
                })
                .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html') || caches.match('/')))
        );
        return;
    }

    // Everything else (js, css, images): network first, saved copy only when offline.
    e.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.ok && (url.pathname.startsWith('/js/') || url.pathname.startsWith('/css/'))) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
                }
                return res;
            })
            .catch(() => caches.match(req).then((hit) => hit || Response.error()))
    );
});
