// New patient assessments use Jay's own "Restorative Letter Builder" page, loaded from OneDrive
// (never part of the public site). It runs inside a frame served by the app's service worker
// from the copy stored on this iPad, with no network access, and a small connector lets the app
// save its state into the encrypted record and read its notes and letter.
export const LB_KEY = "new-patient/letter-builder";
export const NP_NAMES = { perio: "Periodontal", endo: "Endodontic", wear: "Tooth wear", pros: "Fixed prosthodontics", impl: "Implant", trauma: "Trauma", cd: "Complete denture", pd: "Partial denture", hypo: "Developmental", hnc: "Pre-cancer treatment" };


import { SMART } from "./lb-smart.js";

// Look of the Letter Builder inside the app: the app's colours and type, and none of the Letter
// Builder's own page furniture that the app already provides (title bar, patient tabs, preview pane,
// copy buttons; the note and letters appear in the app's Note text and Letter tabs).
const CSS = `
@font-face{font-family:"RN Sans";src:url(../fonts/SourceSans3-Regular.ttf);font-weight:400}
@font-face{font-family:"RN Sans";src:url(../fonts/SourceSans3-SemiBold.ttf);font-weight:500 650}
@font-face{font-family:"RN Sans";src:url(../fonts/SourceSans3-Bold.ttf);font-weight:700 800}
@font-face{font-family:"RN Serif";src:url(../fonts/SourceSerif4-SemiBold.ttf);font-weight:400 700}
:root[data-rn]{--bg:#f6f2eb;--panel:#ffffff;--ink:#16232a;--muted:#4f636a;--line:#e4e0d7;--accent:#2e7370;--accent-ink:#ffffff;--accent-soft:#dde9e6;
 --paper:#ffffff;--flag:#6b4500;--flag-bg:#f8e8cc;--hint:#fbf9f5;--hi:#b8332b;
 --f-ui:"RN Sans",-apple-system,system-ui,sans-serif;--f-head:"RN Serif",Georgia,serif;--f-paper:"RN Sans",-apple-system,system-ui,sans-serif;color-scheme:light}
@media (prefers-color-scheme:dark){:root[data-rn]{--bg:#0c1c21;--panel:#12282e;--ink:#eef1ec;--muted:#9cc2bd;--line:#1f3d45;--accent:#9cc2bd;--accent-ink:#0c1c21;--accent-soft:#1b3a40;
 --paper:#12282e;--flag:#f3cd8e;--flag-bg:#3a2b12;--hint:#163138;--hi:#ff8d7a;color-scheme:dark}}
:root[data-rn] body{background:var(--bg);font-size:17px;padding:0}
:root[data-rn] .wrap{padding:0 2px 24px;max-width:none}
:root[data-rn] header.top,:root[data-rn] #ptabs,:root[data-rn] .out{display:none!important}
:root[data-rn] .grid,:root[data-rn] .grid.withrail{grid-template-columns:minmax(0,1fr)!important}
:root[data-rn] .pgtitle{font-size:26px;font-weight:600;letter-spacing:0;color:var(--ink)}
:root[data-rn] details.sec>summary h2,:root[data-rn] .boxtitle{font-weight:600;letter-spacing:0;font-size:19px}
:root[data-rn] details.sec,:root[data-rn] .secpick{border:1px solid var(--line);border-radius:14px;background:var(--panel)}
:root[data-rn] .chip,:root[data-rn] button.chip{min-height:42px;font-size:15px}
:root[data-rn] .chip[aria-pressed="true"]{background:var(--accent-soft);color:var(--ink);border-color:var(--accent);font-weight:650}
:root[data-rn] input,:root[data-rn] textarea,:root[data-rn] select{font-size:16px;min-height:44px}
`;
const HOOK = `
/* ---------- Restorative Notes connector (added on import) ---------- */
var __RN_CSS=${JSON.stringify(CSS)};
(function(){var st=document.createElement('style');st.textContent=__RN_CSS;document.head.appendChild(st);document.documentElement.setAttribute('data-rn','1');
 /* tell the app how tall the form is, so the page scrolls as one (no scroll box inside a scroll box) */
 var last=0;function tell(){var h=Math.ceil(document.documentElement.scrollHeight);if(Math.abs(h-last)>2){last=h;try{if(window.__RLB&&window.__RLB.onResize)window.__RLB.onResize(h);}catch(e){}}}
 if(window.ResizeObserver)new ResizeObserver(tell).observe(document.body);setInterval(tell,800);})();
var __rnRender=render;
render=function(){__rnRender.apply(this,arguments);try{if(window.__RLB&&window.__RLB.onChange)window.__RLB.onChange();}catch(e){}};
function __rnGen(fn){var real=S;S=effective();try{return fn();}finally{S=real;}}
function __rnTxt(mode,fn){
 if(edited[mode]!==undefined){var h=String(edited[mode]).replace(/<br\\s*\\/?>/gi,"\\n").replace(/<\\/(p|h\\d|li|div|tr)>/gi,"\\n").replace(/<[^>]+>/g,"");var t=document.createElement("textarea");t.innerHTML=h;return t.value.replace(/\\n{3,}/g,"\\n\\n").trim();}
 return toText(__rnGen(fn));}
window.__RLB={onChange:null,PRESETS:PRESETS,
 getState:function(){return JSON.parse(JSON.stringify({S:S,edited:edited}));},
 setState:function(st){S=Object.assign(blank(),(st&&st.S)||{});edited=(st&&st.edited)||{};if(TABS[curTab]){TABS[curTab].S=S;TABS[curTab].edited=edited;}$("#paper").dataset.shown="";lastSig=visSig();buildForm();render();},
 start:function(preset,vals){var keep={mode:"notes",clinician:S.clinician,role:S.role,clinicName:S.clinicName,nurse:S.nurse,noteClin:S.noteClin,noteClinOther:S.noteClinOther};
  S=Object.assign(blank(),keep,vals||{});edited={};if(TABS[curTab]){TABS[curTab].S=S;TABS[curTab].edited=edited;}$("#paper").dataset.shown="";load(preset);lastSig=visSig();buildForm();render();},
 outputs:function(){var lt=S.visit==="np"||S.visit==="rev";return {notes:__rnTxt("notes",genNotes),gdp:lt?__rnTxt("gdp",genGDP):null,pt:lt?__rnTxt("pt",genPt):null};},
 setPatient:function(v){var ch=false;Object.keys(v||{}).forEach(function(k){if(v[k]&&S[k]!==v[k]){S[k]=v[k];ch=true;}});if(ch){buildForm();render();}},
 onResize:null};
`;

