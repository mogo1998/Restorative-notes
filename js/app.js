import * as E from "./engine.js";
import * as S from "./store.js";
import * as A from "./audio.js";
import * as Y from "./sync.js";
import { readZip, readZipAny } from "./zip.js";
import { LB_KEY, NP_NAMES, lbRow, HOOK_VERSION, refreshRow } from "./lb.js";
import { TEMPLATES, TPL_VERSION } from "./templates.js";
import { APP_VERSION } from "./version.js";

const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
const esc = E.esc;
const todayISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmtDate = iso => { if (!iso) return ""; const [y, m, d] = iso.split("-").map(Number); return d + " " + MONTHS[m - 1] + " " + y; };
const fmtTime = t => { const d = new Date(t); return d.toLocaleDateString("en-GB") + " " + d.toTimeString().slice(0, 5); };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));
function toast(msg, ms) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms || 2600); }
const SET_KEY = "rn-settings";
const SET = Object.assign({ lockMin: 5, encSend: false, lastBackup: 0 }, JSON.parse(localStorage.getItem(SET_KEY) || "{}"));
const saveSet = () => localStorage.setItem(SET_KEY, JSON.stringify(SET));

/* ================= tabs ================= */
function showTab(t) { $$("#nav button").forEach(b => b.classList.toggle("on", b.dataset.t === t)); $$("section.tab").forEach(s => s.classList.toggle("on", s.id === "t-" + t)); window.scrollTo(0, 0); if (t === "records") renderPts(); if (t === "settings") renderSettings(); if (t === "new") renderDrafts(); }
$("#nav").addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if (b) showTab(b.dataset.t); });
function showPane(p) { $$("#seg button").forEach(b => b.classList.toggle("on", b.dataset.p === p)); $$(".pane").forEach(s => s.classList.toggle("on", s.id === "p-" + p)); if (p === "text") syncNoteText(); if (p === "laptop") renderLaptop(); }
$("#seg").addEventListener("click", e => { const b = e.target.closest("button[data-p]"); if (b) showPane(b.dataset.p); });

/* ================= templates ================= */
let IMPORTED = [], LB = null;
// For appointments that fit no template: headings only, every item open (nothing pre-written or guessed).
// Lines left open are dropped when copying; extra lines and the recording carry the rest. The laptop
// writes the note from the recording under the same headings (key prefix "Free:").
const FREE = { key: "Free:Consultation", group: "No template", name: "Free consultation (no template)", text: "RFA: [INS reason for attendance]\n\nPCO: [INS]\n\nMH: [No change / INS]\n\nO/E: [INS findings]\n\nDiscussed with patient: [INS options, risks, benefits, patient's views and decision]\n\nTreatment today: [Nil / INS]\n\nNV: [INS]" };
async function loadImported() { let all = []; try { all = await S.getAll("tpl"); } catch (_) { } IMPORTED = all.filter(t => t.kind !== "lb"); LB = all.find(t => t.kind === "lb") || null;
  if (LB && LB.hook !== HOOK_VERSION) { try { LB = await refreshRow(LB); await S.put("tpl", LB); } catch (e) { console.warn("Letter Builder refresh", e); } } }
function allTemplates() {
  const map = new Map(); TEMPLATES.forEach(t => map.set(t.key, Object.assign({ src: "built-in" }, t)));
  IMPORTED.forEach(t => map.set(t.key, { key: t.key, group: t.group, name: t.title, text: t.text, src: "OneDrive" }));
  map.set(FREE.key, Object.assign({ src: "built-in" }, FREE));
  if (LB) LB.presets.forEach(k => map.set("np:" + k, { key: "np:" + k, group: "New patient (Letter Builder)", name: "New patient – " + (NP_NAMES[k] || k), text: "", src: "OneDrive", np: k }));
  return [...map.values()];
}
function tplVersion() { const v = localStorage.getItem("rn-tpl-version"); const imp = (v || "imported from OneDrive"); if (!TEMPLATES.length) return IMPORTED.length ? imp : "none yet"; return IMPORTED.length ? imp + " + built-in " + TPL_VERSION : "built-in " + TPL_VERSION; }
function renderTplList() {
  const q = $("#tplSearch").value.trim().toLowerCase(); const groups = new Map();
  allTemplates().filter(t => !q || t.name.toLowerCase().includes(q) || E.expandAbbr(t.name).toLowerCase().includes(q)).forEach(t => { if (!groups.has(t.group)) groups.set(t.group, []); groups.get(t.group).push(t); });
  let h = ""; groups.forEach((ts, g) => {
    h += '<div class="tgroup"><h4>' + esc(g) + '</h4><div class="tgrid">' + ts.sort((a, b) => a.name.localeCompare(b.name)).map(t => '<button class="b" data-tpl="' + esc(t.key) + '">' + esc(t.name) + (t.src === "OneDrive" ? '<span class="src">from OneDrive</span>' : "") + "</button>").join("") + "</div></div>";
  });
  if (!allTemplates().filter(t => t.key !== FREE.key).length) { $("#tplList").innerHTML = '<p>No templates on this iPad yet. They come from your OneDrive: Restorative Scribe &gt; templates.</p><button class="b p" id="btnTplFirst">Get templates from OneDrive</button><p class="mute small">Easiest: pick the one templates <b>.zip</b> file in Restorative Scribe &gt; templates. It brings treatment, new-proposals and the new patient Letter Builder in one go. Or select <b>manifest.json</b> and the .txt files folder by folder.</p>'; $("#btnTplFirst").onclick = () => pick("tpl", ""); return; }
  $("#tplList").innerHTML = h || '<p class="mute">No template matches.</p>';
}
$("#tplSearch").addEventListener("input", renderTplList);
$("#tplList").addEventListener("click", e => { const b = e.target.closest("[data-tpl]"); if (b) startNote(b.dataset.tpl); });

