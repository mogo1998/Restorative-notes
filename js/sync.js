// Microsoft 365 (OneDrive app folder) backup and laptop hand-over, via Microsoft Graph.
// Permission used: delegated Files.ReadWrite.AppFolder only -> OneDrive/Apps/<app name>/.
// See SYNC-CONTRACT.md for the folder layout shared with the Windows scribe.
import * as S from "./store.js";
import { makeZip } from "./zip.js";
import { LB_KEY, lbRow } from "./lb.js";

const SCOPES = ["Files.ReadWrite.AppFolder"];
const CFG_KEY = "rn-m365", STATUS_KEY = "rn-sync-status";
let pca = null, account = null, hooks = {}, foldersOk = false, running = null;

export function cfg() { try { return Object.assign({ clientId: "", tenant: "", encrypt: false, auto: true }, JSON.parse(localStorage.getItem(CFG_KEY) || "{}")); } catch (_) { return { clientId: "", tenant: "", encrypt: false, auto: true }; } }
export function setCfg(c) { localStorage.setItem(CFG_KEY, JSON.stringify(c)); pca = null; account = null; foldersOk = false; }
export function status() { try { return JSON.parse(localStorage.getItem(STATUS_KEY) || "{}"); } catch (_) { return {}; } }
function setStatus(o) { const s = Object.assign(status(), o); localStorage.setItem(STATUS_KEY, JSON.stringify(s)); if (hooks.onStatus) hooks.onStatus(s); }
export const appBase = () => location.origin + location.pathname.replace(/[^/]*$/, "");
export const redirectUri = () => appBase() + "redirect.html";
// Test hook: lets the automated tests point Graph at a local mock. Has no effect unless set on the device.
const testGraph = () => localStorage.getItem("rn-test-graph");
const G = () => (testGraph() || "https://graph.microsoft.com/v1.0") + "/me/drive/special/approot";
export const configured = () => !!(cfg().clientId || testGraph());

export async function init(h) {
  hooks = h || {};
  if (testGraph()) { account = { username: "test@example.nhs.uk" }; return account; }
  const c = cfg(); if (!c.clientId || !window.msal) return null;
  pca = new msal.PublicClientApplication({
    auth: { clientId: c.clientId, authority: "https://login.microsoftonline.com/" + (c.tenant || "organizations"), redirectUri: redirectUri(), postLogoutRedirectUri: appBase() + "index.html" },
    cache: { cacheLocation: "localStorage" },
  });
  await pca.initialize();
  try {
    const r = await pca.handleRedirectPromise();
    if (r && r.account) { pca.setActiveAccount(r.account); setStatus({ err: "" }); }
  } catch (e) { setStatus({ err: "Sign-in failed: " + (e.errorMessage || e.message) }); }
  account = pca.getActiveAccount() || pca.getAllAccounts()[0] || null;
  if (account) pca.setActiveAccount(account);
  return account;
}
export const signedIn = () => !!account;
export const who = () => account ? (account.username || account.name || "") : "";
export async function signIn() {
  if (!pca) await init(hooks); if (!pca) throw new Error("Enter the Client ID first (Settings).");
  await pca.loginRedirect({ scopes: SCOPES, redirectStartPage: appBase() + "index.html", prompt: "select_account" });
}
export async function signOut() { if (!pca || !account) return; const a = account; account = null; await pca.logoutRedirect({ account: a }); }

