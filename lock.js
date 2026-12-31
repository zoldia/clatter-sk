// The page with the password. The right password opens the list of files; its key then stays in this browser.
'use strict';

const form = document.querySelector('form');
const field = form.querySelector('input');
const button = form.querySelector('button');
const note = document.getElementById('note');

const RELOADED = 'clatter-lock-reloaded';

async function startWorker() {
  await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
}

// The service worker answers the page from now on, at the same address.
function enter() {
  sessionStorage.setItem(RELOADED, '1');
  location.reload();
}

async function unlock(password) {
  const lock = await readLock();
  if (!lock) return enter();
  const key = await deriveKey(password, lock);
  try {
    await readFiles(key, lock);
  } catch {
    note.textContent = 'Heslo nesedí.';
    field.select();
    return;
  }
  await saveKey(key, lock);
  await startWorker();
  enter();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  button.disabled = true;
  note.textContent = 'Overujem…';
  try {
    await unlock(field.value.trim());
  } catch (error) {
    console.error(error);
    note.textContent = 'Nepodarilo sa to. Skúste to znova.';
  }
  button.disabled = false;
});

// Reloading with Ctrl+F5 goes around the service worker. Whoever has the key goes on without the password,
// at most once in a row, so that a broken worker cannot reload the page forever.
(async () => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    note.textContent = 'Tento prehliadač alebo súkromné okno web neotvorí.';
    button.disabled = true;
    return;
  }
  if (sessionStorage.getItem(RELOADED)) {
    sessionStorage.removeItem(RELOADED);
    return;
  }
  const lock = await readLock();
  if (lock && await savedKey(lock)) {
    await startWorker();
    enter();
  }
})().catch(console.error);