/* ================= lock ================= */
let lastAct = Date.now();
async function showLock(msg) {
  const first = !(await S.hasPassphrase());
  $("#lockTitle").textContent = first ? "Create a passphrase" : "Unlock";
  $("#lockHelp").textContent = first ? "Patient records on this iPad are encrypted with this passphrase. Use at least 10 characters. If it is forgotten, records can only be recovered from a backup file." : (msg || "Enter your passphrase.");
  $("#pass2").hidden = !first; $("#btnUnlock").textContent = first ? "Create" : "Unlock"; $("#lockMsg").textContent = "";
  $("#lockScreen").hidden = false; setTimeout(() => $("#pass1").focus(), 50);
}
async function doUnlock() {
  const p = $("#pass1").value; $("#lockMsg").textContent = "";
  try {
    if (!(await S.hasPassphrase())) {
      if (p.length < 10) { $("#lockMsg").textContent = "Use at least 10 characters."; return; }
      if (p !== $("#pass2").value) { $("#lockMsg").textContent = "The passphrases do not match."; return; }
      $("#lockMsg").textContent = "Setting up…"; await S.create(p);
    } else {
      $("#lockMsg").textContent = "Checking…";
      if (!(await S.unlock(p))) { $("#lockMsg").textContent = "Wrong passphrase."; return; }
    }
  } catch (err) { $("#lockMsg").textContent = "Error: " + err.message; return; }
  $("#pass1").value = ""; $("#pass2").value = ""; $("#lockMsg").textContent = ""; $("#lockScreen").hidden = true; lastAct = Date.now();
  await afterUnlock();
}
$("#btnUnlock").addEventListener("click", doUnlock);
["pass1", "pass2"].forEach(id => $("#" + id).addEventListener("keydown", e => { if (e.key === "Enter") doUnlock(); }));
async function lockNow(msg) {
  if (A.state() !== "inactive") return; // never lock in the middle of a recording
  await flushSave();
  document.querySelectorAll("dialog[open]").forEach(d => d.close()); $("#walkBody").innerHTML = ""; $("#walkCtx").innerHTML = ""; $("#finList").innerHTML = "";
  $("#btnSaveAll").hidden = true; $("#btnGetAll").hidden = true; npClose(); PTIDX = null;
  S.lock(); CUR = null; DOC = null; $("#noteArea").hidden = true; $("#noNote").hidden = false;
  $("#ptList").innerHTML = ""; $("#entList").innerHTML = ""; $("#drafts").innerHTML = ""; ["ptName", "ptHosp", "ptDob", "refName", "refPrac"].forEach(id => $("#" + id).value = "");
  showLock(msg);
}
$("#btnLock").addEventListener("click", () => lockNow("Locked."));
["pointerdown", "keydown", "input"].forEach(ev => document.addEventListener(ev, () => { lastAct = Date.now(); }, true));
function idleCheck() { if (S.isUnlocked() && A.state() === "inactive" && Date.now() - lastAct > (+SET.lockMin || 5) * 60000) lockNow("Locked after " + SET.lockMin + " minutes without use."); }
setInterval(idleCheck, 15000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") idleCheck(); else flushSave(); });

async function afterUnlock() {
  await loadImported(); renderTplList(); $("#btnSaveAll").hidden = false; $("#btnGetAll").hidden = false; renderSaveCount();
  // recordings interrupted by the app closing
  try {
    for (const o of await A.recoverOrphans()) {
      const n = await S.loadItem(o.noteId); if (!n) continue; n.clips = (n.clips || []).concat([o.clip]); await S.saveItem("note", strip(n), n.id);
      toast("Recovered an interrupted recording.");
    }
  } catch (e) { console.warn(e); }
  const open = localStorage.getItem("rn-open");
  if (open) { const n = await S.loadItem(open); if (n) { openNote(n); showTab("note"); } else showTab("new"); } else showTab("new");
  renderDrafts(); autoSync();
}

/* ================= notes ================= */
let CUR = null, DOC = null, saveTimer = null, dirty = false;
const strip = o => { const c = Object.assign({}, o); delete c.id; delete c.kind; delete c.updatedAt; return c; };
function readPt() { return { name: $("#ptName").value.trim(), hosp: $("#ptHosp").value.trim(), dob: $("#ptDob").value }; }
async function findPatient(pt) {
  const pts = await S.allItems("pt");
  return pts.find(p => pt.hosp ? p.hosp === pt.hosp : (!p.hosp && p.name.toLowerCase() === pt.name.toLowerCase() && p.dob === pt.dob)) || null;
}
// ---- patient look-up: typing a name or hospital number suggests patients already on this iPad ----
// Everything comes from the encrypted records (decrypted in memory only while unlocked).
let PTIDX = null;
async function ptIndex() {
  if (PTIDX) return PTIDX;
  const pts = await S.allItems("pt"), notes = await S.allItems("note"); const by = new Map();
  notes.forEach(n => { if (!by.has(n.ptId)) by.set(n.ptId, []); by.get(n.ptId).push(n); });
  PTIDX = pts.map(p => {
    const ns = (by.get(p.id) || []).sort((a, b) => (b.apptDate || "").localeCompare(a.apptDate || "") || (b.created || 0) - (a.created || 0));
    const last = ns[0]; let site = "";
    for (const n of ns) { site = noteSite(n); if (site) break; }
    const ref = (ns.find(n => n.ref && (n.ref.name || n.ref.practice)) || {}).ref || null;
    return { p, last, count: ns.length, site, ref };
  });
  return PTIDX;
}
function noteSite(n) {
  if (n.kind2 === "np" || !n.tplText || !n.state) return "";
  try { const d = E.restoreDoc(n.tplText, n.state); let v = ""; E.walk(d.nodes, x => { if (v) return; const li = E.linkInfo(d, x); if (li && ["site", "sites", "tooth", "teeth"].includes(li.key)) v = E.linkValue(d, x) || ""; }); return v; } catch (_) { return ""; }
}
const norm = t => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
async function suggestPts(src) {
  const box = $("#ptMatch"); if (!S.isUnlocked()) return;
  const qn = norm($("#ptName").value), qh = norm($("#ptHosp").value).replace(/\s/g, "");
  const q = src === "hosp" ? qh : qn; if (q.length < 2) { box.innerHTML = ""; return; }
  const hits = (await ptIndex()).filter(({ p }) => src === "hosp" ? norm(p.hosp).replace(/\s/g, "").startsWith(q) : norm(p.name).split(" ").some(w => w.startsWith(q)) || norm(p.name).startsWith(q))
    .sort((a, b) => ((b.last && b.last.apptDate) || "").localeCompare((a.last && a.last.apptDate) || "")).slice(0, 6);
  box.innerHTML = hits.length ? '<div class="ptsug">' + hits.map(({ p, last, count, site }) => '<button type="button" class="b" data-pt="' + p.id + '"><b>' + esc(p.name || "(no name)") + "</b>" + (p.hosp ? " · " + esc(p.hosp) : "") + (p.dob ? " · DOB " + esc(fmtDate(p.dob)) : "") +
    '<span class="mute small">' + (last ? "Last: " + esc(last.tplName) + ", " + esc(fmtDate(last.apptDate)) + (site ? " · site " + esc(site) : "") + (count > 1 ? " · " + count + " notes" : "") : "No notes yet") + "</span></button>").join("") + "</div>" : "";
}
["ptName", "ptHosp"].forEach(id => $("#" + id).addEventListener("input", () => { clearTimeout(suggestPts.t); suggestPts.t = setTimeout(() => suggestPts(id === "ptHosp" ? "hosp" : "name"), 200); }));
$("#ptMatch").addEventListener("click", async e => {
  const b = e.target.closest("[data-pt]"); if (!b) return; const hit = (await ptIndex()).find(x => x.p.id === b.dataset.pt); if (!hit) return;
  const { p, last, site, ref } = hit;
  $("#ptName").value = p.name || ""; $("#ptHosp").value = p.hosp || ""; $("#ptDob").value = p.dob || "";
  if (ref) { $("#refName").value = ref.name || ""; $("#refPrac").value = ref.practice || ""; }
  $("#ptMatch").innerHTML = '<span class="okt">Using ' + esc(p.name || p.hosp) + "'s details" + (last ? ". Last visit: " + esc(last.tplName) + ", " + esc(fmtDate(last.apptDate)) + (site ? " (site " + esc(site) + ")" : "") : "") + ". Now choose the appointment type.</span>";
});
["ptName", "ptHosp"].forEach(id => $("#" + id).addEventListener("focus", () => { PTIDX = null; })); // pick up records restored or synced since
async function startNote(key) {
  if (!S.isUnlocked()) return showLock();
  const t = allTemplates().find(x => x.key === key); if (!t) return;
  const pt = readPt(); if (!pt.name && !pt.hosp) { toast("Enter the patient's name or hospital number first."); $("#ptName").focus(); return; }
  if (CUR && A.state() !== "inactive") { toast("Stop the recording first."); return; }
  await flushSave();
  let p = await findPatient(pt); let ptId;
  if (p) { ptId = p.id; if ((pt.name && pt.name !== p.name) || (pt.dob && pt.dob !== p.dob)) await S.saveItem("pt", { name: pt.name || p.name, hosp: p.hosp, dob: pt.dob || p.dob, created: p.created }, p.id); }
  else ptId = await S.saveItem("pt", { name: pt.name, hosp: pt.hosp, dob: pt.dob, created: Date.now() });
  const note = { uid: uuid(), ptId, pt, apptDate: $("#apDate").value || todayISO(), tplKey: t.key, tplName: t.name, tplText: t.text, tplSrc: t.src, tplVersion: tplVersion(), state: null, freeNotes: "", noteText: "", noteHand: false, letter: "", letterTo: "ref", ref: { name: $("#refName").value.trim(), practice: $("#refPrac").value.trim() }, clips: [], send: { rev: 0, wantedRev: 0 }, result: null, created: Date.now(), status: "draft" };
  if (t.np) { note.kind2 = "np"; note.np = t.np; note.state = { lb: null }; note.tplVersion = "Letter Builder " + (LB ? LB.sha.slice(0, 8) : ""); }
  else { const d = E.newDoc(t.text); note.state = E.docState(d); note.noteText = E.finalText(d, false, true); }
  const id = await S.saveItem("note", note); note.id = id; PTIDX = null;
  ["ptName", "ptHosp", "ptDob", "refName", "refPrac"].forEach(i => $("#" + i).value = ""); $("#ptMatch").textContent = "";
  openNote(note); showTab("note"); showPane("fill");
}
function openNote(n) {
  CUR = n; DOC = n.kind2 === "np" ? null : E.restoreDoc(n.tplText, n.state); localStorage.setItem("rn-open", n.id); dirty = false;
  $("#npWrap").hidden = !(n.kind2 === "np"); $("#p-fill .fillgrid").hidden = n.kind2 === "np"; if (n.kind2 === "np") openNP(n); else npClose();
  $("#noNote").hidden = true; $("#noteArea").hidden = false;
  $("#noteTitle").textContent = (n.pt.name || "(no name)") + (n.pt.hosp ? " · " + n.pt.hosp : "");
  $("#noteSub").textContent = n.tplName + " · " + fmtDate(n.apptDate) + (n.tplSrc === "OneDrive" ? " · template from OneDrive" : "");
  $("#freeNotes").value = n.freeNotes || ""; $("#noteText").value = n.noteText || ""; $("#letterText").value = n.letter || "";
  $$('input[name="lto"]').forEach(r => r.checked = r.value === (n.letterTo || "ref"));
  renderFill(); renderRecCtl(); renderLapBadge(); $("#saveState").textContent = "Saved";
}
function changed() {
  if (!CUR) return; dirty = true; $("#saveState").textContent = "Saving…";
  if (DOC) { CUR.state = E.docState(DOC); if (!CUR.noteHand) CUR.noteText = E.finalText(DOC, false, true); }
  clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 700);
}
async function flushSave() {
  clearTimeout(saveTimer); if (!CUR || !dirty || !S.isUnlocked()) return; dirty = false;
  const fresh = await S.loadItem(CUR.id); // keep fields other parts of the app may have changed (results, send state)
  if (fresh) { CUR.result = fresh.result; CUR.send = Object.assign({}, fresh.send, { wantedRev: Math.max(fresh.send.wantedRev || 0, CUR.send.wantedRev || 0) }); CUR.clips = fresh.clips; }
  await S.saveItem("note", strip(CUR), CUR.id); PTIDX = null; $("#saveState").textContent = "Saved " + new Date().toTimeString().slice(0, 5); clearTimeout(renderSaveCount.t); renderSaveCount.t = setTimeout(renderSaveCount, 1500);
  scheduleSync();
}

