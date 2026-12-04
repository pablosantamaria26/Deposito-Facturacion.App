// === Service Worker v95 — Pedidos ML (App-Pedidos-ML) ===

const CACHE_NAME = "pedidos-ml-v159";
const OFFLINE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./stock.html",
  "./compras.html",
  "./cobertura.html",
];

// 🟢 INSTALACIÓN
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(c => Promise.allSettled(OFFLINE_URLS.map(u => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

/* 03/12/2026 · sin copias viejas ───────────────────────────────────────────────────────────────
   La PC de Depósito abría todos los días una copia de deposito.html de abril–junio: el fetch buscaba en TODOS los guardados del
   navegador y una copia guardada en un pedidos-ml-v anterior al 75 no se borraba nunca. Ahora las páginas van primero a la red,
   lo demás se busca solo en el guardado propio, y al activarse se quitan las copias sueltas de este alcance (recargando UNA vez la
   pestaña que estuviera mostrando una). */
const ALCANCE = self.registration.scope;
const sinQuery = u => String(u).split("#")[0].split("?")[0];
async function quitarCopiasSueltas() {
  const sueltas = [];
  for (const k of await caches.keys()) {
    if (k === CACHE_NAME) continue;
    const c = await caches.open(k);
    const reqs = await c.keys();
    let quedan = reqs.length;
    for (const r of reqs) {
      if (!r.url.startsWith(ALCANCE)) continue;          // de otra app del mismo sitio: no se toca
      await c.delete(r); quedan--; sueltas.push(r.url);
    }
    if (quedan === 0 && /^pedidos-ml-v\d+$/.test(k)) await caches.delete(k);
  }
  return sueltas;
}

// 🟢 ACTIVACIÓN
self.addEventListener("activate", (e) => {
  const limpieza = (async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => (k !== CACHE_NAME && /^pedidos-ml-v(7[5-9]|[89][0-9]|[1-9][0-9]{2,})$/.test(k) ? caches.delete(k) : null)));
    let sueltas = [];
    try { sueltas = await quitarCopiasSueltas(); } catch (err) {}
    await self.clients.claim();
    return sueltas;
  })();
  e.waitUntil(limpieza.catch(() => {}));
  /* La recarga va DESPUÉS de la activación, fuera del waitUntil: la navegación pasa por este mismo service worker, que no atiende
     pedidos hasta terminar de activarse (esperarla adentro la trababa). */
  limpieza.then(sueltas => {
    if (!sueltas || !sueltas.length) return;
    const viejas = new Set(sueltas.map(sinQuery));
    setTimeout(() => {
      self.clients.matchAll({ type: "window" }).then(cls => cls.forEach(cl => {
        if (viejas.has(sinQuery(cl.url)) && typeof cl.navigate === "function") cl.navigate(cl.url).catch(() => {});
      })).catch(() => {});
    }, 300);
  }).catch(() => {});
});

// 🟢 FETCH — solo GET local (no intercepta Google Sheets ni scripts externos)
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  if (url.href.includes("https://script.google.com/macros/")) return;
  const propio = () => caches.open(CACHE_NAME);
  const guardar = (resp) => { if (resp && resp.ok) { const copia = resp.clone(); propio().then(c => c.put(req, copia)).catch(() => {}); } return resp; };
  const esPagina = req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html");
  if (esPagina) {
    // Páginas: la publicada; sin red, la última guardada (o el inicio).
    e.respondWith(fetch(req).then(guardar).catch(() => propio().then(c => c.match(req).then(r => r || c.match("./index.html")))));
    return;
  }
  // Lo demás (íconos, manifiestos): lo guardado por ESTA versión primero, si no la red.
  e.respondWith(propio().then(c => c.match(req)).then(r => r || fetch(req).then(guardar)));
});
