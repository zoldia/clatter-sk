// Shared by the page with the password (lock.js) and the service worker (sw.js): the key and the encrypted files.
'use strict';

const LOCK_URL = '/lock.json';
const encoder = new TextEncoder();
const fromBase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

// The lock of the site as it is published now, or null once the site is open again.
async function readLock() {
  const answer = await fetch(LOCK_URL, { cache: 'no-cache' });
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error('The lock cannot be read: ' + answer.status);
  return answer.json();
}

async function deriveKey(password, lock) {
  const typed = await crypto.subtle.importKey('raw', encoder.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(lock.salt), iterations: lock.iterations };
  // Not extractable, so that no script can read the key back from the browser.
  return crypto.subtle.deriveKey(how, typed, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}

// Every encrypted file starts with its 12-byte nonce. The name is bound to it, so files cannot be swapped.
function decrypt(key, name, bytes) {
  const how = { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(name) };
  return crypto.subtle.decrypt(how, key, bytes.subarray(12));
}

// The list of files: { "index.html": { "id": "…", "type": "text/html" }, … }. A wrong key throws.
async function readFiles(key, lock) {
  return JSON.parse(new TextDecoder().decode(await decrypt(key, 'files', fromBase64(lock.files))));
}

// The one record of the browser's database: the key and the salt of the lock that it opens.
function withStore(mode, work) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('clatter-lock', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('keys');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction('keys', mode);
      const request = work(transaction.objectStore('keys'));
      transaction.oncomplete = () => { database.close(); resolve(request.result); };
      transaction.onabort = () => { database.close(); reject(transaction.error); };
    };
  });
}
const saveKey = (key, lock) => withStore('readwrite', (store) => store.put({ key, salt: lock.salt }, 'site'));
const forgetKey = () => withStore('readwrite', (store) => store.delete('site'));
async function savedKey(lock) {
  const saved = await withStore('readonly', (store) => store.get('site'));
  return saved && saved.salt === lock.salt ? saved.key : null;
}