/* ---------- fill-in form ---------- */
function chip(k, v, on, enabled, label, cls) { return '<button type="button" class="chip-o' + (on ? " on" : "") + (cls ? " " + cls : "") + '" data-k="' + k + '" data-v="' + esc(v) + '"' + (enabled ? "" : " disabled") + ">" + esc(label || v) + "</button>"; }
function ctlHTML(n, s, enabled) {
  const out = s.val === false;
  const outChip = '<div class="chips mt-s">' + chip("out", "1", out, enabled, out ? "Left out of the note (tap to undo)" : "Leave this line out", "clr") + "</div>";
  if (n.t === "gap") {
    const li = E.linkInfo(DOC, n), hint = s.src === "link" ? '<div class="linkhint">Filled from your earlier entry. Change it here if it differs.</div>' : "";
    if (li && li.compound) {
      const p = s.p || [typeof s.val === "string" ? s.val : "", ""];
      return '<div class="two"><input type="text" data-k="p0" placeholder="' + esc(li.key) + '" value="' + esc(out ? "" : p[0] || "") + '"' + (enabled ? "" : " disabled") + ' autocomplete="off"><input type="text" data-k="p1" placeholder="' + esc(li.rest) + '" value="' + esc(out ? "" : p[1] || "") + '"' + (enabled ? "" : " disabled") + ' autocomplete="off"></div>' + hint + outChip;
    }
    return '<input type="text" data-k="v" placeholder="' + esc(n.label === "value" && li ? "site" : n.label) + (n.manualOnly ? " (clinician to complete)" : "") + '" value="' + esc(typeof s.val === "string" ? s.val : "") + '"' + (enabled ? "" : " disabled") + ' autocomplete="off">' + hint + outChip;
  }
  if (n.t === "choice") {
    const known = n.opts.includes(s.val);
    let h = '<div class="chips">' + n.opts.map(o => chip("chip", o, s.val === o, enabled)).join("") + (s.val !== null && s.val !== "" && !out ? chip("clr", "", false, enabled, "✕ clear", "clr") : "") + "</div>";
    if (n.free) h += '<input type="text" data-k="f" placeholder="or type: ' + esc(n.free === "other" ? "something else" : n.free) + '" value="' + esc(typeof s.val === "string" && !known ? s.val : "") + '"' + (enabled ? "" : " disabled") + ' autocomplete="off">';
    return h + outChip;
  }
  return '<div class="chips">' + chip("oin", "1", s.val === true, enabled, "Include") + chip("oin", "0", s.val === false, enabled, "Leave out") + (s.val !== null ? chip("oin", "", false, enabled, "Undecided", "clr") : "") + "</div>";
}
function slotCls(n, s, enabled) { return !enabled ? "off" : s.src === "ai" ? "ai" : (s.src === "man" || s.src === "link") ? "man" : s.val === false ? "" : (n.t === "opt" ? (s.val === null ? "todo" : "") : (E.nodeResolved(DOC, n) ? "" : "todo")); }
function slotHTML({ n, enabled, depth }) {
  const s = DOC.st[n.id];
  return '<div class="slot ' + slotCls(n, s, enabled) + (depth ? " d" + Math.min(depth, 3) : "") + '" data-id="' + n.id + '"><div class="ctx">' + esc(E.pretty(n.t === "opt" ? "Optional: " + n.ctx : n.ctx || "")) + "</div>" + ctlHTML(n, s, enabled) + "</div>";
}
function renderFill() {
  if (!DOC) return;
  let h = "", lastHead = null;
  E.slotList(DOC).forEach(e => {
    const n = e.n;
    if (e.depth === 0 && n.head !== lastHead) { h += '<div class="sec">' + esc(E.expandAbbr(n.head) === n.head ? n.head : n.head + " – " + E.expandAbbr(n.head)) + "</div>"; lastHead = n.head; }
    h += slotHTML(e);
  });
  const box = $("#slots"); const fe = document.activeElement && box.contains(document.activeElement) ? document.activeElement : null;
  const focusSel = fe && fe.closest("[data-id]") ? '[data-id="' + fe.closest("[data-id]").dataset.id + '"] [data-k="' + fe.dataset.k + '"]' : null;
  const sel = fe && typeof fe.selectionStart === "number" ? [fe.selectionStart, fe.selectionEnd] : null;
  box.innerHTML = h || '<p class="mute">This template has no gaps or choices. Use the preview to change wording, and Extra lines for anything else.</p>';
  if (focusSel) { const el = box.querySelector(focusSel); if (el) { el.focus(); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (_) { } } }
  renderExtras(); renderPreview();
}
// Redraw single slots (after a linked field was filled) without touching the box being typed in.
function refreshSlots(ids) {
  if (!ids || !ids.length) return; const list = E.slotList(DOC);
  ids.forEach(id => { const e = list.find(x => x.n.id === id), el = $('#slots .slot[data-id="' + id + '"]'); if (!e || !el || el.contains(document.activeElement)) return; el.outerHTML = slotHTML(e); });
}
function renderPreview() {
  if (!DOC) return;
  $("#preview").innerHTML = E.finalText(DOC, true, false);
  const u = walkList().length;
  const t = u ? '<span class="s-gap">' + u + " item" + (u > 1 ? "s" : "") + ' still to complete or decide</span> <button class="b small p" data-walk="1">Go through them</button>' : '<span class="okt">Everything is filled in or decided. Please still read the whole note.</span>';
  $("#todo").innerHTML = t; $("#todo2").innerHTML = CUR && !CUR.noteHand ? t : "";
}
function renderExtras() {
  $("#extras").innerHTML = DOC.extras.map(x => '<div class="xline" data-x="' + x.id + '"><input type="text" data-k="xt" value="' + esc(x.text) + '" placeholder="Type or dictate the line" autocomplete="off"><button class="b small" data-k="xdel">Remove</button><select data-k="xsec">' + DOC.sections.map(s => "<option" + (s === x.sec ? " selected" : "") + ">" + esc(s) + "</option>").join("") + "</select></div>").join("");
}
function afterManual(id) { if (id) { const s = DOC.st[id]; if (s && s.val !== null && s.val !== "" && s.val !== false) E.includeParents(DOC, id); E.propagateLinks(DOC, id); } renderFill(); changed(); }
// Shared by the form and the walk-through: apply a chip tap or typing to slot `id`. Returns true when a
// chip decided the item (so the walk-through can move on).
function slotClick(id, b) {
  const s = DOC.st[id], k = b.dataset.k, v = b.dataset.v;
  if (k === "chip") s.val = s.val === v ? null : v; else if (k === "clr") s.val = null; else if (k === "oin") s.val = v === "" ? null : v === "1";
  else if (k === "out") { s.val = s.val === false ? null : false; if (s.val === false) s.p = undefined; }
  s.src = s.val === null ? null : "man"; s.q = "";
  return s.val !== null;
}
function slotType(id, el) {
  const s = DOC.st[id], k = el.dataset.k;
  if (k === "p0" || k === "p1") {
    const box = el.closest(".slot"); const p = [box.querySelector('[data-k="p0"]').value, box.querySelector('[data-k="p1"]').value];
    s.p = p; const j = p.map(x => x.trim()).filter(Boolean).join(", "); s.val = j || null;
  } else s.val = el.value.trim() ? el.value : null;
  s.src = s.val === null ? null : "man"; s.q = "";
}
$("#slots").addEventListener("click", e => {
  const b = e.target.closest("button.chip-o"); if (!b) return; const d = b.closest(".slot[data-id]"); if (!d) return;
  slotClick(d.dataset.id, b); afterManual(d.dataset.id);
});
const TYPE_KEYS = ["v", "f", "p0", "p1"];
$("#slots").addEventListener("input", e => {
  if (!TYPE_KEYS.includes(e.target.dataset.k)) return; const d = e.target.closest(".slot[data-id]"); const id = d.dataset.id;
  slotType(id, e.target); const s = DOC.st[id];
  d.className = d.className.replace(/\b(todo|man|ai)\b/g, "").trim() + (s.val === null ? " todo" : " man");
  refreshSlots(E.propagateLinks(DOC, id)); renderPreview(); changed();
});
// On leaving a text box only redraw the form if an enclosing optional block switched on; a full redraw
// here would swallow the tap (on an option chip, say) that moved focus away.
$("#slots").addEventListener("change", e => {
  if (!TYPE_KEYS.includes(e.target.dataset.k)) return; const d = e.target.closest(".slot[data-id]"); const id = d.dataset.id;
  slotType(id, e.target); const s = DOC.st[id]; if (typeof s.val === "string") s.val = s.val.trim();
  const before = JSON.stringify(DOC.st); if (s.val !== null) E.includeParents(DOC, id);
  const linked = E.propagateLinks(DOC, id);
  if (JSON.stringify(DOC.st) !== before && !linked.length) setTimeout(renderFill, 350); else { d.className = d.className.replace(/\b(todo|man|ai)\b/g, "").trim() + (s.val === null ? " todo" : " man"); refreshSlots(linked); renderPreview(); }
  changed();
});

/* ---------- walk-through of open items ---------- */
// Items still open, in note order. An undecided optional block is asked about first; its own gaps
// come only once it is included. Items skipped in this walk-through are left for later.
let WALK = null;
function walkList(skip) {
  const out = []; if (!DOC) return out;
  (function w(nodes) {
    nodes.forEach(n => {
      if (n.t === "text" || n.t === "line") return; const s = DOC.st[n.id];
      if (n.t === "opt") { if (s.val === null) out.push(n); else if (s.val === true) w(n.kids); return; }
      if (!E.nodeResolved(DOC, n)) out.push(n);
    });
  })(DOC.nodes);
  return skip ? out.filter(n => !skip.has(n.id)) : out;
}
function openWalk() {
  if (!DOC) return; WALK = { skip: new Set(), hist: [], cur: null };
  if (!walkList().length) { toast("Nothing is left to complete."); return; }
  $("#walkDlg").showModal(); walkShow(null);
}
function walkShow(id) {
  const list = walkList(WALK.skip), total = walkList().length;
  const n = id ? E.findNode(DOC, id) : list[0];
  if (!n) { walkEnd(); return; }
  WALK.cur = n.id;
  const e = E.slotList(DOC).find(x => x.n.id === n.id) || { n, enabled: true, depth: 0 };
  $("#walkCount").textContent = total + " open item" + (total === 1 ? "" : "s") + (WALK.skip.size ? " (" + WALK.skip.size + " skipped)" : "");
  $("#walkSec").textContent = E.expandAbbr(n.head) === n.head ? n.head : n.head + " – " + E.expandAbbr(n.head);
  const html = E.finalText(DOC, true, false).split("\n"); const line = html.find(l => l.indexOf('data-sid="' + n.id + '"') >= 0) || esc(n.ctx || "");
  $("#walkCtx").innerHTML = line.replace('data-sid="' + n.id + '"', 'data-sid="' + n.id + '" data-cur="1"');
  $("#walkBody").innerHTML = slotHTML(Object.assign({}, e, { enabled: true, depth: 0 }));
  $("#walkBack").disabled = !WALK.hist.length;
  const inp = $("#walkBody input[type=text]"); if (inp && n.t === "gap") setTimeout(() => inp.focus(), 60);
}
function walkCommit() {
  const id = WALK && WALK.cur; if (!id) return;
  const s = DOC.st[id]; if (typeof s.val === "string") { s.val = s.val.trim() || null; if (s.val === null) s.src = null; }
  if (s.val !== null && s.val !== false) E.includeParents(DOC, id); E.propagateLinks(DOC, id);
}
function walkNext(skipIt) {
  const id = WALK.cur; walkCommit();
  if (skipIt || !(E.nodeResolved(DOC, E.findNode(DOC, id)) || DOC.st[id].val === true || DOC.st[id].val === false)) WALK.skip.add(id);
  WALK.hist.push(id); renderFill(); changed(); walkShow(null);
}
function walkEnd() {
  const left = walkList().length;
  $("#walkCount").textContent = left ? left + " item" + (left === 1 ? " is" : "s are") + " still open" : "All done";
  $("#walkSec").textContent = ""; $("#walkCtx").innerHTML = "";
  $("#walkBody").innerHTML = left ? '<p>Skipped items stay in the form. When you copy the note you can leave their lines out, so no [bracketed] text is copied.</p>' : '<p class="okt">Everything is filled in or decided. Please still read the whole note.</p>';
  WALK.cur = null; $("#walkBack").disabled = !WALK.hist.length;
}
$("#walkBody").addEventListener("click", e => {
  const b = e.target.closest("button.chip-o"); if (!b || !WALK.cur) return; const id = WALK.cur;
  const decided = slotClick(id, b); const n = E.findNode(DOC, id);
  if (decided && b.dataset.k !== "clr") { walkCommit(); renderFill(); changed(); setTimeout(() => walkNext(false), 180); }
  else { $("#walkBody").innerHTML = slotHTML({ n, enabled: true, depth: 0 }); renderPreview(); changed(); }
});
$("#walkBody").addEventListener("input", e => { if (!WALK.cur || !TYPE_KEYS.includes(e.target.dataset.k)) return; slotType(WALK.cur, e.target); changed(); });
$("#walkBody").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("input[type=text]")) { e.preventDefault(); walkNext(false); } });
$("#walkNext").addEventListener("click", () => WALK.cur ? walkNext(false) : $("#walkDlg").close());
$("#walkSkip").addEventListener("click", () => WALK.cur && walkNext(true));
$("#walkBack").addEventListener("click", () => { if (WALK.cur) walkCommit(); const id = WALK.hist.pop(); if (!id) return; WALK.skip.delete(id); renderFill(); walkShow(id); });
$("#walkClose").addEventListener("click", () => { if (WALK && WALK.cur) walkCommit(); $("#walkDlg").close(); renderFill(); changed(); });
document.addEventListener("click", e => { if (e.target.closest("[data-walk]")) openWalk(); });

