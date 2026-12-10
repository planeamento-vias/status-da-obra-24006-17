'use strict';

const scopeUrl = new URL(self.registration.scope);
const indexUrl = new URL('index.html', scopeUrl);
const cachePrefix = 'vitrona-offline:' + scopeUrl.pathname + ':';
const cacheName = cachePrefix + 'v2';

async function readIndex(signal) {
  const response = await fetch(indexUrl.href, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  });
  const mediaType = response.headers.get('content-type') || '';
  if (response.status !== 200 || !/^text\/html(?:\s*;|$)/i.test(mediaType)) {
    throw new Error('O servidor não devolveu um painel HTML válido.');
  }
  if (new URL(response.url).href !== indexUrl.href) {
    throw new Error('O endereço do painel foi redirecionado.');
  }
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await readIndex();
    const cache = await caches.open(cacheName);
    await cache.put(indexUrl.href, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
  })());
});

async function navigateToPanel() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await readIndex(controller.signal);
    const cache = await caches.open(cacheName);
    try {
      await cache.put(indexUrl.href, response.clone());
    } catch (error) {
      console.warn('Não foi possível atualizar a cópia offline.', error);
    }
    return response;
  } catch {
    const cached = await caches.match(indexUrl.href, { cacheName });
    if (cached) {
      const html = await cached.text();
      return new Response(
        html.replace(/<html\b/i, '<html data-vitrona-cached="true"'),
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    return new Response(
      'Abre o painel com internet pelo menos uma vez para guardar uma cópia neste navegador.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  const url = new URL(event.request.url);
  if (url.origin !== scopeUrl.origin) return;
  if (url.pathname !== scopeUrl.pathname && url.pathname !== indexUrl.pathname) return;
  event.respondWith(navigateToPanel());
});
