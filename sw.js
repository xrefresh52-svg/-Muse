const CACHE = 'share-inbox-v2';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(clients.claim());
});

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      const form = await event.request.formData();
      const title = form.get('title') || '';
      const text = form.get('text') || '';
      const sharedUrl = form.get('url') || '';
      const files = form.getAll('files').filter(Boolean);

      let image = '';
      let fileName = '';
      if (files.length) {
        fileName = files.map(f => f.name).join(', ');
        const firstImage = files.find(f => f.type && f.type.startsWith('image/'));
        if (firstImage) image = await fileToDataUrl(firstImage);
      }

      const item = {
        id: crypto.randomUUID(),
        title: String(title),
        text: String(text),
        url: String(sharedUrl),
        source: 'Споделено',
        fileName,
        image,
        createdAt: Date.now()
      };

      // Store directly in IndexedDB so the share survives even if the page was closed.
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('share-inbox', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('items', { keyPath: 'id' });
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('items', 'readwrite');
          tx.objectStore('items').put(item);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        };
      });

      return Response.redirect('./index.html?shared=1', 303);
    })());
    return;
  }

  if (event.request.method === 'GET') {
    event.respondWith(
      caches.match(event.request).then(cached => cached || fetch(event.request))
    );
  }
});