$("#btnAddX").addEventListener("click", () => { DOC.extras.push({ id: "x" + (++DOC.xSeq), sec: E.GENERAL, text: "", q: "", src: "man", on: true }); renderExtras(); const ins = $$('#extras [data-k="xt"]'); if (ins.length) ins[ins.length - 1].focus(); changed(); });
$("#extras").addEventListener("input", e => { const xd = e.target.closest("[data-x]"); if (!xd || e.target.dataset.k !== "xt") return; const x = DOC.extras.find(y => y.id === xd.dataset.x); x.text = e.target.value; x.src = "man"; renderPreview(); changed(); });
$("#extras").addEventListener("change", e => { const xd = e.target.closest("[data-x]"); if (!xd) return; const x = DOC.extras.find(y => y.id === xd.dataset.x); if (e.target.dataset.k === "xsec") { x.sec = e.target.value; renderPreview(); changed(); } });
$("#extras").addEventListener("click", e => { const b = e.target.closest('[data-k="xdel"]'); if (!b) return; DOC.extras = DOC.extras.filter(y => y.id !== b.closest("[data-x]").dataset.x); renderExtras(); renderPreview(); changed(); });
$("#freeNotes").addEventListener("input", () => { if (!CUR) return; CUR.freeNotes = $("#freeNotes").value; changed(); });

// tap in preview: jump to a gap, or change a template line
let dlgLine = null;
$("#preview").addEventListener("click", e => {
  const g = e.target.closest("[data-sid]");
  if (g) { const el = $('#slots .slot[data-id="' + g.dataset.sid + '"]'); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1400); const inp = el.querySelector("input:not([disabled])"); if (inp) setTimeout(() => inp.focus({ preventScroll: true }), 300); } return; }
  const x = e.target.closest("[data-xid]"); if (x) { const el = $('#extras [data-x="' + x.dataset.xid + '"] input'); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true }); } return; }
  const l = e.target.closest("[data-lid]"); if (!l) return;
  const n = E.findNode(DOC, l.dataset.lid); if (!n) return; dlgLine = n; const s = DOC.st[n.id];
  $("#lineOrig").textContent = "Template: " + n.text.trim(); $("#lineText").value = typeof s.val === "string" ? s.val : n.text.trim();
  $("#lineDlg").showModal(); setTimeout(() => $("#lineText").focus(), 50);
});
function lineSet(v) { if (!dlgLine) return; const s = DOC.st[dlgLine.id]; s.val = v; s.src = v === null ? null : "man"; s.q = ""; $("#lineDlg").close(); dlgLine = null; renderPreview(); changed(); }
$("#lineOk").addEventListener("click", () => { const v = $("#lineText").value.replace(/\s*\n\s*/g, " ").trim(); lineSet(!v ? false : v === dlgLine.text.trim() ? null : v); });
$("#lineOut").addEventListener("click", () => lineSet(false));
$("#lineReset").addEventListener("click", () => lineSet(null));
$("#lineCancel").addEventListener("click", () => { $("#lineDlg").close(); dlgLine = null; });

/* ---------- note text ---------- */
function syncNoteText() { if (!CUR) return; if (!CUR.noteHand) { CUR.noteText = DOC ? E.finalText(DOC, false, true) : npOut().notes || CUR.noteText || ""; $("#noteText").value = CUR.noteText; } $("#handMsg").textContent = CUR.noteHand ? "Edited by hand: form changes no longer change this text. Press Rebuild from form to start again from the form." : "This follows the form. You can edit it here; after that, form changes no longer overwrite it unless you press Rebuild."; }
$("#noteText").addEventListener("input", () => { if (!CUR) return; CUR.noteHand = true; CUR.noteText = $("#noteText").value; changed(); });
$("#btnRebuild").addEventListener("click", () => { if (!CUR) return; if (CUR.noteHand && !confirm("Replace your hand edits with the text from the form?")) return; CUR.noteHand = false; syncNoteText(); changed(); });
async function copyText(t, what) {
  if (/\[[^\]]+\]/.test(t) && !confirm("The " + what + " still contains [bracketed] gaps. Copy anyway?")) return false;
  try { await navigator.clipboard.writeText(t); toast(what[0].toUpperCase() + what.slice(1) + " copied."); return true; } catch (e) { toast("Could not copy: " + e.message); return false; }
}
// Copying: if the note still follows the form and items are open, offer the walk-through or a tidy
// copy that leaves out the lines with open items (listed, so nothing disappears unseen).
function finishAsk(what, onTidy, npLines) {
  const lines = npLines || E.leftOut(DOC), u = npLines ? npLines.length : walkList().length;
  $("#finWalk").hidden = !!npLines;
  $("#finMsg").textContent = u + " item" + (u === 1 ? " is" : "s are") + " still open in this note.";
  $("#finList").innerHTML = lines.length ? "<p class=\"mute small\">Copying without them leaves out these lines:</p><ul>" + lines.slice(0, 15).map(l => "<li>" + esc(l) + "</li>").join("") + (lines.length > 15 ? "<li>… and " + (lines.length - 15) + " more</li>" : "") + "</ul>" : "";
  $("#finTidy").textContent = "Copy " + what + " without them";
  $("#finTidy").onclick = () => { $("#finDlg").close(); onTidy(); };
  $("#finWalk").onclick = () => { $("#finDlg").close(); openWalk(); };
  $("#finDlg").showModal();
}
function tidyNote() { return DOC ? E.finalText(DOC, false, true, true) : npTidy(CUR.noteText || ""); }
$("#btnCopyNote").addEventListener("click", () => {
  syncNoteText();
  if (CUR && !CUR.noteHand && walkList().length) return finishAsk("the note", () => copyText(tidyNote(), "note"));
  if (CUR && CUR.kind2 === "np" && npOpenLines($("#noteText").value).length) return finishAsk("the note", () => copyText(npTidy($("#noteText").value), "note"), npOpenLines($("#noteText").value));
  copyText($("#noteText").value, "note");
});

/* ---------- your name: one setting shared with the Letter Builder (its own profile key on this origin) ---------- */
const MEKEY = "rlb-me-v1";
function me() { try { return JSON.parse(localStorage.getItem(MEKEY) || "{}") || {}; } catch (e) { return {}; } }
function clinName() { return (me().clinician || "").trim(); }
$("#setClin").value = clinName();
$("#setClin").addEventListener("change", () => { const m = me(); m.clinician = $("#setClin").value.trim(); try { localStorage.setItem(MEKEY, JSON.stringify(m)); } catch (e) {} try { if (NPR && NPR.setInfo) NPR.setInfo({ clinician: m.clinician }); } catch (e) {} });