// Prepare the uploaded Letter Builder: remove online font requests, add the connector.
export const HOOK_VERSION = 3;
const MARK = "\n/* ---------- Restorative Notes connector (added on import) ---------- */";
export function prepareLB(html) {
  html = html.replace(/\r\n/g, "\n");
  // a copy prepared by an older version of the app: take the old connector out first
  const m = html.indexOf(MARK); if (m >= 0) { const t = html.lastIndexOf("\n})();\n</script>"); if (t > m) html = html.slice(0, m) + html.slice(t); }
  if (!/const PRESETS=\{/.test(html) || !/function genNotes\(/.test(html)) throw new Error("This does not look like the Restorative Letter Builder.");
  html = html.replace(/<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, "");
  const tail = "\n})();\n</script>"; const i = html.lastIndexOf(tail);
  if (i < 0) throw new Error("This version of the Letter Builder is not recognised (connector point not found).");
  return html.slice(0, i) + HOOK + SMART + html.slice(i);
}
export async function sha256hex(u) { const h = await crypto.subtle.digest("SHA-256", u); return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, "0")).join(""); }
export async function lbRow(bytes, fileName, lmd) {
  const html = prepareLB(new TextDecoder().decode(bytes));
  const presets = Object.keys(NP_NAMES).filter(k => html.indexOf("\n " + k + ":{rfr:") >= 0 || html.indexOf(" " + k + ":{") >= 0);
  return { name: LB_KEY, kind: "lb", hook: HOOK_VERSION, title: fileName, html, presets: presets.length ? presets : Object.keys(NP_NAMES), sha: await sha256hex(bytes), lmd: lmd || new Date().toISOString() };
}

// Bring a stored copy up to this app version's connector (after an app update).
export async function refreshRow(row) { const html = prepareLB(row.html); return Object.assign({}, row, { html, hook: HOOK_VERSION }); }