async function token(interactiveOk) {
  if (testGraph()) return "test-token";
  if (!pca || !account) throw Object.assign(new Error("Not signed in to Microsoft 365"), { signin: true });
  try { return (await pca.acquireTokenSilent({ scopes: SCOPES, account })).accessToken; }
  catch (e) {
    if (interactiveOk) { await pca.acquireTokenRedirect({ scopes: SCOPES, account, redirectStartPage: appBase() + "index.html" }); }
    throw Object.assign(new Error("Microsoft 365 sign-in has expired. Tap Sign in (Settings)."), { signin: true });
  }
}
const enc = p => p.split("/").map(encodeURIComponent).join("/");
async function gfetch(url, opts, tries) {
  opts = opts || {}; tries = tries || 0;
  const t = await token(false);
  const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization: "Bearer " + t }, opts.headers || {}) }));
  if ((r.status === 429 || r.status === 503 || r.status === 504) && tries < 3) { const ra = +(r.headers.get("Retry-After") || 2); await new Promise(z => setTimeout(z, Math.min(30, ra) * 1000)); return gfetch(url, opts, tries + 1); }
  return r;
}
async function gjson(url, opts) { const r = await gfetch(url, opts); if (!r.ok) throw new Error("OneDrive " + r.status + ": " + (await r.text()).slice(0, 200)); return r.json(); }

async function ensureFolders() {
  if (foldersOk) return;
  for (const f of ["records", "inbox", "results", "templates", "archive"]) {
    const r = await gfetch(G() + "/children", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: f, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }) });
    if (!r.ok && r.status !== 409) throw new Error("Could not create OneDrive folder " + f + " (" + r.status + ")");
  }
  foldersOk = true;
}
// List a folder: [{name, lmd, url, size, folder}]
async function list(folder) {
  let url = G() + ":/" + enc(folder) + ":/children?$top=200"; const out = [];
  while (url) {
    const r = await gfetch(url); if (r.status === 404) return out; if (!r.ok) throw new Error("OneDrive list " + folder + ": " + r.status);
    const j = await r.json();
    (j.value || []).forEach(v => out.push({ name: v.name, lmd: v.lastModifiedDateTime, url: v["@microsoft.graph.downloadUrl"], size: v.size, folder: !!v.folder }));
    url = j["@odata.nextLink"] || null;
  }
  return out;
}
async function download(item) { const r = item.url && !testGraph() ? await fetch(item.url) : await gfetch(item.url || ""); if (!r.ok) throw new Error("Download failed: " + item.name); return new Uint8Array(await r.arrayBuffer()); }
async function upload(path, bytes, type) {
  if (bytes.length <= 3.5 * 1048576) {
    const j = await gjson(G() + ":/" + enc(path) + ":/content", { method: "PUT", headers: { "Content-Type": type || "application/octet-stream" }, body: bytes });
    return j.lastModifiedDateTime;
  }
  const s = await gjson(G() + ":/" + enc(path) + ":/createUploadSession", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }) });
  const CH = 320 * 1024 * 10; let last = null;
  for (let o = 0; o < bytes.length; o += CH) {
    const part = bytes.subarray(o, Math.min(bytes.length, o + CH));
    const r = await fetch(s.uploadUrl, { method: "PUT", headers: { "Content-Range": "bytes " + o + "-" + (o + part.length - 1) + "/" + bytes.length }, body: part });
    if (!r.ok) throw new Error("Upload failed (" + r.status + ") for " + path);
    last = r;
  }
  const j = await last.json().catch(() => ({})); return j.lastModifiedDateTime || new Date().toISOString();
}

// Encryption of files in OneDrive (optional; default off).
async function wrap(bytes) { return cfg().encrypt ? await S.encFile(bytes) : bytes; }
const sfx = () => cfg().encrypt ? ".enc" : "";
async function unwrap(name, bytes, key) { return name.endsWith(".enc") ? new Uint8Array(await S.decFile(bytes, key)) : bytes; }
async function ensureKeyInfo() {
  if (!cfg().encrypt) return;
  const root = await list(""); const ki = root.find(f => f.name === "keyinfo.json"); const mine = S.keyInfo();
  if (!ki) { await upload("keyinfo.json", new TextEncoder().encode(JSON.stringify(mine, null, 1)), "application/json"); return; }
  const remote = JSON.parse(new TextDecoder().decode(await download(ki)));
  if (remote.salt !== mine.salt) throw new Error("The OneDrive folder is encrypted with a different passphrase set-up. Use 'Restore from OneDrive' in Settings, or turn encryption off.");
}

