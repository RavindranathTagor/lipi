// Tab recovery and the Recently opened list share one editable snapshot per
// paper. Listing titles never reads the manuscripts or their image data.
const key = "lipi_draft_v1";
const day = 86400000;
const lifetime = 30 * day;
const limit = 10;
let connection, active, timer, revision = 0;
let writes = Promise.resolve();
const loaded = new Map();
let channel;
try { channel = new BroadcastChannel("lipi-recent"); } catch { /* Optional for private browsing. */ }

export function subscribeRecent(callback) {
  channel?.addEventListener("message",callback);
  return () => channel?.removeEventListener("message",callback);
}

function database() {
  return connection ??= new Promise((resolve,reject) => {
    const request = indexedDB.open("lipi-editor",2);
    request.onupgradeneeded = event => {
      if (!event.oldVersion) request.result.createObjectStore("drafts").createIndex("saved","saved");
      request.result.createObjectStore("recent",{keyPath:"id"});
    };
    request.onerror = request.onblocked = () => {
      connection = null;
      reject(Error("Browser storage unavailable"));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
  });
}

// Changes to the index, the manuscript and retention happen in one transaction.
// A failed write (including a quota error) keeps the previous list intact.
async function transaction(run) {
  const db = await database();
  return new Promise((resolve,reject) => {
    const tx = db.transaction(["drafts","recent"],"readwrite");
    const drafts = tx.objectStore("drafts"), recent = tx.objectStore("recent");
    const req = recent.getAll();
    const remove = id => { recent.delete(id); drafts.delete(id); };
    let result;
    req.onsuccess = () => {
      try {
        const rows = req.result.filter(row => {
          if (Date.now()-row.saved < lifetime) return true;
          remove(row.id);
          return false;
        }).sort((a,b) => b.order-a.order);
        result = run({rows,drafts,recent,remove});
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    tx.onabort = () => reject(tx.error || Error("Browser storage unavailable"));
  });
}

export function flushDraft() {
  flush();
  return writes;
}

export async function listRecent() {
  await writes;
  return transaction(({rows}) => rows.map(({version,writer,order,...entry}) => entry));
}

export async function removeRecent(id) {
  await writes;
  await transaction(({remove}) => remove(id));
  channel?.postMessage("changed");
}

export async function clearRecent() {
  await writes;
  await transaction(({drafts,recent}) => { recent.clear(); drafts.clear(); });
  channel?.postMessage("changed");
}

const valid = data => data && Number.isFinite(data.saved) && typeof data.filename === "string" &&
  Array.isArray(data.blocks) && data.blocks.length > 0;

async function read(id,backup) {
  await writes;
  let meta;
  const stored = await transaction(({rows,drafts}) => {
    meta = rows.find(row => row.id === id);
    if (meta || backup) return drafts.get(id);
  });
  // A small document may be reloaded before its pending save reaches IDB.
  // Never restore an out-of-date copy over a newer edit in a different tab.
  if (valid(backup) && Date.now()-backup.saved < lifetime &&
      (!backup.base && !meta || meta && (backup.base === meta.version || meta.writer === backup.writer)) &&
      (!stored || backup.saved >= stored.saved)) {
    loaded.set(id,{version:meta?.version,pending:true});
    return backup;
  }
  if (!valid(stored) || !meta && Date.now()-stored.saved >= day) return;
  loaded.set(id,{version:meta?.version,pending:!meta});
  return {...stored,id,saved:meta?.saved ?? stored.saved};
}

export async function openRecent(id) {
  return read(id);
}

export async function recover() {
  const start = revision;
  let source, record;
  try {
    source = sessionStorage.getItem(key);
    // A normal visit, including window.open with a copied session, starts at home.
    if (source && performance.getEntriesByType("navigation")[0]?.type !== "reload") {
      sessionStorage.removeItem(key);
      source = null;
    }
    record = JSON.parse(source);
    // Do not expose legacy v1 large drafts on the home screen. The original
    // 24-hour cleanup rule continues to apply to those private snapshots.
    await transaction(({rows,drafts}) => {
      const ids = new Set(rows.map(row => row.id));
      const cursor = drafts.index("saved").openKeyCursor(IDBKeyRange.upperBound(Date.now()-day));
      cursor.onsuccess = () => {
        const record = cursor.result;
        if (record) {
          if (!ids.has(record.primaryKey)) drafts.delete(record.primaryKey);
          record.continue();
        }
      };
    });
    if (!record || revision !== start || sessionStorage.getItem(key) !== source) return;
    const data = record.id ? await read(record.id,record) :
      valid(record) && Date.now()-record.saved < day ? record : undefined;
    if (revision !== start || sessionStorage.getItem(key) !== source) return;
    if (!data) sessionStorage.removeItem(key);
    return data;
  } catch {
    // A private window may allow tab recovery but disallow IndexedDB. A
    // pending small snapshot can still be recovered without claiming it was
    // saved to the Recent list.
    if (revision === start && valid(record) && Date.now()-record.saved < day) return record;
  }
}

function flush() {
  clearTimeout(timer);
  const doc = active;
  if (!doc?.pending) return;
  const {snapshot,status,opening} = doc.pending;
  doc.pending = null;
  const {id,saved,filename,sample,blocks,format,pages} = snapshot;
  writes = writes.then(async() => {
    let success = false;
    try {
      const version = await transaction(({rows,recent,drafts,remove}) => {
        const existing = rows.find(row => row.id === id);
        // Another tab edited or deleted the paper. Do not silently overwrite it.
        if (existing?.version !== doc.version) throw Error("The saved paper has changed.");
        const touch = opening && existing && !doc.restoring;
        const version = touch ? existing.version : crypto.randomUUID();
        const writer = touch ? existing.writer : doc.writer;
        const title = blocks.find(block=>block.role === "title")?.text?.trim().slice(0,300) || "";
        if (!existing && rows.length >= limit) remove(rows.at(-1).id);
        if (!touch) drafts.put(snapshot,id);
        recent.put({id,filename,title,saved,sample:!!sample,pages,format,version,writer,
          order:(rows[0]?.order || 0)+1});
        return version;
      });
      doc.version = version;
      doc.restoring = false;
      success = true;
      channel?.postMessage("changed");
    } catch { /* Report storage failures to the active editor. */ }
    if (doc !== active || snapshot !== doc.latest) return;
    if (success) {
      try { sessionStorage.setItem(key,JSON.stringify({id})); }
      catch { success = false; }
    }
    status(success);
  });
}

export function discard() {
  // Going home forgets this tab's pointer. Its last edit remains in Recent.
  revision++;
  flush();
  active = null;
  try { sessionStorage.removeItem(key); } catch { /* Restricted storage. */ }
  return writes;
}

export function saveDraft(data, status) {
  if (data.sample && !data.dirty) return;
  revision++;
  try {
    const id = data.id || active?.id || crypto.randomUUID();
    const first = active?.id !== id;
    if (first) {
      flush();
      const previous = loaded.get(id);
      loaded.delete(id);
      active = {id,version:previous?.version,restoring:previous?.pending,writer:crypto.randomUUID()};
    }
    const {opening,...paper} = data;
    const snapshot = {...paper,id,saved:Date.now()};
    // A late completion must never report an older draft as the latest, even
    // when staging the new revision fails before a database transaction.
    active.latest = snapshot;
    let backup;
    if (!active.large) {
      backup = JSON.stringify({...snapshot,base:active.version,writer:active.writer});
      active.large = backup.length > 1000000;
    }
    try {
      sessionStorage.setItem(key,active.large ? JSON.stringify({id}) : backup);
    } catch {
      // On restricted storage, try just the pointer before persisting any data.
      sessionStorage.setItem(key,JSON.stringify({id}));
    }
    status(null);
    active.pending = {snapshot,status,opening:opening === true && first};
    clearTimeout(timer);
    if (first) flush();
    else timer = setTimeout(flush,180);
  } catch { status(false); }
}

window.addEventListener("pagehide",flush);
