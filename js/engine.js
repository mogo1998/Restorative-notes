// Template engine. Ported from Restorative Scribe draft 3.3 (same parser, so slot ids such as s4 / L7
// are identical on the iPad and on the laptop scribe for the same template text).
// Conventions: [INS x] = gap to fill, [a / b] = choose one (an "INS" option allows free text),
// [text] = optional block, any other whole line = fixed wording that can be changed or left out.
export const ENGINE_VERSION = "tpl-engine-1 (scribe 3.3)";

export const HEAD = /^(RFA|PCO|MH|SH|O\/E|OH routine|POIG|NV|Batch numbers|Implant site|Treatment today|Discussed plan with patient|Upper ridge|Lower ridge|Upper denture|Lower denture|Upper|Lower|Denture assessed|Repair of defect|Root canal treatment|GBR|Lab prescription|Outcome|Patient feedback)\b/;
export const TREAT_END = "Treatment (at the end of the procedure)", GENERAL = "Other (before next visit)";

export const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function parseTpl(text) {
  let slotSeq = 0, lineSeq = 0; const lines = text.split("\n");
  function info(pos) {
    let acc = 0, li = 0; for (; li < lines.length; li++) { acc += lines[li].length + 1; if (pos < acc) break; }
    let h = "General"; for (let k = li; k >= 0; k--) { const L = lines[k].replace(/^\[/, "").trim(); const m = L.match(HEAD); if (m) { h = m[1]; break; } }
    return { line: (lines[li] || "").trim(), head: h };
  }
  function parse(s, off) {
    const out = []; let i = 0, buf = "";
    while (i < s.length) {
      const ch = s[i];
      if (ch === "[") {
        let d = 1, j = i + 1; while (j < s.length && d > 0) { if (s[j] === "[") d++; else if (s[j] === "]") d--; j++; }
        if (d !== 0) { buf += ch; i++; continue; }
        if (buf) { out.push({ t: "text", v: buf }); buf = ""; }
        out.push(classify(s.slice(i + 1, j - 1), off + i + 1, s.slice(i, j))); i = j; continue;
      }
      buf += ch; i++;
    }
    if (buf) out.push({ t: "text", v: buf }); return out;
  }
  function classify(c, pos, raw) {
    const id = "s" + (++slotSeq); const inf = info(pos);
    if (/^INS\b/.test(c)) return { t: "gap", id, label: c.replace(/^INS\s*/, "") || "value", raw, ctx: inf.line, head: inf.head, manualOnly: /clinician to confirm/i.test(inf.line) };
    if (c.indexOf("\n") < 0 && c.indexOf("[") < 0 && c.indexOf(" / ") >= 0) {
      const opts = c.split(" / ").map(x => x.trim()); const free = opts.filter(o => /^INS\b/.test(o)).map(o => o.replace(/^INS\s*/, "") || "other");
      return { t: "choice", id, opts: opts.filter(o => !/^INS\b/.test(o)), free: free.length ? free[0] : null, raw, ctx: inf.line, head: inf.head, manualOnly: /clinician to confirm/i.test(c) };
    }
    return { t: "opt", id, kids: parse(c, pos), raw, ctx: c.split("\n")[0].replace(/\[[^\]]*\]/g, "…").slice(0, 90), head: inf.head };
  }
  // lineSeq is advanced inside addLines through the closure below
  function isStatement(t) { return t.length > 2 && !/:\s*$/.test(t) && !/^[-–—_=]{3,}$/.test(t) && !/^(O\/E|EO|IO|Upper|Lower|Batch numbers)$/i.test(t); }
  function addLines(nodes) {
    const out = []; let head = "General";
    nodes.forEach((n, k) => {
      if (n.t !== "text") { out.push(n); return; }
      const parts = n.v.split("\n");
      parts.forEach((p, i) => {
        if (i > 0) out.push({ t: "text", v: "\n" });
        const atStart = i > 0 || k === 0, whole = atStart && (i < parts.length - 1 || k === nodes.length - 1), tr = p.trim();
        const hm = atStart && tr.match(HEAD); if (hm) head = hm[1];
        if (whole && isStatement(tr)) out.push({ t: "line", id: "L" + (++lineSeq), text: p, ctx: tr, head }); else if (p) out.push({ t: "text", v: p });
      });
    });
    return out;
  }
  return addLines(parse(text, 0));
}