const te = new TextEncoder(), td = new TextDecoder();

// ---- records backup (two-way, newest wins, never deletes on the basis of a missing file) ----
async function pullRecords(key) {
  const remote = await list("records"); let n = 0;
  for (const f of remote) {
    const m = f.name.match(/^(.+)\.json(\.enc)?$/); if (!m) continue; const id = m[1];
    const L = await S.rawItem(id);
    if (L && L.rmod === f.lmd) continue;
    let j; try { j = JSON.parse(td.decode(await unwrap(f.name, await download(f), key))); } catch (e) { setStatus({ warn: "Could not read " + f.name + ": " + e.message }); continue; }
    if (j.format !== "ipad-notes-record-v1") continue;
    if (j.deleted) { if (L && !L.dirty) await S.removeRow(id); continue; }
    if (!L || (!L.dirty && j.updatedAt > L.updatedAt) || (L.dirty && j.updatedAt > L.updatedAt)) { await S.saveItem(j.kind, j.data, id, { updatedAt: j.updatedAt, dirty: false, rmod: f.lmd }); n++; }
    else { L.rmod = f.lmd; L.dirty = 1; await S.setRaw(L); } // local is newer: push it
  }
  return n;
}
async function pushRecords() {
  let n = 0;
  for (const r of await S.rows()) {
    if (!r.dirty) continue;
    const body = r.deleted ? { format: "ipad-notes-record-v1", id: r.id, kind: r.kind, updatedAt: r.updatedAt, deleted: true }
      : { format: "ipad-notes-record-v1", id: r.id, kind: r.kind, updatedAt: r.updatedAt, data: await S.decObj(r.data) };
    if (!r.deleted) delete body.data.updatedAt;
    const name = "records/" + r.id + ".json" + sfx();
    const lmd = await upload(name, await wrap(te.encode(JSON.stringify(body))), "application/json");
    await S.markSynced(r.id, lmd, r.updatedAt); n++;
  }
  return n;
}

// ---- visit hand-over to the laptop ----
export function visitName(note) {
  const d = new Date(note.created || Date.now()); const p = x => String(x).padStart(2, "0");
  return "RS-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + "-" + note.uid.slice(0, 8) + ".rsvisit";
}
const isoLocal = t => { const d = new Date(t || Date.now()); const off = -d.getTimezoneOffset(); const p = x => String(Math.floor(Math.abs(x))).padStart(2, "0"); return new Date(d.getTime() + off * 60000).toISOString().slice(0, 19) + (off >= 0 ? "+" : "-") + p(off / 60) + ":" + p(off % 60); };
export async function buildVisit(note, appVersion, tplVersion) {
  const files = []; const audio = [];
  for (const c of (note.clips || [])) {
    const b = await S.clipBytes(c.id); if (!b) continue;
    const ext = /mp4|m4a|aac/.test(b.mime) ? "m4a" : /webm/.test(b.mime) ? "webm" : /wav/.test(b.mime) ? "wav" : "bin";
    const file = "audio/" + c.id + "." + ext; files.push({ name: file, data: new Uint8Array(b.bytes) });
    audio.push({ file, mime: b.mime, durationSec: c.durationSec, startedAt: c.startedAt });
  }
  const v = {
    schema: 1, id: note.uid, rev: note.send.wantedRev, createdAt: isoLocal(note.created), updatedAt: isoLocal(note.updatedAt), device: "iPad note taker " + appVersion,
    templateKey: note.tplKey, templatesVersion: note.tplVersion || tplVersion, templateText: note.tplText, engine: "tpl-engine-1 (scribe 3.3)",
    patient: { hospitalNo: note.pt.hosp || "", name: note.pt.name || "", dob: note.pt.dob || "" }, apptDate: note.apptDate,
    state: note.state, freeNotes: note.freeNotes || "", noteText: note.noteText || "", noteHandEdited: !!note.noteHand, letterText: note.letter || "", letterTo: note.letterTo || "ref",
    referrer: { name: (note.ref || {}).name || "", practice: (note.ref || {}).practice || "" }, audio,
  };
  files.unshift({ name: "visit.json", data: te.encode(JSON.stringify(v, null, 1)) });
  return makeZip(files);
}
async function pushVisits(appVersion, tplVersion) {
  let n = 0;
  for (const note of await S.allItems("note")) {
    if (!note.send || !note.send.wantedRev || note.send.wantedRev <= (note.send.rev || 0)) continue;
    const zip = await buildVisit(note, appVersion, tplVersion);
    const name = visitName(note) + sfx();
    await upload("inbox/" + name, await wrap(zip), "application/zip");
    const fresh = await S.loadItem(note.id); if (!fresh) continue;
    fresh.send = Object.assign({}, fresh.send, { rev: note.send.wantedRev, file: name, sentAt: Date.now() });
    await S.saveItem("note", strip(fresh), note.id); n++;
    if (hooks.onNoteChanged) hooks.onNoteChanged(note.id);
  }
  return n;
}
const strip = o => { const c = Object.assign({}, o); delete c.id; delete c.kind; delete c.updatedAt; return c; };

