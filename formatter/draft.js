// Tab-specific recovery. Keep small edits synchronous for an immediate reload.
// Images can exceed sessionStorage quotas, so large snapshots go to IndexedDB.
const key = "lipi_draft_v1";
const lifetime = 24 * 60 * 60 * 1000;
let connection, current, timer, large = false, revision = 0;

function database() {
  return connection ??= new Promise((resolve,reject) => {
    const request = indexedDB.open("lipi-editor",1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("drafts").createIndex("saved","saved");
    };
    request.onerror = request.onblocked = () => reject(Error("Browser storage unavailable"));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = null; };
      const store = db.transaction("drafts","readwrite").objectStore("drafts");
      const expired = store.index("saved").openKeyCursor(IDBKeyRange.upperBound(Date.now()-lifetime));
      expired.onsuccess = () => {
        const cursor = expired.result;
        if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); }
      };
      resolve(db);
    };
  });
}

async function access(id, action, data) {
  const db = await database();
  return new Promise((resolve,reject) => {
    const tx = db.transaction("drafts",action === "get" ? "readonly" : "readwrite");
    const drafts = tx.objectStore("drafts");
    const request = action === "put" ? drafts.put(data,id) : drafts[action](id);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export async function recover() {
  try {
    const start = revision;
    const source = sessionStorage.getItem(key);
    // A new tab created by window.open inherits a copy of sessionStorage.
    // Drop just its copied pointer. Deleting the row would erase the opener's draft.
    if (source && window.opener && history.length === 1 &&
        performance.getEntriesByType("navigation")[0]?.type === "navigate") {
      sessionStorage.removeItem(key);
      return;
    }
    const record = JSON.parse(source);
    if (!record) {
      // Also collect expired snapshots on a later visit without a session.
      if (indexedDB.databases && (await indexedDB.databases()).some(db => db.name === "lipi-editor"))
        await database();
      return;
    }
    const data = record.id ? await access(record.id,"get") : record;
    // A different draft may have opened or been discarded while the read
    // was in flight. A missing/expired old row must never clear the new one.
    if (revision !== start || sessionStorage.getItem(key) !== source) return;
    if (!data || !Number.isFinite(data.saved) || Date.now()-data.saved >= lifetime ||
        !Array.isArray(data.blocks) || !data.blocks.length) {
      discard();
      return;
    }
    large = !!record.id;
    return data;
  } catch {
    // Storage may be restricted in a private window. Editing still works.
    return;
  }
}

export function discard() {
  revision++;
  current = null;
  large = false;
  clearTimeout(timer);
  try {
    const record = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const id = JSON.parse(record)?.id;
    if (id) access(id,"delete").catch(() => {});
  } catch { /* No draft in restricted storage. */ }
}

export function saveDraft(data, status) {
  revision++;
  clearTimeout(timer);
  const snapshot = {...data, saved:Date.now()};
  const first = !current;
  current = snapshot;
  try {
    if (!large) {
      const json = JSON.stringify(snapshot);
      if (json.length <= 1000000) {
        try {
          sessionStorage.setItem(key,json);
          status(true);
          return;
        } catch { /* Try a smaller pointer instead. */ }
      }
      large = true;
    }
    const existing = JSON.parse(sessionStorage.getItem(key))?.id;
    const id = existing || crypto.randomUUID();
    status(null);
    const write = async () => {
      try {
        await access(id,"put",snapshot);
        if (current !== snapshot) {
          if (!existing) await access(id,"delete");
          return;
        }
        if (!existing) {
          try { sessionStorage.setItem(key,JSON.stringify({id})); }
          catch (error) {
            // A successful database write can still leave an unreachable
            // manuscript if the tab's session storage denies the pointer.
            await access(id,"delete");
            throw error;
          }
        }
        status(true);
      } catch {
        if (current === snapshot) status(false);
      }
    };
    if (first) write();
    else timer = setTimeout(write,180);
  } catch { status(false); }
}
