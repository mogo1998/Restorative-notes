// Encrypted local database (IndexedDB). Everything about patients is encrypted with AES-GCM 256,
// key derived from the passphrase with PBKDF2-SHA-256 (600,000 rounds). The key exists only in memory
// while unlocked. Unencrypted columns hold only ids, kinds, timestamps and sync flags.
const DBN = "ipad-notes", VER = 1;
const enc = new TextEncoder(), dec = new TextDecoder();
let KEY = null, META = null, dbp = null;

export const b64 = u => { u = u instanceof Uint8Array ? u : new Uint8Array(u); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DBN, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore("meta");
      d.createObjectStore("items", { keyPath: "id" });      // patients and notes
      d.createObjectStore("blobs", { keyPath: "id" });      // finished recordings
      d.createObjectStore("chunks", { keyPath: "id" });     // recording in progress (crash-safe)
      d.createObjectStore("tpl", { keyPath: "name" });      // templates from OneDrive (not patient data)
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store); let out;
    Promise.resolve(fn(s)).then(v => out = v, rej);
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
export const get = (store, k) => tx(store, "readonly", s => reqP(s.get(k)));
export const getAll = store => tx(store, "readonly", s => reqP(s.getAll()));
export const put = (store, v, k) => tx(store, "readwrite", s => reqP(k === undefined ? s.put(v) : s.put(v, k)));
export const del = (store, k) => tx(store, "readwrite", s => reqP(s.delete(k)));

async function deriveKey(pass, salt, iter) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function encBytes(buf) { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, KEY, buf); return { iv, c }; }
export async function decBytes(e) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: e.iv }, KEY, e.c); }
export async function encObj(o) { return encBytes(enc.encode(JSON.stringify(o))); }
export async function decObj(e) { return JSON.parse(dec.decode(await decBytes(e))); }
// Portable forms (base64), used for the encrypted backup format and key check.
export async function encObjB64(o) { const e = await encObj(o); return { iv: b64(e.iv), c: b64(e.c) }; }
export async function decObjB64(e) { return decObj({ iv: unb64(e.iv), c: unb64(e.c) }); }
// One file = 12-byte IV followed by the ciphertext.
export async function encFile(buf) { const e = await encBytes(buf); const out = new Uint8Array(12 + e.c.byteLength); out.set(e.iv, 0); out.set(new Uint8Array(e.c), 12); return out; }
export async function decFile(buf, key) { const u = new Uint8Array(buf); return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key || KEY, u.slice(12)); }

export const isUnlocked = () => !!KEY;
export async function hasPassphrase() { META = await get("meta", "key"); return !!META; }
export function keyInfo() { return META ? { format: "ipad-notes-keyinfo-v1", kdf: "PBKDF2-SHA-256", salt: META.salt, iter: META.iter, check: META.check } : null; }
export async function create(pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iter = 600000;
  KEY = await deriveKey(pass, salt, iter);
  META = { salt: b64(salt), iter, check: await encObjB64({ ok: "ipad-notes" }) };
  await put("meta", META, "key");
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) { }
}
export async function unlock(pass) {
  if (!META) await hasPassphrase();
  const k = await deriveKey(pass, unb64(META.salt), META.iter);
  const prev = KEY; KEY = k;
  try { const c = await decObjB64(META.check); if (c.ok !== "ipad-notes") throw 0; } catch (_) { KEY = prev; return false; }
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) { }
  return true;
}
// Check a passphrase against key info from another device (OneDrive encrypted backups).
export async function keyFor(pass, info) {
  const k = await deriveKey(pass, unb64(info.salt), info.iter);
  try { const p = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(info.check.iv) }, k, unb64(info.check.c)); return JSON.parse(dec.decode(p)).ok === "ipad-notes" ? k : null; } catch (_) { return null; }
}
export function lock() { KEY = null; }

// ---- records ----
const newId = kind => kind + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
export async function saveItem(kind, obj, id, opts) {
  id = id || newId(kind); opts = opts || {};
  const old = await get("items", id);
  const updatedAt = opts.updatedAt || Date.now();
  obj = Object.assign({}, obj, { updatedAt });
  await put("items", { id, kind, data: await encObj(obj), updatedAt, dirty: opts.dirty === false ? 0 : 1, deleted: 0, rmod: opts.rmod !== undefined ? opts.rmod : (old ? old.rmod : null) });
  return id;
}
export async function loadItem(id) { const r = await get("items", id); if (!r || r.deleted) return null; return Object.assign({ id: r.id, kind: r.kind }, await decObj(r.data)); }
export async function allItems(kind) {
  const rows = await getAll("items"); const out = [];
  for (const r of rows) { if (r.deleted || (kind && r.kind !== kind)) continue; try { out.push(Object.assign({ id: r.id, kind: r.kind }, await decObj(r.data))); } catch (_) { } }
  return out;
}
// Deleting leaves a small tombstone (no patient data) until OneDrive has been told.
export async function deleteItem(id) {
  const r = await get("items", id); if (!r) return;
  if (!r.rmod) { await del("items", id); return; }
  await put("items", { id, kind: r.kind, data: null, updatedAt: Date.now(), dirty: 1, deleted: 1, rmod: r.rmod });
}
export async function rows() { return getAll("items"); }
export async function rawItem(id) { return get("items", id); }
export async function markSynced(id, rmod, updatedAt) {
  const r = await get("items", id); if (!r || r.updatedAt !== updatedAt) return; // changed again meanwhile
  if (r.deleted) { r.rmod = rmod; r.dirty = 0; await put("items", r); return; }
  r.rmod = rmod; r.dirty = 0; await put("items", r);
}
export async function setRaw(r) { await put("items", r); }
export async function removeRow(id) { await del("items", id); }

// ---- recordings ----
export async function saveChunk(clipId, seq, buf, info) { const e = await encBytes(buf); await put("chunks", { id: clipId + ":" + String(seq).padStart(6, "0"), clipId, seq, e, info }); }
export async function clipChunks(clipId) { const all = await getAll("chunks"); return all.filter(c => !clipId || c.clipId === clipId).sort((a, b) => a.id < b.id ? -1 : 1); }
export async function finishClip(clipId, meta) {
  const ch = await clipChunks(clipId); const parts = [];
  for (const c of ch) parts.push(new Uint8Array(await decBytes(c.e)));
  const total = parts.reduce((a, p) => a + p.length, 0); const all = new Uint8Array(total); let o = 0; parts.forEach(p => { all.set(p, o); o += p.length; });
  await put("blobs", { id: clipId, noteId: meta.noteId, e: await encBytes(all), mime: meta.mime, bytes: total, dirty: 1, rmod: null, created: meta.created });
  for (const c of ch) await del("chunks", c.id);
  return total;
}
export async function clipBytes(clipId) { const r = await get("blobs", clipId); if (!r || !r.e) return null; return { bytes: await decBytes(r.e), mime: r.mime }; }
export async function clipRows() { return getAll("blobs"); }
export async function setClipRow(r) { await put("blobs", r); }
export async function deleteClip(clipId) { await del("blobs", clipId); }