// ---- results from the laptop ----
async function pullResults(key) {
  const files = await list("results"); if (!files.length) return 0;
  const notes = await S.allItems("note"); const byUid = new Map(notes.map(x => [x.uid, x])); let n = 0;
  const best = new Map();
  files.forEach(f => { const m = f.name.match(/^(.+)\.r(\d+)\.json(\.enc)?$/); if (!m) return; const b = best.get(m[1]); if (!b || +m[2] > b.rev) best.set(m[1], { f, rev: +m[2] }); });
  for (const [uid, { f, rev }] of best) {
    const note = byUid.get(uid); if (!note) continue;
    if (note.result && (note.result.rev > rev || (note.result.rev === rev && note.result.lmd === f.lmd))) continue;
    let j; try { j = JSON.parse(td.decode(await unwrap(f.name, await download(f), key))); } catch (e) { setStatus({ warn: "Could not read result " + f.name }); continue; }
    if (j.id !== uid) continue;
    if (note.result && note.result.rev === rev && (note.result.data.savedAt || "") === (j.savedAt || "")) { note.result.lmd = f.lmd; await S.saveItem("note", strip(note), note.id); continue; }
    note.result = { rev, lmd: f.lmd, data: j, importedAt: Date.now(), reviewed: false, decided: {} };
    await S.saveItem("note", strip(note), note.id); n++;
    if (hooks.onNoteChanged) hooks.onNoteChanged(note.id);
  }
  return n;
}

