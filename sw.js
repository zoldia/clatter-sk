// Serves the encrypted site to a browser that knows the password. Without the key it changes nothing.
'use strict';
importScripts('/vault.js');

const OWN_FILE = /^\/(lock\.json|lock\.js|vault\.js|sw\.js|data\/.*)$/;

// { salt, key, files, opened } of the lock that was read last. The browser may stop the worker at any time.
let vault = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function openVault(fresh) {
  if (vault && !fresh) return vault;
  const lock = await readLock();
  if (!lock) {
    // The site is published openly again, so this worker is no longer needed.
    vault = null;
    await forgetKey();
    await self.registration.unregister();
    return null;
  }
  if (vault && vault.salt === lock.salt) return vault;
  const key = await savedKey(lock);
  vault = key ? { salt: lock.salt, key, files: await readFiles(key, lock), opened: new Map() } : null;
  return vault;
}

function openFile(from, file) {
  if (!from.opened.has(file.id)) {
    const opening = fetch('/data/' + file.id).then(async (answer) => {
      if (!answer.ok) throw new Error('An encrypted file is missing: ' + answer.status);
      return decrypt(from.key, file.id, new Uint8Array(await answer.arrayBuffer()));
    });
    // A failed download is tried again next time.
    opening.catch(() => from.opened.delete(file.id));
    from.opened.set(file.id, opening);
  }
  return from.opened.get(file.id);
}

// Films are asked for in parts; Safari does not play them otherwise.
function respond(bytes, type, range) {
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  if (!asked || (!asked[1] && !asked[2])) return new Response(bytes, { headers });
  const size = bytes.byteLength;
  const first = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]));
  const last = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (first > last) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  headers['Content-Range'] = 'bytes ' + first + '-' + last + '/' + size;
  return new Response(bytes.slice(first, last + 1), { status: 206, headers });
}

async function serve(request, path) {
  let from;
  try {
    from = await openVault(request.mode === 'navigate');
  } catch {
    from = null;
  }
  if (!from) return fetch(request);
  const file = from.files[decodeURIComponent(path).slice(1).replace(/(^|\/)$/, '$1index.html')];
  if (!file) return new Response('Stránka sa nenašla.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return respond(await openFile(from, file), file.type, request.headers.get('Range'));
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET' || OWN_FILE.test(url.pathname)) return;
  event.respondWith(serve(event.request, url.pathname));
});
