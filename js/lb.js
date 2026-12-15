// New patient assessments use Jay's own "Restorative Letter Builder" page, loaded from OneDrive
// (never part of the public site). It runs inside a frame served by the app's service worker
// from the copy stored on this iPad, with no network access, and a small connector lets the app
// save its state into the encrypted record and read its notes and letter.
export const LB_KEY = "new-patient/letter-builder";
export const NP_NAMES = { perio: "Periodontal", endo: "Endodontic", wear: "Tooth wear", pros: "Fixed prosthodontics", impl: "Implant", trauma: "Trauma", cd: "Complete denture", pd: "Partial denture", hypo: "Developmental", hnc: "Pre-cancer treatment" };

const HOOK = `
/* ---------- Restorative Notes connector (added on import) ---------- */
(function(){var st=document.createElement('style');st.textContent='#ptabs{display:none!important}';document.head.appendChild(st);})();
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
 outputs:function(){var lt=S.visit==="np"||S.visit==="rev";return {notes:__rnTxt("notes",genNotes),gdp:lt?__rnTxt("gdp",genGDP):null};}};
`;

// Prepare the uploaded Letter Builder: remove online font requests, add the connector.
export function prepareLB(html) {
  html = html.replace(/\r\n/g, "\n");
  if (!/const PRESETS=\{/.test(html) || !/function genNotes\(/.test(html)) throw new Error("This does not look like the Restorative Letter Builder.");
  html = html.replace(/<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, "");
  const tail = "\n})();\n</script>"; const i = html.lastIndexOf(tail);
  if (i < 0) throw new Error("This version of the Letter Builder is not recognised (connector point not found).");
  return html.slice(0, i) + HOOK + html.slice(i);
}
export async function sha256hex(u) { const h = await crypto.subtle.digest("SHA-256", u); return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, "0")).join(""); }
export async function lbRow(bytes, fileName, lmd) {
  const html = prepareLB(new TextDecoder().decode(bytes));
  const presets = Object.keys(NP_NAMES).filter(k => html.indexOf("\n " + k + ":{rfr:") >= 0 || html.indexOf(" " + k + ":{") >= 0);
  return { name: LB_KEY, kind: "lb", title: fileName, html, presets: presets.length ? presets : Object.keys(NP_NAMES), sha: await sha256hex(bytes), lmd: lmd || new Date().toISOString() };
}
