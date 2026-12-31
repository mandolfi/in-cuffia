// Service worker prudente: cache solo dell'app shell statico.
// Mai intercettare: chiamate AI dei provider (chiave utente), OSRM, tile mappa, GPS.
const CACHE = "in-cuffia-v2";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function fetchAndStore(request, key) {
  return fetch(request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key, copy));
    }
    return res;
  });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Solo same-origin GET: tutto il resto passa dritto in rete.
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    // file con hash nel nome: non cambiano mai
    event.respondWith(caches.match(event.request).then((hit) => hit || fetchAndStore(event.request, event.request)));
  } else if (SHELL.includes(url.pathname)) {
    // prima la rete, così un nuovo deploy arriva subito; la cache serve solo senza rete
    event.respondWith(
      fetchAndStore(event.request, url.pathname).catch(() => caches.match(url.pathname)),
    );
  }
});
