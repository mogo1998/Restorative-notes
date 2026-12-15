// Second part of the Letter Builder connector: keeps the new patient form simple inside the app.
// - Your name comes from the app (Settings > Your details); the form's own clinician, site and clinic boxes are hidden.
// - Sections open one at a time; questions and options that do not fit the referral stay out of sight
//   until asked for ("More questions"), unless already answered.
// - Quiet suggestions, each labelled "Suggestion, please confirm", with the rule and its source: advice that
//   follows from findings (plan items), and the BSP 2019 periodontal diagnosis flowchart. Nothing is added
//   to the note until it is tapped, and the result can be changed like any other choice.
// Written as String.raw so it is copied into the page as is: no backticks and no "${" inside.
export const SMART = String.raw`
/* ---------- Restorative Notes: simple view and suggestions ---------- */
var RN={age:null,all:{},sugOff:false};
var RN_CSS2=":root[data-rn] #mebar,:root[data-rn] #clinicbox label.field:has(#f-clinicName),:root[data-rn] #clinicbox label.field:has(#f-date),:root[data-rn] #vswitch,:root[data-rn] #tplWrap,:root[data-rn] #pgKick{display:none!important}"+
 ":root[data-rn] .rn-off,:root[data-rn]:not(.rn-rail) #rail{display:none!important}"+
 ":root[data-rn] .rn-more{background:none;border:0;color:var(--accent);font:inherit;font-size:15px;padding:6px 0;text-decoration:underline;cursor:pointer;align-self:flex-start;min-height:36px}"+
 ":root[data-rn] .rn-sug{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;margin:2px 0 6px;font-size:14px;color:var(--muted)}"+
 ":root[data-rn] .rn-sug .rn-tag{font-size:12px;font-weight:650;letter-spacing:.02em;text-transform:uppercase;color:var(--flag);background:var(--flag-bg);border-radius:6px;padding:2px 6px}"+
 ":root[data-rn] .rn-sug button.rn-add{border:1px dashed var(--accent);background:transparent;color:var(--ink);border-radius:999px;padding:6px 12px;font:inherit;font-size:15px;min-height:38px;cursor:pointer}"+
 ":root[data-rn] .rn-why{flex-basis:100%;font-size:13px;color:var(--muted);margin:0}"+
 ":root[data-rn] .rn-in{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:14px;color:var(--muted)}"+
 ":root[data-rn] .rn-in input{width:76px;min-height:38px;font-size:16px}";
(function(){var st=document.createElement("style");st.textContent=RN_CSS2;document.head.appendChild(st);})();

/* ----- who you are: from the app ----- */
function rnMe(info){if(!info)return;if(typeof info.age==="number")RN.age=info.age;
 if(info.clinician!==undefined&&info.clinician!==S.clinician){S.clinician=info.clinician;S.noteClin="";}
 S.clinicName="";}

/* ----- relevance: which questions and options fit this referral ----- */
function rfrHas(){var a=[].slice.call(arguments);return S.rfr.some(function(x){return a.indexOf(x)>=0;});}
function filled(k){var v=S[k];return Array.isArray(v)?v.length>0:v!==""&&v!==false&&v!=null;}
/* fields: [section, key, relevant()] */
var RN_FIELDS=[
 ["dental","sugar",function(){return rfrHas("wear","failing","missing","denture","hnc","hypo","dev")||S.cariesQ==="present";}],
 ["dental","acid",function(){return rfrHas("wear")||S.pc.indexOf("sens")>=0;}],
 ["dental","para",function(){return rfrHas("wear","failing","missing","impl","trauma","endo","denture");}],
 ["dental","hyg",function(){return rfrHas("perio","impl");}],
 ["social","stress",function(){return rfrHas("perio","wear");}]
];
/* options: [section, key, relevant(id)]; chosen ones always show */
var DISC={perio:["perio"],endo:["endo"],space:["missing","denture","hypo","dev"],wear:["wear"],impl:["missing","impl","hypo","dev"],hnc:["hnc"],unrest:["endo","failing","trauma"],none:null};
var GRP={Prevention:null,Periodontal:["perio","impl"],Endodontic:["endo","trauma","failing"],Restorative:["wear","failing","trauma","endo","dev"],Prosthodontic:["missing","denture","hypo","dev"],Surgical:["missing","impl","hnc","perio","endo"]};
var RN_OPTS=[
 ["details","rfr",function(id){return S.rfr.length===0;}],
 ["history","mh",function(id){return S.mh.indexOf("nkmh")<0;}],
 ["disc","discTopic",function(id){var r=DISC[id];return !r||rfrHas.apply(null,r);}]
];
function rnHideField(sec,el){var f=el.closest(".field")||el.closest("label.field");if(!f||!sec.contains(f))return false;
 /* a .row holding only hidden fields is hidden too */
 f.classList.add("rn-off");var row=f.parentElement;if(row&&row.classList.contains("row")&&![].some.call(row.children,function(c){return !c.classList.contains("rn-off");}))row.classList.add("rn-off");return true;}
function rnTidy(id){var sec=document.getElementById("sec-"+id);if(!sec)return;var body=sec.querySelector(".body");if(!body)return;
 var old=body.querySelector(".rn-more");if(old)old.remove();
 if(RN.all[id])return;var hid=0;
 RN_FIELDS.forEach(function(r){if(r[0]!==id||r[2]()||filled(r[1]))return;var el=body.querySelector('[data-k="'+r[1]+'"],[data-t="'+r[1]+'"]');if(el&&rnHideField(body,el))hid++;});
 RN_OPTS.forEach(function(r){if(r[0]!==id)return;body.querySelectorAll('button.chip[data-k="'+r[1]+'"]').forEach(function(b){if(b.getAttribute("aria-pressed")==="true"||r[2](b.dataset.id))return;b.classList.add("rn-off");hid++;});});
 if(id==="plan")body.querySelectorAll("details.pgrp[data-pg-grp]").forEach(function(d){var g=d.dataset.pgGrp,r=GRP[g];if(r===undefined||!r||rfrHas.apply(null,r)||d.querySelector('[aria-pressed="true"]'))return;d.classList.add("rn-off");hid++;});
 if(hid){var b=document.createElement("button");b.type="button";b.className="rn-more";b.dataset.rnmore=id;b.textContent=id==="details"?"Other reasons for referral":id==="history"?"Other conditions":id==="plan"?"Other treatment groups":"More questions";body.appendChild(b);}
}

/* ----- suggestions that follow from findings (rules listed for Jay to approve) ----- */
var DBOH="Delivering better oral health (OHID, 4th ed. 2021)",S3="BSP S3 treatment guideline (West et al., Br Dent J 2021)",BPEG="BSP BPE guidelines (2019)";
var RN_ADV=[
 {when:function(){return S.sugar==="mod"||S.sugar==="high";},plan:["diet","ohi"],why:"Sugar intake moderate or high",src:DBOH+", diet and caries chapters"},
 {when:function(){return S.acid==="mod"||S.acid==="high";},plan:["diet","ohi"],why:"Acid intake moderate or high",src:DBOH+", erosive tooth wear chapter"},
 {when:function(){return S.smoke==="cur";},plan:["smoke"],why:"Current smoker",src:DBOH+", tobacco chapter; "+S3+", step 1"},
 {when:function(){return S.alcohol==="above";},plan:["alcohol"],why:"Alcohol above guidelines",src:DBOH+", alcohol chapter"},
 {when:function(){return S.mh.indexOf("dmp")>=0;},plan:["dm"],why:"Diabetes, poorly controlled",src:S3+", step 1 (risk factor control)"},
 {when:function(){return S.plaque==="fair"||S.plaque==="sub";},plan:["ohi"],why:"Plaque control fair or suboptimal",src:S3+", step 1"},
 {when:function(){var h=bpeMax();return h&&h.m>=1&&h.m<=2;},plan:["ohi"],why:"Highest BPE code 1 or 2",src:BPEG},
 {when:function(){var h=bpeMax();return (h&&h.m>=3)||S.perio==="perio";},plan:["ohi","nspt"],why:"BPE 3 or 4, or periodontitis",src:BPEG+"; "+S3},
 {when:function(){return S.cariesQ==="present"||rfrHas("hnc");},plan:["fl"],why:"Caries present, or cancer treatment planned (higher caries risk)",src:DBOH+", caries chapter (adults at higher risk)"},
 {when:function(){return S.pc.indexOf("sens")>=0;},plan:["desens"],why:"Sensitivity reported",src:"Your rule (no guideline cited): please confirm"},
 {when:function(){return S.para.indexOf("brux")>=0||S.para.indexOf("clench")>=0;},plan:["splint"],why:"Bruxism or clenching",src:"Your rule (no guideline cited): please confirm"}
];
function rnAdvice(){var out={},why={};if(!S.visit)return [];
 RN_ADV.forEach(function(r){try{if(!r.when())return;}catch(e){return;}r.plan.forEach(function(p){if(S.plan.some(function(x){return x.id===p;})||(S.rnNo||[]).indexOf(p)>=0)return;out[p]=1;(why[p]=why[p]||[]).push(r.why+" ("+r.src+")");});});
 return Object.keys(out).map(function(p){return {id:p,label:byId("plan",p).label,why:why[p]};});}
function rnPlanSug(){var sec=document.getElementById("sec-plan");if(!sec)return;var body=sec.querySelector(".body");if(!body)return;
 var o=body.querySelector(".rn-sug");if(o)o.remove();var a=rnAdvice();if(!a.length)return;
 var d=document.createElement("div");d.className="rn-sug";
 d.innerHTML='<span class="rn-tag">Suggestion, please confirm</span>'+a.map(function(x){return '<button type="button" class="rn-add" data-rnplan="'+x.id+'" title="'+esc(x.why.join("; "))+'">+ '+esc(x.label)+"</button>";}).join("")+
  '<button type="button" class="rn-more" data-rnwhy="1">Why?</button><p class="rn-why" hidden>'+a.map(function(x){return "<b>"+esc(x.label)+"</b>: "+esc(x.why.join("; "));}).join("<br>")+"</p>";
 body.insertBefore(d,body.firstChild);}

/* ----- BSP 2019 periodontal diagnosis flowchart (Dietrich et al., Br Dent J 2019;226:16-22) ----- */
function num(v){var n=parseFloat(v);return isFinite(n)?n:null;}
function rnPerio(){var r={},why=[],need=[];var bl=num(S.blPct),bop=num(S.rnBop),ppd=num(S.rnPpd);
 if(S.perio==="perio"){
  if(bl!==null&&bl<15){r.stage="I";why.push("Stage I: bone loss "+bl+"% at worst site is under 15%");}
  else if(S.blLevel){r.stage={cor:"II",mid:"III",api:"IV"}[S.blLevel];why.push("Stage "+r.stage+": bone loss at worst site in the "+{cor:"coronal",mid:"middle",api:"apical"}[S.blLevel]+" third of the root"+(r.stage==="IV"?"":" (Stage IV can also be given case by case where teeth were lost to periodontitis)"));}
  else need.push("bone level at worst site (Radiographic)");
  if(bl!==null&&RN.age){var q=bl/RN.age;r.grade=q<0.5?"A":q<=1?"B":"C";why.push("Grade "+r.grade+": "+bl+"% ÷ age "+RN.age+" = "+q.toFixed(2)+" (A under 0.5, B 0.5 to 1.0, C over 1.0)");}
  else need.push(bl===null?"bone loss % (Radiographic)":"date of birth (app)");
  if(S.blExt){r.extent=S.blExt;why.push("Extent: "+(S.blExt==="gen"?"generalised (more than 30% of teeth)":"localised (up to 30% of teeth)")+", from Radiographic");}
  if(ppd!==null&&(ppd>=5||S.rnBop4==="y")){r.stab="unstable";why.push("Currently unstable: "+(ppd>=5?"PPD "+ppd+" mm (5 mm or more)":"bleeding at 4 mm sites"));}
  else if(ppd!==null&&ppd<=4&&S.rnBop4==="n"&&bop!==null){r.stab=bop<10?"stable":"remission";why.push(bop<10?"Currently stable: BoP "+bop+"% (under 10%), PPD 4 mm or less, no BoP at 4 mm sites":"Currently in remission: BoP "+bop+"% (10% or more), PPD 4 mm or less, no BoP at 4 mm sites");}
  else need.push("BoP %, deepest PPD and BoP at 4 mm sites (for current status)");
 } else if(S.perio==="ging"||S.perio==="health"||!S.perio){var h=bpeMax();
  if(bop!==null&&h&&h.m<=2){if(bop<10){r.perio="health";why.push("Periodontal health: BoP "+bop+"% (under 10%), BPE 0 to 2; only if there is no attachment or bone loss");}
   else{r.perio="ging";r.gingExt=bop<=30?"loc":"gen";why.push((bop<=30?"Localised":"Generalised")+" gingivitis: BoP "+bop+"% ("+(bop<=30?"10 to 30%":"over 30%")+"); only if there is no attachment or bone loss");}}
 }
 return {r:r,why:why,need:need};}
function rnPerioBox(){var sec=document.getElementById("sec-bpe");if(!sec)return;var body=sec.querySelector(".body");if(!body)return;
 var o=body.querySelector(".rn-pbox");if(o)o.remove();var h=bpeMax();
 var show=S.perio==="perio"||((S.perio==="ging"||S.perio==="health"||(h&&h.m<=2))&&h);if(!show)return;
 var p=rnPerio(),keys=Object.keys(p.r).filter(function(k){return S[k]!==p.r[k];});
 var d=document.createElement("div");d.className="rn-pbox";
 var inp='<div class="rn-in"><label>BoP % <input type="number" min="0" max="100" data-rnv="rnBop" value="'+esc(S.rnBop||"")+'"></label>'+
  (S.perio==="perio"?'<label>Deepest PPD mm <input type="number" min="0" max="15" step="0.5" data-rnv="rnPpd" value="'+esc(S.rnPpd||"")+'"></label><span>BoP at 4 mm sites</span><button type="button" class="chip" data-rnb="y" aria-pressed="'+(S.rnBop4==="y")+'">Yes</button><button type="button" class="chip" data-rnb="n" aria-pressed="'+(S.rnBop4==="n")+'">No</button>':"")+"</div>";
 var lab={stage:"Stage",grade:"Grade",extent:"",stab:"",perio:"",gingExt:""};
 var sug=keys.length?'<div class="rn-sug"><span class="rn-tag">Suggestion, please confirm</span><button type="button" class="rn-add" data-rnperio="1">'+esc(keys.map(function(k){var v=p.r[k];return k==="stage"||k==="grade"?lab[k]+" "+v:byId(k==="gingExt"?"gingExt":k,v).label;}).join(" · "))+' – use</button><button type="button" class="rn-more" data-rnwhy="1">Why?</button><p class="rn-why" hidden>'+p.why.map(esc).join("<br>")+"<br>Source: BSP implementation of the 2017 classification (Dietrich et al., Br Dent J 2019). Check against your own assessment.</p></div>":
  (p.need.length&&S.perio==="perio"?'<p class="rn-why">For a suggested stage, grade and status, add: '+esc(p.need.join("; "))+".</p>":"");
 d.innerHTML=inp+sug;
 var anchor=body.querySelector("#sec-bpe .hint:last-of-type")||null;body.appendChild(d);}

/* ----- wiring ----- */
function rnAfter(id){if(id){rnTidy(id);if(id==="plan")rnPlanSug();if(id==="bpe")rnPerioBox();return;}
 document.querySelectorAll("#form details.sec").forEach(function(d){rnTidy(d.id.slice(4));});rnPlanSug();rnPerioBox();
 var f=document.getElementById("form");if(f&&S.visit&&!f.querySelector("[data-rnrail]")){var x=document.createElement("button");x.type="button";x.className="rn-more";x.dataset.rnrail="1";x.textContent=document.documentElement.classList.contains("rn-rail")?"Hide the section list":"Add or remove sections";f.appendChild(x);}}
var __rnBuild=buildForm;buildForm=function(){__rnBuild.apply(this,arguments);try{rnAfter();}catch(e){}};
var __rnRefresh=refreshSection;refreshSection=function(id){__rnRefresh.apply(this,arguments);try{rnAfter(id);}catch(e){}};
var __rnRender2=render;render=function(){__rnRender2.apply(this,arguments);try{rnPlanSug();}catch(e){}};
document.addEventListener("click",function(e){var t=e.target;var stop=function(){e.stopPropagation();e.preventDefault();};
 var rl=t.closest("[data-rnrail]");if(rl){stop();var on=document.documentElement.classList.toggle("rn-rail");rl.textContent=on?"Hide the section list":"Add or remove sections";if(on){var rr=document.getElementById("rail");if(rr)rr.scrollIntoView({block:"start"});}return;}
 var m=t.closest("[data-rnmore]");if(m){stop();RN.all[m.dataset.rnmore]=true;refreshSection(m.dataset.rnmore);return;}
 var w=t.closest("[data-rnwhy]");if(w){var p=w.parentElement.querySelector(".rn-why");stop();if(p)p.hidden=!p.hidden;return;}
 var a=t.closest("[data-rnplan]");if(a){stop();var id=a.dataset.rnplan;if(!S.plan.some(function(x){return x.id===id;}))S.plan.push(P_(id));refreshSection("plan");render();return;}
 var b=t.closest("[data-rnb]");if(b){stop();S.rnBop4=S.rnBop4===b.dataset.rnb?"":b.dataset.rnb;refreshSection("bpe");render();return;}
 var q=t.closest("[data-rnperio]");if(q){stop();var r=rnPerio().r;Object.keys(r).forEach(function(k){S[k]=r[k];});buildForm();render();return;}
},true);
document.addEventListener("change",function(e){var el=e.target;if(el.dataset&&el.dataset.rnv){S[el.dataset.rnv]=el.value;refreshSection("bpe");render();}},true);
document.addEventListener("input",function(e){var el=e.target;if(el.dataset&&el.dataset.rnv){S[el.dataset.rnv]=el.value;e.stopImmediatePropagation();}},true);
/* sections: on a new note only the first two are open; the rest show a one-line summary until tapped */
var __rnStart=window.__RLB.start;window.__RLB.start=function(preset,vals){SECIDS.concat(["details"]).forEach(function(k){openState[k]=(k==="details"||k==="pc");});RN.all={};__rnStart.apply(this,arguments);S.clinicName="";};
var __rnSet=window.__RLB.setState;window.__RLB.setState=function(st){SECIDS.concat(["details"]).forEach(function(k){openState[k]=false;});RN.all={};__rnSet.apply(this,arguments);};
window.__RLB.setInfo=function(info){rnMe(info);buildForm();render();};
`;
