/* ══════════════════════════════════════════════════════════
   Service worker — prima la rete, la cache è il paracadute.

   La versione precedente serviva prima la cache: bastava
   aggiungere uno script all'index perché il browser continuasse
   a servire la pagina vecchia, senza il file nuovo, rompendo
   la app. Qui la rete vince sempre e la cache interviene solo
   quando la rete non c'è.
   ══════════════════════════════════════════════════════════ */

const CACHE = 'cineteca-v202612261131';
const SHELL = [
  './css/accesso.css','./css/profilo.css','./js/profilo.js','./js/sincronizza.js',
  ...['amazon', 'amazonhbomax', 'amazoniwonderfull', 'amazonmgmplus', 'amazonparamountplus', 'amazonprimevideo', 'appletvplus', 'cgtv', 'chili', 'disneyplus', 'itunes', 'max', 'netflix', 'nowtv', 'paramountplus', 'skygo', 'timvision', 'wuaki'].map(n => `./assets/servizi/${n}.webp`),
  './', './index.html', './css/styles.css',
  './js/avviso.js', './js/programmazione.js', './js/store.js', './js/divano.js', './js/freschezza.js', './js/format.js', './js/charts.js',
  './js/schede.js', './js/consiglia.js', './js/persone.js', './js/ciechi.js', './js/perte.js', './js/notizie.js', './js/stats.js', './js/detail.js', './js/novita.js', './js/cloud-config.js', './js/cloud.js', './js/uscite.js', './js/app.js',
  './data/offerte.json', './data/notizie.json', './data/movies.json', './data/programmazione.json', './data/uscite.json', './manifest.webmanifest', './assets/icon-180.png', './assets/icon-192.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled(SHELL.map(u => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('cineteca-v') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  // Mai archiviare callback di accesso con codici o parametri personali.
  const pagina = request.mode === 'navigate';
  if (pagina && url.search) {
    e.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  e.respondWith(
    // Riconvalida la home anche se il browser ha ancora la versione precedente.
    fetch(request, pagina ? { cache: 'no-cache' } : {})
      .then(res => {
        // Solo le risposte valide meritano di finire in cache.
        if (res && res.ok && res.type !== 'opaque') {
          const copia = res.clone();
          caches.open(CACHE).then(c => c.put(request, copia)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        // La shell è precaricata senza la versione nella query.
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request, { ignoreSearch: ['style', 'script'].includes(request.destination) });
        if (hit) return hit;
        // Navigazione offline senza corrispondenza: rimando alla home.
        if (request.mode === 'navigate') return cache.match('./index.html');
        return Response.error();
      })
  );
});
