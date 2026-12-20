// Service Worker: App-Dateien und Kartenbilder offline verfügbar machen.
// App-Dateien: erst Netz (damit Updates sofort ankommen), nach 4 s oder offline aus dem Cache.
// Kartenbilder: einmal geladen, dann aus dem Cache (mit Obergrenze und automatischer Bereinigung).
const CACHE = 'sammlung-v50';
const BILDER = 'sammlung-bilder'; // bleibt über App-Versionen hinweg erhalten
const MAX_BILDER = 1500;
const DATEIEN = [
  './', 'index.html', 'style.css', 'manifest.json', 'icon-192.png', 'icon-512.png',
  'js/app.js', 'js/utils.js', 'js/api.js', 'js/anim.js', 'js/chart.js', 'js/scanner.js', 'js/export.js',
  'schrift/SpaceGrotesk.ttf', 'schrift/SpaceMono-Regular.ttf', 'schrift/SpaceMono-Bold.ttf',
];
const BILD_HOSTS = ['assets.tcgdex.net', 'drive.google.com', 'lh3.googleusercontent.com', 'cards.scryfall.io', 'assets.pokemon.com'];

self.addEventListener('install', e => {
  // reload: frisch vom Server holen, nicht eine ältere Kopie aus dem Browser-Speicher.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(DATEIEN.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Alte Fassungen löschen, sonst liefert der Offline-Betrieb womöglich eine veraltete App. Bilder behalten.
// Nur eigene (sammlung-…): Podboard auf derselben Adresse hat seine Caches im selben Speicher.
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('sammlung-') && n !== CACHE && n !== BILDER).map(n => caches.delete(n)))).then(() => self.clients.claim())
));

async function begrenzeBilderCache(c) {
  const keys = await c.keys();
  if (keys.length <= MAX_BILDER) return;
  const ueber = keys.slice(0, keys.length - MAX_BILDER);
  await Promise.all(ueber.map(k => c.delete(k)));
}

// Verwaiste Bilder aus dem Cache entfernen, wenn die App die aktuelle Kartenliste meldet
self.addEventListener('message', e => {
  if (e.data?.typ !== 'bilder-bereinigen' || !Array.isArray(e.data.urls)) return;
  const gueltig = new Set(e.data.urls);
  e.waitUntil(caches.open(BILDER).then(async c => {
    const keys = await c.keys();
    const loeschen = keys.filter(req => !gueltig.has(req.url));
    await Promise.all(loeschen.map(req => c.delete(req)));
    await begrenzeBilderCache(c);
  }));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  if (e.request.destination === 'image' && BILD_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(BILDER).then(c => c.match(e.request).then(treffer => treffer || fetch(e.request).then(r => {
      // opaque (type "opaque", status 0) ist bei fremden Bildern normal und lässt sich trotzdem anzeigen
      if (r.ok || r.type === 'opaque') {
        c.put(e.request, r.clone()).then(() => begrenzeBilderCache(c)).catch(() => {});
      }
      return r;
    }))));
    return;
  }

  // Nur eigene Dateien; Anfragen an Google-Script/TCGdex-/Scryfall-API laufen normal.
  if (url.origin !== location.origin) return;
  // no-cache: beim Server nachfragen statt bis zu 10 Min. alte Browser-Kopie zu nehmen, damit Updates sofort ankommen.
  const netz = fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const kopie = r.clone(); caches.open(CACHE).then(c => c.put(e.request, kopie)); }
    return r;
  });
  const ausCache = () => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }));
  const zuLangsam = new Promise(ok => setTimeout(ok, 4000)).then(ausCache);
  e.respondWith(Promise.race([netz, zuLangsam]).then(r => r || netz).catch(() => ausCache()));
});