/* ---------- letter ---------- */
// "Crown prep" -> "a crown preparation appointment"; "Implant review" stays "an implant review".
function apptPhrase(name) {
  let t = E.expandAbbr(String(name || "").replace(/\bprep\b/gi, "preparation").replace(/\bimp(s)?\b/gi, "impression$1")).trim();
  t = t.split(" ").map(w => /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase()).join(" ");
  if (!/(appointment|review|consultation|assessment|visit)$/i.test(t)) t += " appointment";
  return (/^[aeiou]/i.test(t) ? "an " : "a ") + t;
}
function letterFromNote() {
  const n = CUR, p = n.pt, toPt = n.letterTo === "pt";
  if (n.kind2 === "np") { const o = npOut(), g = toPt ? o.pt : o.gdp; if (g) return npTidy(g); } // the Letter Builder writes its own prose; abbreviations left in it are listed by the check below
  // open gaps never reach a letter: form-following notes use the tidy text, hand-edited ones lose lines with [INS ...]
  let lines = (n.noteHand ? (n.noteText || "").split("\n").filter(l => !/\[INS\b/.test(l)).join("\n") : tidyNote()).split("\n");
  const cut = lines.findIndex(l => /^Batch numbers\b/.test(l.trim())); if (cut >= 0) lines = lines.slice(0, cut);
  lines = lines.filter(l => !/^(Surgeon|Assistant|Scrub nurse|Runner)\s*-/.test(l.trim()));
  const nv = lines.find(l => /^NV\b/.test(l.trim())); lines = lines.filter(l => l !== nv && !/^RFA\b/.test(l.trim()));
  const body = E.expandAbbr(lines.join("\n").replace(/\n{3,}/g, "\n\n").trim());
  const greet = toPt ? "Dear " + (p.name || "[patient]") + "," : "Dear " + ((n.ref || {}).name || "[referrer]") + ",";
  const re = "Re: " + [p.name, p.dob ? "DOB " + fmtDate(p.dob) : "", p.hosp ? "Hospital no. " + p.hosp : ""].filter(Boolean).join(", ");
  const appt = n.tplKey === FREE.key ? "a consultation" : apptPhrase(n.tplName);
  return greet + "\n\n" + re + "\n\nI saw " + (toPt ? "you" : (p.name || "[patient]")) + " on " + fmtDate(n.apptDate) + " for " + appt + ".\n\n[Summary – edit the points below into sentences]\n\n" + body + "\n\n" + (nv ? E.expandAbbr(nv.trim().replace(/^NV:?\s*/, "Next visit: ")) + "\n\n" : "") + "Yours sincerely,\n\n" + (clinName() || "[your name: set it in Settings]");
}
function checkAbbr() { const t = $("#letterText").value.replace(/^Re:.*$/m, ""); const ab = E.abbrFound(t); $("#abbrMsg").innerHTML = ab.length ? '<p class="s-gap">Abbreviations to spell out: ' + esc(ab.join(", ")) + "</p>" : (t.trim() ? '<p class="okt">No abbreviations found.</p>' : ""); return ab; }
$("#btnLetter").addEventListener("click", () => { if (!CUR) return; syncNoteText(); if ($("#letterText").value.trim() && !confirm("Replace the current letter?")) return; $("#letterText").value = letterFromNote(); CUR.letter = $("#letterText").value; checkAbbr();
  const miss = []; if (CUR.letterTo !== "pt" && CUR.kind2 !== "np" && !(CUR.ref || {}).name) miss.push("the referrer's name (Patient details)"); if (CUR.kind2 !== "np" && !clinName()) miss.push("your name (Settings)");
  const u = CUR.kind2 === "np" ? 0 : walkList().length; const msg = [];
  if (u) msg.push(u + " item" + (u > 1 ? "s are" : " is") + " still open in the note; lines with open items were left out of the letter.");
  if (miss.length) msg.push("Add " + miss.join(" and ") + " to complete the letter.");
  if (msg.length) toast(msg.join(" "), 7000); changed(); });
$("#letterText").addEventListener("input", () => { if (!CUR) return; CUR.letter = $("#letterText").value; changed(); clearTimeout(checkAbbr.t); checkAbbr.t = setTimeout(checkAbbr, 500); });
$$('input[name="lto"]').forEach(r => r.addEventListener("change", () => { if (CUR) { CUR.letterTo = r.value; changed(); } }));
$("#btnCopyLetter").addEventListener("click", () => { const ab = checkAbbr(); if (ab.length && !confirm("The letter still contains abbreviations: " + ab.join(", ") + ". Copy anyway?")) return; copyText($("#letterText").value, "letter"); });
$("#btnLapLetter").addEventListener("click", () => { const r = CUR && CUR.result && CUR.result.data; if (!r || !r.letterText) return; if ($("#letterText").value.trim() && !confirm("Replace the current letter with the laptop's letter?")) return; $("#letterText").value = r.letterText; CUR.letter = r.letterText; checkAbbr(); changed(); });

/* ---------- recording ---------- */
let recTick = null;
function renderRecCtl() {
  const st = A.state(), mine = A.current() && CUR && A.current().noteId === CUR.id;
  let h = "";
  if (!A.supported()) h = '<span class="mute">Recording is not available in this browser.</span>';
  else if (st === "inactive") h = '<button class="b r" id="btnRec">● Record</button>';
  else if (!mine) h = '<span class="mute">Recording another note…</span>';
  else h = (st === "recording" ? '<span class="recdot"></span>' : "") + '<b id="recTime"></b> ' + (st === "recording" ? '<button class="b" id="btnRecPause">Pause</button>' : '<button class="b" id="btnRecResume">Resume</button>') + '<button class="b r" id="btnRecStop">Stop</button>';
  $("#recCtl").innerHTML = h;

  clearInterval(recTick); if (st !== "inactive") { recTick = setInterval(updRecTime, 1000); updRecTime(); }
  renderClips();
}
function updRecTime() { const s = Math.round(A.elapsed()); const t = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); if ($("#recTime")) $("#recTime").textContent = t; }
$("#recCtl").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || !CUR) return;
  try {
    if (b.id === "btnRec") { await flushSave(); await A.start(CUR.id); toast("Recording. Keep the app open."); }
    else if (b.id === "btnRecPause") A.pause();
    else if (b.id === "btnRecResume") A.resume();
    else if (b.id === "btnRecStop") {
      const c = await A.stop(); const n = await S.loadItem(c ? CUR.id : null);
      if (c && n) { n.clips = (n.clips || []).concat([c]); await S.saveItem("note", strip(n), n.id); CUR.clips = n.clips; toast("Recording saved (" + Math.round(c.bytes / 1024) + " KB)."); }
    }
  } catch (err) { toast("Recording: " + err.message, 5000); }
  renderRecCtl();
});

async function renderClips() {
  if (!CUR) return; const cs = CUR.clips || [];
  $("#clips").innerHTML = cs.length ? cs.map(c => '<div class="clip" data-c="' + c.id + '"><span>' + esc(fmtTime(c.startedAt)) + " · " + (c.approx ? "about " : "") + Math.round((c.durationSec || 0) / 60 * 10) / 10 + " min · " + Math.round((c.bytes || 0) / 1024) + " KB" + (c.recovered ? " · recovered" : "") + '</span><button class="b small" data-k="play">Play</button><button class="b small" data-k="del">Delete</button></div>').join("") : '<p class="mute">No recordings for this note.</p>';
}
$("#clips").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return; const id = b.closest("[data-c]").dataset.c;
  if (b.dataset.k === "play") { const u = await A.blobUrl(id); if (!u) return toast("Recording not found on this iPad."); const a = document.createElement("audio"); a.controls = true; a.src = u; b.replaceWith(a); a.play().catch(() => { }); }
  if (b.dataset.k === "del") { if (!confirm("Delete this recording from the iPad?")) return; await S.deleteClip(id); const n = await S.loadItem(CUR.id); n.clips = (n.clips || []).filter(c => c.id !== id); await S.saveItem("note", strip(n), n.id); CUR.clips = n.clips; renderClips(); }
});

/* ---------- send to laptop (Files route; Graph if set up) ---------- */
async function shareOrSave(bytes, name, mime) {
  const file = new File([bytes], name, { type: mime || "application/octet-stream" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e.name === "AbortError") return false; /* fall back to download */ }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast("Saved to Downloads. Move it to OneDrive > Restorative Scribe > inbox in the Files app.", 6000);
  return true;
}
// ---- one save for everything waiting: every changed note (one .rsvisit each) + an encrypted backup ----
async function noteSig(n) {
  const t = JSON.stringify([n.state, n.noteText, n.noteHand, n.letter, n.letterTo, n.freeNotes, n.pt, n.apptDate, (n.clips || []).map(c => c.id)]);
  return S.b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));
}
async function pendingNotes() {
  const out = [];
  for (const n of await S.allItems("note")) { if (n.kind2 === "np" && !SEND_NP) continue; const s = n.send || {}; if (!s.rev || s.sig !== await noteSig(n)) out.push(n); }
  return out.sort((a, b) => (a.created || 0) - (b.created || 0));
}
const SEND_NP = true; // laptop 1.2.0 accepts np:<preset> visits (state.lb is the Letter Builder state) and returns notesText/letterText
async function renderSaveCount() {
  if (!S.isUnlocked()) { $("#saveCount").hidden = true; return; }
  const k = (await pendingNotes()).length; $("#saveCount").hidden = !k; $("#saveCount").textContent = k;
}
async function backupBytes() {
  const rows = (await S.rows()).filter(r => !r.deleted).map(r => ({ id: r.id, kind: r.kind, updatedAt: r.updatedAt, data: { iv: S.b64(r.data.iv), c: S.b64(r.data.c) } }));
  const body = { format: "ipad-notes-backup-v1", made: new Date().toISOString(), app: APP_VERSION, keyinfo: S.keyInfo(), items: rows };
  const d = new Date(), p = x => String(x).padStart(2, "0");
  return { name: "ipad-backup-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + ".rsbackup", bytes: new TextEncoder().encode(JSON.stringify(body)) };
}
async function saveAll() {
  if (!S.isUnlocked()) return showLock();
  if (A.state() !== "inactive") return toast("Stop the recording first.");
  if (CUR) { syncNoteText(); CUR.letter = $("#letterText").value; dirty = true; await flushSave(); }
  const notes = await pendingNotes();
  if (Y.configured() && Y.signedIn()) {
    for (const n of notes) { n.send = Object.assign({ rev: 0 }, n.send); n.send.wantedRev = (n.send.rev || 0) + 1; await S.saveItem("note", strip(n), n.id); }
    try { await Y.syncNow({ appVersion: APP_VERSION, tplVersion: tplVersion() }); for (const n of notes) { const f = await S.loadItem(n.id); f.send.sig = await noteSig(f); await S.saveItem("note", strip(f), f.id); } toast("Saved to OneDrive."); } catch (e) { toast(e.message, 5000); }
    if (CUR) { const f = await S.loadItem(CUR.id); if (f) CUR.send = f.send; renderLaptop(); } renderSaveCount(); return;
  }
  const files = [], done = [];
  for (const n of notes) {
    n.send = Object.assign({ rev: 0 }, n.send); n.send.wantedRev = (n.send.rev || 0) + 1;
    const zip = await Y.buildVisit(n, APP_VERSION, tplVersion());
    const name = Y.visitName(n) + (SET.encSend ? ".enc" : "");
    files.push(new File([SET.encSend ? await S.encFile(zip) : zip], name, { type: "application/zip" })); done.push([n, name]);
  }
  const bk = await backupBytes(); files.push(new File([bk.bytes], bk.name, { type: "application/octet-stream" }));
  const mb = files.reduce((a, f) => a + f.size, 0) / 1048576;
  toast((notes.length ? notes.length + " note" + (notes.length === 1 ? "" : "s") + " and a backup" : "Nothing new to send; saving a backup") + " (" + mb.toFixed(1) + " MB). Choose Save to Files > OneDrive > Restorative Scribe > inbox.", 7000);
  let ok = false;
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); ok = true; } catch (e) { if (e.name === "AbortError") { toast("Not saved."); return; } }
  }
  if (!ok) { for (const f of files) { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); await new Promise(r => setTimeout(r, 300)); } toast("Saved to Downloads. Move the files to OneDrive > Restorative Scribe > inbox in the Files app.", 7000); ok = true; }
  for (const [n, name] of done) { const f = await S.loadItem(n.id); f.send = Object.assign({}, f.send, { rev: n.send.wantedRev, wantedRev: n.send.wantedRev, file: name, sentAt: Date.now() }); f.send.sig = await noteSig(f); await S.saveItem("note", strip(f), f.id); if (CUR && CUR.id === f.id) CUR.send = f.send; }
  SET.lastBackup = Date.now(); saveSet(); renderSettings(); if (CUR) renderLaptop(); renderSaveCount();
}
$("#btnSend")?.addEventListener("click", saveAll);
$("#btnSaveAll").addEventListener("click", saveAll);
$("#btnGetAll").addEventListener("click", () => pick("any", ""));
function renderLapBadge() { const r = CUR && CUR.result; const pend = r && !r.reviewed ? proposals().filter(p => !p.done).length : 0; $("#lapBadge").hidden = !pend; $("#lapBadge").textContent = pend; }
function renderLaptop() {
  if (!CUR) return; const s = CUR.send || {};
  $("#sendState").textContent = s.rev ? "Sent " + fmtTime(s.sentAt) + " (version " + s.rev + ", " + (CUR.clips || []).length + " recording" + ((CUR.clips || []).length === 1 ? "" : "s") + "). Send again after changes; the laptop uses the newest version." : "Not sent yet.";
  renderClips(); renderResults(); renderLapBadge();
}