// ---- templates published to OneDrive (by the laptop, or by Jay) ----
async function sha256hex(u) { const h = await crypto.subtle.digest("SHA-256", u); return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, "0")).join(""); }
async function pullTemplates() {
  const allLocal = await S.getAll("tpl");
  const local = new Map(allLocal.filter(t => t.kind !== "lb").map(t => [t.path, t])); // the Letter Builder is handled below, never deleted here
  const groups = [["treatment", "Tre"], ["new-proposals", "Pro"], ["", "Tre"]];
  const root = await list("templates"); let manifest = null;
  const mf = root.find(f => f.name === "manifest.json");
  if (mf) { try { manifest = JSON.parse(td.decode(await download(mf))); } catch (_) { } }
  const seen = new Set(); let changed = 0;
  for (const [sub, prefix] of groups) {
    const files = sub ? (root.some(f => f.folder && f.name === sub) ? await list("templates/" + sub) : []) : root;
    for (const f of files) {
      if (f.folder || !/\.txt$/i.test(f.name)) continue;
      const path = (sub ? sub + "/" : "") + f.name; seen.add(path);
      const L = local.get(path);
      const want = manifest && manifest.files ? manifest.files[path] : null;
      if (L && (want ? L.sha === want : L.lmd === f.lmd)) continue;
      const u = await download(f); const text = td.decode(u).replace(/\r\n/g, "\n").replace(/^﻿/, "").replace(/\n+$/, "");
      const name = f.name.replace(/\.txt$/i, "");
      await S.put("tpl", { name: path, path, key: prefix + ":" + name, title: name, group: prefix === "Pro" ? "Proposed new templates (drafts)" : "Treatment templates", text, lmd: f.lmd, sha: await sha256hex(u) });
      changed++;
    }
  }
  for (const p of local.keys()) if (!seen.has(p)) { await S.del("tpl", p); changed++; }
  // new patient Letter Builder: templates/new-patient/*.html (first one found)
  if (root.some(f => f.folder && f.name === "new-patient")) {
    const lbf = (await list("templates/new-patient")).find(f => !f.folder && /\.html?$/i.test(f.name));
    const L = allLocal.find(t => t.kind === "lb");
    if (lbf && !(L && L.lmd === lbf.lmd)) {
      const u = await download(lbf); const sha = await sha256hex(u);
      if (!L || L.sha !== sha) { await S.put("tpl", await lbRow(u, lbf.name, lbf.lmd)); changed++; }
    }
  }
  localStorage.setItem("rn-tpl-version", manifest && manifest.version ? String(manifest.version) : (seen.size ? "OneDrive (" + seen.size + " files)" : ""));
  if (changed && hooks.onTemplates) hooks.onTemplates();
  return changed;
}
export async function publishBuiltIns(list_) { // copy built-in templates to OneDrive, never overwriting
  await ensureFolders(); let n = 0;
  for (const t of list_) {
    const sub = t.key.startsWith("Pro:") ? "new-proposals" : "treatment";
    const r = await gfetch(G() + ":/" + enc("templates/" + sub + "/" + t.name + ".txt") + ":/content?@microsoft.graph.conflictBehavior=fail", { method: "PUT", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: te.encode(t.text) });
    if (r.ok) n++; else if (r.status !== 409) throw new Error("Upload failed (" + r.status + ")");
  }
  return n;
}

// ---- one full sync ----
export async function syncNow(opts) {
  if (running) return running;
  running = (async () => {
    opts = opts || {};
    if (!S.isUnlocked()) throw new Error("Unlock first");
    if (!configured()) throw new Error("Microsoft 365 is not set up (Settings)");
    if (!navigator.onLine) throw new Error("Offline – will back up when back online");
    setStatus({ busy: true });
    try {
      await ensureFolders(); await ensureKeyInfo();
      const pulled = await pullRecords(); const pushed = await pushRecords();
      const sent = await pushVisits(opts.appVersion || "", opts.tplVersion || "");
      const results = await pullResults(); const tpls = await pullTemplates();
      const pushed2 = sent ? await pushRecords() : 0;
      setStatus({ busy: false, lastOk: Date.now(), err: "", summary: { pulled, pushed: pushed + pushed2, sent, results, tpls } });
      if (pulled && hooks.onRecords) hooks.onRecords();
      return { pulled, pushed, sent, results, tpls };
    } catch (e) { setStatus({ busy: false, err: e.message, signin: !!e.signin }); throw e; }
  })();
  try { return await running; } finally { running = null; }
}

// Restore onto a new device when OneDrive holds encrypted files made with another passphrase set-up.
export async function restoreWithPassphrase(pass) {
  const root = await list(""); const ki = root.find(f => f.name === "keyinfo.json");
  if (!ki) return pullRecords();
  const info = JSON.parse(td.decode(await download(ki)));
  const k = await S.keyFor(pass, info); if (!k) throw new Error("That passphrase does not open the OneDrive backup.");
  const n = await pullRecords(k);
  // Re-key: this device's own passphrase now protects the folder from here on.
  await upload("keyinfo.json", te.encode(JSON.stringify(S.keyInfo(), null, 1)), "application/json");
  for (const r of await S.rows()) { r.dirty = 1; await S.setRaw(r); }
  await pushRecords();
  return n;
}