export function walk(nodes, f) { nodes.forEach(n => { if (n.t !== "text") f(n); if (n.kids) walk(n.kids, f); }); }
export function tplSections(text) { const s = []; text.split("\n").forEach(l => { const m = l.replace(/^\[/, "").trim().match(HEAD); if (m && s.indexOf(m[1]) < 0) s.push(m[1]); }); return s.concat([TREAT_END, GENERAL]); }

// A "doc" is the working state of one note: parsed nodes + slot state + extra lines.
export function newDoc(tplText) {
  const d = { nodes: parseTpl(tplText), st: {}, extras: [], sections: tplSections(tplText), xSeq: 0 };
  walk(d.nodes, n => d.st[n.id] = { val: null, src: null, q: "" });
  return d;
}
// Rebuild a doc from saved state (template text snapshot + slot values).
export function restoreDoc(tplText, saved) {
  const d = newDoc(tplText);
  if (saved && saved.st) Object.keys(saved.st).forEach(k => { if (d.st[k]) d.st[k] = Object.assign({ val: null, src: null, q: "" }, saved.st[k]); });
  d.extras = (saved && saved.extras || []).map(x => Object.assign({}, x));
  d.xSeq = (saved && saved.xSeq) || d.extras.length;
  return d;
}
export function docState(d) { return { st: d.st, extras: d.extras, xSeq: d.xSeq }; }

export function findNode(d, id) { let f = null; walk(d.nodes, n => { if (n.id === id) f = n; }); return f; }
export function nodeResolved(d, n) { const s = d.st[n.id]; return s && s.val !== null && s.val !== "" && s.val !== undefined; }
function emptyGapInside(d, n) { let e = false; walk(n.kids || [], k => { if (k.t === "gap" && !nodeResolved(d, k)) e = true; }); return e; }

function renderText(d, nodes, html, fin, tidy) {
  let o = "";
  nodes.forEach(n => {
    if (n.t === "text") { o += html ? esc(n.v) : n.v; return; }
    const s = d.st[n.id]; const cls = s.src === "ai" ? "s-ai" : s.src === "man" ? "s-man" : s.src === "link" ? "s-man s-link" : "s-gap";
    if (n.t === "line") {
      if (s.val === false) { o += "\u0000"; return; }
      if (typeof s.val === "string") { o += html ? '<span class="' + cls + '" data-lid="' + n.id + '" title="Template said: ' + esc(n.text.trim()) + '">' + esc(s.val) + "</span>" : s.val; return; }
      o += html ? '<span class="tl" data-lid="' + n.id + '">' + esc(n.text) + "</span>" : n.text; return;
    }
    if (n.t === "gap" || n.t === "choice") {
      // val false = "leave this line out"; tidy = drop lines whose gaps were never filled
      if (s.val === false || (tidy && !nodeResolved(d, n))) { o += "\u0001"; return; }
      if (nodeResolved(d, n)) o += html ? '<span class="' + cls + '" data-sid="' + n.id + '">' + esc(s.val) + "</span>" : s.val;
      else o += html ? '<span class="s-gap" data-sid="' + n.id + '">' + esc(pretty(n.raw)) + "</span>" : n.raw;
      return;
    }
    if (s.val === false || (fin && s.val === null && emptyGapInside(d, n)) || (tidy && s.val === null)) { o += "\u0000"; return; }
    const inner = renderText(d, n.kids, html, fin, tidy);
    if (s.val === true) o += inner;
    else o += html ? '<span class="s-gap" data-sid="' + n.id + '">[</span>' + inner + '<span class="s-gap" data-sid="' + n.id + '">]</span>' : "[" + inner + "]";
  });
  return o;
}

// Display only (form and preview): "[INS site, system]" shows as "[site, system]", a bare "[INS]" as "[…]",
// and a free-text option "/ INS other]" as "/ other…]". Plain note text for the laptop keeps the raw markers.
export function pretty(t) {
  return String(t || "").replace(/\[INS\]/g, "[…]").replace(/\[INS\s+/g, "[").replace(/ \/ INS\s*([^\]\/]*)/g, (m, w) => " / " + (w.trim() || "other") + "…");
}

// Place extra lines at the end of the section they belong to.
function insertExtras(d, lines, html) {
  const xs = d.extras.filter(x => x.on && x.text.trim()); if (!xs.length) return lines;
  const plain = l => (html ? l.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"') : l).replace(/^\[/, "").trim();
  const headOf = l => { const m = plain(l).match(HEAD); return m ? m[1] : null; };
  const fmt = x => html ? '<span class="' + (x.src === "man" ? "s-man" : "s-ai") + '" data-xid="' + x.id + '">' + esc(x.text) + "</span>" : x.text;
  const firstIdx = re => { for (let i = 0; i < lines.length; i++) if (re.test(plain(lines[i]))) return i; return -1; };
  const groups = new Map(); xs.forEach(x => { if (!groups.has(x.sec)) groups.set(x.sec, []); groups.get(x.sec).push(x); });
  const plan = [];
  groups.forEach((items, sec) => {
    let at = -1;
    if (sec !== TREAT_END && sec !== GENERAL) {
      const h = lines.findIndex(l => headOf(l) === sec);
      if (h >= 0) { let j = h + 1; while (j < lines.length && !headOf(lines[j])) j++; while (j - 1 > h && !plain(lines[j - 1])) j--; at = j; }
    }
    if (at < 0 && sec === TREAT_END) at = firstIdx(/^POIG\b/);
    if (at < 0) { at = firstIdx(/^NV\b/); if (at >= 0) { while (at - 1 > 0 && !plain(lines[at - 1])) at--; } }
    if (at < 0) { at = firstIdx(/^Batch numbers\b/); if (at >= 0) { while (at - 1 > 0 && !plain(lines[at - 1])) at--; } }
    if (at < 0) at = lines.length;
    plan.push([at, items.map(fmt)]);
  });
  plan.sort((a, b) => b[0] - a[0]).forEach(([at, ls]) => lines.splice(at, 0, ...ls));
  return lines;
}

// fin = true leaves out optional blocks that were never decided and still contain empty gaps.
// tidy = true (for copying): lines that still hold an unfilled gap or choice are left out, as are
// undecided optional blocks, so no [INS ...] text reaches the record. leftOut() lists those lines.
export function finalText(d, html, fin, tidy) {
  let t = renderText(d, d.nodes, html, fin, tidy);
  t = t.split("\n").filter(l => l.indexOf("\u0001") < 0).join("\n");
  t = t.split("\n").filter(l => !(l.indexOf("\u0000") >= 0 && l.replace(/\u0000/g, "").replace(/<[^>]+>/g, "").trim() === "")).join("\n").replace(/\u0000/g, "");
  t = insertExtras(d, t.split("\n"), html).join("\n");
  return t.replace(/\n{3,}/g, "\n\n");
}

// Lines of the form-following note that tidy mode would leave out because of an open gap or choice.
export function leftOut(d) {
  const a = finalText(d, false, true, false).split("\n").map(l => l.trim()).filter(Boolean);
  const b = new Set(finalText(d, false, true, true).split("\n").map(l => l.trim()));
  return a.filter(l => !b.has(l) && /\[/.test(l));
}

export function unresolved(d) {
  const out = [];
  (function w(nodes) {
    nodes.forEach(x => {
      if (x.t === "text" || x.t === "line") return; const s = d.st[x.id];
      if (x.t === "opt") { if (s.val === null) out.push(x); if (s.val !== false) w(x.kids); } else if (!nodeResolved(d, x)) out.push(x);
    });
  })(d.nodes);
  return out;
}

// Filling a blank inside an undecided optional block means that block applies.
export function includeParents(d, id) {
  (function w(nodes, chain) {
    nodes.forEach(n => {
      if (n.t === "text" || n.t === "line") return;
      if (n.id === id) { chain.forEach(o => { const so = d.st[o.id]; if (so.val === null) { so.val = true; so.src = "man"; } }); return; }
      if (n.kids) w(n.kids, chain.concat([n]));
    });
  })(d.nodes, []);
}

// ---- linked fields: a site (or tooth, material) typed once fills the same field elsewhere ----
// Only gaps whose label is one of LINK_WORDS take part, so "[INS time]" or a bare "[INS]" never link.
// A compound label such as "site, system" takes part through its first word (shown as two boxes).
// A bare gap followed by " region" ("FTMPF [INS] region") follows the template's first site/tooth field.
export const LINK_WORDS = ["site", "sites", "tooth", "teeth", "material"];
const SITE_WORDS = ["site", "sites", "tooth", "teeth"];
export function linkInfo(d, n) {
  if (!n || n.t !== "gap") return null;
  const lab = n.label.trim().toLowerCase();
  if (LINK_WORDS.includes(lab)) return { key: lab, compound: false };
  const m = lab.match(/^(site|sites|tooth|teeth),\s*(.+)$/); if (m) return { key: m[1], compound: true, full: lab, rest: m[2] };
  if (lab === "value" || lab === "") { const after = nextText(d, n.id); if (/^\s+region\b/.test(after)) return { key: "@region", compound: false }; }
  return null;
}
function nextText(d, id) {
  let hit = false, out = null;
  (function w(nodes) { nodes.forEach(n => { if (out !== null) return; if (hit) { out = n.t === "text" ? n.v : n.t === "line" ? n.text : ""; return; } if (n.id === id) { hit = true; return; } if (n.kids) w(n.kids); }); })(d.nodes);
  return out || "";
}
function regionKey(d) { let k = null; walk(d.nodes, n => { if (k) return; const li = linkInfo(d, n); if (li && SITE_WORDS.includes(li.key)) k = li.key; }); return k; }
// The value a gap gives its link group (the site part of a compound gap).
export function linkValue(d, n) { const s = d.st[n.id], li = linkInfo(d, n); if (!li || typeof s.val !== "string") return null; if (li.compound) return (s.p && s.p[0]) || null; return s.val; }
// Copy the value of gap `id` to the other gaps in its group that are empty or were filled by a link
// (src "link"). Anything typed or chosen by hand (src "man") or proposed by the laptop is left alone.
export function propagateLinks(d, id) {
  const src = findNode(d, id), li = linkInfo(d, src); if (!li) return [];
  let key = li.key === "@region" ? regionKey(d) : li.key; if (!key) return [];
  const v = linkValue(d, src); if (v === null || !String(v).trim()) return [];
  const changed = [];
  walk(d.nodes, n => {
    if (n.id === id || n.t !== "gap") return; const lj = linkInfo(d, n); if (!lj) return;
    const s = d.st[n.id], free = s.val === null || s.val === "" || s.src === "link";
    if (lj.compound && li.compound && lj.full === li.full) { if (free && d.st[id].val && s.val !== d.st[id].val) { s.val = d.st[id].val; s.p = (d.st[id].p || []).slice(); s.src = "link"; changed.push(n.id); } return; }
    const k = lj.key === "@region" ? regionKey(d) : lj.key; if (k !== key) return;
    if (lj.compound) { if (s.val === null || s.src === "link") { s.p = [v, (s.p && s.p[1]) || ""]; if (s.src === "link" || s.p[1]) { s.val = s.p.filter(x => x && x.trim()).join(", "); s.src = "link"; } changed.push(n.id); } return; }
    if (free && s.val !== v) { s.val = v; s.src = "link"; s.q = ""; changed.push(n.id); }
  });
  return changed;
}

// Slots in display order, each with its depth and whether its parent optional block is switched on.
export function slotList(d) {
  const out = [];
  (function w(nodes, enabled, depth) {
    nodes.forEach(n => {
      if (n.t === "text" || n.t === "line") return;
      out.push({ n, enabled, depth });
      if (n.t === "opt") w(n.kids, enabled && d.st[n.id].val !== false, depth + 1);
    });
  })(d.nodes, true, 0);
  return out;
}
export function lineNodes(d) { return d.nodes.filter(n => n.t === "line"); }

// ---- abbreviations (letters must spell these out) ----
export const ABBR = { "ROS": "removal of sutures", "POIG": "post-operative instructions given", "NV": "next visit", "RFA": "reason for attendance", "PCO": "presenting complaint", "MH": "medical history", "SH": "social history", "O/E": "on examination", "EO": "extra-oral", "IO": "intra-oral", "NAD": "no abnormality detected", "ST": "soft tissues", "NKDA": "no known drug allergies", "LA": "local anaesthetic", "CHX": "chlorhexidine", "FTMPF": "full-thickness mucoperiosteal flap", "CTG": "connective tissue graft", "CT": "connective tissue", "CAF": "coronally advanced flap", "GBR": "guided bone regeneration", "XLA": "extraction", "ARP": "alveolar ridge preservation", "RCT": "root canal treatment", "RRB": "resin-retained bridge", "OHE": "oral hygiene advice", "OH": "oral hygiene", "IDB": "interdental brush", "ETB": "electric toothbrush", "VCG": "valid consent given", "BPE": "basic periodontal examination", "BOP": "bleeding on probing", "GDP": "general dental practitioner", "OFD": "open flap debridement", "PMPR": "professional mechanical plaque removal", "MGJ": "mucogingival junction", "USS": "ultrasonic scaler", "WL": "working length", "MAF": "master apical file", "MAC": "master apical cone", "EAL": "electronic apex locator", "NaOCl": "sodium hypochlorite", "AGP": "aerosol-generating procedure", "RD": "rubber dam", "FMPS": "full-mouth plaque score", "FMBS": "full-mouth bleeding score", "FOM": "floor of mouth", "BD": "twice daily", "TDS": "three times daily", "m/w": "mouthwash", "U/L": "upper and lower", "C/C": "complete upper and lower dentures", "OJ": "overjet", "ads": "advantages", "disads": "disadvantages", "1/52": "one week", "2/52": "two weeks", "3/7": "three days", "P/-": "upper partial denture", "P/P": "upper and lower partial dentures", "F/F": "complete upper and lower dentures", "+/-": "with or without" };
const abbrRe = k => new RegExp("(^|[^A-Za-z0-9/])" + k.replace(/[/.\-+]/g, "\\$&") + "(?![A-Za-z0-9/])", "g");
export function abbrFound(t) {
  const found = []; Object.keys(ABBR).forEach(k => { if (abbrRe(k).test(t)) found.push(k); });
  (t.match(/\b[A-Z]{2,6}\b/g) || []).forEach(w => { if (!found.includes(w) && !/^(NHS|DOB|UK|I|II|III|IV|V|VI|MRI|CT|REF|LOT|EXP|INS)$/.test(w)) found.push(w); });
  return found;
}
// Spell out known abbreviations (used when turning notes into letter wording).
export function expandAbbr(t) {
  Object.keys(ABBR).sort((a, b) => b.length - a.length).forEach(k => { t = t.replace(abbrRe(k), (m, pre) => pre + ABBR[k]); });
  return t.replace(/(^|\n|[.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
}