/* ---------- import (results, templates, backups) ---------- */
let pickMode = "any";
function pick(mode, accept) { pickMode = mode; const f = $("#filePick"); f.accept = accept || ""; f.value = ""; f.click(); }
$("#btnImport").addEventListener("click", () => pick("any", ""));
$("#filePick").addEventListener("change", async e => {
  const files = Array.from(e.target.files || []); if (!files.length) return;
  try { await handleFiles(files, pickMode); } catch (err) { toast("Import failed: " + err.message, 6000); }
});
async function readMaybeEnc(f) { const u = new Uint8Array(await f.arrayBuffer()); return f.name.endsWith(".enc") ? new Uint8Array(await S.decFile(u)) : u; }
async function handleFiles(files, mode) {
  const td = new TextDecoder(); let res = 0, tpl = 0, other = [];
  // A zip (for example the whole templates folder) is opened and its files handled as if picked one by one.
  // Each keeps its folder (treatment / new-proposals / new-patient) so it is filed correctly.
  const flat = [];
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) { flat.push(f); continue; }
    for (const e of await readZipAny(await f.arrayBuffer())) {
      const base = e.name.split("/").pop(); if (!/\.(txt|html?|json)$/i.test(base)) continue;
      const g = new File([e.data], base, { lastModified: f.lastModified }); g.zipPath = e.name; flat.push(g);
    }
  }
  files = flat;
  const manifestF = files.find(f => f.name === "manifest.json"); let manifest = null;
  if (manifestF) { try { manifest = JSON.parse(await manifestF.text()); localStorage.setItem("rn-tpl-manifest", JSON.stringify(manifest)); } catch (_) { } }
  else { try { manifest = JSON.parse(localStorage.getItem("rn-tpl-manifest") || "null"); } catch (_) { } }
  for (const f of files) {
    if (f === manifestF) continue;
    if (/\.rsbackup$/.test(f.name)) { await restoreBackup(f); continue; }
    if (/\.txt$/i.test(f.name)) { await importTemplate(f, manifest); tpl++; continue; }
    if (/\.html?$/i.test(f.name)) { await S.put("tpl", await lbRow(new Uint8Array(await f.arrayBuffer()), f.name, new Date(f.lastModified || Date.now()).toISOString())); tpl++; continue; }
    if (/\.r\d+\.json(\.enc)?$/.test(f.name)) { if (await importResult(JSON.parse(td.decode(await readMaybeEnc(f))))) res++; continue; }
    if (/^RS-hand-over-test/.test(f.name)) { $("#testMsg").innerHTML = '<p class="okt">Opening from OneDrive works: read "' + esc((await f.text()).slice(0, 60)) + '".</p>'; continue; }
    other.push(f.name);
  }
  if (tpl || manifestF) { if (manifest && manifest.version) localStorage.setItem("rn-tpl-version", String(manifest.version) + (manifest.seq ? " (set " + manifest.seq + ")" : "")); await loadImported(); renderTplList(); renderSettings(); }
  const msg = [res ? res + " laptop result" + (res > 1 ? "s" : "") + " imported" : "", tpl ? tpl + " template" + (tpl > 1 ? "s" : "") + " imported" : "", other.length ? "not recognised: " + other.join(", ") : ""].filter(Boolean).join(" · ");
  if (msg) toast(msg, 5000);
}
async function importTemplate(f, manifest) {
  const u = new Uint8Array(await f.arrayBuffer()); const text = new TextDecoder().decode(u).replace(/\r\n/g, "\n").replace(/^﻿/, "").replace(/\n+$/, "");
  const name = f.name.replace(/\.txt$/i, ""); let path = "treatment/" + f.name;
  if (f.zipPath && /(^|\/)new-proposals\//.test(f.zipPath)) path = "new-proposals/" + f.name;
  else if (manifest && manifest.files) { const k = Object.keys(manifest.files).find(p => p.split("/").pop() === f.name); if (k) path = k; }
  const pro = /^new-proposals\//.test(path);
  await S.put("tpl", { name: path, path, key: (pro ? "Pro:" : "Tre:") + name, title: name, group: pro ? "Proposed new templates (drafts)" : "Treatment templates", text, lmd: new Date(f.lastModified || Date.now()).toISOString(), sha: "" });
}
async function importResult(j) {
  if (!j || j.schema !== 1 || !j.id) throw new Error("Not a laptop result file");
  const notes = await S.allItems("note"); const n = notes.find(x => x.uid === j.id);
  if (!n) { toast("This result is for a note that is not on this iPad."); return false; }
  if (n.result && (n.result.rev > j.rev || (n.result.rev === j.rev && (n.result.data.savedAt || "") >= (j.savedAt || "") && n.result.data.processedAt === j.processedAt && !(j.reviewed && !n.result.data.reviewed)))) { toast("That result (or a newer one) is already loaded for this note."); return false; }
  n.result = { rev: j.rev, data: j, importedAt: Date.now(), reviewed: false, decided: {} };
  await S.saveItem("note", strip(n), n.id);
  if (CUR && CUR.id === n.id) { CUR.result = n.result; if (j.transcript) CUR.transcript = j.transcript; renderLaptop(); showPane("laptop"); }
  else { const open = confirm("Laptop results imported for " + (n.pt.name || n.pt.hosp) + " (" + n.tplName + "). Open that note now?"); if (open) { await flushSave(); openNote(n); showTab("note"); showPane("laptop"); } }
  return true;
}

/* ---------- reviewing laptop results ---------- */
function proposals() {
  const r = CUR && CUR.result && CUR.result.data; if (!r || !DOC) return [];
  const dec = CUR.result.decided || {}; const out = [];
  const st = (r.state && r.state.st) || {};
  Object.keys(st).forEach(id => {
    const rs = st[id], node = E.findNode(DOC, id), ls = DOC.st[id]; if (!node || !ls || rs.src !== "ai" || ls.src === "man") return;
    if (JSON.stringify(ls.val) === JSON.stringify(rs.val)) return;
    const label = E.pretty(node.t === "line" ? "Template line “" + node.ctx + "”" : node.t === "opt" ? "Optional: " + node.ctx : (node.ctx || node.label));
    const val = node.t === "opt" ? (rs.val ? "include" : "leave out") : rs.val === false ? "leave out" : rs.val;
    out.push({ key: "s:" + id, kind: "slot", id, v: rs.val, q: rs.q || "", label, show: val, verified: true });
  });
  ((r.state && r.state.extras) || []).forEach(x => { if (x.src !== "ai" || !x.on || !x.text) return; if (DOC.extras.some(y => y.text.trim().toLowerCase() === x.text.trim().toLowerCase())) return; out.push({ key: "x:" + x.text, kind: "extra", sec: x.sec, v: x.text, q: x.q || "", label: "Add to " + x.sec, show: x.text, verified: true }); });
  (r.unverified || []).forEach(u => { const k = "u:" + (u.id2 || u.what); if (u.k === "slot") { const ls = DOC.st[u.id]; if (!ls || ls.src === "man") return; } out.push({ key: k, kind: u.k === "extra" ? "extra" : "slot", id: u.id, sec: u.sec, v: u.v, q: u.q || "", label: u.what, show: "", verified: false }); });
  out.forEach(p => { p.done = dec[p.key] || null; });
  return out;
}
function renderResults() {
  const r = CUR && CUR.result; $("#resCard").hidden = !r; $("#btnLapLetter").hidden = !(r && r.data && r.data.letterText);
  if (!r) return; const d = r.data;
  $("#resMeta").textContent = "(version " + r.rev + ", processed " + (d.processedAt ? fmtTime(d.processedAt) : "?") + (d.reviewed ? ", reviewed on the laptop" : "") + ")";
  const ps = proposals();
  $("#props").innerHTML = ps.length ? ps.map(p => '<div class="prop ' + (p.verified ? "ver" : "unv") + (p.done ? " done" : "") + '" data-key="' + esc(p.key) + '"><div class="mute small">' + esc(p.label) + (p.verified ? "" : " · not verified: quote not found in transcript") + "</div>" + (p.show ? "<div><b>" + esc(p.show) + "</b></div>" : "") + (p.q ? '<div class="q">“' + esc(p.q) + '”</div>' : "") +
    (p.done ? '<div class="mute small">' + (p.done === "acc" ? "Accepted" : "Dismissed") + "</div>" : '<div class="row mt"><button class="b small" data-k="acc">Accept</button><button class="b small" data-k="dis">Dismiss</button></div>') + "</div>").join("") : '<p class="mute">No suggestions beyond what is already in the note.</p>';
  $("#resTx").textContent = d.transcript || "(none)"; $("#resNote").textContent = d.notesText || "(none)";
  // new patient: the laptop's Letter Builder writes notes and letter; offered as text, never applied to the form (its lb.S is ignored)
  const np = CUR.kind2 === "np"; $("#resBulk").hidden = np; $("#resNp").hidden = !(np && d.notesText);
  if (np) { $("#resNoteBox").open = true; if (!ps.length) $("#props").innerHTML = '<p class="mute">The laptop wrote the note from your form and the recording. Read it below; Use laptop note puts it in Note text (as hand-edited), and Use laptop letter is on the Letter tab.</p>'; }
}
function decide(p, how) {
  CUR.result.decided = CUR.result.decided || {}; CUR.result.decided[p.key] = how;
  if (how === "acc") {
    if (p.kind === "slot") { const s = DOC.st[p.id]; if (s && s.src !== "man") { s.val = p.v; s.src = "ai"; s.q = p.q; if (p.v !== false && p.v !== null && p.v !== "") E.includeParents(DOC, p.id); } }
    else DOC.extras.push({ id: "x" + (++DOC.xSeq), sec: DOC.sections.includes(p.sec) ? p.sec : E.GENERAL, text: p.v, q: p.q, src: "ai", on: true });
  }
}
async function saveResultDecisions() { CUR.result.reviewed = proposals().every(p => p.done); renderFill(); changed(); await flushSaveWithResult(); renderLaptop(); }
async function flushSaveWithResult() { clearTimeout(saveTimer); dirty = false; await S.saveItem("note", strip(CUR), CUR.id); $("#saveState").textContent = "Saved " + new Date().toTimeString().slice(0, 5); clearTimeout(renderSaveCount.t); renderSaveCount.t = setTimeout(renderSaveCount, 1500); }
$("#props").addEventListener("click", async e => { const b = e.target.closest("button[data-k]"); if (!b) return; const key = b.closest("[data-key]").dataset.key; const p = proposals().find(x => x.key === key); if (!p) return; decide(p, b.dataset.k); await saveResultDecisions(); });
$("#btnUseLapNote").addEventListener("click", () => { const r = CUR && CUR.result && CUR.result.data; if (!r || !r.notesText) return; if (!confirm("Replace Note text with the laptop's note? The new patient form itself is not changed.")) return; CUR.noteText = r.notesText; CUR.noteHand = true; $("#noteText").value = r.notesText; syncNoteText(); renderNpTodo(); changed(); showPane("text"); });
$("#btnAcceptAll").addEventListener("click", async () => { proposals().filter(p => !p.done && p.verified).forEach(p => decide(p, "acc")); await saveResultDecisions(); });
$("#btnDismissAll").addEventListener("click", async () => { if (!confirm("Dismiss every suggestion not yet accepted?")) return; proposals().filter(p => !p.done).forEach(p => decide(p, "dis")); await saveResultDecisions(); });

/* ================= records ================= */
let selPt = null;
async function renderPts() {
  if (!S.isUnlocked()) return; const q = $("#recSearch").value.trim().toLowerCase();
  const pts = (await S.allItems("pt")).filter(p => !q || (p.name || "").toLowerCase().includes(q) || (p.hosp || "").toLowerCase().includes(q)).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const notes = await S.allItems("note");
  $("#ptList").innerHTML = pts.length ? '<table class="t">' + pts.map(p => { const n = notes.filter(x => x.ptId === p.id).length; return '<tr><td><a href="#" data-pt="' + p.id + '"><b>' + esc(p.name || "(no name)") + "</b></a>" + (p.hosp ? " · " + esc(p.hosp) : "") + '<div class="mute">' + (p.dob ? "DOB " + esc(fmtDate(p.dob)) : "") + '</div></td><td class="mute">' + n + " note" + (n === 1 ? "" : "s") + '</td><td><button class="b small" data-delpt="' + p.id + '">Delete</button></td></tr>'; }).join("") + "</table>" : '<p class="mute">' + (q ? "No match." : "No patients yet.") + "</p>";
  if (selPt) renderEnts(notes);
}
$("#recSearch").addEventListener("input", renderPts);
async function renderEnts(notes) {
  notes = notes || await S.allItems("note"); const p = await S.loadItem(selPt); if (!p) { $("#entCard").hidden = true; return; }
  $("#entCard").hidden = false; $("#entTitle").textContent = "Notes · " + (p.name || p.hosp);
  const es = notes.filter(n => n.ptId === selPt).sort((a, b) => (b.apptDate || "").localeCompare(a.apptDate || "") || b.created - a.created);
  $("#entList").innerHTML = es.length ? es.map(n => '<div class="slot"><b>' + esc(n.tplName) + '</b> <span class="mute">' + esc(fmtDate(n.apptDate)) + " · changed " + esc(fmtTime(n.updatedAt)) + ((n.clips || []).length ? " · " + n.clips.length + " recording(s)" : "") + (n.send && n.send.rev ? " · sent to laptop" : "") + (n.result && !n.result.reviewed ? " · laptop results to review" : "") + '</span><div class="row mt"><button class="b p small" data-open="' + n.id + '">Open</button><button class="b small" data-del="' + n.id + '">Delete</button></div></div>').join("") : '<p class="mute">No notes.</p>';
}
$("#ptList").addEventListener("click", async e => {
  const a = e.target.closest("[data-pt]"); if (a) { e.preventDefault(); selPt = a.dataset.pt; renderEnts(); $("#entCard").scrollIntoView({ behavior: "smooth" }); return; }
  const d = e.target.closest("[data-delpt]"); if (!d) return;
  if (!confirm("Delete this patient and all their notes and recordings from this iPad" + (Y.configured() ? " and the OneDrive backup" : "") + "?")) return;
  for (const n of await S.allItems("note")) if (n.ptId === d.dataset.delpt) await deleteNote(n);
  await S.deleteItem(d.dataset.delpt); if (selPt === d.dataset.delpt) { selPt = null; $("#entCard").hidden = true; } renderPts(); scheduleSync();
});
async function deleteNote(n) { for (const c of (n.clips || [])) await S.deleteClip(c.id); await S.deleteItem(n.id); if (CUR && CUR.id === n.id) { CUR = null; DOC = null; localStorage.removeItem("rn-open"); $("#noteArea").hidden = true; $("#noNote").hidden = false; } }
$("#entList").addEventListener("click", async e => {
  const o = e.target.closest("[data-open]"); if (o) { if (A.state() !== "inactive") return toast("Stop the recording first."); await flushSave(); const n = await S.loadItem(o.dataset.open); if (n) { openNote(n); showTab("note"); showPane("fill"); } return; }
  const d = e.target.closest("[data-del]"); if (d) { if (!confirm("Delete this note and its recordings?")) return; const n = await S.loadItem(d.dataset.del); if (n) await deleteNote(n); renderPts(); scheduleSync(); }
});
async function renderDrafts() {
  if (!S.isUnlocked()) { $("#draftsCard").hidden = true; return; }
  const notes = (await S.allItems("note")).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);
  $("#draftsCard").hidden = !notes.length;
  $("#drafts").innerHTML = notes.map(n => '<button class="b" data-open="' + n.id + '">' + esc((n.pt.name || n.pt.hosp) + " · " + n.tplName + " · " + fmtDate(n.apptDate)) + "</button>").join(" ");
}
$("#drafts").addEventListener("click", async e => { const o = e.target.closest("[data-open]"); if (!o) return; await flushSave(); const n = await S.loadItem(o.dataset.open); if (n) { openNote(n); showTab("note"); } });

