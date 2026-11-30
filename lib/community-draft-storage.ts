const DB_NAME = "werks-community-private-drafts";
const STORE_NAME = "drafts";
const LEGACY_DRAFT_KEY = "community-post";

function imageDraftKey(ownerId?: string | null) {
  return ownerId ? `${LEGACY_DRAFT_KEY}:${ownerId}` : `${LEGACY_DRAFT_KEY}:anonymous`;
}

function openDraftDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local draft storage"));
  });
}

export async function getLocalDraftImage(ownerId?: string | null) {
  const db = await openDraftDatabase();
  return new Promise<File | null>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(ownerId === undefined ? LEGACY_DRAFT_KEY : imageDraftKey(ownerId));
    request.onsuccess = () => resolve(request.result instanceof File ? request.result : null);
    request.onerror = () => reject(request.error || new Error("Could not read local draft image"));
    request.transaction?.addEventListener("complete", () => db.close());
  });
}

export async function saveLocalDraftImage(file: File | null, ownerId?: string | null) {
  const db = await openDraftDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const key = ownerId === undefined ? LEGACY_DRAFT_KEY : imageDraftKey(ownerId);
    if (file) store.put(file, key);
    else store.delete(key);
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error("Could not save local draft image")); };
  });
}

export async function clearLocalDraftImage(ownerId: string) {
  await saveLocalDraftImage(null, ownerId);
}
