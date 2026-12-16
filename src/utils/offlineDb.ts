import type { WorkspaceSnapshot } from '../shared/types';

const DB_NAME = 'prismqa_offline_db';
const STORE_NAME = 'encrypted_workspace';
const RECORD_KEY = 'active_snapshot';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getBrowserCryptoKey(): Promise<CryptoKey> {
  const rawSeed = new TextEncoder().encode('prismqa-browser-offline-cache-v1');
  const hash = await crypto.subtle.digest('SHA-256', rawSeed);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function clearOfflineWorkspace(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveOfflineWorkspace(snapshot: WorkspaceSnapshot, signal: AbortSignal): Promise<string | null> {
  if (typeof indexedDB === 'undefined' || !crypto?.subtle || signal.aborted) return null;
  const db = await openDb();
  try {
    const key = await getBrowserCryptoKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(snapshot));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    // A newer snapshot or a passphrase change may have arrived during encryption.
    if (signal.aborted) return null;

    const record = {
      iv: Array.from(iv),
      data: Array.from(new Uint8Array(encrypted)),
      savedAt: new Date().toISOString(),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    return record.savedAt;
  } finally {
    db.close();
  }
}

export async function loadOfflineWorkspace(): Promise<{ snapshot: WorkspaceSnapshot; savedAt: string } | null> {
  if (typeof indexedDB === 'undefined' || !crypto?.subtle) return null;
  const db = await openDb();
  let record: { iv: number[]; data: number[]; savedAt: string } | undefined;
  try {
    record = await new Promise<{ iv: number[]; data: number[]; savedAt: string } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      },
    );
  } finally {
    db.close();
  }
  if (!record) return null;

  const key = await getBrowserCryptoKey();
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
    key,
    new Uint8Array(record.data),
  );
  const snapshot = JSON.parse(new TextDecoder().decode(decrypted)) as WorkspaceSnapshot;
  return { snapshot, savedAt: record.savedAt };
}