/* ================= backup file ================= */
async function makeBackup() {
  const rows = (await S.rows()).filter(r => !r.deleted).map(r => ({ id: r.id, kind: r.kind, updatedAt: r.updatedAt, data: { iv: S.b64(r.data.iv), c: S.b64(r.data.c) } }));
  const body = { format: "ipad-notes-backup-v1", made: new Date().toISOString(), app: APP_VERSION, keyinfo: S.keyInfo(), items: rows };
  const d = new Date(), p = x => String(x).padStart(2, "0");
  const name = "ipad-backup-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + ".rsbackup";
  const ok = await shareOrSave(new TextEncoder().encode(JSON.stringify(body)), name, "application/octet-stream");
  if (ok) { SET.lastBackup = Date.now(); saveSet(); renderSettings(); }
}
$("#btnBackup").addEventListener("click", makeBackup);
$("#btnRestore").addEventListener("click", () => pick("backup", ""));
async function restoreBackup(f) {
  const j = JSON.parse(await f.text()); if (j.format !== "ipad-notes-backup-v1") throw new Error("Not a backup file");
  let key = null; const same = S.keyInfo() && j.keyinfo.salt === S.keyInfo().salt;
  if (!same) { const pass = prompt("This backup was made with another passphrase set-up. Enter the passphrase it was made with:"); if (!pass) return; key = await S.keyFor(pass, j.keyinfo); if (!key) throw new Error("That passphrase does not open the backup."); }
  let added = 0, kept = 0;
  for (const it of j.items) {
    const cur = await S.rawItem(it.id); if (cur && cur.updatedAt >= it.updatedAt) { kept++; continue; }
    const e = { iv: S.unb64(it.data.iv), c: S.unb64(it.data.c) };
    const obj = key ? JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: e.iv }, key, e.c))) : await S.decObj(e);
    delete obj.updatedAt; await S.saveItem(it.kind, obj, it.id, { updatedAt: it.updatedAt }); added++;
  }
  toast("Backup restored: " + added + " item(s) added or updated, " + kept + " already up to date.", 6000); renderPts(); renderDrafts();
}

