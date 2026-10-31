import type { KasyncSessionDocument } from './sessionManager';

let database: Promise<IDBDatabase> | null = null;
function openDatabase() {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const request = indexedDB.open('kasync-projects', 1);
    let expired = false;
    const timeout = setTimeout(() => { expired = true; reject(new Error('Project storage timed out')); }, 1500);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('projects')) request.result.createObjectStore('projects');
    };
    request.onerror = () => { clearTimeout(timeout); reject(request.error); };
    request.onblocked = () => { clearTimeout(timeout); expired = true; reject(new Error('Project storage blocked')); };
    request.onsuccess = () => {
      clearTimeout(timeout);
      if (expired) { request.result.close(); return; }
      request.result.onversionchange = () => { request.result.close(); database = null; };
      resolve(request.result);
    };
  }).catch(error => { database = null; throw error; });
  return database;
}

export async function readAsyncProject(): Promise<KasyncSessionDocument | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('projects', 'readonly');
    const timeout = setTimeout(() => transaction.abort(), 2500);
    transaction.onabort = () => { clearTimeout(timeout); reject(transaction.error ?? new Error('Project read aborted')); };
    transaction.onerror = () => { clearTimeout(timeout); reject(transaction.error); };
    try {
      const request = transaction.objectStore('projects').get('autosave');
      transaction.oncomplete = () => { clearTimeout(timeout); resolve(request.result ?? null); };
    } catch (error) { clearTimeout(timeout); reject(error); }
  });
}

export async function writeAsyncProject(session: KasyncSessionDocument): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite');
    const timeout = setTimeout(() => transaction.abort(), 2500);
    transaction.oncomplete = () => { clearTimeout(timeout); resolve(); };
    transaction.onabort = () => { clearTimeout(timeout); reject(transaction.error ?? new Error('Project write aborted')); };
    transaction.onerror = () => { clearTimeout(timeout); reject(transaction.error); };
    try { transaction.objectStore('projects').put(session, 'autosave'); }
    catch (error) { clearTimeout(timeout); reject(error); }
  });
}
