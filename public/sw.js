'use strict';
// Service worker: permite instalar la app, abrirla sin conexión y recibir avisos.
// Desde la notificación se puede marcar la tarea como hecha o posponerla sin abrir la app.
const VERSION = 'mp-v5';
const SHELL = ['./', 'index.html', 'styles.css', 'parse.js', 'icons.js', 'learn.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/logo.svg'];
const SHELL_URLS = SHELL.map((p) => new URL(p, self.registration.scope).href);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('mp-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/config.json')) return; // la dirección de la API siempre fresca
  e.respondWith(
    // La página y config.json se piden sin caché HTTP: así una publicación nueva se ve al abrir la app, no 10 minutos después.
    (req.mode === 'navigate' || /\/(index\.html|config\.json)?$/.test(url.pathname) ? fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req)).then((res) => {
      if (res.ok && (SHELL_URLS.includes(url.origin + url.pathname) || url.pathname.includes('/icons/'))) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match(new URL('index.html', self.registration.scope).href) : Response.error()))),
  );
});

const ACT = { hecha: { action: 'hecha', title: 'Hecha' }, posponer: { action: 'posponer', title: 'En 10 min' } };
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const opts = {
    body: d.body || '', tag: d.tag || 'mis-pendientes', renotify: !!d.insistir || (d.tag || '').startsWith('t_'),
    requireInteraction: (d.tag || '').startsWith('t_'),
    icon: new URL('icons/icon-192.png', self.registration.scope).href,
    badge: new URL('icons/badge-96.png', self.registration.scope).href,
    vibrate: [200, 100, 200],
    data: { token: d.token || '', id: (d.tag || '').startsWith('t_') ? d.tag.slice(2) : '' },
    actions: (d.acciones || []).map((a) => ACT[a]).filter(Boolean),
  };
  e.waitUntil(self.registration.showNotification(d.title || 'Mis pendientes', opts));
});

async function apiBase() {
  try { const r = await fetch(new URL('config.json', self.registration.scope).href + '?t=' + Date.now(), { cache: 'no-store' }); return ((await r.json()).api || '').replace(/\/+$/, ''); } catch { return ''; }
}
async function refreshClients() {
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of list) c.postMessage('refresh');
}
self.addEventListener('notificationclick', (e) => {
  const n = e.notification, data = n.data || {};
  n.close();
  if ((e.action === 'hecha' || e.action === 'posponer') && data.token) {
    e.waitUntil((async () => {
      const base = await apiBase();
      let ok = false, titulo = n.title;
      try {
        const r = await fetch(base + '/api/accion', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MC': '1' }, body: JSON.stringify({ token: data.token, accion: e.action }) });
        ok = r.ok; if (ok) titulo = (await r.json()).titulo || titulo;
      } catch {}
      await refreshClients();
      if (!ok) return self.registration.showNotification('No se pudo', { body: 'Abre la app para marcar «' + titulo + '».', tag: 'error', icon: new URL('icons/icon-192.png', self.registration.scope).href });
      if (e.action === 'posponer') return self.registration.showNotification('Pospuesta 10 minutos', { body: titulo, tag: 'ok', silent: true, icon: new URL('icons/icon-192.png', self.registration.scope).href });
    })());
    return;
  }
  const target = new URL(data.id ? '?t=' + encodeURIComponent(data.id) + '#hoy' : '#hoy', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.postMessage('refresh'); return c.focus(); }
    return self.clients.openWindow(target);
  }));
});