/* ================= settings ================= */
function renderSettings() {
  $("#setLock").value = SET.lockMin; $("#setEncSend").checked = !!SET.encSend;
  $("#bkState").textContent = SET.lastBackup ? "Last backup file made " + fmtTime(SET.lastBackup) + "." : "No backup file made on this iPad yet.";
  $("#tplState").textContent = "Using: " + tplVersion() + ". " + (TEMPLATES.length ? TEMPLATES.length + " built-in, " : "") + IMPORTED.length + " from OneDrive."; $("#btnTplClear").textContent = TEMPLATES.length ? "Go back to built-in templates" : "Remove all templates";
  $("#appState").textContent = "Version " + APP_VERSION + (navigator.serviceWorker && navigator.serviceWorker.controller ? " · works offline" : " · offline copy not active yet (reopen the app once)") + (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone ? " · running from the Home Screen" : " · running in Safari: add to Home Screen (Share > Add to Home Screen) so records are kept");
  const c = Y.cfg(); $("#setClient").value = c.clientId; $("#setTenant").value = c.tenant; $("#redirUri").textContent = Y.redirectUri();
  const st = Y.status(); $("#m365State").textContent = !Y.configured() ? "Not set up." : (Y.signedIn() ? "Signed in as " + Y.who() + ". " : "Not signed in. ") + (st.lastOk ? "Last sync " + fmtTime(st.lastOk) + ". " : "") + (st.err ? "Problem: " + st.err : "");
}
$("#setLock").addEventListener("change", () => { SET.lockMin = Math.max(1, Math.min(60, +$("#setLock").value || 5)); saveSet(); });
$("#setEncSend").addEventListener("change", () => { SET.encSend = $("#setEncSend").checked; saveSet(); if (SET.encSend) toast("Also save the key file for the laptop (button below)."); });
$("#btnKeyInfo").addEventListener("click", () => { const k = S.keyInfo(); if (!k) return; shareOrSave(new TextEncoder().encode(JSON.stringify(k, null, 1)), "keyinfo.json", "application/json"); });
$("#btnTestSave").addEventListener("click", async () => {
  const ok = await shareOrSave(new TextEncoder().encode("Restorative Notes hand-over test. No patient information. Made " + new Date().toISOString() + "\n"), "RS-hand-over-test.txt", "text/plain");
  $("#testMsg").innerHTML = ok ? '<p class="mute">If you could save it into OneDrive > Restorative Scribe, saving works. Check it appears on the laptop. Then try test 2.</p>' : '<p class="mute">Cancelled.</p>';
});
$("#btnTestOpen").addEventListener("click", () => pick("test", ".txt,text/plain"));
$("#btnTplImport").addEventListener("click", () => pick("tpl", ""));
$("#btnTplClear").addEventListener("click", async () => { if (!confirm(TEMPLATES.length ? "Remove imported templates and use the built-in set?" : "Remove all templates from this iPad? Notes keep their wording.")) return; for (const t of IMPORTED) await S.del("tpl", t.name); localStorage.removeItem("rn-tpl-version"); localStorage.removeItem("rn-tpl-manifest"); await loadImported(); renderTplList(); renderSettings(); });
$("#btnErase").addEventListener("click", async () => {
  if (!confirm("Erase every patient, note and recording on this iPad? This cannot be undone.")) return;
  if (prompt("Type ERASE to confirm") !== "ERASE") return;
  S.lock(); indexedDB.deleteDatabase("ipad-notes"); localStorage.removeItem("rn-open"); location.reload();
});
$("#btnNews").addEventListener("click", async () => { const box = $("#news"); if (!box.hidden) { box.hidden = true; return; } try { box.textContent = await (await fetch("CHANGELOG.txt")).text(); } catch (_) { box.textContent = "Not available offline."; } box.hidden = false; });
$("#btnSaveM365").addEventListener("click", () => { const c = Y.cfg(); c.clientId = $("#setClient").value.trim(); c.tenant = $("#setTenant").value.trim(); Y.setCfg(c); Y.init(syncHooks).then(renderSettings); toast("Saved."); });
$("#btnSignIn").addEventListener("click", async () => { await flushSave(); try { await Y.signIn(); } catch (e) { toast(e.message, 5000); } });
$("#btnSignOut").addEventListener("click", () => Y.signOut());
$("#btnSync").addEventListener("click", async () => { try { await flushSave(); const r = await Y.syncNow({ appVersion: APP_VERSION, tplVersion: tplVersion() }); toast("Synced: " + r.pushed + " up, " + r.pulled + " down, " + r.sent + " sent, " + r.results + " results."); } catch (e) { toast(e.message, 6000); } renderSettings(); });

/* ================= automatic sync (only if Graph is set up) ================= */
const syncHooks = {
  onStatus: s => { const c = $("#chipSync"); if (!Y.configured()) { c.hidden = true; return; } c.hidden = false; c.className = "chip " + (s.busy ? "warn" : s.err ? "bad" : "ok"); c.textContent = s.busy ? "Syncing…" : s.err ? (s.signin ? "M365: sign in" : "M365: problem") : "M365: synced"; },
  onNoteChanged: async id => { if (CUR && CUR.id === id) { const n = await S.loadItem(id); if (n) { CUR.result = n.result; CUR.send = n.send; renderLaptop(); renderLapBadge(); } } },
  onTemplates: async () => { await loadImported(); renderTplList(); },
  onRecords: () => { renderDrafts(); },
};
let syncT = null;
function scheduleSync() { if (!Y.configured() || !Y.signedIn() || !Y.cfg().auto) return; clearTimeout(syncT); syncT = setTimeout(autoSync, 20000); }
async function autoSync() { if (!Y.configured() || !Y.signedIn() || !S.isUnlocked() || !navigator.onLine) return; try { await Y.syncNow({ appVersion: APP_VERSION, tplVersion: tplVersion() }); } catch (_) { } }
window.addEventListener("online", () => { netChip(); autoSync(); }); window.addEventListener("offline", netChip);
function netChip() { const c = $("#chipNet"); c.textContent = navigator.onLine ? "Online" : "Offline"; c.className = "chip" + (navigator.onLine ? "" : " warn"); }

/* ================= updates (service worker) ================= */
let waitingSW = null, updateRequested = false;
async function setupSW() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register("sw.js");
    const onWaiting = w => { waitingSW = w; const ch = new MessageChannel(); ch.port1.onmessage = e => { if (e.data && e.data.version && e.data.version !== APP_VERSION) { $("#updText").textContent = "Version " + e.data.version + " is ready (you have " + APP_VERSION + "). Your work is saved."; $("#updBanner").hidden = false; } }; w.postMessage({ type: "version" }, [ch.port2]); };
    if (reg.waiting && navigator.serviceWorker.controller) onWaiting(reg.waiting);
    reg.addEventListener("updatefound", () => { const w = reg.installing; w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) onWaiting(w); }); });
    let reloading = false; navigator.serviceWorker.addEventListener("controllerchange", () => { if (reloading || !updateRequested) return; reloading = true; location.reload(); });
    const check = () => { if (navigator.onLine) reg.update().catch(() => { }); };
    setInterval(check, 30 * 60000); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    $("#btnCheckUpd").addEventListener("click", async () => { await reg.update().catch(() => { }); setTimeout(() => toast(waitingSW ? "An update is ready: tap Update now at the top." : "You have the latest version."), 1500); });
  } catch (e) { console.warn("Service worker:", e); }
}
$("#btnUpdate").addEventListener("click", async () => {
  if (A.state() !== "inactive") return toast("Stop the recording first, then update.");
  await flushSave(); if (waitingSW) { updateRequested = true; waitingSW.postMessage({ type: "skipWaiting" }); }
});

/* ================= start ================= */
(async function main() {
  $("#chipVer").textContent = "v" + APP_VERSION; $("#apDate").value = todayISO(); netChip(); renderTplList(); setupSW();
  try { await Y.init(syncHooks); syncHooks.onStatus(Y.status()); } catch (e) { console.warn(e); }
  window.__RN_TEST = { E, S, A, Y, get CUR() { return CUR; }, get DOC() { return DOC; }, handleFiles, proposals, letterFromNote, TEMPLATES };
  showLock();
})();
$("#finCancel").addEventListener("click", () => $("#finDlg").close());

/* ================= new patient: Letter Builder in a frame ================= */
// The frame is served by the service worker from the copy imported from OneDrive. Its state is kept in
// the note's encrypted record (note.state.lb); its own notes and referrer letter feed Note text / Letter.
let NPR = null;
// New patient: the Letter Builder marks anything still to record as [like this]. Those lines count as
// open items, and the tidy copy leaves them out, the same as for the treatment templates.
const NP_GAP = /\[[^\]\n]{1,80}\]/;
function npOpenLines(t) { return String(t || "").split("\n").map(l => l.trim()).filter(l => NP_GAP.test(l)); }
function npTidy(t) { return String(t || "").split("\n").filter(l => !NP_GAP.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim(); }
function npOut() { try { return NPR ? NPR.outputs() : { notes: CUR && CUR.noteText || "", gdp: null }; } catch (e) { return { notes: CUR && CUR.noteText || "", gdp: null }; } }
// Removing the src attribute alone leaves the old page (and the patient's details) loaded, so navigate it away.
function npClose() { NPR = null; const f = $("#npFrame"); if (!f) return; f.onload = null; if (f.getAttribute("src")) { f.src = "about:blank"; f.removeAttribute("src"); } }
function ageAt(dob, on) { if (!dob) return null; const b = new Date(dob), d = new Date(on || Date.now()); if (isNaN(b) || isNaN(d)) return null; let a = d.getFullYear() - b.getFullYear(); if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--; return a >= 0 && a < 130 ? a : null; }
function openNP(n) {
  npClose(); if (!LB) { $("#npTodo").innerHTML = '<span class="s-gap">The new patient form is not on this iPad yet.</span> <span class="mute small">In Settings &gt; Templates tap Get templates from OneDrive and pick the templates .zip, or Restorative Scribe &gt; templates &gt; new-patient &gt; Restorative Letter Builder.html.</span>'; return; }
  const f = $("#npFrame");
  f.onload = () => {
    let R = null; try { R = f.contentWindow.__RLB; } catch (_) { }
    if (!R || !CUR || CUR.id !== n.id) return;
    try {
      if (n.state && n.state.lb) R.setState(n.state.lb);
      else R.start(n.np, { ptName: n.pt.name || "", date: n.apptDate || todayISO(), referrer: (n.ref || {}).name || "", practice: (n.ref || {}).practice || "" });
    } catch (e) { toast("Letter Builder could not start: " + e.message, 6000); return; }
    try { if (R.setInfo) R.setInfo({ clinician: clinName(), age: ageAt(n.pt.dob, n.apptDate) }); } catch (_) { }
    NPR = R;
    R.onResize = h => { f.style.height = Math.max(600, h + 24) + "px"; };
    try { R.onResize(f.contentDocument.documentElement.scrollHeight); } catch (_) { }
    R.onChange = () => { if (!CUR || CUR.id !== n.id) return; CUR.state = { lb: R.getState() }; if (!CUR.noteHand) CUR.noteText = npOut().notes || ""; changed(); renderNpTodo(); };
    if (!(n.state && n.state.lb)) R.onChange();
  };
  f.src = "lb/frame.html?v=" + LB.sha.slice(0, 12);
}

function renderNpTodo() {
  if (!CUR || CUR.kind2 !== "np") return;
  const u = npOpenLines(CUR.noteHand ? CUR.noteText : npOut().notes).length;
  const t = u ? '<span class="s-gap">' + u + " line" + (u > 1 ? "s" : "") + " still have [gaps]</span> <span class=\"mute small\">Shown in orange in the Letter Builder. Lines left open are not copied.</span>" : '<span class="okt">No gaps left. Please still read the whole note.</span>';
  $("#npTodo").innerHTML = t; $("#todo2").innerHTML = CUR.noteHand ? "" : t;
}
