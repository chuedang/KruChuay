const CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycbzw7PEyNTqMfdDe_2TnFEQLnpquxdilJpqvmag1j4eotO_dg91XZz61hXwvS4DE1QDY/exec"
};

const SLOT_MIN = 36; // จำนวนช่องว่างเริ่มต้นเมื่อยังไม่มีหัวคะแนน (18 สัปดาห์ x 2 คาบ) — ถ้ามีหัวแล้วจะคำนวณจาก slotTarget()
const WEEKDAYS = ["อา","จ","อ","พ","พฤ","ศ","ส"];

const state = {
  weights: { default:{ workm:15, behm:5, mid:20, workf:25, behf:5, fin:30 }, bySubject:{} },   // สัดส่วนคะแนน — มาจาก Apps Script (SCORE_WEIGHTS) ไม่เก็บในเครื่อง
  students: [], scores: [], activities: [], attendance: [], teaching: [], config: [], examRows: [], examSetup: [], examKeyRows: [], blocked: [], hrDocs: [], hrOrders: [], hrSetup: [], hrTable: [], hrSubjects: [],
  examUi: { mc:"", es:"", fb:"", wmc:"", wes:"", vals:new Map(), dirty:false },
  attend: { room:"", subject:"", date:"", rows:[] },
  score: { tab:"beh", room:"", subject:"", headers:[], editingDate:null, pickCell:null, pending:new Map(), warned:false, scrolled:false },
  examSets: []
};
const EXAM_QN = 20;   // จำนวนข้อสูงสุดต่อชุดข้อสอบ — ต้องตรงกับ EXAM_KEY_QN ฝั่ง GS.txt เสมอ

const qs = (s, r=document) => r.querySelector(s);
const qsa = (s, r=document) => Array.from(r.querySelectorAll(s));
const _reduceMotion = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
const toISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const todayISO = () => toISO(new Date());

/* ค้นหาชื่อนักเรียน (ตารางคะแนน + งานค้าง) — ล้างคำค้นอัตโนมัติเมื่อเปลี่ยนห้อง/วิชา */
const stuSearch = { score:{ q:"", key:"" }, pend:{ q:"", key:"" } };
const normQ = s => String(s==null ? "" : s).trim().toLowerCase();
const matchStudent = (st, q) => { q = normQ(q); return !q || normQ(st.label).includes(q) || normQ(st.no)===q; };
function syncSearchBox(kind){
  const inp = qs(kind==="score" ? "#scoreSearch" : "#pendSearch");
  if(inp && inp.parentElement) inp.parentElement.classList.toggle("has-q", !!stuSearch[kind].q);
}
function stuSearchQ(kind){
  const s = stuSearch[kind], k = `${state.score.room}|${state.score.subject}`;
  if(s.key!==k){
    s.key = k; s.q = "";
    const inp = qs(kind==="score" ? "#scoreSearch" : "#pendSearch"); if(inp) inp.value = "";
    syncSearchBox(kind);
  }
  return s.q;
}
const isValidDate = t => /^\d{4}-\d{2}-\d{2}$/.test(t);
/* รับได้เฉพาะ yyyy-mm-dd หรือ ISO จาก Google Sheet (yyyy-mm-ddT...) นอกนั้นคืน "" (ไม่ใช่วันที่) */
const dateKey = v => {
  const t = String(v ?? "");
  if(isValidDate(t)) return t;
  if(/^\d{4}-\d{2}-\d{2}T/.test(t)){ const d = new Date(t); if(!isNaN(d)) return toISO(d); }
  return "";
};
const fmtShort = iso => { if(!isValidDate(iso)) return "?"; const d=new Date(iso+"T00:00:00"); return `${d.getDate()} ${TH_MON[d.getMonth()]}`; };   // 1 ธ.ค. (แสดงผลอย่างเดียว ค่าที่บันทึกยังเป็น yyyy-mm-dd)
const fmtWd = iso => isValidDate(iso) ? WEEKDAYS[new Date(iso+"T00:00:00").getDay()] : "";
const sameStr = (x, y) => String(x ?? "").trim() === String(y ?? "").trim();
/* เทียบข้อความแบบทนทาน: ตัดช่องว่าง/อักขระล่องหนที่มักติดมาจากชีท */
const normKey = v => String(v ?? "").replace(/[\s\u200b-\u200d\u2060\ufeff]/g, "").toLowerCase();
const sameLv = (x, y) => normKey(x) === normKey(y);
/* อ่านค่าจากแถวชีทโดยไม่สนช่องว่างในชื่อหัวคอลัมน์ (เช่น "ระดับชั้น " ที่มีเว้นวรรคท้าย) */
function rget(r, name){
  if(!r) return "";
  if(name in r) return r[name];
  const n = normKey(name);
  for(const k in r){ if(normKey(k) === n) return r[k]; }
  return "";
}
const esc = v => String(v ?? "").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
const TH_MON = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const fmtThShort = iso => { if(!isValidDate(iso)) return "?"; const d=new Date(iso+"T00:00:00"); return `${d.getDate()} ${TH_MON[d.getMonth()]}`; };   // 2/10 → 2 ต.ค.
/* ปีที่แสดงบนจอ: true = พ.ศ. (1 ธ.ค. 2569) · false = ค.ศ. (1 ธ.ค. 2026) — แก้ที่เดียว มีผลทุกหน้า (ค่าที่บันทึกลงชีทไม่เปลี่ยน) */
const DATE_BE = true;
const showYear_ = y => DATE_BE ? Number(y) + 543 : Number(y);
const fmtLong = iso => { if(!isValidDate(iso)) return "?"; const d=new Date(iso+"T00:00:00"); return `${d.getDate()} ${TH_MON[d.getMonth()]} ${showYear_(d.getFullYear())}`; };   // 1 ธ.ค. 2569
const fmtToday = () => fmtLong(toISO(new Date()));
/* เลขที่นักเรียน แสดงหน้าชื่อ */
const snum = no => (no===undefined||no===null||no==="") ? "" : `<b class="sn">${esc(no)}</b>`;
const numOrNull = v => (v===""||v==null||isNaN(Number(v))) ? null : Number(v);

/* ================= ภาคเรียน / ประเภท (จำไว้ใน localStorage) ================= */
const TYPES = ["กลางภาค","ปลายภาค"];
const TK = { "กลางภาค":"m", "ปลายภาค":"f" };
const PERIOD_KEY = "kc_period";
const period = (()=>{
  try{ const p = JSON.parse(localStorage.getItem(PERIOD_KEY)); if(p && ["1","2"].includes(String(p.term)) && TYPES.includes(p.type)) return { term:String(p.term), type:p.type }; }catch(e){}
  return { term:"", type:"" };   // ยังไม่เคยเลือก (หรือล้างแคช) → ต้องเลือกที่หน้าแรกก่อนใช้งาน
})();
const periodReady = () => ["1","2"].includes(period.term) && TYPES.includes(period.type);

/* ================= ตรวจข้อสอบ (เก็บในเครื่องด้วย localStorage — เฉลย+ชื่อชุด สำรองขึ้นชีท ExamKey ด้วย) =================
   ชุดข้อสอบแต่ละชุด: { id, name, term, level, subject, answerKey:{ "1":"ก", ... }, students:{ "7":{score,total,headerImage,scannedAt}, ... } }
   answerKey/name/term/level/subject สำรองขึ้นชีท ExamKey (ผ่าน saveExamKey) ทุกครั้งที่สร้าง/แก้เฉลย เผื่อเปิดจากเครื่องอื่นหรือ localStorage หาย
   students (คะแนนที่สแกนได้ + รูปหัวกระดาษ) ยังเก็บในเครื่องอย่างเดียวเหมือนเดิม ยังไม่ขึ้นชีท */
const EXAM_SETS_KEY = "kc_examsets";
const EXAM_LETTERS = ["ก","ข","ค","ง"];
function loadExamSets(){
  try{ const a = JSON.parse(localStorage.getItem(EXAM_SETS_KEY)); if(Array.isArray(a)) return a; }catch(e){}
  return [];
}
function saveExamSets(){ try{ localStorage.setItem(EXAM_SETS_KEY, JSON.stringify(state.examSets)); }catch(e){} }
state.examSets = loadExamSets();
let currentExamId = null;
const currentExamSet = () => state.examSets.find(s=>s.id===currentExamId);
/* ดึงชุดข้อสอบ (เฉลย+ห้อง+วิชา) ที่มีในชีท ExamKey แต่ยังไม่มีในเครื่องนี้ (เช่น สร้างไว้จากเครื่องอื่น) มาเพิ่มให้
   ของในเครื่องที่มีอยู่แล้วถือเป็นตัวหลัก (ไม่ทับ) เพื่อไม่ให้ข้อมูลที่กำลังแก้ไขอยู่หายไปโดยไม่ตั้งใจ */
function syncExamKeysFromSheet(){
  const rows = state.examKeyRows || [];
  let added = false;
  rows.forEach(r=>{
    const id = String(r["รหัสชุด"]||"").trim();
    if(!id || state.examSets.some(s=>s.id===id)) return;
    const answerKey = {};
    for(let i=1;i<=EXAM_QN;i++){
      const v = String(r["ข้อ"+i] ?? "").trim();
      if(v) answerKey[i] = v;
    }
    state.examSets.push({
      id, name: String(r["ชื่อชุดข้อสอบ"]||"").trim(),
      term: String(r["ภาคเรียนที่"]||"").trim(), level: String(r["ระดับชั้น"]||"").trim(), subject: String(r["รายวิชา"]||"").trim(),
      answerKey, students:{}
    });
    added = true;
  });
  if(added) saveExamSets();
}
/* แถวในชีทที่อยู่ในภาคเรียน+ประเภทที่เลือกอยู่ (แถวเก่าที่ช่อง ภาคเรียนที่/ประเภท ว่าง จะไม่ตรง) */
const inPeriod = r => sameStr(rget(r,"ภาคเรียนที่"), period.term) && sameStr(r["ประเภท"], period.type);
const scoreUnsaved = () => state.score.pending.size + (state.examUi.dirty ? 1 : 0);

function renderPeriodBars(){
  qsa(".period-bar").forEach(el=>{
    const mode = el.dataset.mode || "full";
    const termOnly = mode==="term" || mode==="lock-term";   // ไม่แยกกลางภาค/ปลายภาค (เช่น สรุปการมาเรียน — เก็บข้อมูลเป็นรายภาคเรียนเท่านั้น)
    const isHome = mode==="home";            // ตัวเลือกภาคเรียนมีที่เดียวคือหน้าแรก — ทุกหน้าอื่นแสดงเป็นป้ายอ่านอย่างเดียว
    const locked = !isHome;
    const ready = periodReady();
    el.dataset.type = (termOnly || !ready) ? "" : period.type;
    el.classList.toggle("pb-unset", isHome && !ready);
    el.dataset.term = ready ? period.term : "";   // ใช้เปลี่ยนสีตามภาคเรียน (ภาค 1 / ภาค 2)
    const now = !ready ? "ยังไม่ได้เลือก" : termOnly ? `ภาคเรียนที่ ${period.term}` : `ภาคเรียนที่ ${period.term} · ${period.type}`;
    const key = mode + "|" + TYPES.join(",");
    /* โครงปุ่มเดิมอยู่แล้ว → แค่สลับสถานะ .on กับเปลี่ยนข้อความ เพื่อให้ transition/สีไหลได้ (ไม่สร้างปุ่มใหม่ให้กระพริบ) */
    if(el._pbKey === key && el.querySelector(".pb-now")){
      qsa("[data-term]", el).forEach(b=> b.classList.toggle("on", b.dataset.term===period.term));
      qsa("[data-type]", el).forEach(b=> b.classList.toggle("on", b.dataset.type===period.type));
      const nowEl = el.querySelector(".pb-now");
      if(nowEl.textContent !== now){
        nowEl.textContent = now;
        nowEl.classList.remove("pb-tick"); void nowEl.offsetWidth; nowEl.classList.add("pb-tick");
      }
      return;
    }
    el._pbKey = key;
    const termBtns = ["1","2"].map(n=>`<button type="button" data-term="${n}" class="${period.term===n?"on":""}">${n}</button>`).join("");
    const typeBtns = TYPES.map(x=>`<button type="button" data-type="${x}" class="${period.type===x?"on":""}">${x}</button>`).join("");
    el.innerHTML = `<div class="pb-head"><span class="pb-lbl">${isHome ? "📌 เลือกภาคเรียนที่จะทำงาน (จำไว้ให้ ใช้ทุกหน้า)" : "📌 กำลังทำงานกับ"}</span><b class="pb-now">${now}</b></div>` +
      (locked ? "" :
        `<div class="pb-ctl"><div class="pb-seg pb-term"><em>ภาคเรียนที่</em>${termBtns}</div>` +
        (termOnly ? "" : `<div class="pb-seg pb-type">${typeBtns}</div>`) + `</div>`);
  });
}
function setPeriod(patch){
  const next = { ...period, ...patch };
  if(next.term===period.term && next.type===period.type) return;
  if(qs("#view-scores-table").classList.contains("active") && scoreUnsaved()>0){
    toast("มีคะแนนที่ยังไม่ได้บันทึก — กดบันทึกก่อนเปลี่ยนภาคเรียน/ประเภทครับ"); return;
  }
  if((qs("#view-hr-docs").classList.contains("active") && hrdDirty()) || (qs("#view-hr-order").classList.contains("active") && hroDirty()) || hrtDirty()){
    toast("มีข้อมูลที่ยังไม่ได้บันทึก — กดบันทึกก่อนเปลี่ยนภาคเรียนครับ"); return;
  }
  Object.assign(period, next);
  try{ localStorage.setItem(PERIOD_KEY, JSON.stringify(period)); }catch(e){}
  renderPeriodBars();
  onPeriodChanged();
}
document.addEventListener("click", e=>{
  const b = e.target.closest(".period-bar button"); if(!b) return;
  setPeriod(b.dataset.term ? { term:b.dataset.term } : { type:b.dataset.type });
});
function onPeriodChanged(){
  const act = id => qs("#"+id).classList.contains("active");
  if(act("view-scores-table")){
    state.score.scrolled = false; syncHeadersWithActivities(); loadExamUi(); renderScoreTable(); renderExam();
  }
  if(act("view-attend-report-setup")) updateRepSource();
  if(act("view-summary")) renderSummary();
  hrOnPeriodChanged();
  softSwap();
}
/* เนื้อหาที่วาดใหม่ตอนเปลี่ยนภาค/ประเภท: ให้จางเข้านุ่มๆ แทนที่จะเปลี่ยนวับ */
function softSwap(){
  if(_reduceMotion) return;
  const els = qsa(".view.active .score-scroll, .view.active .w-card, .view.active #examWrap, .view.active #sumStats, .view.active #examSetupBox");
  els.forEach(el=>{ el.classList.remove("soft-in"); void el.offsetWidth; el.classList.add("soft-in"); });
  setTimeout(()=> els.forEach(el=>el.classList.remove("soft-in")), 520);
}

function toast(msg){
  const t = qs("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(()=>t.classList.remove("show"), Math.min(9000, Math.max(2200, msg.length*70)));
}

const SAVING_TIPS = [
  "กำลังเชื่อมต่อ Google Sheet",
  "กำลังส่งข้อมูลอย่างปลอดภัย 🔒",
  "กำลังเขียนข้อมูลลงชีท ✍️",
  "ตรวจความถูกต้องอีกรอบ ✨",
  "ใกล้เสร็จแล้ว อดใจอีกนิด 🚀"
];
let _savingTimer = null, _savingStart = 0;
function showSaving(msg="กำลังบันทึกข้อมูล..."){
  const el = qs("#savingOverlay"), sub = qs("#savingSub");
  qs("#savingMsg").textContent = String(msg).replace(/[.…]+\s*$/, ""); /* จุดไข่ปลาเคลื่อนไหวด้วย CSS แทน */
  el.classList.add("active");
  if(!sub) return;
  clearInterval(_savingTimer); _savingStart = Date.now(); let i = 0;
  sub.textContent = SAVING_TIPS[0]; sub.classList.remove("swap");
  _savingTimer = setInterval(()=>{
    const slow = Date.now() - _savingStart > 12000;
    const next = slow ? "เน็ตช้านิดหน่อย รออีกสักครู่นะ 🙏" : SAVING_TIPS[Math.min(++i, SAVING_TIPS.length-1)];
    if(sub.textContent === next) return;
    sub.classList.add("swap");
    setTimeout(()=>{ sub.textContent = next; sub.classList.remove("swap"); }, 300);
  }, 2200);
}
function hideSaving(){ clearInterval(_savingTimer); qs("#savingOverlay").classList.remove("active"); }

/* ===== ลูกบอลเด้ง 3 ลูก (ย้ายมาจาก LoadingFX.balls ใน loading-fx.js) — ใช้กับหน้า "กำลังบันทึก" และ Splash =====
   lfxBalls(text, { color, textStyle, size:'sm' }) คืน HTML ใส่ innerHTML ได้เลย · CSS ฉีดเองครั้งเดียว */
const BALL_CSS = `
.lfx-loader{ --lfx-color:#fff; --lfx-d:20px; --lfx-h:44px; --lfx-t:1s;
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px; padding:10px 0; }
.lfx-loader.sm{ --lfx-d:14px; --lfx-h:30px; }
.lfx-balls{ display:flex; gap:20px; align-items:flex-end; }
.lfx-col{ position:relative; width:var(--lfx-d); height:calc(var(--lfx-h) + var(--lfx-d)); }
.lfx-ball{ position:absolute; left:0; bottom:0; width:100%; height:var(--lfx-d); border-radius:50%;
  background:var(--lfx-color); box-shadow:0 2px 8px rgba(0,0,0,.28), 0 0 0 1px rgba(0,0,0,.06);
  transform-origin:50% 100%; will-change:transform;
  animation:lfx-hop var(--lfx-t) infinite backwards; animation-delay:calc(var(--i) * .13s); }
.lfx-shadow{ position:absolute; left:0; right:0; bottom:-7px; height:6px; border-radius:50%;
  background:rgba(0,0,0,.35); filter:blur(1.5px);
  animation:lfx-shadow var(--lfx-t) infinite backwards; animation-delay:calc(var(--i) * .13s); }
.lfx-text{ font-size:14px; text-align:center; }
@keyframes lfx-hop{
  0%  { transform:translateY(0) scale(1.45,.6); animation-timing-function:cubic-bezier(.2,.75,.35,1); }
  46% { transform:translateY(calc(var(--lfx-h) * -1)) scale(1,1); animation-timing-function:cubic-bezier(.6,0,.85,.4); }
  90% { transform:translateY(0) scale(.9,1.12); animation-timing-function:cubic-bezier(.3,.6,.5,1); }
  100%{ transform:translateY(0) scale(1.45,.6); }
}
@keyframes lfx-shadow{
  0%  { transform:scale(1.35,1); opacity:.4;  animation-timing-function:cubic-bezier(.2,.75,.35,1); }
  46% { transform:scale(.45,.7); opacity:.12; animation-timing-function:cubic-bezier(.6,0,.85,.4); }
  90% { transform:scale(1,1);    opacity:.32; animation-timing-function:cubic-bezier(.3,.6,.5,1); }
  100%{ transform:scale(1.35,1); opacity:.4; }
}
@keyframes lfx-fade{ 0%,100%{ opacity:.35; } 50%{ opacity:1; } }
@media (prefers-reduced-motion:reduce){
  .lfx-ball{ animation:lfx-fade 1.2s ease-in-out infinite; animation-delay:calc(var(--i) * .2s); }
  .lfx-shadow{ display:none; }
}`;

function lfxInjectCss(){
  if(document.getElementById("lfxCss")) return;
  const el = document.createElement("style");
  el.id = "lfxCss"; el.textContent = BALL_CSS;
  (document.head || document.documentElement).appendChild(el);
}
function lfxBalls(text, opts){
  lfxInjectCss();
  opts = opts || {};
  const cols = [0,1,2].map(i => `<div class="lfx-col" style="--i:${i}"><i class="lfx-ball"></i><i class="lfx-shadow"></i></div>`).join("");
  return `<div class="lfx-loader${opts.size === "sm" ? " sm" : ""}" role="status" style="--lfx-color:${opts.color || "#fff"}">` +
           `<div class="lfx-balls">${cols}</div>` +
           (text ? `<div class="lfx-text" style="${opts.textStyle || ""}">${text}</div>` : "") +
         `</div>`;
}
(function initLoadingBalls(){
  const sb = qs("#savingBalls");
  if(sb) sb.innerHTML = `<div class="kc-ring" role="status" aria-label="กำลังโหลด"><i class="trk"></i><i class="arc"></i><b></b></div>`;
  const sp = qs("#splashLoading");
  if(sp) sp.innerHTML = `<span class="kc-ring sm" role="status"><i class="trk"></i><i class="arc"></i></span><span style="color:#fff;font-size:13px;letter-spacing:.3px">กำลังโหลดข้อมูล...</span>`;
})();

/* หน้าต่างยืนยันสวยๆ แทน confirm() ของเบราว์เซอร์ — คืน Promise<boolean>
   ใช้: if(await confirmDialog({title, message, stats:[{label,value,cls}], okText, danger:true})) {...} */
function confirmDialog({ title="ยืนยัน", message="", stats=[], okText="ตกลง", cancelText="ยกเลิก", icon="⚠️", danger=false } = {}){
  return new Promise(resolve=>{
    const m = qs("#modalConfirm"), ok = qs("#confirmOk"), no = qs("#confirmCancel");
    qs("#confirmIco").textContent = icon;
    qs("#confirmTitle").textContent = title;
    qs("#confirmMsg").innerHTML = esc(message).replace(/\n/g, "<br>");
    qs("#confirmStats").innerHTML = stats.map(s=>`<div class="cs ${s.cls||""}"><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join("");
    ok.textContent = okText; no.textContent = cancelText;
    m.classList.toggle("danger", !!danger);
    const done = v => { m.classList.remove("active"); ok.onclick = no.onclick = m.onclick = null; resolve(v); };
    ok.onclick = () => done(true);
    no.onclick = () => done(false);
    m.onclick = e => { if(e.target===m) done(false); };
    m.classList.add("active");
  });
}

/* เปลี่ยนหน้าแบบไหลต่อกัน: หน้าเก่าจางออกอยู่กับที่ ขณะหน้าใหม่เลื่อนเข้า (ปุ่มย้อนกลับ/หน้าแรก = ทิศย้อน) */
let _navBack = false, _navBackT = 0;
document.addEventListener("click", e=>{
  if(e.target.closest && e.target.closest(".back-btn")){ _navBack = true; clearTimeout(_navBackT); _navBackT = setTimeout(()=>{ _navBack = false; }, 700); }
}, true);
function _clearOut(v){
  v.classList.remove("v-out","nav-fwd","nav-back");
  ["left","top","width","height"].forEach(p=>v.style.removeProperty(p));
}
function showView(id){
  if(id !== "view-hr-seat" && document.body.classList.contains("hse-full")) hseSetFull(false);   // ออกจากหน้าจัดที่นั่งทางไหนก็ตาม → เลิกโหมดเต็มจอของผัง
  const prevActive = qs(".view.active");
  const next = qs("#"+id);
  if(prevActive && prevActive.id==="view-exam-scan" && id!=="view-exam-scan") stopExamScan();
  const back = _navBack || id==="view-home";
  const animate = !_reduceMotion && document.body.classList.contains("ready") && prevActive && prevActive!==next;
  qsa(".view.v-out").forEach(_clearOut);
  const rect = animate ? prevActive.getBoundingClientRect() : null;
  qsa(".view").forEach(v=>v.classList.remove("active"));
  next.classList.add("active");
  /* เข้าหน้าใหม่ทุกครั้งให้อยู่บนสุด (ไม่ค้างตำแหน่งเลื่อนของหน้าก่อน) */
  try{ window.scrollTo({ top:0, left:0, behavior:"instant" }); }catch(_){ window.scrollTo(0,0); }
  next.scrollTop = 0;
  if(animate){
    const dir = back ? "nav-back" : "nav-fwd";
    Object.assign(prevActive.style, { left:rect.left+"px", top:rect.top+"px", width:rect.width+"px", height:rect.height+"px" });
    prevActive.classList.add("v-out", dir);
    setTimeout(()=>{ if(!prevActive.classList.contains("active")) _clearOut(prevActive); }, 260);
    if(id!=="view-home"){
      next.classList.remove("v-in","nav-fwd","nav-back"); void next.offsetWidth;
      next.classList.add("v-in", dir);
      setTimeout(()=>next.classList.remove("v-in","nav-fwd","nav-back"), 520);
    }
  }
  if(id==="view-exam-scan") startExamScan();
}

async function apiGet(type, tries=4){
  /* Google ตอบหน้า error ("ไม่พบเพจ / ไดรฟ์ไม่สามารถเปิดไฟล์ได้ในเวลานี้") ได้เป็นพักๆ โดยเฉพาะตอน Apps Script เพิ่งตื่น (cold start)
     หรือเน็ตมือถือสะดุด — ลองใหม่อัตโนมัติ (รอเพิ่มทีละนิด) + ตัดการรอเกิน 30 วินาที แล้วค่อยแจ้ง error จริง */
  let lastErr;
  for(let i=0; i<tries; i++){
    const ctrl = (typeof AbortController!=="undefined") ? new AbortController() : null;
    const timer = ctrl ? setTimeout(()=>ctrl.abort(), 30000) : null;
    try{
      const res = await fetch(`${CONFIG.API_URL}?type=${type}&_=${Date.now()}`, { cache:"no-store", signal: ctrl ? ctrl.signal : undefined });
      const txt = await res.text();
      if(timer) clearTimeout(timer);
      try{ return JSON.parse(txt); }
      catch(e){
        /* Apps Script ตอบเป็นหน้าเว็บ (หน้า error / ขอสิทธิ์ / ล็อกอิน) → ดึงข้อความในหน้านั้นมาบอกผู้ใช้ */
        const title = ((txt.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "").trim();
        const body = txt.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<title>[\s\S]*?<\/title>/gi, " ")
          .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 260);
        const err = new Error("SERVER_HTML");
        err.detail = [title, body].filter(Boolean).join(" | ");
        throw err;
      }
    }catch(err){
      if(timer) clearTimeout(timer);
      lastErr = err;
      if(i < tries-1) await new Promise(r=>setTimeout(r, 1200*(i+1)));
    }
  }
  throw lastErr;
}
const GS_REQUIRED = "v19";
const sleep = ms => new Promise(r=>setTimeout(r, ms));
async function apiPost(payload, tries=3){
  if(state.gsOld) return { success:false, message:"Apps Script ที่เชื่อมอยู่ยังเป็นเวอร์ชันเก่า (ไม่รองรับภาคเรียน/ประเภท) — Deploy โค้ด GS.txt ล่าสุด แล้วใส่ลิงก์ใน CONFIG.API_URL ของ script.js จากนั้นรีเฟรชแบบล้างแคช" };
  for(let i=0; i<tries; i++){
    try{
      const res = await fetch(CONFIG.API_URL, {
        method:"POST",
        headers:{"Content-Type":"text/plain;charset=utf-8"},
        body: JSON.stringify(payload)
      });
      return await res.json();
    }catch(err){
      // เน็ตมือถือหลุดกลางทางบ่อย ทั้งที่ Apps Script มักบันทึกสำเร็จไปแล้วฝั่งหลังบ้าน (ทุกคำสั่งเขียนเป็นแบบ upsert
      // จึงส่งซ้ำได้อย่างปลอดภัย ไม่สร้างแถวซ้ำ) — ลองใหม่อัตโนมัติก่อนแจ้งว่าไม่สำเร็จ
      if(i < tries-1){ await sleep(1000 * (i+1)); continue; }
      return { success:false, network:true, message:"เชื่อมต่อชีทไม่สำเร็จ (ตรวจเน็ต หรือ Deploy Apps Script เป็นเวอร์ชันใหม่แล้วหรือยัง) — ข้อมูลอาจบันทึกไปแล้วฝั่งหลังบ้าน ลองกดรีเฟรชดูอีกครั้งก่อนบันทึกซ้ำ" };
    }
  }
}

/* ถ้ามี error ที่ไม่คาดคิด ให้บอกผู้ใช้ และปิดหน้าจอ "กำลังบันทึก" ไม่ให้ค้าง */
window.addEventListener("error", e=>{ hideSaving(); toast("เกิดข้อผิดพลาด: " + (e.message || "ไม่ทราบสาเหตุ") + " (ลองรีเฟรชแบบล้างแคช)"); });
window.addEventListener("unhandledrejection", e=>{ hideSaving(); toast("เกิดข้อผิดพลาด: " + ((e.reason && e.reason.message) || e.reason || "ไม่ทราบสาเหตุ")); });

/* โหลดข้อมูลจาก Google Sheet "เฉพาะส่วนที่ต้องใช้" — ส่ง only=... ไปให้ Apps Script อ่านเฉพาะชีทเหล่านั้น (ไม่อ่านทุกชีทอีกแล้ว)
   loadAll()              = ชุดหลักตอนเปิดแอป (CORE_PARTS)
   loadAll(["scores"])    = โหลดเฉพาะคะแนน ส่วนอื่นใน state คงเดิม
   ชื่อส่วนที่ใช้ได้: config students activities attendance scores exam examSetup examKey blocked hrDocs hrOrders hrSetup
   (ไม่มี teaching เพราะหน้าเว็บไม่เคยอ่านค่าจากชีทหลังการสอน — มีแต่เขียน) */
const CORE_PARTS = ["config","students","activities","attendance","scores","exam","examSetup"];
const HR_PARTS = ["hrDocs","hrOrders","hrSetup"];
const STATE_KEY = { config:"config", students:"students", activities:"activities", attendance:"attendance", scores:"scores", exam:"examRows", examSetup:"examSetup",
  examKey:"examKeyRows", blocked:"blocked", hrDocs:"hrDocs", hrOrders:"hrOrders", hrSetup:"hrSetup", hrTable:"hrTable", hrSubjects:"hrSubjects" };
const loadedParts = new Set();
async function loadAll(parts){
  const want = (Array.isArray(parts) && parts.length) ? parts : CORE_PARTS;
  try{
    const data = await apiGet("all&only=" + want.join(","));
    state.loadErr = "";
    state.gsOld = (data.gsVersion !== GS_REQUIRED);   // Deploy เก่า/คนละลิงก์ = บล็อกการบันทึก กันข้อมูลเข้าชีทผิดรูปแบบ
    if(state.gsOld) toast("Apps Script ยังเป็นเวอร์ชันเก่า — ต้อง Deploy GS.txt ล่าสุดและใช้ลิงก์ใหม่ก่อนบันทึกครับ");
    if(want.includes("config")) state.cfgMsg = (data && data.config && !Array.isArray(data.config)) ? String(data.config.message || "ชีท Config อ่านไม่ได้") : "";
    want.forEach(k=>{
      const v = data[k];
      state[STATE_KEY[k]] = Array.isArray(v) ? v : [];
      if(Array.isArray(v)) loadedParts.add(k);
    });
    if(data && data.weights && data.weights.default) state.weights = { default:data.weights.default, bySubject:data.weights.bySubject || {} };
    if(want.includes("examKey")) syncExamKeysFromSheet();
  }catch(err){
    state.loadErr = String((err && err.message) || err || "ไม่ทราบสาเหตุ");
    state.loadDetail = (err && err.detail) || "";
    toast("โหลดข้อมูลไม่สำเร็จ ตรวจการเชื่อมต่อ");
  }
}
/* โหลดเฉพาะส่วนที่ยังไม่เคยโหลด (เช่น เข้าห้องประจำชั้น / ตรวจข้อสอบ ครั้งแรก) — ถ้าโหลดแล้วจะไม่ยิงซ้ำ */
const _inflight = {};
function ensureLoaded(parts){
  const need = parts.filter(k=>!loadedParts.has(k));
  if(!need.length) return Promise.resolve();
  const key = need.join(",");
  return _inflight[key] || (_inflight[key] = loadAll(need).finally(()=>{ delete _inflight[key]; }));
}

function uniqueRooms(){
  // ห้อง/ชั้นปี ดึงจากชีท Config (เรียงตามลำดับในชีท) ถ้ายังไม่มีข้อมูล Config ให้ใช้จากรายชื่อนักเรียนแทน
  const fromCfg = [...new Set(state.config.map(c=>String(c["ระดับชั้น"]||"").trim()).filter(Boolean))];
  if(fromCfg.length) return fromCfg;
  return [...new Set(state.students.map(s=>s["ชั้นปี"]).filter(Boolean))].sort();
}
/* วิชาดึงจากชีท Config (รหัสวิชาแสดงเฉยๆ ใช้ชื่อวิชาเป็นตัวอ้างอิง) */
function subjectsOfRoom(room){
  const cfg = state.config.filter(c => c["รายวิชา"]);
  const lv = c => String(c["ระดับชั้น"]||"").trim();
  let rows = cfg.filter(c => lv(c)==="" || lv(c)===room || room.startsWith(lv(c)));
  if(rows.length===0) rows = cfg; // ไม่พบระดับชั้นที่ตรง -> แสดงทุกวิชา
  const map = new Map();
  rows.forEach(c=>{
    const n = String(c["รายวิชา"]).trim(), code = String(c["รหัสวิชา"]||"").trim();
    if(!map.has(n)) map.set(n, new Set());
    if(code) map.get(n).add(code);
  });
  return [...map].map(([name,codes])=>({ name, label: codes.size ? `${name} (${[...codes].join(", ")})` : name }));
}
function fillSubjectSelect(roomSel){
  const subSel = roomSel.closest(".view, .modal-sheet").querySelector("select.subject-select");
  if(!roomSel.value){ subSel.innerHTML = `<option value="">เลือกห้องก่อน</option>`; return; }
  const subs = subjectsOfRoom(roomSel.value);
  subSel.innerHTML = `<option value="">เลือกวิชา</option>` +
    subs.map(s=>`<option value="${s.name}">${s.label}</option>`).join("");
  if(subs.length===1) subSel.value = subs[0].name;   // ชั้นนี้มีวิชาเดียว → เลือกให้อัตโนมัติ
}
function fillRoomSelects(scope=document){
  const opts = uniqueRooms().map(r=>`<option value="${r}">${r}</option>`).join("");
  qsa("select.room-select", scope).forEach(sel=>{
    sel.innerHTML = `<option value="">เลือกห้อง/ชั้นปี</option>` + opts;
    fillSubjectSelect(sel);
  });
}
qsa("select.room-select").forEach(sel=> sel.addEventListener("change", ()=> fillSubjectSelect(sel)));
function studentsOfRoom(room){
  return state.students.filter(s=>sameLv(s["ชั้นปี"], room))
    .sort((a,b)=> (a["เลขที่"]||0) - (b["เลขที่"]||0));
}

/* ================= HOME ================= */
qsa(".menu-item[data-go]").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    const go = btn.dataset.go;
    if(go!=="tools" && !periodReady()){   // ยังไม่ได้เลือกภาคเรียน/ประเภท → ให้เลือกที่หน้าแรกก่อน
      toast("เลือกภาคเรียนและกลางภาค/ปลายภาคด้านบนก่อนครับ");
      const pb = qs("#view-home .period-bar"); if(pb){ pb.classList.remove("pb-shake"); void pb.offsetWidth; pb.classList.add("pb-shake"); pb.scrollIntoView({ block:"center", behavior:_reduceMotion?"auto":"smooth" }); }
      return;
    }
    if(go==="attend"){ fillRoomSelects(); qs("#attendDate").value = todayISO(); showView("view-attend-setup"); }
    if(go==="scores"){ fillRoomSelects(); showView("view-scores-setup"); }
    if(go==="teaching"){ fillRoomSelects(); qs("#teachDate").value = todayISO(); showView("view-teaching"); }
    if(go==="exam"){ renderExamHome(); showView("view-exam"); ensureLoaded(["examKey"]).then(()=>{ if(qs("#view-exam").classList.contains("active")) renderExamHome(); }); }   // เฉลยในชีท ExamKey โหลดตอนเข้าเมนูนี้ ไม่โหลดตอนเปิดแอป
    if(go==="homeroom"){ openHomeroom(); }
  });
});
qsa("[data-back]").forEach(b=> b.addEventListener("click", async ()=>{
  if(b.closest("#view-scores-table") && scoreUnsaved()>0){
    const ok = await confirmDialog({
      title:"ยังไม่ได้บันทึกคะแนน", icon:"📝", danger:true,
      message:"มีคะแนนที่ลงไว้แต่ยังไม่ได้กดบันทึก\nถ้าออกตอนนี้คะแนนเหล่านี้จะหายไป",
      stats:[{ label:"รายการที่ยังไม่บันทึก", value:scoreUnsaved(), cls:"bad" }],
      okText:"ออกโดยไม่บันทึก", cancelText:"อยู่ต่อ"
    });
    if(!ok) return;
    state.score.pending.clear(); state.examUi.dirty = false;
  }
  showView(b.dataset.back);
}));

/* ================= ATTENDANCE ================= */
// ช่องเลือกวันที่แบบแสดงผล "26 พ.ย. 2026" — ค่าจริงใน input ยังเป็น yyyy-mm-dd เหมือนเดิม (อ่าน/เขียน .value ได้ตามปกติ)
function bindDateDisplay(inp, txt, showYear){
  if(showYear === undefined) showYear = true;
  if(!inp || !txt) return;
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  const upd = ()=>{
    const v = desc.get.call(inp);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
    if(!m){ txt.textContent = "เลือกวันที่"; txt.classList.add("empty"); return; }
    txt.textContent = (+m[3]) + " " + TH_MON[+m[2]-1] + (showYear ? " " + showYear_(m[1]) : "");
    txt.classList.remove("empty");
  };
  Object.defineProperty(inp, "value", {
    configurable:true,
    get(){ return desc.get.call(this); },
    set(v){ desc.set.call(this, v); upd(); }
  });
  inp.addEventListener("input", upd);
  inp.addEventListener("change", upd);
  inp.addEventListener("click", ()=>{ try{ inp.showPicker && inp.showPicker(); }catch(e){} });
  upd();
}
bindDateDisplay(qs("#attendDate"), qs("#attendDateText"));
// หัวคะแนน: แสดงแค่ วัน+เดือน (เช่น 26 พ.ย.) — เปลี่ยนเป็น true ถ้าอยากให้มีปีด้วย
["genDateA","genDateB","genDateC","actDateInput"].forEach(id => bindDateDisplay(qs("#"+id), qs("#"+id+"Text"), false));
// สรุปการมาเรียน (วันที่เริ่ม / วันสอน B, C) และบันทึกหลังสอน: แสดง 1 ธ.ค. 2569 (ค่าจริงยังเป็น yyyy-mm-dd)
["repStart","repDateB","repDateC","teachDate"].forEach(id => bindDateDisplay(qs("#"+id), qs("#"+id+"Text")));

qs("#attendStartBtn").addEventListener("click", async ()=>{
  exitFocusMode();
  const room = qs("#attendRoom").value, subject = qs("#attendSubject").value.trim(), date = qs("#attendDate").value;
  if(!room || !subject || !date){ toast("กรอกข้อมูลให้ครบก่อนครับ"); return; }
  state.attend.room = room; state.attend.subject = subject; state.attend.date = date;
  state.attend.term = period.term; state.attend.type = period.type;

  // ตรวจชีท Attend ล่าสุดก่อนว่าห้อง+วิชา+วันที่นี้เคยเช็คไว้แล้วหรือยัง (กันข้อมูลค้างจากเครื่องอื่น)
  showSaving("กำลังตรวจข้อมูลการเช็คชื่อ...");
  try{ const fresh = await apiGet("attendance"); if(Array.isArray(fresh)) state.attendance = fresh; }catch(err){ /* ใช้ข้อมูลที่โหลดไว้ */ }
  hideSaving();

  const existing = state.attendance.find(a => sameStr(a["ระดับชั้น"],room) && sameStr(a["รายวิชา"],subject) && dateKey(a["วันที่"])===date && inPeriod(a));
  state.attend.existing = !!existing;
  qs("#attendExistNote").style.display = existing ? "" : "none";
  qs("#attendSaveBtn").textContent = existing ? "บันทึกการแก้ไข" : "บันทึกการเช็คชื่อ";
  const absentSet = new Set((existing?.["ขาดเรียน"]||"").split(",").map(s=>s.trim()).filter(Boolean));
  const leaveSet = new Set((existing?.["ลา"]||"").split(",").map(s=>s.trim()).filter(Boolean));
  const lateSet = new Set((existing?.["สาย"]||"").split(",").map(s=>s.trim()).filter(Boolean));

  state.attend.rows = studentsOfRoom(room).map(s=>{
    const name = s["ชื่อ-สกุล"];
    let status = "present";
    if(absentSet.has(name)) status="absent"; else if(leaveSet.has(name)) status="leave"; else if(lateSet.has(name)) status="late";
    return { no:s["เลขที่"], name, status };
  });

  qs("#attendHeadSub").textContent = `${room} · ${subject} · ${fmtLong(date)}`;
  renderPeriodBars();
  renderRoster();
  showView("view-attend-list");
});

const STATUS_LABEL = { present:"มา", absent:"ขาด", leave:"ลา", late:"สาย" };
function updateAttendSummary(){
  const wrap = qs("#rosterList");
  let box = qs("#attendSummary");
  if(!box){ box = document.createElement("div"); box.id = "attendSummary"; wrap.parentNode.insertBefore(box, wrap); }
  const rows = state.attend.rows, c = { present:0, absent:0, leave:0, late:0 };
  rows.forEach(r=> c[r.status]++);
  box.innerHTML = rows.length===0 ? "" :
    Object.keys(STATUS_LABEL).map(k=>`<div class="sum-tile ${c[k]?"":"zero"}" data-status="${k}"><b>${c[k]}</b><span>${STATUS_LABEL[k]}</span></div>`).join("") +
    `<button class="sum-all" id="attendAllBtn" title="ตั้งเป็นมาทั้งหมด">↺ มาครบ</button>`;
  const all = qs("#attendAllBtn");
  if(all) all.addEventListener("click", ()=>{ state.attend.rows.forEach(r=>r.status="present"); renderRoster(); });
}

function renderRoster(){
  const wrap = qs("#rosterList"); wrap.innerHTML = "";
  if(state.attend.rows.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; updateAttendSummary(); return; }
  state.attend.rows.forEach((row, idx)=>{
    const div = document.createElement("div"); div.className="roster-row"; div.dataset.s = row.status;
    div.innerHTML = `
      <div class="no">${row.no||""}</div>
      <div class="name">${esc(row.name)}</div>
      <div class="chip-group">
        <button class="chip" data-status="present">มา</button>
        <button class="chip" data-status="absent">ขาด</button>
        <button class="chip" data-status="leave">ลา</button>
        <button class="chip" data-status="late">สาย</button>
      </div>`;
    qsa(".chip", div).forEach(c=>{
      if(c.dataset.status===row.status) c.classList.add("active");
      c.addEventListener("click", ()=>{
        state.attend.rows[idx].status = c.dataset.status;
        div.dataset.s = c.dataset.status;
        qsa(".chip", div).forEach(x=>x.classList.remove("active"));
        c.classList.add("active");
        updateAttendSummary();
      });
    });
    wrap.appendChild(div);
  });
  updateAttendSummary();
}

qs("#attendSaveBtn").addEventListener("click", async ()=>{
  const { room, subject, date, rows, term, type } = state.attend;
  const absent = rows.filter(r=>r.status==="absent").map(r=>r.name).join(", ");
  const leave = rows.filter(r=>r.status==="leave").map(r=>r.name).join(", ");
  const late = rows.filter(r=>r.status==="late").map(r=>r.name).join(", ");
  const nos = st => rows.filter(r=>r.status===st).map(r=>r.no).join(", ");
  qs("#attendSaveBtn").disabled = true;
  showSaving("กำลังบันทึกการเช็คชื่อ...");
  const res = await apiPost({ type:"addAttendance", term, ptype:type, level:room, subject, absent, leave, late, date, absentNo:nos("absent"), leaveNo:nos("leave"), lateNo:nos("late") });
  qs("#attendSaveBtn").disabled = false;
  if(res.success){
    await loadAll(["attendance"]);
    hideSaving();
    toast(state.attend.existing ? "แก้ไขการเช็คชื่อเดิมของวันนี้แล้ว" : "บันทึกการเช็คชื่อแล้ว");
    showView("view-home");
  } else if(res.network){
    // เน็ตสะดุดตอนรอผล แต่ addAttendance เป็น upsert — โหลดชีทมาเช็คก่อนว่าวันนี้ถูกบันทึกไปแล้วหรือยัง
    await loadAll(["attendance"]);
    const ok = state.attendance.some(a => sameStr(a["รายวิชา"],subject) && sameStr(a["ระดับชั้น"],room) && dateKey(a["วันที่"])===date && inPeriod(a));
    hideSaving();
    if(ok){ toast("การเชื่อมต่อสะดุดแต่บันทึกสำเร็จแล้ว ✓ (ตรวจกับชีทให้แล้ว)"); showView("view-home"); }
    else toast(res.message || "บันทึกไม่สำเร็จ");
  } else { hideSaving(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});

/* ================= SCORES ================= */
qs("#addHeaderBtn").addEventListener("click", ()=> openAssignmentModal(null));
qs("#scoreStartBtn").addEventListener("click", ()=>{
  exitFocusMode();
  const room = qs("#scoreRoom").value, subject = qs("#scoreSubject").value.trim();
  if(!room || !subject){ toast("เลือกห้องและวิชาก่อนครับ"); return; }
  state.score.room = room; state.score.subject = subject;
  state.score.pending = new Map();
  state.score.warned = false;
  localStorage.removeItem(`kc_headers_${room}_${subject}`);   // ระบบเก่าเก็บหัวไว้ในเครื่อง — ล้างทิ้ง ใช้ชีท Act อย่างเดียว
  state.score.scrolled = false;
  state.score.headers = [];
  state.examUi.dirty = false;
  syncHeadersWithActivities();
  qs("#scoreHeadSub").textContent = `${room} · ${subject}`;
  setScoreTab("beh"); loadExamUi();
  renderScoreTable(); renderExam();
  renderPeriodBars();
  showView("view-scores-table");
  refreshScoreData();
});

/* เช็คข้อมูลล่าสุดใน Act / Scores ทุกครั้งที่เปิดตาราง (กันข้อมูลเก่าค้าง เช่น แก้จากเครื่องอื่น)
   หัวตารางที่มีงานใน Act แล้วจะถูกดึงมาและปลดล็อกให้ลงคะแนนได้ทันที; คะแนนที่ยังไม่กดบันทึกไม่หาย */
async function refreshScoreData(){
  const room = state.score.room, subject = state.score.subject;
  try{
    const d = await apiGet("all&only=activities,scores,exam,examSetup");   // ครั้งเดียว (เดิมยิง 4 คำขอ แต่ละคำขอประกอบข้อมูลจาก NameList ซ้ำ)
    if(room!==state.score.room || subject!==state.score.subject) return;
    if(Array.isArray(d.activities)) state.activities = d.activities;
    if(Array.isArray(d.scores)) state.scores = d.scores;
    if(Array.isArray(d.exam)) state.examRows = d.exam;
    if(Array.isArray(d.examSetup)) state.examSetup = d.examSetup;
    syncHeadersWithActivities();
    if(qs("#view-scores-table").classList.contains("active")){
      renderScoreTable();
      if(!state.examUi.dirty){ loadExamUi(); renderExam(); }
    }

  }catch(err){ /* ใช้ข้อมูลที่โหลดไว้ตอนเปิดแอปต่อไป */ }
}

/* หัวตาราง = วันที่ทั้งหมดของ (รายวิชา + ระดับชั้น) ที่มีอยู่ในชีท Act เท่านั้น (Act คือแหล่งข้อมูลจริง) */
function syncHeadersWithActivities(){
  const set = new Set();
  let bad = 0;
  state.activities
    .filter(a => a["รายวิชา"]===state.score.subject && a["ระดับชั้น"]===state.score.room && inPeriod(a))
    .forEach(a => { const k = dateKey(a["วันที่"]); if(k) set.add(k); else bad++; });
  state.score.headers = [...set].sort();
  // คะแนนที่ยังไม่บันทึกของวันที่ที่ไม่มีหัวตารางแล้ว (เช่น หลังรีเซตวันที่) ให้ทิ้ง
  for(const k of [...state.score.pending.keys()]){
    if(!set.has(splitPendingKey(k).date)) state.score.pending.delete(k);
  }
  if(bad && !state.score.warned){
    state.score.warned = true;
    toast(`ข้ามแถวในชีท Act ที่คอลัมน์ "วันที่" ไม่ใช่วันที่ ${bad} แถว (ตรวจแก้ในชีทได้ครับ)`);
  }
}

function findActivity(date){
  if(!date) return null;
  return state.activities.find(a => a["รายวิชา"]===state.score.subject && a["ระดับชั้น"]===state.score.room && inPeriod(a) && dateKey(a["วันที่"])===date);
}
/* Extra = หัวคะแนนที่คิดคะแนน ×2 (ต้องส่ง 2 งานในวันเดียวกัน)
   เก็บธงไว้ที่หน้า "คำอธิบายงาน" ในชีท Act ด้วยแท็ก [Extra] — ไม่ต้องแก้ Apps Script หรือเพิ่มคอลัมน์ */
const EXTRA_TAG = "[Extra]";
const isExtraText = d => String(d ?? "").trim().startsWith(EXTRA_TAG);
const stripExtra = d => String(d ?? "").replace(/^\s*\[Extra\]\s*/, "");
const isExtraAct = a => !!a && isExtraText(a["คำอธิบายงาน"]);
const colMult = date => isExtraAct(findActivity(date)) ? 2 : 1;

function findScore(name, date){
  if(!date) return null;
  return state.scores.find(s => s["ระดับชั้น"]===state.score.room && inPeriod(s) && sameStr(s["รายวิชา"], state.score.subject) && s["ชื่อ"]===name && dateKey(s["วันที่"])===date);
}
function pendingKey(name, date){ return `${name}|${date}`; }
/* คะแนนที่บันทึกไว้ในชีทแล้ว (ตัวเลข) หรือ null ถ้ายังไม่มี */
function savedScore(name, date){
  const sc = findScore(name, date);
  const v = sc ? sc["คะแนน"] : "";
  return (v==="" || v==null || isNaN(Number(v))) ? null : Number(v);
}
/* คะแนนที่เห็นอยู่ตอนนี้: pending (ตัวเลข / null = รอลบ) มาก่อน แล้วค่อยเป็นค่าที่บันทึกไว้ */
function currentScore(name, date){
  const p = state.score.pending.get(pendingKey(name, date));
  return p!==undefined ? p : savedScore(name, date);
}
const splitPendingKey = k => ({ date: k.slice(-10), name: k.slice(0,-11) });

/* รายชื่อสำหรับลงคะแนน: แถวที่ชื่อ+เลขที่ซ้ำกันเป๊ะ (ซ้ำในชีท NameList) รวมเป็นคนเดียว
   ส่วนคนละคนแต่ชื่อเหมือนกัน จะใช้ "ชื่อ (เลขที่ N)" เป็นตัวระบุ เพื่อไม่ให้คะแนนไปโผล่ให้ทั้งคู่ */
function scoreRoster(room){
  const seen = new Set(), list = [];
  studentsOfRoom(room).forEach(s=>{
    const name = String(s["ชื่อ-สกุล"]||"").trim(), no = s["เลขที่"];
    const sig = `${name}#${no}`;
    if(!name || seen.has(sig)) return;
    seen.add(sig); list.push({ name, no });
  });
  const count = {}; list.forEach(x=>{ count[x.name] = (count[x.name]||0)+1; });
  return list.map(x=>({ label:x.name, no:x.no, key: count[x.name]>1 ? `${x.name} (เลขที่ ${x.no})` : x.name }));
}

function renderScoreTable(){
  const wrap = qs("#scoreTableWrap");
  const rosterAll = scoreRoster(state.score.room);
  const sq = stuSearchQ("score");
  const roster = rosterAll.filter(st => matchStudent(st, sq));
  if(rosterAll.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; updateScoreSaveBar(); return; }

  if(state.score.headers.length===0){
    wrap.innerHTML = `
      <div class="empty-state">
        <div class="es-ico">🗓️</div>
        <h4>ยังไม่มีหัวตาราง</h4>
        <p>ห้องและวิชานี้ยังไม่มีวันที่ในชีท Act<br>สร้างวันที่ทั้งเทอมรวดเดียว หรือเพิ่มทีละวันก็ได้</p>
        <div class="es-actions">
          <button class="btn btn-primary btn-sm" id="esGen">✨ สร้างหัวคะแนน</button>
          <button class="btn btn-outline btn-sm" id="esAdd">＋ เพิ่มวันที่เอง</button>
        </div>
      </div>`;
    qs("#esGen").addEventListener("click", ()=> qs("#genHeaderBtn").click());
    qs("#esAdd").addEventListener("click", ()=> openAssignmentModal(null));
    updateScoreSaveBar();
    return;
  }

  if(roster.length===0){   // ค้นหาแล้วไม่เจอใคร
    wrap.innerHTML = `<div class="empty-note">ไม่พบนักเรียนที่ชื่อหรือเลขที่ตรงกับ “${esc(sq)}”</div>`;
    const info0 = qs("#scoreInfo"); if(info0) info0.textContent = `พบ 0/${rosterAll.length} คน`;
    updateScoreSaveBar();
    return;
  }

  let thead = `<tr><th class="name-head">ชื่อ</th>`;
  state.score.headers.forEach(d=>{
    const title = String(findActivity(d)?.["งาน"] ?? "").trim();
    const ex = colMult(d)===2;
    thead += `<th data-date="${d}" class="${d===todayISO()?"today-col":""}${ex?" extra-col":""}">${fmtShort(d)}<small class="wd">${fmtWd(d)}</small>${ex?`<span class="x2-badge">⭐ Extra ×2</span>`:""}${title ? `<span class="head-badge">${esc(title)}</span>` : `<span class="head-badge noname">＋ ชื่องาน</span>`}</th>`;
  });
  const emptyCount = 0;   // แสดงเฉพาะหัวคะแนนที่มีจริงในชีท Act (ลบแถวใน Act แล้วคอลัมน์หายตามทันที) — เพิ่มวันที่ใช้ปุ่ม "＋ เพิ่มวันที่"
  for(let i=0;i<emptyCount;i++){
    thead += `<th data-date="">—<span class="head-badge slot">ยังไม่มีหัว</span></th>`;
  }
  thead += `</tr>`;

  let rows = "";
  roster.forEach(st=>{
    rows += `<tr><td class="name-cell">${snum(st.no)}${esc(st.label)}</td>`;
    state.score.headers.forEach(d=>{
      const pend = state.score.pending.get(pendingKey(st.key, d));
      const saved = savedScore(st.key, d);
      const m = colMult(d);                                               // Extra = ×2 (ในชีทเก็บคะแนนดิบ 1-5 ไว้เหมือนเดิม)
      let val = "", cls = "";
      if(pend===null){ val = "✕"; cls = "pending removing"; }            // รอลบตอนกดบันทึก
      else if(pend!==undefined){ val = pend*m; cls = `pending v${pend}${m>1?" x2":""}`; }   // ลงแล้วแต่ยังไม่บันทึก
      else if(saved!==null){ val = saved*m; cls = `filled v${saved}${m>1?" x2":""}`; }
      rows += `<td class="${d===todayISO()?"today-col":""}"><div class="score-circle ${cls}" data-name="${esc(st.key)}" data-date="${d}">${val}</div></td>`;
    });
    for(let i=0;i<emptyCount;i++){
      rows += `<td><div class="score-circle locked slot" data-name="${esc(st.key)}" data-date=""></div></td>`;
    }
    rows += `</tr>`;
  });

  const hint = `<div class="hint" style="padding:10px 12px 0;">แตะวงกลมเพื่อให้คะแนน · แตะหัวคอลัมน์เพื่อแก้วันที่/ชื่องาน หรือติ๊ก ⭐ Extra (คะแนน ×2) · ลงเสร็จกด "บันทึกคะแนน" ด้านล่างครั้งเดียว</div>`;
  wrap.innerHTML = `<table class="score-table"><thead>${thead}</thead><tbody>${rows}</tbody></table>${hint}`;

  const info = qs("#scoreInfo");
  if(info) info.textContent = `${sq ? `พบ ${roster.length}/${rosterAll.length}` : roster.length} คน · ${state.score.headers.length} วัน`;
  if(!state.score.scrolled){   // เปิดมาครั้งแรก เลื่อนไปที่คอลัมน์ของวันนี้ (หรือวันสอนถัดไป) ให้เลย
    state.score.scrolled = true;
    const hs = state.score.headers, t = todayISO();
    let i = hs.findIndex(d=>d>=t); if(i<0) i = hs.length-1;
    const anchor = qs(`th[data-date="${hs[Math.max(0, i-1)]}"]`, wrap), box = qs(".score-scroll");   // เว้นให้เห็นคอลัมน์ก่อนหน้า 1 ช่อง
    if(anchor && box) requestAnimationFrame(()=>{
      const nameW = (qs("th.name-head", wrap)||{}).offsetWidth || 122;
      box.scrollLeft = Math.max(0, anchor.offsetLeft - nameW - 8);
    });
  }
  qsa("th[data-date]", wrap).forEach(th=>{
    th.addEventListener("click", ()=> openAssignmentModal(th.dataset.date || null));
  });
  qsa(".score-circle", wrap).forEach(c=>{
    c.addEventListener("click", ()=> openScorePick(c.dataset.name, c.dataset.date));
  });
  updateScoreSaveBar();
}

function updateScoreSaveBar(){
  const n = state.score.pending.size;
  qs("#scoreSaveBar").style.display = "";
  qs("#scoreSaveCount").textContent = n>0 ? `(${n})` : "";
  qs("#scoreSaveBtn").disabled = (n===0);
}

/* กดติ๊กคะแนนแล้วแค่เก็บไว้ในเครื่องก่อน (ไม่ยิง API ทุกครั้ง เพื่อไม่ให้ช้า) แล้วค่อยกด "บันทึกคะแนน" ทีเดียว */
qs("#scoreSaveBtn").addEventListener("click", async ()=>{
  if(state.score.pending.size===0) return;
  const noOf = new Map(scoreRoster(state.score.room).map(x=>[x.key, x.no]));
  const items = [...state.score.pending.entries()].map(([key, score])=>{
    const { name, date } = splitPendingKey(key);
    return {
      term: period.term, type: period.type, subject: state.score.subject, level: state.score.room, name, date, no: noOf.get(name),
      assignment: findActivity(date)?.["งาน"] || fmtShort(date),
      score
    };
  });
  qs("#scoreSaveBtn").disabled = true;
  showSaving(`กำลังบันทึกคะแนน ${items.length} รายการ...`);
  const res = await apiPost({ type:"addScores", items });
  qs("#scoreSaveBtn").disabled = false;
  if(res.success){
    state.score.pending.clear();
    await loadAll(["scores"]);
    hideSaving();
    toast("บันทึกคะแนนแล้ว ✓");
    renderScoreTable();
  } else if(res.network){
    // เน็ตสะดุดตอนรอผล แต่คำสั่งเป็น upsert — โหลดชีทมาเช็คว่ารายการที่ค้างอยู่เข้าไปจริงหรือยังก่อนฟันธงว่าพัง
    await loadAll(["scores"]);
    const stillPending = items.some(it => findScore(it.name, it.date) === null);
    hideSaving();
    if(!stillPending){ state.score.pending.clear(); toast("การเชื่อมต่อสะดุดแต่บันทึกสำเร็จแล้ว ✓ (ตรวจกับชีทให้แล้ว)"); }
    else toast(res.message || "บันทึกไม่สำเร็จ");
    renderScoreTable();
  } else { hideSaving(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});

/* header generator modal: เลือกจำนวนคาบสอนต่อสัปดาห์ (1-3 = A / AB / ABC)
   แล้วบวกทีละ 7 วันให้ทุกวัน ครบ 18 สัปดาห์ → บันทึกลงชีท Act ทับหัวคะแนนเดิมของห้อง+วิชานี้ทั้งหมด */
const GEN_WEEKS = 18;
const GEN_LABELS = ["A","B","C"];
const gen = { periods: 2 };

const daysBetween = (a, b) => Math.round((new Date(b+"T00:00:00") - new Date(a+"T00:00:00")) / 86400000);

/* จำนวนช่องหัวคะแนนที่ควรแสดง (รวมช่องว่าง) เดาจากจำนวนหัวที่มีอยู่: ≤18 = 1 คาบ, ≤36 = 2 คาบ, มากกว่านั้น = 3 คาบ */
function slotTarget(){
  const n = state.score.headers.length;
  if(!n) return SLOT_MIN;
  return GEN_WEEKS * Math.min(3, Math.max(1, Math.ceil(n / GEN_WEEKS)));
}
/* แถวใน Act ทั้งหมดของห้อง+วิชานี้ (นับรวมแถวซ้ำ/วันที่เสียด้วย) */
function actRowsOfRoom(){
  return state.activities.filter(a => a["รายวิชา"]===state.score.subject && a["ระดับชั้น"]===state.score.room && inPeriod(a));
}
/* days = วันสอนแต่ละคาบ (A, B, C) → บวกทีละ 7 วัน ครบ GEN_WEEKS สัปดาห์ เรียงตามวันที่ */
function buildHeaderDates(days){
  const out = new Set();
  for(let w=0; w<GEN_WEEKS; w++){
    days.forEach(iso=>{
      const d = new Date(iso+"T00:00:00"); d.setDate(d.getDate()+7*w);
      out.add(toISO(d));
    });
  }
  return [...out].sort();
}
function genDays(){ return ["#genDateA","#genDateB","#genDateC"].slice(0, gen.periods).map(s => qs(s).value); }
/* คืนข้อความ error ถ้าวันที่ไม่ครบ หรือมี 2 วันตรงกับวันเดียวกันของสัปดาห์ */
function genDaysError(days){
  if(days.some(d => !d)) return "เลือกวันที่ " + GEN_LABELS.slice(0, days.length).join(", ") + " ให้ครบก่อนครับ";
  for(let i=0;i<days.length;i++) for(let k=i+1;k<days.length;k++){
    if(daysBetween(days[i], days[k]) % 7 === 0) return `วัน ${GEN_LABELS[i]} และ ${GEN_LABELS[k]} ต้องเป็นคนละวันในสัปดาห์ (เช่น จันทร์ กับ พุธ)`;
  }
  return "";
}

function ensureGenEl(id, cls){
  let el = qs("#"+id);
  if(!el){
    el = document.createElement("p"); el.id = id; el.className = cls; el.style.display = "none";
    const anchor = qs("#modalHeaderGen .modal-actions");
    anchor.parentNode.insertBefore(el, anchor);
  }
  return el;
}
function updateGenPreview(){
  const el = ensureGenEl("genPreview", "gen-preview");
  const days = genDays();
  if(genDaysError(days)){ el.style.display = "none"; return; }
  const d = buildHeaderDates(days);
  el.style.display = "";
  el.innerHTML = `<b>${d.length} วัน · ${GEN_WEEKS} สัปดาห์</b><span>${fmtLong(d[0])} → ${fmtLong(d[d.length-1])}</span>`;
}
/* เตือนตามข้อมูลจริงใน Act ของห้อง+วิชานี้ */
function updateGenWarn(){
  const warn = ensureGenEl("genWarn", "hint warn");
  const rows = actRowsOfRoom().length, total = GEN_WEEKS * gen.periods;
  warn.style.display = rows ? "" : "none";
  if(!rows){ warn.textContent = ""; return; }
  warn.textContent =
    `⚠ ตรวจใน Act พบหัวคะแนนของห้อง/วิชานี้ ${rows} แถว ระบบจะรีเซตให้เหลือ ${total} คอลัมน์พอดี (${GEN_WEEKS} สัปดาห์ × ${gen.periods} คาบ) ` +
    `โดยวันที่เดิมทั้งหมดจะถูกแทนที่ด้วยวันที่ใหม่ (ชื่องานและคำอธิบายเดิมอยู่กับแถวเดิมตามลำดับ)` +
    (rows > total ? ` · เกินมา ${rows-total} แถว → แถวส่วนเกินจะถูกลบออกจากชีท Act` : rows < total ? ` · จะเพิ่มอีก ${total-rows} แถว` : "") +
    ` · คะแนนที่เคยลงตามวันที่เดิมจะไม่แสดงในคอลัมน์ใหม่`;
}
function setGenPeriods(n){
  gen.periods = n;
  qsa("#genPeriods button").forEach(b => b.classList.toggle("on", Number(b.dataset.n)===n));
  qs("#genFieldB").style.display = n>=2 ? "" : "none";
  qs("#genFieldC").style.display = n>=3 ? "" : "none";
  qs("#genHint").textContent =
    `ระบบจะบวกทีละ 7 วันให้ ${GEN_LABELS.slice(0,n).join(", ")} ไปเรื่อยๆ จนครบ ${GEN_WEEKS} สัปดาห์ (${GEN_WEEKS*n} คอลัมน์) แล้วบันทึกลงชีท Act ทับของเดิมให้เลย`;
  updateGenWarn();
  updateGenPreview();
}
qsa("#genPeriods button").forEach(b => b.addEventListener("click", ()=> setGenPeriods(Number(b.dataset.n))));
["#genDateA","#genDateB","#genDateC"].forEach(s => qs(s).addEventListener("input", updateGenPreview));

qs("#genHeaderBtn").addEventListener("click", ()=>{
  // เปิดมาใหม่ทุกครั้ง = ช่องวันที่ว่าง ไม่ดึงวันที่เดิมมาใส่ (เพราะเป็นการรีเซตทั้งหมด)
  ["#genDateA","#genDateB","#genDateC"].forEach(s => qs(s).value = "");
  const n = actRowsOfRoom().length;
  qs("#genConfirmBtn").textContent = n ? "รีเซตวันที่ทั้งหมด" : "สร้างหัวคะแนน";
  // เดาจำนวนคาบจากหัวเดิม (18 = 1 คาบ, 36 = 2 คาบ, 54 = 3 คาบ) ถ้ายังไม่มีใช้ 2 คาบ
  setGenPeriods(n ? Math.min(3, Math.max(1, Math.ceil(n / GEN_WEEKS))) : 2);
  qs("#modalHeaderGen").classList.add("active");
});
qsa("#modalHeaderGen [data-close]").forEach(b=>b.addEventListener("click", ()=> qs("#modalHeaderGen").classList.remove("active")));
qs("#genConfirmBtn").addEventListener("click", async ()=>{
  const days = genDays();
  const err = genDaysError(days);
  if(err){ toast(err); return; }
  const dates = buildHeaderDates(days);
  const existing = actRowsOfRoom().length;
  if(existing){
    const diff = existing - dates.length;
    const stats = [
      { label:"ใน Act ตอนนี้", value:`${existing} แถว` },
      { label:"หลังรีเซต", value:`${dates.length} วัน`, cls:"ok" }
    ];
    if(diff>0) stats.push({ label:"ลบส่วนเกิน", value:`${diff} แถว`, cls:"bad" });
    else if(diff<0) stats.push({ label:"เพิ่มใหม่", value:`${-diff} แถว` });
    const ok = await confirmDialog({
      title:"รีเซตหัวคะแนนทั้งหมด?", icon:"🗓️", danger:true,
      message:`ระบบจะแก้ "วันที่" ของหัวคะแนนเดิมทั้งหมดให้เป็นวันที่ใหม่ ${GEN_WEEKS} สัปดาห์ (${gen.periods} คาบต่อสัปดาห์) ทับของเดิมทั้งหมด ไม่ว่าคอลัมน์เดิมจะมีงานหรือคะแนนอยู่หรือไม่\nคะแนนที่เคยลงไว้กับวันที่เดิมจะไม่แสดงในตารางใหม่`,
      stats, okText:"รีเซตเลย", cancelText:"ยกเลิก"
    });
    if(!ok) return;
  }
  qs("#modalHeaderGen").classList.remove("active");
  showSaving("กำลังบันทึกหัวคะแนนลงชีท Act...");
  const res = await apiPost({ type:"setHeaders", term: period.term, ptype: period.type, subject: state.score.subject, level: state.score.room, dates, weeks: GEN_WEEKS, periods: gen.periods });
  if(res.success || res.network){
    // res.network = เน็ตหลุดตอนรอผลลัพธ์ แต่ Apps Script อาจเขียนสำเร็จไปแล้วฝั่งหลังบ้าน (มือถือเจอบ่อย) —
    // โหลดข้อมูลจริงจากชีทมาตรวจก่อน ถ้าจำนวนแถวตรงกับที่ควรจะเป็นก็ถือว่าสำเร็จ ไม่ต้องให้ผู้ใช้เข้าใจผิดว่าพัง
    await loadAll(["activities","scores"]);
    state.score.scrolled = false;
    syncHeadersWithActivities();
    hideSaving();
    renderScoreTable();
    const left = actRowsOfRoom().length;
    if(left === dates.length){
      toast(res.success ? (res.message || "สร้างหัวคะแนนเรียบร้อย") : "การเชื่อมต่อสะดุดแต่บันทึกสำเร็จแล้ว ✓ (ตรวจกับชีทให้แล้ว)");
    } else if(res.success){
      toast(`⚠ ใน Act เหลือ ${left} แถว (ควรเป็น ${dates.length}) — ตรวจสคริปต์ setHeaders ฝั่ง Apps Script`);
    } else {
      toast(res.message || "สร้างหัวคะแนนไม่สำเร็จ");
    }
  } else { hideSaving(); toast(res.message || "สร้างหัวคะแนนไม่สำเร็จ"); }
});

/* assignment modal — แก้ชื่องาน/คำอธิบาย และ "วันที่" ของหัวคอลัมน์นี้ได้ด้วย
   (เผื่อวันสอนจริงเลื่อนเพราะวันหยุด ไม่ต้องลบแล้วสร้างหัวใหม่) */
function openAssignmentModal(date){
  state.score.editingDate = date;
  const act = date ? findActivity(date) : null;
  qs("#actDateLabel").textContent = date ? fmtLong(date) : "หัวคะแนนใหม่";
  qs("#actDateInput").value = date || "";
  qs("#actName").value = act?.["งาน"] || "";
  qs("#actDesc").value = stripExtra(act?.["คำอธิบายงาน"] || "");
  qs("#actExtra").checked = isExtraAct(act);
  const delBtn = qs("#actDeleteBtn"); if(delBtn) delBtn.style.display = (date && act) ? "" : "none";   // ลบได้เฉพาะคอลัมน์ที่มีอยู่จริงในชีท Act
  qs("#modalAssignment").classList.add("active");
}
qsa("#modalAssignment [data-close]").forEach(b=>b.addEventListener("click", ()=> qs("#modalAssignment").classList.remove("active")));
/* ลบคอลัมน์งาน (หัวคะแนน 1 วัน) — ยืนยัน 2 ชั้น: ชั้นแรกถามว่าจะลบไหม ชั้นสองเตือนซ้ำว่ากู้คืนไม่ได้ */
qs("#actDeleteBtn").addEventListener("click", async ()=>{
  const date = state.score.editingDate, act = findActivity(date);
  if(!date || !act){ toast("ไม่พบคอลัมน์นี้ในชีท Act"); return; }
  const { room, subject } = state.score;
  const title = String(act["งาน"] ?? "").trim();
  const nScores = state.scores.filter(s=> s["ระดับชั้น"]===room && inPeriod(s) && sameStr(s["รายวิชา"], subject) && s["ชื่อ"] && dateKey(s["วันที่"])===date && savedScore(s["ชื่อ"], date)!==null).length;
  const what = `${fmtLong(date)}${title ? " · "+title : ""}`;
  const ok1 = await confirmDialog({
    title:"ลบคอลัมน์งานนี้?", icon:"🗑️", danger:true, okText:"ลบ…", cancelText:"ยกเลิก",
    message:`${what}\n${room} · ${subject}\nคะแนนของนักเรียนในคอลัมน์นี้จะหายไปด้วย`,
    stats:[{ label:"คะแนนที่จะถูกลบ", value:String(nScores), cls: nScores ? "bad" : "" }]
  });
  if(!ok1) return;
  const ok2 = await confirmDialog({
    title:"ยืนยันอีกครั้ง", icon:"⚠️", danger:true, okText:"ใช่ ลบถาวร", cancelText:"ไม่ลบ",
    message:`ลบคอลัมน์ ${what} ถาวรใช่ไหม?\nลบแล้วกู้คืนไม่ได้ (ทั้งหัวคอลัมน์และคะแนนทุกคน)`
  });
  if(!ok2) return;
  qs("#modalAssignment").classList.remove("active");
  showSaving("กำลังลบคอลัมน์งาน...");
  const res = await apiPost({ type:"deleteActivity", term: period.term, ptype: period.type, subject, level: room, date });
  if(res && res.success){
    await loadAll(["activities","scores"]);
    syncHeadersWithActivities();   // ตัดคะแนนที่ค้างรอบันทึกของวันนั้นออกด้วย
    hideSaving(); renderScoreTable();
    toast(res.message || "ลบคอลัมน์แล้ว");
  } else { hideSaving(); toast((res && res.message) || "ลบไม่สำเร็จ"); }
});
qs("#actSaveBtn").addEventListener("click", async ()=>{
  const oldDate = state.score.editingDate;
  const newDate = qs("#actDateInput").value;
  const assignment = qs("#actName").value.trim();
  const description = (qs("#actExtra").checked ? EXTRA_TAG + " " : "") + qs("#actDesc").value.trim();   // Extra = ใส่แท็ก [Extra] นำหน้าคำอธิบาย
  if(!newDate){ toast("เลือกวันที่ก่อนครับ"); return; }
  const existedInAct = !!findActivity(newDate);
  if(oldDate && newDate!==oldDate && existedInAct){
    toast("วันที่นี้มีหัวตารางอยู่แล้ว (วิชาและห้องเดียวกัน) เลือกวันอื่น หรือแตะหัวคอลัมน์ของวันนั้นเพื่อแก้ไขแทนครับ"); return;
  }

  showSaving("กำลังบันทึกงาน...");
  const res = await apiPost({
    type:"addActivity", term: period.term, ptype: period.type, subject: state.score.subject, level: state.score.room,
    date: newDate, oldDate: oldDate || "", assignment, description
  });
  if(res.success){
    const movedWithScores = !!oldDate && newDate!==oldDate &&
      state.scores.some(s=>s["ระดับชั้น"]===state.score.room && inPeriod(s) && sameStr(s["รายวิชา"], state.score.subject) && s["ชื่อ"] && dateKey(s["วันที่"])===oldDate);
    await loadAll(["activities","scores"]);
    syncHeadersWithActivities();
    hideSaving();
    toast(movedWithScores
      ? "ย้ายวันที่แล้ว (คะแนนย้ายตามคอลัมน์ไปด้วย)"
      : (!oldDate && existedInAct ? "วันที่นี้มีในชีท Act อยู่แล้ว จึงแก้ทับแถวเดิมให้ (ไม่เพิ่มแถวใหม่)" : "บันทึกหัวตารางแล้ว"));
    qs("#modalAssignment").classList.remove("active");
    renderScoreTable();
  } else { hideSaving(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});

/* score pick modal — ใช้ร่วมกัน 2 โหมด: "weekly" (คะแนนเก็บ/จิตพิสัยรายวัน จำไว้ในเครื่องก่อน ยังไม่ยิง API
   จนกว่าจะกด "บันทึกคะแนน") และ "examBeh" (จิตพิสัยของรอบสอบ กลางภาค/ปลายภาค บันทึกทันทีลง state.examUi) */
function openScorePick(name, date, mode="weekly"){
  if(mode==="weekly" && !date){ openAssignmentModal(null); return; }   // ช่องว่างที่ยังไม่มีวันที่ -> เปิดหน้าเพิ่มวันที่
  state.score.pickCell = { name, date, mode };
  const cur = mode==="examBeh" ? (state.examUi.vals.get(name)?.beh ?? null) : currentScore(name, date);
  const m = mode==="weekly" ? colMult(date) : 1;
  qs("#pickLabel").textContent = mode==="examBeh" ? `${name} · จิตพิสัย (${period.type})` : `${name} · ${fmtLong(date)}${m>1 ? " · ⭐ Extra ×2 (ต้องส่ง 2 งาน)" : ""}`;
  qsa("#scorePickGrid button").forEach(b=>{
    const v = Number(b.dataset.v);
    b.innerHTML = m>1 ? `${v}<small>×2 = ${v*m}</small>` : String(v);
    b.classList.toggle("x2", m>1);
    b.classList.toggle("cur", cur!==null && v===cur);
  });
  const clr = qs("#scoreClearBtn"); if(clr) clr.style.display = (cur===null) ? "none" : "";     // มีคะแนนอยู่ถึงจะมีปุ่มลบ
  qs("#modalScorePick").classList.add("active");
}
qsa("#modalScorePick [data-close]").forEach(b=>b.addEventListener("click", ()=> qs("#modalScorePick").classList.remove("active")));
qsa("#scorePickGrid button").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    const { name, date, mode } = state.score.pickCell;
    const v = Number(btn.dataset.v);
    if(mode==="examBeh"){
      const rec = state.examUi.vals.get(name); if(rec){ rec.beh = v; state.examUi.dirty = true; }
      qs("#modalScorePick").classList.remove("active");
      refreshExamBehCircle(name); updateExamSaveBar();
      return;
    }
    const key = pendingKey(name, date);
    if(v === savedScore(name, date)) state.score.pending.delete(key);   // เท่าค่าเดิม ไม่ต้องบันทึกซ้ำ
    else state.score.pending.set(key, v);
    qs("#modalScorePick").classList.remove("active");
    renderScoreTable();
  });
});
/* ลบคะแนน: ถ้าเคยบันทึกไว้แล้ว -> ทำเครื่องหมายรอลบ (ลบจริงตอนกดบันทึกคะแนน) / ถ้าเพิ่งลงยังไม่บันทึก -> ยกเลิกเฉยๆ */
qs("#scoreClearBtn")?.addEventListener("click", ()=>{
  const { name, date, mode } = state.score.pickCell;
  if(mode==="examBeh"){
    const rec = state.examUi.vals.get(name); if(rec){ rec.beh = null; state.examUi.dirty = true; }
    qs("#modalScorePick").classList.remove("active");
    refreshExamBehCircle(name); updateExamSaveBar();
    return;
  }
  const key = pendingKey(name, date);
  if(savedScore(name, date)!==null) state.score.pending.set(key, null);
  else state.score.pending.delete(key);
  qs("#modalScorePick").classList.remove("active");
  renderScoreTable();
});

/* ================= TEACHING LOG ================= */
qs("#teachSaveBtn").addEventListener("click", async ()=>{
  const payload = {
    type:"addTeaching", term: period.term, ptype: period.type,
    level: qs("#teachRoom").value,
    subject: qs("#teachSubject").value.trim(),
    date: qs("#teachDate").value,
    observation: qs("#teachObs").value.trim(),
    solution: qs("#teachSolution").value.trim(),
    development: qs("#teachDev").value.trim()
  };
  if(!payload.level || !payload.subject || !payload.date){ toast("กรอกห้อง วิชา วันที่ให้ครบ"); return; }
  showSaving("กำลังบันทึกข้อมูล...");
  const res = await apiPost(payload);
  if(res.success){
    hideSaving();   // หลังการสอนมีแต่เขียนลงชีท หน้าเว็บไม่อ่านกลับ จึงไม่ต้องโหลดข้อมูลใหม่
    toast("บันทึกหลังการสอนแล้ว");
    ["teachSubject","teachObs","teachSolution","teachDev"].forEach(id=> qs("#"+id).value="");
    showView("view-home");
  } else { hideSaving(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});

/* ================= ATTENDANCE REPORT (สรุปการมาเรียน) =================
   ข้อมูลการมาเรียนเก็บเป็นรายภาคเรียนเท่านั้น (ไม่แยกกลางภาค/ปลายภาค) — หน้านี้จึงกรองด้วย "ภาคเรียนที่" อย่างเดียว
   ไม่ใช้ inPeriod() ที่กรองประเภทด้วยเหมือนหน้าอื่นๆ */
const rep = { room:"", subject:"", start:"", periods:2, mode:"", dates:[], hoursWeek:0 };
const addDays = (iso, n) => { const d = new Date(iso+"T00:00:00"); d.setDate(d.getDate()+n); return toISO(d); };
const wdOf = iso => new Date(iso+"T00:00:00").getDay();
const inTerm = r => sameStr(rget(r,"ภาคเรียนที่"), period.term);

/* วันที่ใน Act ของห้อง+วิชานี้ ที่อยู่ในช่วง 18 สัปดาห์นับจากวันที่เริ่ม (รวมทั้งกลางภาคและปลายภาค) */
function actDatesFor(room, subject, from){
  const end = addDays(from, GEN_WEEKS*7 - 1), set = new Set();
  state.activities.forEach(a=>{
    if(a["รายวิชา"]!==subject || a["ระดับชั้น"]!==room || !inTerm(a)) return;
    const k = dateKey(a["วันที่"]);
    if(k && k>=from && k<=end) set.add(k);
  });
  return [...set].sort();
}
/* จำระยะ "จำนวนคาบต่อสัปดาห์" ที่เคยกรอกไว้ต่อห้อง+วิชา ไว้ในเครื่อง เพื่อไม่ต้องพิมพ์ใหม่ทุกครั้ง */
const hoursKey = (room, subject) => `kc_hoursweek_${room}||${subject}`;
function loadHoursWeek(room, subject){
  try{ const v = localStorage.getItem(hoursKey(room, subject)); return v ? Number(v) : ""; }catch(e){ return ""; }
}
function saveHoursWeek(room, subject, v){
  try{
    if(v>0) localStorage.setItem(hoursKey(room, subject), String(v));
    else localStorage.removeItem(hoursKey(room, subject));
  }catch(e){}
}
/* เกณฑ์ มส. (หมดสิทธิ์สอบ): คาบต่อสัปดาห์ × 18 สัปดาห์ × 20% = คาบต่อสัปดาห์ × 3.6 (ปัดขึ้นเสมอ)
   ขาด+ลา "เกิน" ค่านี้ (ไม่ใช่เท่ากับ) ถึงจะติด มส. */
function msThreshold(hoursWeek){
  return hoursWeek>0 ? Math.ceil(hoursWeek * GEN_WEEKS * 0.2 - 1e-9) : null;   // ปัดขึ้นเสมอ (7.2 → 8)
}
/* Homeroom ไม่ลงใน Act และไม่มีจำนวนคาบ → แสดงทุกวัน จ.-ศ. นับจากวันที่เริ่ม ยาว GEN_WEEKS สัปดาห์ */
const isRepHomeroom = subject => isHomeroomName(subject);
function homeroomWeekdays(from){
  const out = [];
  for(let i=0; i<GEN_WEEKS*7; i++){
    const iso = addDays(from, i), wd = wdOf(iso);
    if(wd>=1 && wd<=5) out.push(iso);
  }
  return out;
}
function setRepPeriods(n){
  rep.periods = n;
  qsa("#repPeriods button").forEach(b => b.classList.toggle("on", Number(b.dataset.n)===n));
  qs("#repFieldB").style.display = n>=2 ? "" : "none";
  qs("#repFieldC").style.display = n>=3 ? "" : "none";
}
/* ตัดสินใจว่าจะใช้วันจาก Act หรือคำนวณเอง แล้วโชว์ให้ผู้ใช้เห็น */
function updateRepSource(){
  const room = qs("#repRoom").value, subject = qs("#repSubject").value, start = qs("#repStart").value;
  const note = qs("#repSourceNote"), box = qs("#repCalcBox");
  const hrMode = !!subject && isRepHomeroom(subject);
  qs("#repHoursField").style.display = hrMode ? "none" : "";
  qs("#repStartLbl").textContent = hrMode ? "ตั้งแต่วันที่" : "ตั้งแต่วันที่ (วันสอน A)";
  if(!room || !subject || !start){ note.style.display = "none"; box.style.display = "none"; rep.mode = ""; return; }
  if(hrMode){
    const ds = homeroomWeekdays(start);
    rep.mode = "hr"; box.style.display = "none"; note.style.display = "";
    note.innerHTML = `<b>Homeroom · แสดงทุกวัน จันทร์–ศุกร์ · ${GEN_WEEKS} สัปดาห์</b><span>${ds.length} วัน · ${fmtLong(ds[0])} → ${fmtLong(ds[ds.length-1])} (ไม่ใช้ข้อมูลจาก Act)</span>`;
    return;
  }
  const acts = actDatesFor(room, subject, start);
  note.style.display = "";
  if(acts.length){
    rep.mode = "act"; box.style.display = "none";
    note.innerHTML = `<b>ใช้วันที่จาก Act · ${acts.length} วัน</b><span>${fmtLong(acts[0])} → ${fmtLong(acts[acts.length-1])}</span>`;
  }else{
    rep.mode = "calc"; box.style.display = "";
    note.innerHTML = `<b>ไม่พบวันที่ใน Act ตั้งแต่วันนี้</b><span>ระบบจะคำนวณให้ ${GEN_WEEKS} สัปดาห์ · ระบุจำนวนคาบและวันสอนด้านล่าง</span>`;
  }
}
function fillRepHoursWeek(){
  const room = qs("#repRoom").value, subject = qs("#repSubject").value;
  qs("#repHoursWeek").value = (room && subject) ? loadHoursWeek(room, subject) : "";
}
qsa("#repPeriods button").forEach(b => b.addEventListener("click", ()=> setRepPeriods(Number(b.dataset.n))));
["#repRoom","#repSubject"].forEach(s => qs(s).addEventListener("change", ()=>{ updateRepSource(); fillRepHoursWeek(); }));
qs("#repStart").addEventListener("input", updateRepSource);

qs("#attendReportBtn").addEventListener("click", ()=>{
  const view = qs("#view-attend-report-setup");
  fillRoomSelects(view);
  const r = qs("#attendRoom").value, s = qs("#attendSubject").value;
  if(r){ qs("#repRoom").value = r; fillSubjectSelect(qs("#repRoom")); if(s) qs("#repSubject").value = s; }
  qs("#repStart").value = qs("#attendDate").value || todayISO();
  qs("#repDateB").value = ""; qs("#repDateC").value = "";
  setRepPeriods(rep.periods);
  fillRepHoursWeek();
  updateRepSource();
  showView("view-attend-report-setup");
});

qs("#repStartBtn").addEventListener("click", async ()=>{
  exitFocusMode();
  const room = qs("#repRoom").value, subject = qs("#repSubject").value.trim(), start = qs("#repStart").value;
  if(!room || !subject || !start){ toast("เลือกห้อง วิชา และวันที่เริ่มต้นให้ครบก่อนครับ"); return; }
  showSaving("กำลังโหลดข้อมูลการเช็คชื่อ...");
  await loadAll(["activities","attendance"]);   // ดึง Act + การเช็คชื่อล่าสุด
  hideSaving();
  updateRepSource();
  let dates;
  if(rep.mode === "hr"){
    dates = homeroomWeekdays(start);
  }else if(rep.mode === "act"){
    dates = actDatesFor(room, subject, start);
  }else{
    const raw = [start, qs("#repDateB").value, qs("#repDateC").value].slice(0, rep.periods);
    const err = genDaysError(raw);
    if(err){ toast(err); return; }
    // B, C = วันในสัปดาห์เดียวกับที่เลือก แต่ขยับให้อยู่ในสัปดาห์แรกที่นับจากวันเริ่ม
    const bases = raw.map((d,i)=> i===0 ? d : addDays(start, (wdOf(d)-wdOf(start)+7)%7));
    dates = buildHeaderDates(bases);
  }
  const hoursWeek = rep.mode === "hr" ? 0 : Math.max(0, numOrNull(qs("#repHoursWeek").value) ?? 0);
  if(rep.mode !== "hr") saveHoursWeek(room, subject, hoursWeek);
  Object.assign(rep, { room, subject, start, dates, hoursWeek });
  qs("#repHeadSub").textContent = `${room} · ${subject}`;
  renderPeriodBars();
  renderRepTable();
  showView("view-attend-report");
});

/* ---------- เทียบ Homeroom กับวิชาคณิต (พื้นฐาน/เพิ่มเติม) ของวันเดียวกัน ----------
   ใช้เฉพาะสรุปการมาเรียนวิชา Homeroom: ถ้าสถานะของนักเรียนในวันนั้นไม่ตรงกันระหว่าง Homeroom / คณิตพื้นฐาน / คณิตเพิ่มเติม
   (เฉพาะวิชาที่เช็คในวันนั้นจริง; Homeroom สาย + คณิตมา ถือว่าปกติ) ช่องนั้นจะขึ้นเครื่องหมาย ⚠ แตะดูว่าแต่ละวิชาเช็คอะไรไว้ และแก้ไขได้ทันที */
const MM_LBL = { present:"มา", absent:"ขาด", leave:"ลา", late:"สาย" };
const repSetOf = v => new Set(String(v||"").split(",").map(s=>s.trim()).filter(Boolean));
/* วันที่ -> { absent, leave, late, row } ของห้อง+วิชานี้ในภาคเรียนที่เลือก (เช็คซ้ำวันเดียวกัน ใช้อันล่าสุด) */
function repRecsOf(room, subject){
  const m = new Map();
  state.attendance.forEach(a=>{
    if(!sameStr(a["ระดับชั้น"],room) || !sameStr(a["รายวิชา"],subject) || !inTerm(a)) return;
    const k = dateKey(a["วันที่"]); if(!k) return;
    m.set(k, { absent:repSetOf(a["ขาดเรียน"]), leave:repSetOf(a["ลา"]), late:repSetOf(a["สาย"]), row:a });
  });
  return m;
}
function repStatusIn(recs, name, d){
  const r = recs.get(d); if(!r) return "none";
  return r.absent.has(name) ? "absent" : r.leave.has(name) ? "leave" : r.late.has(name) ? "late" : "present";
}
/* วิชาคณิตของห้องนี้ที่เคยเช็คชื่อไว้ในภาคเรียนนี้ (ชื่อวิชามีคำว่า "คณิต") */
function repMathSubjects(room){
  const set = new Set();
  state.attendance.forEach(a=>{
    if(!sameStr(a["ระดับชั้น"],room) || !inTerm(a)) return;
    const n = String(a["รายวิชา"]||"").trim();
    if(n && /คณิต/.test(n) && !isHomeroomName(n)) set.add(n);
  });
  return [...set].sort((x,y)=> x.localeCompare(y,"th"));
}
const repMathLabel = n => /พื้นฐาน/.test(n) ? "คณิตพื้นฐาน" : /เพิ่มเติม/.test(n) ? "คณิตเพิ่มเติม" : n;
/* ตัดสินว่าไม่ตรงกันหรือไม่ — hr = สถานะ Homeroom (หรือ null ถ้าวันนั้นไม่ได้เช็ค), maths = สถานะวิชาคณิตที่เช็คจริงวันนั้น
   ข้อยกเว้น: Homeroom "สาย" แต่คณิต "มา" ถือว่าปกติ (สายตอนเช้าแต่เข้าทันคาบแรก) ไม่แจ้งเตือน */
function repStatusMismatch(hr, maths){
  if(!maths.length) return false;
  if(new Set(maths).size > 1) return true;          // คณิตพื้นฐาน/เพิ่มเติมเช็คไม่ตรงกันเอง
  if(hr === null) return false;
  const m = maths[0];
  return hr !== m && !(hr === "late" && m === "present");
}
function repIsMismatch(name, d, subjRecs){
  const hr = subjRecs[0].has(d) ? repStatusIn(subjRecs[0], name, d) : null;
  const maths = subjRecs.slice(1).filter(r=>r.has(d)).map(r=>repStatusIn(r, name, d));
  return repStatusMismatch(hr, maths);
}

function ensureRepMmStyle(){
  if(qs("#repMmStyle")) return;
  const st = document.createElement("style"); st.id = "repMmStyle";
  st.textContent = `
  table.score-table td.mm-cell{position:relative; cursor:pointer;}
  table.score-table td.mm-cell .ar{box-shadow:0 0 0 2px #F59E0B;}
  .mm-dot{position:absolute; top:1px; right:2px; font-size:10px; line-height:1; font-style:normal; color:#D97706; pointer-events:none;}
  .mm-warn{background:#FEF3D0; color:#92400E; border-radius:12px; padding:9px 12px; font-size:12.5px; font-weight:500; line-height:1.55; margin-bottom:10px;}
  html[data-theme="cream"] .mm-warn{background:#F6EBCB;}
  html[data-theme="dark"] .mm-warn,html[data-theme="black"] .mm-warn{background:#3A2E12; color:#F5C96B;}
  #modalRepMm .mm-who{font-size:15px; font-weight:700; margin:-6px 0 2px;}
  #modalRepMm .mm-when{font-size:12.5px; color:var(--ink-soft,#6B7488); margin-bottom:12px;}
  #modalRepMm .mm-item{display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 0; border-top:1px solid var(--line,#EEF1F7);}
  #modalRepMm .mm-item .mm-sub{font-size:13.5px; font-weight:600; flex:1; min-width:0;}
  #modalRepMm .mm-item em{font-size:12px; color:#9AA3B8; font-style:normal;}
  #modalRepMm .mm-state{margin:10px 0 14px; padding:9px 12px; border-radius:12px; font-size:12.5px; font-weight:600; background:#FEF3D0; color:#92400E;}
  #modalRepMm .mm-state.ok{background:#E7F6EE; color:#137333;}
  html[data-theme="dark"] #modalRepMm .mm-state,html[data-theme="black"] #modalRepMm .mm-state{background:#3A2E12; color:#F5C96B;}
  html[data-theme="dark"] #modalRepMm .mm-state.ok,html[data-theme="black"] #modalRepMm .mm-state.ok{background:#16301F; color:#8EDDA8;}`;
  document.head.appendChild(st);
}

let repMm = null;
function ensureRepMmModal(){
  if(qs("#modalRepMm")) return;
  const m = document.createElement("div");
  m.className = "modal-backdrop"; m.id = "modalRepMm";
  m.innerHTML = `<div class="modal-sheet">
    <h3>⚠ เช็คไม่ตรงกับวิชาคณิต</h3>
    <div class="mm-who" id="mmWho"></div>
    <div class="mm-when" id="mmWhen"></div>
    <div id="mmItems"></div>
    <div class="mm-state" id="mmState"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="mmCancel">ปิด</button>
      <button class="btn btn-primary" id="mmSave" disabled>บันทึกการแก้ไข</button>
    </div>
  </div>`;
  document.body.appendChild(m);
  const close = ()=> m.classList.remove("active");
  qs("#mmCancel", m).addEventListener("click", close);
  m.addEventListener("click", e=>{ if(e.target===m) close(); });
  qs("#mmItems", m).addEventListener("click", e=>{
    const chip = e.target.closest(".chip"), row = e.target.closest(".mm-item");
    if(!chip || !row || !repMm) return;
    const it = repMm.items[+row.dataset.i]; if(!it || !it.rec) return;
    it.s = chip.dataset.status;
    qsa(".chip", row).forEach(c=> c.classList.toggle("active", c===chip));
    repMmRefresh();
  });
  qs("#mmSave", m).addEventListener("click", saveRepMismatch);
}
function repMmRefresh(){
  const u = repMm; if(!u) return;
  const hrIt = u.items[0], hr = hrIt.rec ? hrIt.s : null;
  const same = !repStatusMismatch(hr, u.items.slice(1).filter(it=>it.rec).map(it=>it.s));
  const box = qs("#mmState");
  box.className = "mm-state" + (same ? " ok" : "");
  box.textContent = same ? "✓ ตอนนี้ทุกวิชาตรงกันแล้ว" : "⚠ ยังไม่ตรงกัน — เลือกสถานะที่ถูกต้องแล้วกดบันทึก";
  qs("#mmSave").disabled = !u.items.some(it=> it.rec && it.s!==it.s0);
}
function openRepMismatch(name, d){
  ensureRepMmStyle(); ensureRepMmModal();
  const st = scoreRoster(rep.room).find(s=>s.label===name);
  const subs = [rep.subject, ...repMathSubjects(rep.room)];
  const items = subs.map((sub,i)=>{
    const recs = repRecsOf(rep.room, sub), has = recs.has(d), s = has ? repStatusIn(recs, name, d) : null;
    return { sub, label: i===0 ? "Homeroom" : repMathLabel(sub), rec:has, s0:s, s };
  });
  repMm = { name, date:d, items };
  qs("#mmWho").innerHTML = `${snum(st?.no)}${esc(name)}`;
  qs("#mmWhen").textContent = `${rep.room} · ${fmtWd(d)} ${fmtLong(d)}`;
  qs("#mmItems").innerHTML = items.map((it,i)=> `<div class="mm-item" data-i="${i}">
    <span class="mm-sub">${esc(it.label)}</span>
    ${it.rec
      ? `<div class="chip-group">${Object.keys(MM_LBL).map(k=>`<button type="button" class="chip${it.s===k?" active":""}" data-status="${k}">${MM_LBL[k]}</button>`).join("")}</div>`
      : `<em>ยังไม่ได้เช็ควันนี้</em>`}
  </div>`).join("");
  repMmRefresh();
  qs("#modalRepMm").classList.add("active");
}
/* สร้างข้อมูลบันทึกจากแถวเดิม โดยเปลี่ยนสถานะของนักเรียนคนเดียว (ใช้ addAttendance ซึ่งเป็น upsert ตามวัน — แก้แถวเดิม ไม่เพิ่มแถวใหม่) */
function repMmPayload(rec, name, status, date){
  const targets = Array.isArray(name) ? name : [name];   // รับได้ทั้งชื่อเดียวและหลายชื่อ (ใช้ตอนแก้ทีเดียวทั้งหมด)
  const row = rec.row;
  const roster = studentsOfRoom(rep.room).map(s=>({ name:String(s["ชื่อ-สกุล"]||"").trim(), no:s["เลขที่"] }));
  const sets = { absent:new Set(rec.absent), leave:new Set(rec.leave), late:new Set(rec.late) };
  targets.forEach(nm=>{
    Object.values(sets).forEach(x=> x.delete(nm));
    if(sets[status]) sets[status].add(nm);
  });
  const idx = n => { const i = roster.findIndex(r=>r.name===n); return i<0 ? 1e9 : i; };
  const names = k => [...sets[k]].sort((a,b)=> idx(a)-idx(b));
  const nos = list => list.map(n=> roster.find(r=>r.name===n)?.no).filter(v=> v!==undefined && v!==null && v!=="").join(", ");
  const A = names("absent"), L = names("leave"), T = names("late");
  return { type:"addAttendance", term:String(row["ภาคเรียนที่"] ?? period.term), ptype:String(row["ประเภท"] ?? ""),
    level:String(row["ระดับชั้น"] ?? rep.room), subject:String(row["รายวิชา"] ?? ""),
    absent:A.join(", "), leave:L.join(", "), late:T.join(", "), date,
    absentNo:nos(A), leaveNo:nos(L), lateNo:nos(T) };
}
async function saveRepMismatch(){
  const u = repMm; if(!u) return;
  const changed = u.items.filter(it=> it.rec && it.s!==it.s0);
  if(!changed.length){ qs("#modalRepMm").classList.remove("active"); return; }
  qs("#modalRepMm").classList.remove("active");
  showSaving("กำลังบันทึกการแก้ไข...");
  try{ const fresh = await apiGet("attendance"); if(Array.isArray(fresh)) state.attendance = fresh; }catch(err){ /* ใช้ข้อมูลที่โหลดไว้ */ }
  let fail = "";
  for(const it of changed){
    const rec = repRecsOf(rep.room, it.sub).get(u.date);
    if(!rec){ fail = `ไม่พบการเช็คชื่อ ${it.label} ของวันนี้แล้ว`; break; }
    const res = await apiPost(repMmPayload(rec, u.name, it.s, u.date));
    if(!res.success){ fail = res.message || "บันทึกไม่สำเร็จ"; break; }
  }
  await loadAll(["attendance"]);
  hideSaving();
  renderRepTable();
  toast(fail || "แก้ไขการเช็คชื่อแล้ว");
}

/* ---------- ปุ่มเดียวแก้ทั้งหมด: Homeroom เช็คว่า "ขาด" แต่วิชาคณิต (พื้นฐาน/เพิ่มเติม) วันเดียวกันเช็คว่า "มา" → แก้ Homeroom เป็น "สาย" ----------
   ถ้าคณิตอีกวิชาเช็คอย่างอื่น (ขาด/ลา/สาย) ถือว่าไม่ชัดเจน: โชว์ให้เห็นแต่ไม่ติ๊กไว้ล่วงหน้า */
let repBulk = null;
function repBulkCandidates(){
  if(rep.mode !== "hr") return [];
  const mathSubs = repMathSubjects(rep.room); if(!mathSubs.length) return [];
  const hrRecs = repRecsOf(rep.room, rep.subject);
  const mRecs = mathSubs.map(sub=> ({ label:repMathLabel(sub), recs:repRecsOf(rep.room, sub) }));
  const out = [];
  scoreRoster(rep.room).forEach(st=>{
    rep.dates.forEach(d=>{
      if(!hrRecs.has(d) || repStatusIn(hrRecs, st.label, d) !== "absent") return;
      const maths = mRecs.filter(m=> m.recs.has(d)).map(m=> ({ label:m.label, s:repStatusIn(m.recs, st.label, d) }));
      if(!maths.some(m=> m.s === "present")) return;
      out.push({ name:st.label, no:st.no, date:d, maths, conflict: maths.some(m=> m.s !== "present"), on:false });
    });
  });
  out.forEach(c=> c.on = !c.conflict);
  return out;
}
function ensureRepBulkModal(){
  if(qs("#modalRepBulk")) return;
  ensureRepMmStyle();
  const st = document.createElement("style"); st.id = "repBulkStyle";
  st.textContent = `
  .mm-fixbtn{display:inline-flex; align-items:center; gap:6px; margin-top:9px; padding:9px 14px; border:0; border-radius:10px; background:#D97706; color:#fff; font:inherit; font-size:13px; font-weight:700; cursor:pointer;}
  .mm-fixbtn:active{opacity:.85;}
  #modalRepBulk .bk-sum{font-size:12.5px; color:var(--ink-soft,#6B7488); margin:-4px 0 10px; line-height:1.55;}
  #modalRepBulk .bk-tools{display:flex; gap:8px; margin-bottom:8px;}
  #modalRepBulk .bk-list{max-height:48vh; overflow:auto; border:1px solid var(--line,#EEF1F7); border-radius:12px;}
  #modalRepBulk .bk-date{position:sticky; top:0; background:var(--card,#fff); font-size:12px; font-weight:700; color:var(--ink-soft,#6B7488); padding:7px 12px; border-bottom:1px solid var(--line,#EEF1F7);}
  #modalRepBulk label.bk-row{display:flex; align-items:center; gap:10px; padding:9px 12px; border-bottom:1px solid var(--line,#EEF1F7); cursor:pointer;}
  #modalRepBulk label.bk-row input{width:18px; height:18px; flex:none; accent-color:#D97706;}
  #modalRepBulk .bk-name{flex:1; min-width:0; font-size:13.5px; font-weight:600;}
  #modalRepBulk .bk-name small{display:block; font-weight:500; font-size:11.5px; color:#9AA3B8; margin-top:1px;}
  #modalRepBulk .bk-name small.cf{color:#D97706;}
  #modalRepBulk .bk-arrow{font-size:12px; font-weight:700; white-space:nowrap; color:#92400E;}
  #modalRepBulk .bk-list > :last-child{border-bottom:0;}`;
  document.head.appendChild(st);
  const m = document.createElement("div");
  m.className = "modal-backdrop"; m.id = "modalRepBulk";
  m.innerHTML = `<div class="modal-sheet">
    <h3>แก้ Homeroom ขาด → สาย ทีเดียว</h3>
    <div class="bk-sum" id="bkSum"></div>
    <div class="bk-tools">
      <button class="btn btn-outline btn-sm" id="bkAll" type="button">เลือกทั้งหมด</button>
      <button class="btn btn-outline btn-sm" id="bkNone" type="button">ไม่เลือก</button>
    </div>
    <div class="bk-list" id="bkList"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="bkCancel" type="button">ปิด</button>
      <button class="btn btn-primary" id="bkSave" type="button" disabled>แก้เป็นสาย</button>
    </div>
  </div>`;
  document.body.appendChild(m);
  const close = ()=> m.classList.remove("active");
  qs("#bkCancel", m).addEventListener("click", close);
  m.addEventListener("click", e=>{ if(e.target===m) close(); });
  qs("#bkAll", m).addEventListener("click", ()=>{ repBulk?.forEach(c=> c.on = true); repBulkRender(); });
  qs("#bkNone", m).addEventListener("click", ()=>{ repBulk?.forEach(c=> c.on = false); repBulkRender(); });
  qs("#bkList", m).addEventListener("change", e=>{
    const cb = e.target.closest("input[data-i]"); if(!cb || !repBulk) return;
    repBulk[+cb.dataset.i].on = cb.checked; repBulkRefresh();
  });
  qs("#bkSave", m).addEventListener("click", saveRepBulk);
}
function repBulkRefresh(){
  const n = repBulk ? repBulk.filter(c=>c.on).length : 0;
  const b = qs("#bkSave"); b.disabled = !n; b.textContent = n ? `แก้เป็นสาย ${n} ช่อง` : "แก้เป็นสาย";
}
function repBulkRender(){
  const list = repBulk || [];
  const byDate = new Map(); list.forEach((c,i)=>{ if(!byDate.has(c.date)) byDate.set(c.date, []); byDate.get(c.date).push(i); });
  qs("#bkList").innerHTML = [...byDate.entries()].map(([d, idxs])=> `<div class="bk-date">${esc(fmtWd(d))} ${esc(fmtLong(d))}</div>` +
    idxs.map(i=>{ const c = list[i];
      const said = c.maths.map(m=> `${esc(m.label)}: ${MM_LBL[m.s] || m.s}`).join(" · ");
      return `<label class="bk-row"><input type="checkbox" data-i="${i}"${c.on?" checked":""}>
        <span class="bk-name">${snum(c.no)}${esc(c.name)}<small class="${c.conflict?"cf":""}">${said}${c.conflict?" · คณิตเช็คไม่ตรงกันเอง":""}</small></span>
        <span class="bk-arrow">ขาด → สาย</span></label>`; }).join("")).join("");
  const conf = list.filter(c=>c.conflict).length;
  qs("#bkSum").innerHTML = `ห้อง ${esc(rep.room)} · พบ <b>${list.length} ช่อง</b> (${new Set(list.map(c=>c.name)).size} คน) ที่ Homeroom เช็คขาด แต่คณิตเช็คว่ามา` +
    (conf ? `<br>⚠ ${conf} ช่องที่คณิตอีกวิชาเช็คอย่างอื่น ไม่ได้ติ๊กไว้ให้ — ตรวจดูแล้วติ๊กเองได้` : "");
  repBulkRefresh();
}
function openRepBulk(){
  const list = repBulkCandidates();
  if(!list.length){ toast("ไม่พบช่องที่ Homeroom ขาด แต่คณิตมาเรียน"); return; }
  ensureRepBulkModal();
  repBulk = list;
  repBulkRender();
  qs("#modalRepBulk").classList.add("active");
}
async function saveRepBulk(){
  const picked = (repBulk||[]).filter(c=>c.on); if(!picked.length) return;
  qs("#modalRepBulk").classList.remove("active");
  showSaving(`กำลังแก้ ${picked.length} ช่อง เป็นสาย...`);
  try{ const fresh = await apiGet("attendance"); if(Array.isArray(fresh)) state.attendance = fresh; }catch(err){ /* ใช้ข้อมูลที่โหลดไว้ */ }
  const byDate = new Map(); picked.forEach(c=>{ if(!byDate.has(c.date)) byDate.set(c.date, []); byDate.get(c.date).push(c.name); });
  const hrRecs = repRecsOf(rep.room, rep.subject);
  let done = 0, skipped = 0, fail = "";
  for(const [d, names] of byDate){
    const rec = hrRecs.get(d);
    const todo = rec ? names.filter(n=> rec.absent.has(n)) : [];   // กันกรณีมีคนแก้ไปแล้ว
    skipped += names.length - todo.length;
    if(!todo.length) continue;
    const res = await apiPost(repMmPayload(rec, todo, "late", d));
    if(!res.success){ fail = res.message || "บันทึกไม่สำเร็จ"; break; }
    done += todo.length;
  }
  await loadAll(["attendance"]);
  hideSaving();
  renderRepTable();
  toast(fail ? `${fail} (แก้ได้แล้ว ${done} ช่อง)` : `แก้เป็นสายแล้ว ${done} ช่อง` + (skipped ? ` · ข้าม ${skipped} ช่องที่ไม่ใช่ขาดแล้ว` : ""));
}

function renderRepTable(){
  const wrap = qs("#repTableWrap"), msBox = qs("#repMsWarn");
  let mmBox = qs("#repMmWarn");
  if(!mmBox){ mmBox = document.createElement("div"); mmBox.id = "repMmWarn"; mmBox.className = "mm-warn"; mmBox.style.display = "none"; msBox.insertAdjacentElement("afterend", mmBox); }
  mmBox.style.display = "none";
  const roster = scoreRoster(rep.room);
  if(roster.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; qs("#repInfo").textContent = ""; msBox.style.display = "none"; return; }

  const recs = repRecsOf(rep.room, rep.subject);   // วันที่ -> { absent, leave, late }
  const statusOf = (name, d) => repStatusIn(recs, name, d);
  // Homeroom: เทียบกับวิชาคณิตของวันเดียวกัน
  const mathSubs = rep.mode === "hr" ? repMathSubjects(rep.room) : [];
  const subjRecs = mathSubs.length ? [recs, ...mathSubs.map(s=> repRecsOf(rep.room, s))] : [];
  if(subjRecs.length) ensureRepMmStyle();
  let mmCells = 0; const mmStudents = new Set();
  const LBL = { present:"✓", absent:"ขาด", leave:"ลา", late:"สาย", none:"·" };
  const today = todayISO();
  const threshold = msThreshold(rep.hoursWeek);

  let thead = `<tr><th class="name-head">ชื่อ</th><th class="sum">ขาด</th><th class="sum">ลา</th><th class="sum">สาย</th>` +
    rep.dates.map(d=>`<th class="${d===today?"today-col":""}${rep.mode==="hr"&&wdOf(d)===1?" wk-start":""}">${fmtShort(d)}<small class="wd">${fmtWd(d)}</small></th>`).join("") + `</tr>`;
  let rows = "";
  const msNames = [];
  roster.forEach(st=>{
    const cnt = { absent:0, leave:0, late:0 };
    const cells = rep.dates.map(d=>{
      const s = statusOf(st.label, d);
      if(cnt[s]!==undefined) cnt[s]++;
      const wk = rep.mode==="hr"&&wdOf(d)===1 ? "wk-start" : "";
      if(subjRecs.length && repIsMismatch(st.label, d, subjRecs)){
        mmCells++; mmStudents.add(st.label);
        return `<td class="${wk} mm-cell" data-n="${esc(st.label)}" data-d="${d}" title="ไม่ตรงกับวิชาคณิต — แตะเพื่อดู/แก้ไข"><span class="ar ar-${s}">${LBL[s]}</span><i class="mm-dot">⚠</i></td>`;
      }
      return `<td class="${wk}"><span class="ar ar-${s}">${LBL[s]}</span></td>`;
    }).join("");
    const sum = k => `<td class="sum"><b class="s-${k} ${cnt[k]?"on":""}">${cnt[k]}</b></td>`;
    const overMs = threshold!=null && (cnt.absent + cnt.leave) > threshold;
    if(overMs) msNames.push(st.label);
    rows += `<tr class="${overMs?"ms-row":""}"><td class="name-cell">${snum(st.no)}${esc(st.label)}${overMs?'<span class="ms-badge">มส.</span>':""}</td>${sum("absent")}${sum("leave")}${sum("late")}${cells}</tr>`;
  });
  wrap.innerHTML = `<table class="score-table"><thead>${thead}</thead><tbody>${rows}</tbody></table>`;
  wrap.onclick = e=>{
    const td = e.target.closest && e.target.closest("td.mm-cell");
    if(td) openRepMismatch(td.dataset.n, td.dataset.d);
  };

  const checked = rep.dates.filter(d=>recs.has(d)).length;
  qs("#repInfo").textContent = `${roster.length} คน · เช็คแล้ว ${checked}/${rep.dates.length} วัน` +
    (threshold!=null ? ` · เกณฑ์ มส. > ${threshold} ครั้ง (ขาด+ลา)` : "");

  if(mmCells){
    mmBox.style.display = "";
    const bulkN = repBulkCandidates().length;
    mmBox.innerHTML = `⚠ เช็คไม่ตรงกับวิชาคณิต <b>${mmCells} ช่อง</b> (${mmStudents.size} คน) · เทียบกับ ${mathSubs.map(s=>esc(repMathLabel(s))).join(", ")} · แตะช่องที่มี ⚠ เพื่อดูว่าแต่ละวิชาเช็คอะไรไว้และแก้ไขได้ทันที` +
      (bulkN ? `<br><button type="button" class="mm-fixbtn" id="repBulkBtn">⚡ แก้ Homeroom ขาด → สาย ทีเดียว (${bulkN} ช่อง)</button>` : "");
    mmBox.onclick = e=>{ if(e.target.closest("#repBulkBtn")) openRepBulk(); };
  }

  if(msNames.length){
    msBox.style.display = "";
    msBox.innerHTML = `⚠ ${msNames.length} คน ขาด+ลา เกิน ${threshold} ครั้ง เข้าเกณฑ์ <b>มส. (หมดสิทธิ์สอบ)</b>: ${msNames.map(esc).join(", ")}`;
  } else {
    msBox.style.display = "none";
  }
}

/* ================= TABS ในหน้าลงคะแนน: งาน 1-5  |  คะแนนสอบ ================= */
function setScoreTab(tab){
  state.score.tab = tab;
  qsa("#scoreTabs [data-tab]").forEach(b=> b.classList.toggle("on", b.dataset.tab===tab));
  const beh = tab==="beh";
  qs("#behPane").style.display = beh ? "" : "none";
  qs("#examPane").style.display = beh ? "none" : "";
  if(!_reduceMotion){ const p = qs(beh ? "#behPane" : "#examPane"); p.classList.remove("pane-in"); void p.offsetWidth; p.classList.add("pane-in"); setTimeout(()=>p.classList.remove("pane-in"), 480); }
  qs("#scoreSaveBtn").style.display = beh ? "" : "none";
  qs("#examSaveBtn").style.display = beh ? "none" : "";
}
qsa("#scoreTabs [data-tab]").forEach(b=> b.addEventListener("click", ()=> setScoreTab(b.dataset.tab)));

/* ================= คะแนนสอบ (ปรนัย / อัตนัย) ================= */
const findExamSetup = (term, type, room, subject) => state.examSetup.find(r =>
  sameStr(r["ภาคเรียนที่"],term) && sameStr(r["ประเภท"],type) && sameStr(r["รายวิชา"],subject) && sameStr(r["ระดับชั้น"],room));
const findExamRow = (term, type, room, subject, name) => state.examRows.find(r =>
  sameStr(r["ภาคเรียนที่"],term) && sameStr(r["ประเภท"],type) && sameStr(r["รายวิชา"],subject) && sameStr(r["ระดับชั้น"],room) && sameStr(r["ชื่อ"],name));
const fmtNum = n => String(Math.round(n*100)/100);

/* สัดส่วนคะแนนสอบ: ปรนัย/อัตนัยแต่ละส่วนเทียบบัญญัติไตรยางศ์เข้ากับ "สัดส่วนที่นับ"
   เช่น ปรนัยเต็ม 20 อัตนัยเต็ม 10 ตั้งสัดส่วน 10:10 -> ได้ปรนัย 15/20 = 7.5, อัตนัย 8/10 = 8 -> รวม 15.5 จาก 20
   ถ้าไม่ใส่สัดส่วน (ว่าง) ใช้คะแนนเต็มเดิมเป็นสัดส่วน = บวกคะแนนดิบเหมือนเดิม */
function examWeights(fm, fe, wm, we){
  const pm = wm!==null && wm!==undefined ? wm : (fm||0);
  const pe = we!==null && we!==undefined ? we : (fe||0);
  return { pm, pe, full: pm + pe, custom: (wm!==null && wm!==undefined) || (we!==null && we!==undefined) };
}
function examWeighted(mc, es, fm, fe, pm, pe){
  const part = (v, f, p) => (v!==null && v!==undefined && f>0) ? v / f * p : 0;
  return part(mc, fm, pm) + part(es, fe, pe);
}

/* โหลดคะแนนสอบที่บันทึกไว้ของ (ภาคเรียน + ประเภทที่เลือก + ห้อง + วิชา) เข้ามาในหน้าจอ */
function loadExamUi(){
  const { room, subject } = state.score, u = state.examUi;
  if(!room || !subject) return;
  const s = findExamSetup(period.term, period.type, room, subject);
  u.mc = numOrNull(s?.["คะแนนเต็มปรนัย"]) ?? "";
  u.es = numOrNull(s?.["คะแนนเต็มอัตนัย"]) ?? "";
  u.wmc = numOrNull(s?.["สัดส่วนปรนัย"]) ?? "";
  u.wes = numOrNull(s?.["สัดส่วนอัตนัย"]) ?? "";
  u.fb = numOrNull(s?.["คะแนนเต็มจิตพิสัย"]) ?? "";
  u.setupOpen = undefined;     // ให้ renderExam ตัดสินใหม่ว่าจะกาง/พับกล่องคะแนนเต็ม
  u.vals = new Map();
  scoreRoster(room).forEach(st=>{
    const r = findExamRow(period.term, period.type, room, subject, st.key);
    u.vals.set(st.key, { beh: numOrNull(r?.["จิตพิสัย"]), mc: numOrNull(r?.["ปรนัย"]), es: numOrNull(r?.["อัตนัย"]) });
  });
  u.dirty = false;
}

function renderExam(){
  const box = qs("#examSetupBox"), wrap = qs("#examWrap"), u = state.examUi;
  const roster = scoreRoster(state.score.room);
  if(roster.length===0){ box.innerHTML = ""; wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; updateExamSaveBar(); return; }
  // ตั้งคะแนนเต็มไว้แล้ว = พับกล่องเก็บ (ให้ตารางลงคะแนนได้พื้นที่เต็ม) / ยังไม่เคยตั้ง = กางไว้ให้กรอก
  if(u.setupOpen===undefined) u.setupOpen = (u.mc==="" && u.es==="" && u.fb==="");
  box.innerHTML = `
    <div class="exam-setup ${u.setupOpen?"open":""}" id="examSetupCard">
      <button type="button" class="ex-head" id="examSetupToggle">
        <span class="ex-head-t">📐 คะแนนเต็ม${esc(period.type)}</span>
        <span class="ex-chips" id="examChips"></span>
        <span class="ex-caret">▾</span>
      </button>
      <div class="ex-body">
        <div class="ex-grid ex-g4">
          <label>จิตพิสัย<input id="examFullBeh" type="number" inputmode="decimal" min="0" step="any" placeholder="เต็ม" value="${esc(u.fb)}"></label>
          <label>ปรนัย<input id="examFullMc" type="number" inputmode="decimal" min="0" step="any" placeholder="เต็ม" value="${esc(u.mc)}"></label>
          <label>อัตนัย<input id="examFullEs" type="number" inputmode="decimal" min="0" step="any" placeholder="เต็ม" value="${esc(u.es)}"></label>
          <div class="ex-sum"><span>สอบเต็ม</span><b id="examFullTot">—</b></div>
        </div>
        <div class="ex-sub">สัดส่วนคะแนนสอบที่นับรวม <small>(เว้นว่าง = ใช้คะแนนเต็มเดิม · เช่น เต็ม 20/10 อยากนับ 10:10 ให้ใส่ 10 กับ 10)</small></div>
        <div class="ex-grid">
          <label>ปรนัย นับเป็น<input id="examWMc" type="number" inputmode="decimal" min="0" step="any" placeholder="เท่าเต็ม" value="${esc(u.wmc)}"></label>
          <label>อัตนัย นับเป็น<input id="examWEs" type="number" inputmode="decimal" min="0" step="any" placeholder="เท่าเต็ม" value="${esc(u.wes)}"></label>
          <div class="ex-sum"><span>รวมนับ</span><b id="examWTot">—</b></div>
        </div>
      </div>
    </div>`;
  let rows = "";
  roster.forEach(st=>{
    const v = u.vals.get(st.key) || { beh:null, mc:null, es:null };
    rows += `<tr data-name="${esc(st.key)}"><td class="name-cell">${snum(st.no)}${esc(st.label)}</td>
      <td><input class="exam-in" data-k="beh" type="number" inputmode="decimal" step="any" value="${v.beh===null?"":v.beh}"></td>
      <td><input class="exam-in" data-k="mc" type="number" inputmode="decimal" min="0" step="any" value="${v.mc===null?"":v.mc}"></td>
      <td><input class="exam-in" data-k="es" type="number" inputmode="decimal" min="0" step="any" value="${v.es===null?"":v.es}"></td>
      <td class="exam-tot"></td></tr>`;
  });
  wrap.innerHTML = `<table class="score-table exam-table"><thead><tr><th class="name-head">ชื่อ</th><th>จิตพิสัย<small class="wd" id="behHeadFull"></small></th><th>ปรนัย</th><th>อัตนัย</th><th>รวม<small class="wd" id="examTotFull"></small></th></tr></thead><tbody>${rows}</tbody></table>
    <div class="hint" style="padding:10px 12px 0;">จิตพิสัยพิมพ์คะแนนเองได้ (ใส่เกินคะแนนเต็มได้เล็กน้อยเพื่อปัดคะแนน — ช่องจะเป็นสีเหลือง) · ปรนัย/อัตนัย ช่องสีแดง = เกินคะแนนเต็ม · รวมปัดเป็นจำนวนเต็ม · กด "บันทึกคะแนนสอบ" ด้านล่างครั้งเดียว</div>`;
  refreshExamCalc();
}
/* คำนวณรวม/ตรวจเกินคะแนนเต็มโดยไม่วาดตารางใหม่ (ไม่ให้แป้นพิมพ์หลุด) */
function refreshExamCalc(){
  const u = state.examUi, fm = numOrNull(u.mc), fe = numOrNull(u.es), fb = numOrNull(u.fb);
  const W = examWeights(fm, fe, numOrNull(u.wmc), numOrNull(u.wes));
  const tot = qs("#examFullTot"); if(tot) tot.textContent = (fm===null && fe===null) ? "—" : fmtNum((fm||0)+(fe||0));
  const wtot = qs("#examWTot"); if(wtot) wtot.textContent = W.full>0 ? fmtNum(W.full) : "—";
  const chips = qs("#examChips");
  if(chips){
    const parts = [];
    if(fb!==null) parts.push(`จิต ${fmtNum(fb)}`);
    if(fm!==null) parts.push(`ปรนัย ${fmtNum(fm)}`);
    if(fe!==null) parts.push(`อัตนัย ${fmtNum(fe)}`);
    chips.textContent = parts.length ? parts.join(" · ") : "ยังไม่ได้ตั้ง · แตะเพื่อตั้งคะแนนเต็ม";
  }
  const bh = qs("#behHeadFull"); if(bh) bh.textContent = fb!==null ? `เต็ม ${fmtNum(fb)}` : "";
  const th = qs("#examTotFull"); if(th) th.textContent = W.full>0 ? `เต็ม ${fmtNum(W.full)}` : "";
  let filled = 0;
  qsa("#examWrap tr[data-name]").forEach(tr=>{
    const v = u.vals.get(tr.dataset.name) || { beh:null, mc:null, es:null };
    const over = (val, full) => val!==null && (val<0 || (full!==null && val>full));
    qs('[data-k="mc"]', tr).classList.toggle("over", over(v.mc, fm));
    qs('[data-k="es"]', tr).classList.toggle("over", over(v.es, fe));
    const be = qs('[data-k="beh"]', tr);
    be.classList.toggle("over", v.beh!==null && v.beh<0);                                 // ติดลบ = แดง
    be.classList.toggle("plus", v.beh!==null && v.beh>=0 && fb!==null && v.beh>fb);       // เกินเต็ม = เหลือง (อนุญาต ใช้ปัดคะแนน)
    const has = v.mc!==null || v.es!==null;
    if(has || v.beh!==null) filled++;
    const raw = W.custom ? examWeighted(v.mc, v.es, fm, fe, W.pm, W.pe) : (v.mc||0)+(v.es||0);
    qs(".exam-tot", tr).innerHTML = has ? `<b>${Math.round(raw + 1e-9)}</b>` : "";       // ปัดเศษแบบปกติ .5 ขึ้น ไม่เหลือทศนิยม
  });
  const info = qs("#examInfo"); if(info) info.textContent = `${u.vals.size} คน · ลงแล้ว ${filled}`;
  updateExamSaveBar();
}
/* วาดใหม่แค่วงกลมจิตพิสัยช่องเดียว (กันตารางกระพริบ/แป้นพิมพ์หลุดตอนพิมพ์ปรนัย-อัตนัยอยู่) */
function refreshExamBehCircle(name){
  const v = state.examUi.vals.get(name); if(!v) return;
  const el = qs(`.beh-circle[data-name="${CSS.escape(name)}"]`); if(!el) return;
  el.className = `score-circle beh-circle ${v.beh===null ? "" : `filled v${v.beh}`}`;
  el.textContent = v.beh===null ? "" : v.beh;
}
function updateExamSaveBar(){ const b = qs("#examSaveBtn"); if(b) b.disabled = !state.examUi.dirty; }

qs("#examSetupBox").addEventListener("input", e=>{
  const u = state.examUi;
  if(e.target.id==="examFullMc") u.mc = e.target.value;
  else if(e.target.id==="examFullEs") u.es = e.target.value;
  else if(e.target.id==="examFullBeh") u.fb = e.target.value;
  else if(e.target.id==="examWMc") u.wmc = e.target.value;
  else if(e.target.id==="examWEs") u.wes = e.target.value;
  else return;
  u.dirty = true; refreshExamCalc();
});
qs("#examSetupBox").addEventListener("click", e=>{      // พับ/กางกล่องคะแนนเต็ม (ไม่วาดตารางใหม่)
  if(!e.target.closest("#examSetupToggle")) return;
  const c = qs("#examSetupCard"), body = c.querySelector(".ex-body");
  const opening = !c.classList.contains("open") || c.classList.contains("collapsing");
  state.examUi.setupOpen = opening;
  if(_reduceMotion || !body.animate){ c.classList.toggle("open"); return; }
  if(c._anim){ c._anim.onfinish = null; c._anim.cancel(); }
  c.classList.remove("collapsing");
  const pb = getComputedStyle(body).paddingBottom;
  body.style.overflow = "hidden";
  const endAnim = ()=>{ body.style.overflow = ""; c._anim = null; };
  if(opening){
    c.classList.add("open");
    const h = body.scrollHeight;
    c._anim = body.animate([{ height:"0px", paddingBottom:"0px", opacity:0 }, { height:h+"px", paddingBottom:pb, opacity:1 }], { duration:420, easing:"cubic-bezier(.22,1,.36,1)" });
    c._anim.onfinish = endAnim;
  } else {
    const h = body.offsetHeight;
    c.classList.add("collapsing");
    c._anim = body.animate([{ height:h+"px", paddingBottom:pb, opacity:1 }, { height:"0px", paddingBottom:"0px", opacity:0 }], { duration:300, easing:"cubic-bezier(.4,0,.2,1)", fill:"forwards" });
    const a = c._anim;
    a.onfinish = ()=>{ c.classList.remove("open","collapsing"); a.cancel(); endAnim(); };
  }
});
qs("#examWrap").addEventListener("input", e=>{
  const inp = e.target.closest(".exam-in"); if(!inp) return;
  const tr = inp.closest("tr"), v = state.examUi.vals.get(tr.dataset.name); if(!v) return;
  v[inp.dataset.k] = numOrNull(inp.value);
  state.examUi.dirty = true; refreshExamCalc();
});
qs("#examSaveBtn").addEventListener("click", async ()=>{
  const u = state.examUi, { room, subject } = state.score;
  const fm = numOrNull(u.mc), fe = numOrNull(u.es), fb = numOrNull(u.fb);
  let bad = false;
  u.vals.forEach(v=>{
    if(v.beh!==null && v.beh<0) bad = true;      // จิตพิสัยเกินเต็มได้ (ปัดคะแนน) แต่ห้ามติดลบ
    if(v.mc!==null && (v.mc<0 || fm===null || v.mc>fm)) bad = true;
    if(v.es!==null && (v.es<0 || fe===null || v.es>fe)) bad = true;
  });
  if(bad){ toast("มีคะแนนเกินคะแนนเต็ม หรือยังไม่ได้ใส่คะแนนเต็ม — ตรวจช่องสีแดงก่อนครับ"); return; }
  const wm = numOrNull(u.wmc), we = numOrNull(u.wes);
  if((wm!==null && wm<0) || (we!==null && we<0)){ toast("สัดส่วนคะแนนต้องไม่ติดลบครับ"); return; }
  const items = [...u.vals].map(([name, v]) => ({ name, beh:v.beh, mc:v.mc, es:v.es }));
  qs("#examSaveBtn").disabled = true;
  showSaving("กำลังบันทึกคะแนนสอบ...");
  const res = await apiPost({ type:"saveExam", term:period.term, ptype:period.type, subject, level:room, fullMc:fm, fullEs:fe, wMc:wm, wEs:we, fullBeh:fb, items });
  if(res.success){
    await loadAll(["exam","examSetup"]);
    loadExamUi(); renderExam();
    hideSaving();
    toast("บันทึกคะแนนสอบแล้ว ✓");
  } else if(res.network){
    // เน็ตสะดุดตอนรอผล แต่ saveExam เป็น upsert — โหลดชีทมาเช็คก่อนว่าบันทึกไปแล้วจริงหรือยัง
    await loadAll(["exam","examSetup"]);
    const s = findExamSetup(period.term, period.type, room, subject);
    const ok = s && numOrNull(s["คะแนนเต็มปรนัย"])===fm && numOrNull(s["คะแนนเต็มอัตนัย"])===fe && numOrNull(s["สัดส่วนปรนัย"])===wm && numOrNull(s["สัดส่วนอัตนัย"])===we && numOrNull(s["คะแนนเต็มจิตพิสัย"])===fb;
    hideSaving();
    if(ok){ loadExamUi(); renderExam(); toast("การเชื่อมต่อสะดุดแต่บันทึกสำเร็จแล้ว ✓ (ตรวจกับชีทให้แล้ว)"); }
    else { updateExamSaveBar(); toast(res.message || "บันทึกไม่สำเร็จ"); }
  } else { hideSaving(); updateExamSaveBar(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});

/* ================= สรุปคะแนน + ตัดเกรด ================= */
const GRADES = [[80,"4"],[75,"3.5"],[70,"3"],[65,"2.5"],[60,"2"],[55,"1.5"],[50,"1"]];
const PASS_MIN = GRADES[GRADES.length-1][0];   // คะแนนรวมต่ำสุดที่ได้เกรด 1 (= 50) — ใช้คำนวณคะแนนปลายภาคเมื่อแก้ 0 → 1
const gradeOf = n => { for(const [min,g] of GRADES) if(n>=min) return g; return "0"; };
/* สัดส่วนแยกตามครึ่งภาค: กลางภาค = เก็บ 15 + จิต 5 + สอบ 20 = 40 · ปลายภาค = เก็บ 25 + จิต 5 + สอบ 30 = 60 · รวม 100
   (m = กลางภาค · f = ปลายภาค) */
const WDEFAULT = { workm:15, behm:5, mid:20, workf:25, behf:5, fin:30 };
const WLABEL = { workm:"คะแนนเก็บ กลางภาค", behm:"จิตพิสัย กลางภาค", mid:"สอบกลางภาค", workf:"คะแนนเก็บ ปลายภาค", behf:"จิตพิสัย ปลายภาค", fin:"สอบปลายภาค" };
/* สัดส่วนคะแนนอยู่ใน Apps Script (SCORE_WEIGHTS) — หน้าเว็บอ่านอย่างเดียว */
function loadWeights(){
  const W = state.weights || {}, by = (W.bySubject||{})[state.score.subject] || {};
  const m = { ...(W.default||{}), ...by }, out = {};
  // เอาเฉพาะคีย์ใหม่ (Apps Script เก่าที่ยังส่ง work/beh มาจะถูกข้าม ใช้ค่าเริ่มต้นแทน)
  Object.keys(WDEFAULT).forEach(k=>{ const v = Number(m[k]); out[k] = (m[k]!==undefined && m[k]!==null && m[k]!=="" && isFinite(v)) ? v : WDEFAULT[k]; });
  return out;
}
const fmt1 = n => String(Math.round(n*10)/10);

function computeSummary(w, ov){
  const { room, subject } = state.score, term = period.term;
  const roster = scoreRoster(room);
  const T = s => String(s ?? "").trim();

  // หัวคะแนนที่มีชื่องาน = "งาน" (จิตพิสัยไม่ใช้หัวคะแนนรายวันแล้ว — กรอกคะแนนเองในแท็บคะแนนสอบ)
  const cols = [], seen = new Set();
  state.activities.forEach(a=>{
    if(!sameStr(a["รายวิชา"],subject) || !sameStr(a["ระดับชั้น"],room) || !sameStr(a["ภาคเรียนที่"],term)) return;
    const d = dateKey(a["วันที่"]), t = T(a["ประเภท"]);
    if(!d || !TYPES.includes(t) || seen.has(t+"|"+d)) return;
    seen.add(t+"|"+d);
    if(T(a["งาน"])) cols.push({ t, d, m: isExtraAct(a) ? 2 : 1 });   // m = น้ำหนักคอลัมน์ (Extra = 2 งาน)
  });
  const smap = new Map();
  state.scores.forEach(s=>{
    if(!sameStr(s["ระดับชั้น"],room) || !sameStr(s["ภาคเรียนที่"],term) || !sameStr(s["รายวิชา"],subject)) return;
    const d = dateKey(s["วันที่"]), v = numOrNull(s["คะแนน"]);
    if(!d || v===null) return;
    smap.set(`${T(s["ประเภท"])}|${T(s["ชื่อ"])}|${d}`, v);
  });
  const sk = (c, st) => `${c.t}|${T(st.key)}|${c.d}`;
  // นับเฉพาะคอลัมน์ที่มีคนได้คะแนนแล้ว (ยังไม่ถึงวันสอนจะไม่ถูกนับเป็นคะแนนที่หายไป)
  const used = cols.filter(c => roster.some(st => smap.has(sk(c, st))));
  const usedWorkT = {};   // จำนวนงานที่นับแล้วของแต่ละครึ่งภาค (Extra = 2 งาน)
  TYPES.forEach(t=>{ usedWorkT[t] = used.filter(c=>c.t===t).reduce((a,c)=> a + c.m, 0); });
  const usedWork = usedWorkT["กลางภาค"] + usedWorkT["ปลายภาค"];
  const WK = { "กลางภาค":w.workm, "ปลายภาค":w.workf }, BH = { "กลางภาค":w.behm, "ปลายภาค":w.behf }, EX = { "กลางภาค":w.mid, "ปลายภาค":w.fin };

  const full = {}, exW = {}, fb = {};
  TYPES.forEach(t=>{
    const s = findExamSetup(term, t, room, subject);
    const W = examWeights(numOrNull(s?.["คะแนนเต็มปรนัย"]), numOrNull(s?.["คะแนนเต็มอัตนัย"]), numOrNull(s?.["สัดส่วนปรนัย"]), numOrNull(s?.["สัดส่วนอัตนัย"]));
    full[t] = W.full;
    exW[t] = { fm: numOrNull(s?.["คะแนนเต็มปรนัย"]), fe: numOrNull(s?.["คะแนนเต็มอัตนัย"]), pm: W.pm, pe: W.pe };
    fb[t] = numOrNull(s?.["คะแนนเต็มจิตพิสัย"]);
    if(ov && ov.t===t && ov.fb!==undefined && ov.fb!==null) fb[t] = ov.fb;      // พรีวิวตอนยังไม่เคยตั้งคะแนนเต็มจิตพิสัย
  });
  // จิตพิสัย: แยกกลางภาค/ปลายภาค — คะแนนที่ได้ ÷ คะแนนเต็มจิตพิสัยของครึ่งภาคนั้น × น้ำหนักจิตพิสัยของครึ่งภาคนั้น (กลาง 5 / ปลาย 5)
  const fbSum = TYPES.reduce((a,t)=> a + (fb[t]>0 ? fb[t] : 0), 0);   // > 0 = ตั้งคะแนนเต็มจิตพิสัยอย่างน้อยครึ่งภาคหนึ่งแล้ว
  // คะแนนเต็มที่ "ได้จริง" ของแต่ละครึ่งภาค (ใช้หาเปอร์เซ็นต์ข้างช่องรวม): งาน + จิตพิสัย + สอบ เฉพาะส่วนที่ตั้งค่าไว้แล้ว
  const maxOf = t => {
    const wk = usedWorkT[t] ? WK[t] : 0;
    const bh = fb[t]>0 ? BH[t] : 0;
    const ex = full[t]>0 ? EX[t] : 0;
    return wk + bh + ex;
  };
  const maxm = maxOf("กลางภาค"), maxf = maxOf("ปลายภาค");

  // การมาเรียนทั้งภาคเรียน (ขาด+ลา) เทียบเกณฑ์ มส. = คาบ/สัปดาห์ × 18 × 20%
  const hw = Number(loadHoursWeek(room, subject)) || 0, threshold = msThreshold(hw);
  const toSet = v => new Set(String(v||"").split(",").map(s=>s.trim()).filter(Boolean));
  const recs = new Map();
  state.attendance.forEach(a=>{
    if(!sameStr(a["ระดับชั้น"],room) || !sameStr(a["รายวิชา"],subject) || !inTerm(a)) return;
    const k = dateKey(a["วันที่"]); if(!k) return;
    recs.set(k, { absent:toSet(a["ขาดเรียน"]), leave:toSet(a["ลา"]) });
  });

  const nameRows = studentsOfRoom(room);
  const rows = roster.map(st=>{
    const o = { st };
    o.bRaw = {};
    o.workm = 0; o.workf = 0;
    TYPES.forEach(t=>{
      const sum = used.filter(c=>c.t===t).reduce((a,c)=> a + (smap.get(sk(c,st))||0) * c.m, 0);   // Extra คูณ 2
      o["work"+TK[t]] = usedWorkT[t] ? sum / (5*usedWorkT[t]) * WK[t] : 0;   // งานแต่ละครึ่งภาคคิดแยกกัน เต็ม 15 / 25
      const r = findExamRow(term, t, room, subject, st.key);
      let b = numOrNull(r?.["จิตพิสัย"]);
      if(ov && ov.name===st.key && ov.t===t) b = ov.v;
      o.bRaw[t] = b;
      o["beh"+TK[t]] = (fb[t]>0 && b!==null) ? b / fb[t] * BH[t] : 0;
      const mc = numOrNull(r?.["ปรนัย"]), es = numOrNull(r?.["อัตนัย"]);
      let ex = 0;
      if(full[t]>0 && (mc!==null || es!==null)){
        const sc = Math.round(examWeighted(mc, es, exW[t].fm, exW[t].fe, exW[t].pm, exW[t].pe) + 1e-9);   // คะแนนสอบปัดเป็นจำนวนเต็มเหมือนหน้าลงคะแนน
        ex = sc / full[t] * EX[t];
      }
      o["ex"+TK[t]] = ex;
    });
    // คะแนนรวมทุกช่อง (รวมกลางภาค / รวมปลายภาค / รวมทั้งภาค) ปัดเศษปกติเป็นจำนวนเต็ม (.5 ขึ้นไปปัดขึ้น) จากค่าจริงก่อนปัด
    o.midRaw = o.workm + o.behm + o.exm;
    o.finRaw = o.workf + o.behf + o.exf;
    o.total = o.midRaw + o.finRaw;
    o.mid = Math.round(o.midRaw + 1e-9);
    o.fin = Math.round(o.finRaw + 1e-9);
    o.r = Math.round(o.total + 1e-9);                       // ปัดเป็นจำนวนเต็มก่อนตัดเกรด
    o.grade = gradeOf(o.r);
    o.near = o.r >= 45 && o.r < 80 && o.r % 5 === 4;         // ขาดอีก 1 คะแนนจะได้เกรดสูงขึ้น (49, 54, 59, 64, 69, 74, 79)

    // สถานะ มส. / ติด 0 จากชีท Blocked (แยกตามภาคเรียน + ห้อง + วิชา)
    o.ms = blkFromRec(findBlocked(term, room, subject, st, "มส"));
    o.zero = blkFromRec(findBlocked(term, room, subject, st, "0"));
    o.gEff = (o.grade==="0" && o.zero.on && o.zero.fixed) ? "1" : o.grade;    // 0 ที่แก้แล้ว = เกรด 1
    // 0 ที่แก้แล้ว: คะแนนรวมใหม่ = 50 ⇒ คะแนนรวมปลายภาคที่ต้องกรอกในระบบโรงเรียน = 50 − คะแนนรวมกลางภาค
    o.zFix = o.grade==="0" && o.zero.on && o.zero.fixed;
    o.finNew = o.zFix ? Math.max(0, Math.round((PASS_MIN - o.mid)*10)/10) : null;
    o.pctm = maxm>0 ? o.mid / maxm * 100 : null;
    o.pctf = maxf>0 ? o.fin / maxf * 100 : null;
    o.pctfNew = (o.zFix && maxf>0) ? o.finNew / maxf * 100 : null;

    let ab = 0, lv = 0;
    recs.forEach(r=>{ if(r.absent.has(st.label)) ab++; else if(r.leave.has(st.label)) lv++; });
    o.al = ab + lv;
    o.over = threshold!=null && o.al > threshold;
    return o;
  });
  return { rows, usedWork, usedWorkT, full, fb, fbSum, hw, threshold, maxm, maxf };
}

const wFoldOpen = () => { try{ return localStorage.getItem("kc_wFold")!=="0"; }catch(e){ return true; } };
function renderWeights(){
  const w = loadWeights(), box = qs("#sumWeights");
  const hw = loadHoursWeek(state.score.room, state.score.subject);
  box.innerHTML = `<details class="w-fold" id="wFold" ${wFoldOpen() ? "open" : ""}>
    <summary><span class="w-title">⚖️ สัดส่วนคะแนน (%) · ภาคเรียนที่ ${period.term}</span><span class="w-mini" id="wMini"></span></summary>
    <div class="w-body">
    <div class="w-half-title">กลางภาค · รวม <b>${fmt1(w.workm+w.behm+w.mid)}</b></div>
    <div class="w-grid w-grid3">${["workm","behm","mid"].map(k=>`<label><span>${WLABEL[k].replace(/ กลางภาค$/,"")}</span><b class="w-val">${fmt1(w[k])}</b></label>`).join("")}</div>
    <div class="w-half-title">ปลายภาค · รวม <b>${fmt1(w.workf+w.behf+w.fin)}</b></div>
    <div class="w-grid w-grid3">${["workf","behf","fin"].map(k=>`<label><span>${WLABEL[k].replace(/ ปลายภาค$/,"")}</span><b class="w-val">${fmt1(w[k])}</b></label>`).join("")}</div>
    <div class="w-total" id="wTotal"></div>
    <div class="hint" style="margin:6px 0 0;">✏️ อยากแก้สัดส่วน → เปิด Apps Script แล้วแก้ <b>SCORE_WEIGHTS</b> (บนสุดของไฟล์ — workm / behm / mid / workf / behf / fin) จากนั้น Deploy › เวอร์ชันใหม่ แล้วรีเฟรชหน้านี้</div>
    <div class="w-hours"><label><span>คาบ/สัปดาห์ <small>(ใช้หาเกณฑ์ มส. = ×18 สัปดาห์ ×20%)</small></span><input type="number" inputmode="numeric" min="0" step="1" data-hw="1" placeholder="เช่น 2" value="${hw===""?"":hw}"></label></div>
    <div class="hint" style="margin:8px 0 0;">คะแนนเก็บ = หัวคะแนนที่ตั้งชื่องานไว้ (คิดแยกกลางภาค/ปลายภาค) · จิตพิสัย = คะแนนที่กรอกเองในแท็บคะแนนสอบ (เทียบกับคะแนนเต็มจิตพิสัยของครึ่งภาคนั้น) · สอบ = (ปรนัย+อัตนัย ปัดเป็นจำนวนเต็ม) ÷ คะแนนเต็ม · แตะ ✎ ข้างช่องจิตเพื่อแก้คะแนนได้เลย</div>
    </div></details>`;
  qs("#wFold").addEventListener("toggle", e=>{ try{ localStorage.setItem("kc_wFold", e.target.open ? "1" : "0"); }catch(err){} });
}
const readWeights = loadWeights;
qs("#sumWeights").addEventListener("input", e=>{
  if(e.target.dataset.hw!==undefined){ saveHoursWeek(state.score.room, state.score.subject, Math.max(0, numOrNull(e.target.value) ?? 0)); renderSumTable(); return; }
});

let sumCur = null;     // ผลสรุปล่าสุดที่วาดอยู่ (ให้ปุ่มดินสอ/ปุ่มเกรดอ้างถึง)
const msDisKey = st => `kc_msno|${period.term}|${state.score.room}|${state.score.subject}|${st.key}`;
const msDismissed = st => { try{ return localStorage.getItem(msDisKey(st))==="1"; }catch(e){ return false; } };
const setMsDismissed = (st, on) => { try{ on ? localStorage.setItem(msDisKey(st), "1") : localStorage.removeItem(msDisKey(st)); }catch(e){} };
const gCls = g => g==="มส" ? "gms" : "g" + String(g).replace(".","_");

/* ช่องเกรด: มส. → 0 → 1 (มส. แก้แล้วเกรดตามคะแนนจริง · 0 แก้แล้วได้สูงสุดเกรด 1 สีม่วง) */
function gradeCellHTML(o, i){
  let main, sub = "";
  if(o.ms.on && !o.ms.fixed){
    main = `<button type="button" class="gr gms gbtn" data-act="ms" data-i="${i}">มส.</button>`;
    sub = `<small class="gsub">แก้แล้ว → <b class="${gCls(o.gEff)}">${o.gEff}</b></small>`;
  } else if(o.grade==="0"){
    main = o.gEff==="1"
      ? `<button type="button" class="gr gfix gbtn" data-act="zerofix" data-i="${i}">1</button>`
      : `<button type="button" class="gr g0 gbtn" data-act="zero" data-i="${i}">0</button>`;
    sub = o.gEff==="1" ? `<small class="gsub fixed">แก้ 0 แล้ว</small>` : `<small class="gsub">แตะเพื่อแก้ 0</small>`;
  } else {
    main = `<span class="gr ${gCls(o.grade)}">${o.grade}</span>`;
    if(o.near) sub = `<small class="near-tag">อีก 1 → ${gradeOf(o.r+1)}</small>`;
  }
  if(o.ms.on && o.ms.fixed) sub += `<small class="gsub fixed">มส. แก้แล้ว</small>`;
  // ขาด+ลา เกินเกณฑ์ และยังไม่ได้ให้ มส. → ต้องพิจารณา
  if(o.over && !o.ms.on){
    sub += msDismissed(o.st)
      ? `<button type="button" class="chip-dis" data-act="consider" data-i="${i}">ไม่ให้ มส. · พิจารณาแล้ว</button>`
      : `<button type="button" class="chip-consider" data-act="consider" data-i="${i}">⚠ พิจารณา มส.</button>`;
  }
  return `<td class="gcell">${main}${sub}</td>`;
}

/* ส่งคะแนนสรุปรายคน (เก็บ/จิตพิสัย/กลางภาค/ปลายภาค/รวม) ไปเก็บในคอลัมน์ "คะแนนสรุป" ของ NameList — ทำเงียบๆ ไม่บล็อกหน้าจอ */
const _sumSent = new Map(); let _sumTimer = null;
function syncScoreSummary(S){
  if(state.gsOld || !S || !S.rows.length) return;
  const { room, subject } = state.score, term = period.term;
  const items = S.rows.map(o=>({ name:o.st.key, no:o.st.no, w:o.workm+o.workf, b:o.behm+o.behf, m:o.exm, f:o.exf, t:o.r }));
  const sig = JSON.stringify(items), k = term+"|"+room+"|"+subject;
  if(_sumSent.get(k)===sig) return;
  clearTimeout(_sumTimer);
  _sumTimer = setTimeout(async ()=>{
    try{
      const r = await apiPost({ type:"saveScoreSummary", term, subject, level:room, items });
      if(r && r.success) _sumSent.set(k, sig);
    }catch(e){}
  }, 1500);
}
function renderSumTable(){
  const w = readWeights(), wrap = qs("#sumTableWrap");
  const wsum = Object.values(w).reduce((a,b)=>a+b, 0);
  const tot = qs("#wTotal");
  tot.className = "w-total " + (Math.abs(wsum-100) < 0.001 ? "ok" : "bad");
  const mini = qs("#wMini"); if(mini) mini.textContent = `กลางภาค ${fmt1(w.workm+w.behm+w.mid)} · ปลายภาค ${fmt1(w.workf+w.behf+w.fin)}` + (Math.abs(wsum-100) < 0.001 ? "" : " ⚠");
  tot.innerHTML = Math.abs(wsum-100) < 0.001 ? `รวม <b>100</b>% ✓` : `รวม <b>${fmt1(wsum)}</b>% — ควรเป็น 100 (คะแนนเต็มจะเป็น ${fmt1(wsum)})`;

  const roster = scoreRoster(state.score.room);
  if(roster.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; qs("#sumStats").innerHTML = ""; return; }
  const S = computeSummary(w);
  sumCur = S;
  syncScoreSummary(S);

  let head = `<tr class="r1"><th class="name-head" rowspan="2">ชื่อ</th><th colspan="5" class="g-mid">กลางภาค</th><th colspan="5" class="g-fin">ปลายภาค</th><th colspan="2" class="g-all">ทั้งภาค</th></tr>
    <tr class="r2"><th>งาน</th><th>จิต</th><th>สอบ</th><th class="tot">รวม</th><th class="pct">%</th><th>งาน</th><th>จิต</th><th>สอบ</th><th class="tot">รวม</th><th class="pct">%</th><th class="tot">รวม</th><th>เกรด</th></tr>`;
  let body = "";
  const dist = {}; let nearN = 0, considerN = 0;
  S.rows.forEach((o,i)=>{
    dist[(o.ms.on && !o.ms.fixed) ? "มส" : o.gEff] = (dist[(o.ms.on && !o.ms.fixed) ? "มส" : o.gEff]||0) + 1;
    if(o.near) nearN++;
    const consider = o.over && !o.ms.on && !msDismissed(o.st);
    if(consider) considerN++;
    const c = v => `<td>${fmt1(v)}</td>`, t = v => `<td class="tot">${fmt1(v)}</td>`;
    const beh = tp => {
      const raw = o.bRaw[tp], f = S.fb[tp];
      const rawTxt = raw!==null ? `<small class="braw">${fmtNum(raw)}${f>0 ? "/"+fmtNum(f) : ""}</small>` : "";
      return `<td class="behcell"><span class="bv">${fmt1(tp==="กลางภาค" ? o.behm : o.behf)}</span><button type="button" class="pen" data-i="${i}" data-t="${tp}" title="แก้จิตพิสัย${tp}" aria-label="แก้จิตพิสัย${tp}">✎</button>${rawTxt}</td>`;
    };
    /* เปอร์เซ็นต์ปัดขึ้นเป็นจำนวนเต็ม (กันเศษลอยตัวเลขเช่น 80.0000001 ไม่ให้ขึ้นเป็น 81) */
    const pctTxt = v => v===null ? "–" : Math.ceil(v - 1e-9) + "%";
    const pct = v => `<td class="pct">${pctTxt(v)}</td>`;
    // ติด 0 ที่แก้แล้ว: คะแนนเก่าขีดฆ่าสีแดง แล้วโชว์คะแนนใหม่ (ปลายภาค = 50 − กลางภาค · รวมทั้งภาค = 50)
    const chg = (oldTxt, newTxt) => `<s class="oldv">${oldTxt}</s><b class="newv">${newTxt}</b>`;
    const finCell = o.zFix ? `<td class="tot fixedv">${chg(fmt1(o.fin), fmt1(o.finNew))}</td>` : t(o.fin);
    const finPct = o.zFix ? `<td class="pct fixedv">${chg(pctTxt(o.pctf), pctTxt(o.pctfNew))}</td>` : pct(o.pctf);
    const grandCell = o.zFix ? `<td class="tot grand fixedv">${chg(o.r, PASS_MIN)}</td>` : `<td class="tot grand">${o.r}</td>`;
    body += `<tr class="${o.near?"near":""} ${consider?"consider":""}"><td class="name-cell">${snum(o.st.no)}${esc(o.st.label)}${o.over ? `<small class="al-tag">ขาด+ลา ${o.al}/${S.threshold}</small>` : ""}</td>
      ${c(o.workm)}${beh("กลางภาค")}${c(o.exm)}${t(o.mid)}${pct(o.pctm)}${c(o.workf)}${beh("ปลายภาค")}${c(o.exf)}${finCell}${finPct}
      ${grandCell}
      ${gradeCellHTML(o, i)}</tr>`;
  });
  wrap.innerHTML = `<table class="score-table sum-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;

  const notes = [];
  TYPES.forEach(t=>{
    if(!S.usedWorkT[t]) notes.push(`ยังไม่มีคะแนนเก็บ${t} (หัวคะแนนที่มีชื่องาน)`);
    if(!(S.fb[t]>0)) notes.push(`ยังไม่ได้ตั้งคะแนนเต็มจิตพิสัย${t} (ตั้งในแท็บคะแนนสอบ หรือแตะ ✎ ที่ช่องจิต)`);
    if(!S.full[t]) notes.push(`ยังไม่ได้ตั้งคะแนนเต็มสอบ${t}`);
  });
  if(S.threshold==null) notes.push("ยังไม่ได้ใส่จำนวนคาบ/สัปดาห์ จึงยังตรวจเกณฑ์ มส. จากการขาด+ลาไม่ได้");
  const chips = ["4","3.5","3","2.5","2","1.5","1","0","มส"].filter(g=>dist[g]).map(g=>`<span class="gr ${gCls(g)}">${g==="มส"?"มส.":g}<i>×${dist[g]}</i></span>`).join("");
  renderSumChart(S);
  qs("#sumStats").innerHTML =
    `<div class="ss-row"><b>${S.rows.length}</b> คน ${chips}</div>` +
    (considerN ? `<div class="ss-consider">⚠ ${considerN} คน ขาด+ลา เกิน ${S.threshold} ครั้ง — ต้องพิจารณาว่าจะให้ มส. ไหม (แถวสีส้ม แตะปุ่ม "พิจารณา มส." ที่ช่องเกรด)</div>` : "") +
    (nearN ? `<div class="ss-near">⚡ ${nearN} คน ขาดอีก 1 คะแนนจะได้เกรดสูงขึ้น (แถวสีเหลือง)</div>` : "") +
    (notes.length ? `<div class="ss-warn">⚠ ${notes.join(" · ")}</div>` : "");
}

/* ---------- ป๊อปอัพกลาง (bottom sheet) ใช้กับแก้จิตพิสัย / แก้ มส. / แก้ 0 ---------- */
function closeSheet(){ qs("#modalSheetGen")?.classList.remove("active"); }
function openSheet({ title, who="", body="", actions=[] }){
  let m = qs("#modalSheetGen");
  if(!m){
    m = document.createElement("div"); m.className = "modal-backdrop"; m.id = "modalSheetGen";
    m.innerHTML = `<div class="modal-sheet"><h3 id="sgTitle"></h3><div class="pick-who" id="sgWho"></div><div id="sgBody"></div><div class="modal-actions" id="sgActions"></div></div>`;
    m.addEventListener("click", e=>{ if(e.target===m) closeSheet(); });
    document.body.appendChild(m);
  }
  qs("#sgTitle").textContent = title; qs("#sgWho").innerHTML = who; qs("#sgBody").innerHTML = body;
  const act = qs("#sgActions"); act.innerHTML = "";
  actions.forEach(a=>{
    const b = document.createElement("button"); b.type = "button"; b.className = "btn " + (a.cls || "btn-outline"); b.textContent = a.text;
    b.addEventListener("click", ()=>{ if(!a.keep) closeSheet(); if(a.fn) a.fn(); });
    act.appendChild(b);
  });
  m.classList.add("active");
}
const whoHTML = o => `${snum(o.st.no)}${esc(o.st.label)}`;

/* แก้จิตพิสัยจากหน้าสรุปได้ทันที — บันทึกลงชีท Exam (คอลัมน์ จิตพิสัย) เหมือนที่กรอกในแท็บคะแนนสอบ
   และมีพรีวิว "คะแนนรวม/เกรด" ให้เห็นก่อนกดบันทึก */
function openBehEdit(i, t){
  const S = sumCur, o = S && S.rows[i]; if(!o) return;
  const { room, subject } = state.score, key = o.st.key;
  const fbCur = S.fb[t], cur = o.bRaw[t];
  openSheet({
    title: `แก้จิตพิสัย · ${t}`, who: whoHTML(o),
    body: `<div class="beh-edit">
      <label><span>คะแนนจิตพิสัย ${fbCur>0 ? `<small>(เต็ม ${fmtNum(fbCur)} · ใส่เกินได้เล็กน้อยเพื่อปัดคะแนน)</small>` : ""}</span>
        <input id="beScore" type="number" inputmode="decimal" step="any" value="${cur===null?"":cur}" placeholder="คะแนนที่ได้"></label>
      ${fbCur>0 ? "" : `<label><span>คะแนนเต็มจิตพิสัย${t} <small>(ยังไม่เคยตั้ง · ใช้ทั้งห้อง)</small></span><input id="beFull" type="number" inputmode="decimal" min="0" step="any" placeholder="เช่น 10"></label>`}
      <div class="be-prev" id="bePrev"></div></div>`,
    actions: [
      { text:"ปิด", cls:"btn-outline" },
      { text:"บันทึก", cls:"btn-primary", keep:true, fn: async ()=>{
          const v = numOrNull(qs("#beScore").value), full = fbCur>0 ? fbCur : numOrNull(qs("#beFull")?.value);
          if(v!==null && v<0){ toast("คะแนนต้องไม่ติดลบครับ"); return; }
          if(v!==null && !(full>0)){ toast("ใส่คะแนนเต็มจิตพิสัยก่อนครับ"); return; }
          const s = findExamSetup(period.term, t, room, subject), r = findExamRow(period.term, t, room, subject, key);
          closeSheet(); showSaving("กำลังบันทึกจิตพิสัย...");
          const res = await apiPost({ type:"saveExam", term:period.term, ptype:t, subject, level:room,
            fullMc:numOrNull(s?.["คะแนนเต็มปรนัย"]), fullEs:numOrNull(s?.["คะแนนเต็มอัตนัย"]),
            wMc:numOrNull(s?.["สัดส่วนปรนัย"]), wEs:numOrNull(s?.["สัดส่วนอัตนัย"]),
            fullBeh: full>0 ? full : numOrNull(s?.["คะแนนเต็มจิตพิสัย"]),
            items:[{ name:key, beh:v, mc:numOrNull(r?.["ปรนัย"]), es:numOrNull(r?.["อัตนัย"]) }] });
          if(res && res.success){ await loadAll(["exam","examSetup"]); hideSaving(); renderSumTable(); toast("บันทึกจิตพิสัยแล้ว ✓"); }
          else { hideSaving(); toast((res && res.message) || "บันทึกไม่สำเร็จ"); }
      } }
    ]
  });
  const upd = ()=>{
    const v = numOrNull(qs("#beScore").value), fv = fbCur>0 ? undefined : numOrNull(qs("#beFull")?.value);
    const P = computeSummary(readWeights(), { name:key, t, v, fb:fv });
    const n = P.rows.find(x=> x.st.key===key); if(!n) return;
    qs("#bePrev").innerHTML = `คะแนนรวม <b>${n.r}</b> · เกรด <b class="${gCls(n.grade)}">${n.grade}</b>` + (n.r!==o.r || n.grade!==o.grade ? ` <small>(เดิม ${o.r} · ${o.grade})</small>` : ` <small>(ไม่เปลี่ยน)</small>`);
  };
  qs("#beScore").addEventListener("input", upd); qs("#beFull")?.addEventListener("input", upd);
  upd(); setTimeout(()=> qs("#beScore")?.focus(), 150);
}

/* เขียนสถานะ มส./ติด 0 ลงชีท Blocked (แยกรายวิชา) แล้ววาดตารางสรุปใหม่ */
async function sumSetStatus(o, key, opts, okMsg){
  const ok = await blkSave({ term:period.term, room:state.score.room, subject:state.score.subject, no:o.st.no, name:o.st.label }, BLK_FIELDS[key].kind, opts);
  if(!ok) return false;
  renderSumTable(); toast(okMsg);
  return true;
}

function openStatusSheet(i, act){
  const S = sumCur, o = S && S.rows[i]; if(!o) return;
  const who = whoHTML(o);
  const needFin = Math.max(0, Math.round((PASS_MIN - o.mid)*10)/10);
  if(act==="ms"){
    openSheet({ title:"มส. (หมดสิทธิ์สอบ)", who,
      body:`<p class="sg-p">ขาด+ลา <b>${o.al}</b> ครั้ง${S.threshold!=null ? ` (เกณฑ์ &gt; ${S.threshold})` : ""}<br>ถ้าแก้ มส. แล้ว เกรดจะเป็นตามคะแนนจริง = <b class="${gCls(o.gEff)}">${o.grade==="0" ? "0 (ยังต้องแก้ 0 ต่อ)" : o.grade}</b></p>
      <div class="sg-flow"><span class="on">มส.</span>→<span>${o.grade==="0"?"0":o.grade}</span>${o.grade==="0" ? "→<span>1</span>" : ""}</div>`,
      actions:[{ text:"ปิด" },
        { text:"ยกเลิก มส.", cls:"btn-danger", fn:()=> sumSetStatus(o, "ms", { remove:true }, `${o.st.label} · ยกเลิก มส. แล้ว`) },
        { text:"✓ แก้ มส. แล้ว", cls:"btn-primary", fn:()=> sumSetStatus(o, "ms", { fixed:true, oldTotal:o.r }, `${o.st.label} · แก้ มส. แล้ว`) }] });
  } else if(act==="zero"){
    openSheet({ title:"ติด 0", who,
      body:`<p class="sg-p">คะแนนรวม <b>${o.r}</b> → เกรด <b class="g0">0</b><br>แก้ 0 แล้วจะได้เกรด <b>1</b> (รวมทั้งภาค = <b>${PASS_MIN}</b>)<br>คะแนนรวมปลายภาคที่ต้องกรอกในระบบ = ${PASS_MIN} − กลางภาค ${fmt1(o.mid)} = <b>${fmt1(needFin)}</b><br><small>บันทึกลงชีท Blocked แยกตามรายวิชา</small></p>
      <div class="sg-flow"><span class="zero">0</span>→<span class="fix">1</span></div>`,
      actions:[{ text:"ปิด" }, { text:"✓ แก้ 0 → เกรด 1", cls:"btn-primary", fn:()=> sumSetStatus(o, "zero", { fixed:true, oldTotal:o.r, newFinal:needFin, newTotal:PASS_MIN }, `${o.st.label} · แก้ 0 → เกรด 1`) }] });
  } else if(act==="zerofix"){
    openSheet({ title:"แก้ 0 แล้ว (เกรด 1)", who,
      body:`<p class="sg-p">คะแนนจริงรวม <b>${o.r}</b> (เกรด 0) · แก้เป็นเกรด 1 แล้ว<br>คะแนนรวมปลายภาคที่ต้องกรอกในระบบ = <b>${fmt1(o.finNew ?? needFin)}</b> (รวมทั้งภาค ${PASS_MIN})</p>`,
      actions:[{ text:"ปิด" }, { text:"↩ ยกเลิกการแก้ 0", cls:"btn-danger", fn:()=> sumSetStatus(o, "zero", { remove:true }, `ยกเลิกการแก้ 0 ของ ${o.st.label} แล้ว`) }] });
  } else if(act==="consider"){
    const dis = msDismissed(o.st);
    openSheet({ title:"พิจารณา มส.", who,
      body:`<p class="sg-p">ขาด+ลา <b>${o.al}</b> ครั้ง เกินเกณฑ์ <b>${S.threshold}</b> ครั้ง<br><small>(20% ของ ${GEN_WEEKS} สัปดาห์ × ${S.hw} คาบ)</small><br>${dis ? "ตอนนี้: <b>พิจารณาแล้ว ไม่ให้ มส.</b>" : "จะให้ นร. คนนี้ มส. ไหม?"}</p>`,
      actions:[
        dis ? { text:"ล้างการพิจารณา", fn:()=>{ setMsDismissed(o.st, false); renderSumTable(); } }
            : { text:"ไม่ให้ มส.", fn:()=>{ setMsDismissed(o.st, true); renderSumTable(); toast(`${o.st.label} · ไม่ให้ มส.`); } },
        { text:"ให้ มส.", cls:"btn-danger", fn:()=>{ setMsDismissed(o.st, false); sumSetStatus(o, "ms", { fixed:false, oldTotal:o.r }, `${o.st.label} · ให้ มส. แล้ว`); } }
      ] });
  }
}
qs("#sumTableWrap").addEventListener("click", e=>{
  const pen = e.target.closest(".pen");
  if(pen){ openBehEdit(Number(pen.dataset.i), pen.dataset.t); return; }
  const b = e.target.closest("[data-act]"); if(!b) return;
  openStatusSheet(Number(b.dataset.i), b.dataset.act);
});
/* ================= กราฟการกระจายเกรด (SVG วาดเอง ไม่พึ่งไลบรารี) =================
   แกนเกรด 0,1,1.5,...,4 · เลือกแท่ง/วงกลม · สลับแกนได้ (เฉพาะแท่ง) · จำค่าที่เลือกไว้ในเครื่อง
   นับตามเกรดจริงหลังแก้ (0 ที่แก้แล้ว = เกรด 1) · มส. ที่ยังไม่แก้ไม่นับในกราฟ */
const CH_GRADES = ["0","1","1.5","2","2.5","3","3.5","4"];
const CH_COLORS = { "0":"#F08A8A", "1":"#F4B27A", "1.5":"#EFD06B", "2":"#B7D87B", "2.5":"#7FCC9B", "3":"#6CC3C2", "3.5":"#72A9EA", "4":"#9391EC" };
const chartPref = (()=>{ try{ return { type:"bar", swap:false, open:true, ...JSON.parse(localStorage.getItem("kc_chart")) }; }catch(e){ return { type:"bar", swap:false, open:true }; } })();
const saveChartPref = () => { try{ localStorage.setItem("kc_chart", JSON.stringify(chartPref)); }catch(e){} };
let chartAnim = true;
const cgId = g => "cg" + g.replace(".","_");

function chartNiceMax(m){
  const step = m<=5 ? 1 : m<=10 ? 2 : m<=25 ? 5 : m<=50 ? 10 : 20;
  return { step, top: Math.max(step, Math.ceil(m/step)*step) };
}
function chartDefs(){
  return `<defs>${CH_GRADES.map(g=>`<linearGradient id="${cgId(g)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${CH_COLORS[g]}"/><stop offset="1" stop-color="${CH_COLORS[g]}" stop-opacity=".72"/></linearGradient>`).join("")}</defs>`;
}
function chartBarsV(cnt){
  const W=340, H=236, L=42, R=10, T=20, B=44, pw=W-L-R, ph=H-T-B;
  const { step, top } = chartNiceMax(Math.max(...CH_GRADES.map(g=>cnt[g])));
  const slot = pw/CH_GRADES.length, bw = slot*0.62;
  let grid = "";
  for(let v=0; v<=top; v+=step){
    const y = T + ph - v/top*ph;
    grid += `<line class="ch-grid" x1="${L}" x2="${W-R}" y1="${y}" y2="${y}"/><text class="ch-ax" x="${L-6}" y="${y+3.5}" text-anchor="end">${v}</text>`;
  }
  let bars = "";
  CH_GRADES.forEach((g,i)=>{
    const v = cnt[g], x = L + slot*i + (slot-bw)/2, h = v/top*ph, y = T + ph - h, r = Math.min(7, bw/2, h);
    const d = v>0 ? `M${x},${y+h} V${y+r} Q${x},${y} ${x+r},${y} H${x+bw-r} Q${x+bw},${y} ${x+bw},${y+r} V${y+h} Z` : "";
    bars += (v>0 ? `<path class="ch-bar ch-bar-v" style="animation-delay:${i*45}ms" d="${d}" fill="url(#${cgId(g)})"/>` : "") +
      `<text class="ch-val ${v?"":"zero"}" x="${x+bw/2}" y="${v>0 ? y-5 : T+ph-5}" text-anchor="middle">${v}</text>` +
      `<text class="ch-ax" x="${x+bw/2}" y="${T+ph+15}" text-anchor="middle">${g}</text>`;
  });
  return `<svg class="ch-svg ${chartAnim?"anim":""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="กราฟแท่งจำนวนนักเรียนตามเกรด">${chartDefs()}${grid}
    <line class="ch-axis" x1="${L}" x2="${W-R}" y1="${T+ph}" y2="${T+ph}"/>${bars}
    <text class="ch-title" x="${L+pw/2}" y="${H-6}" text-anchor="middle">เกรด</text>
    <text class="ch-title" transform="translate(11 ${T+ph/2}) rotate(-90)" text-anchor="middle">จำนวนนักเรียน (คน)</text></svg>`;
}
function chartBarsH(cnt){
  const order = CH_GRADES.slice().reverse();                 // 4 อยู่บน → 0 อยู่ล่าง
  const W=340, rowH=25, L=40, R=30, T=8, B=40, pw=W-L-R, ph=rowH*order.length, H=T+ph+B;
  const { step, top } = chartNiceMax(Math.max(...CH_GRADES.map(g=>cnt[g])));
  let grid = "";
  for(let v=0; v<=top; v+=step){
    const x = L + v/top*pw;
    grid += `<line class="ch-grid" x1="${x}" x2="${x}" y1="${T}" y2="${T+ph}"/><text class="ch-ax" x="${x}" y="${T+ph+14}" text-anchor="middle">${v}</text>`;
  }
  let bars = "";
  order.forEach((g,i)=>{
    const v = cnt[g], y = T + rowH*i + 3.5, bh = rowH-7, w = v/top*pw, r = Math.min(7, bh/2, w);
    const d = v>0 ? `M${L},${y} H${L+w-r} Q${L+w},${y} ${L+w},${y+r} V${y+bh-r} Q${L+w},${y+bh} ${L+w-r},${y+bh} H${L} Z` : "";
    bars += (v>0 ? `<path class="ch-bar ch-bar-h" style="animation-delay:${i*45}ms" d="${d}" fill="${CH_COLORS[g]}"/>` : "") +
      `<text class="ch-ax" x="${L-7}" y="${y+bh/2+3.5}" text-anchor="end">${g}</text>` +
      `<text class="ch-val ${v?"":"zero"}" x="${L+w+5}" y="${y+bh/2+4}" text-anchor="start">${v}</text>`;
  });
  return `<svg class="ch-svg ${chartAnim?"anim":""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="กราฟแท่งแนวนอนจำนวนนักเรียนตามเกรด">${grid}
    <line class="ch-axis" x1="${L}" x2="${L}" y1="${T}" y2="${T+ph}"/>${bars}
    <text class="ch-title" x="${L+pw/2}" y="${H-4}" text-anchor="middle">จำนวนนักเรียน (คน)</text>
    <text class="ch-title" transform="translate(9 ${T+ph/2}) rotate(-90)" text-anchor="middle">เกรด</text></svg>`;
}
function chartPie(cnt, total){
  const cx=110, cy=110, R=96, r0=56, sl = CH_GRADES.filter(g=>cnt[g]>0);
  let a0 = -Math.PI/2, slices = "";
  const pt = (rad, ang) => [cx + rad*Math.cos(ang), cy + rad*Math.sin(ang)];
  sl.forEach((g,i)=>{
    const frac = cnt[g]/total, a1 = a0 + frac*Math.PI*2;
    if(frac>=0.9999){
      slices += `<circle class="ch-slice" cx="${cx}" cy="${cy}" r="${(R+r0)/2}" fill="none" stroke="${CH_COLORS[g]}" stroke-width="${R-r0}"/>`;
    }else{
      const [x0,y0]=pt(R,a0), [x1,y1]=pt(R,a1), [x2,y2]=pt(r0,a1), [x3,y3]=pt(r0,a0), big = frac>0.5 ? 1 : 0;
      slices += `<path class="ch-slice" style="animation-delay:${i*60}ms" d="M${x0},${y0} A${R},${R} 0 ${big} 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 ${big} 0 ${x3},${y3} Z" fill="${CH_COLORS[g]}"/>`;
    }
    if(frac>=0.07){ const [lx,ly]=pt((R+r0)/2,(a0+a1)/2); slices += `<text class="ch-pl" x="${lx}" y="${ly+3.5}" text-anchor="middle">${cnt[g]}</text>`; }
    a0 = a1;
  });
  const legend = sl.map(g=>`<li><i style="background:${CH_COLORS[g]}"></i><b>เกรด ${g}</b><span>${cnt[g]} คน · ${fmt1(cnt[g]/total*100)}%</span></li>`).join("");
  return `<div class="ch-pie"><svg class="ch-svg ch-pie-svg ${chartAnim?"anim":""}" viewBox="0 0 220 220" role="img" aria-label="กราฟวงกลมสัดส่วนเกรด">${slices}
    <text class="ch-center-n" x="${cx}" y="${cy+4}" text-anchor="middle">${total}</text><text class="ch-center-l" x="${cx}" y="${cy+22}" text-anchor="middle">คน</text></svg>
    <ul class="ch-legend">${legend}</ul></div>`;
}
function renderSumChart(S){
  const box = qs("#sumChart"); if(!box) return;
  const cnt = {}; CH_GRADES.forEach(g=>{ cnt[g]=0; });
  let ms = 0;
  S.rows.forEach(o=>{ if(o.ms.on && !o.ms.fixed){ ms++; return; } if(cnt[o.gEff]!==undefined) cnt[o.gEff]++; });
  const total = CH_GRADES.reduce((a,g)=>a+cnt[g],0), pie = chartPref.type==="pie";
  const body = total===0 ? `<div class="empty-note">ยังไม่มีข้อมูลเกรดให้แสดง</div>`
    : pie ? chartPie(cnt, total) : (chartPref.swap ? chartBarsH(cnt) : chartBarsV(cnt));
  box.innerHTML = `<details class="ch-fold" id="chFold" ${chartPref.open ? "open" : ""}>
    <summary><span class="w-title">📊 การกระจายเกรด</span><span class="w-mini">${total} คน</span></summary>
    <div class="ch-ctl">
      <div class="seg"><button type="button" data-ch="bar" class="${pie?"":"on"}">📊 แท่ง</button><button type="button" data-ch="pie" class="${pie?"on":""}">🍩 วงกลม</button></div>
      <label class="sw ${pie?"dis":""}"><input type="checkbox" data-chswap ${chartPref.swap?"checked":""} ${pie?"disabled":""}><span class="sw-track"></span>สลับแกน</label>
    </div>
    ${body}
    <div class="ch-note">นับตามเกรดหลังแก้ (0 ที่แก้แล้ว = เกรด 1)${ms ? ` · ไม่รวม มส. ${ms} คน` : ""}</div>
  </details>`;
  chartAnim = false;
}
qs("#sumChart")?.addEventListener("click", e=>{
  const b = e.target.closest("[data-ch]"); if(!b || chartPref.type===b.dataset.ch) return;
  chartPref.type = b.dataset.ch; saveChartPref(); chartAnim = true; if(sumCur) renderSumChart(sumCur);
});
qs("#sumChart")?.addEventListener("change", e=>{
  if(e.target.dataset.chswap===undefined) return;
  chartPref.swap = e.target.checked; saveChartPref(); chartAnim = true; if(sumCur) renderSumChart(sumCur);
});
qs("#sumChart")?.addEventListener("toggle", e=>{
  if(e.target.id==="chFold"){ chartPref.open = e.target.open; saveChartPref(); }
}, true);

function renderSummary(){
  chartAnim = true;
  qs("#sumHeadSub").textContent = `${state.score.room} · ${state.score.subject} · ภาคเรียนที่ ${period.term}`;
  renderWeights(); renderSumTable();
}
let sumBack = "view-scores-setup";
async function openSummary(room, subject, back){
  exitFocusMode();
  if(!room || !subject){ toast("เลือกห้องและวิชาก่อนครับ"); return; }
  if(state.score.room!==room || state.score.subject!==subject){
    state.score.room = room; state.score.subject = subject; state.score.pending = new Map(); state.examUi.dirty = false;
  }
  if(back==="view-scores-table" && scoreUnsaved()>0) toast("คะแนนที่ยังไม่ได้บันทึกจะยังไม่ถูกรวมในสรุป");
  sumBack = back;
  showSaving("กำลังโหลดคะแนนล่าสุด...");
  await loadAll(["activities","attendance","scores","exam","examSetup"]);
  hideSaving();
  renderPeriodBars();
  renderSummary();
  showView("view-summary");
}
qs("#scoreSummaryBtn").addEventListener("click", ()=> openSummary(qs("#scoreRoom").value, qs("#scoreSubject").value.trim(), "view-scores-setup"));
qs("#openSummaryBtn").addEventListener("click", ()=> openSummary(state.score.room, state.score.subject, "view-scores-table"));
qs("#sumBackBtn").addEventListener("click", ()=> showView(sumBack));

renderPeriodBars();

/* ================= สรุปงานค้างนักเรียน (ไม่โชว์คะแนน ใช้ให้เด็กดูได้ว่ายังขาดงานอะไรบ้าง) ================= */
const pendOnlyMissing = () => { try{ return localStorage.getItem("kc_pendOnly")==="1"; }catch(e){ return false; } };
const pendMode = () => { try{ return localStorage.getItem("kc_pendMode")==="all" ? "all" : "today"; }catch(e){ return "today"; } };
function renderPending(){
  const { room, subject } = state.score;
  qs("#pendHeadSub").textContent = `${room} · ${subject} · ภาคเรียนที่ ${period.term} · ${period.type}`;
  const mode = pendMode();
  qsa("#pendModeSeg button").forEach(b=> b.classList.toggle("on", b.dataset.pm===mode));
  /* งานทั้งหมดของ ห้องนี้ + วิชานี้ + ภาคเรียน/ประเภทที่เลือก เรียงจากงานแรก */
  const allActs = state.activities
    .filter(a=> sameStr(a["รายวิชา"],subject) && sameStr(a["ระดับชั้น"],room) && inPeriod(a) && dateKey(a["วันที่"]))
    .map(a=> ({ date: dateKey(a["วันที่"]), name: String(a["งาน"]||"").trim(), extra: isExtraAct(a) }))
    .sort((x,y)=> x.date.localeCompare(y.date));
  /* โหมด "ถึงวันนี้" = ตั้งแต่งานแรกจนถึงวันนี้ (ไม่นับงานของวันข้างหน้า) · โหมด "ทั้งหมด" = ทั้งเทอม */
  const today = todayISO();
  const acts = mode==="today" ? allActs.filter(a=> a.date<=today) : allActs;
  const rng = qs("#pendRange");
  if(rng){
    rng.textContent = !allActs.length ? ""
      : mode==="today"
        ? (acts.length ? `เช็คตั้งแต่งานแรก ${fmtLong(acts[0].date)} ถึงวันนี้` : `งานแรกคือ ${fmtLong(allActs[0].date)} (ยังไม่ถึงวัน)`)
        : `เช็คงานทั้งเทอม ${fmtLong(allActs[0].date)} – ${fmtLong(allActs[allActs.length-1].date)}`;
  }
  const roster = scoreRoster(room);
  const wrap = qs("#pendTableWrap");
  if(roster.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; qs("#pendInfo").textContent = ""; return; }
  if(allActs.length===0){ wrap.innerHTML = `<div class="empty-note">ยังไม่มีหัวคะแนนของวิชานี้ในภาคเรียน/ประเภทที่เลือก</div>`; qs("#pendInfo").textContent = ""; return; }
  if(acts.length===0){ wrap.innerHTML = `<div class="empty-note">ยังไม่ถึงวันของงานแรก<br><small>(เลือก "ทั้งหมด" เพื่อดูงานทั้งเทอม)</small></div>`; qs("#pendInfo").textContent = ""; return; }

  const sq = stuSearchQ("pend");
  let doneN = 0, shown = 0, matched = 0;
  const onlyMissing = pendOnlyMissing();
  const tg = qs("#pendOnly"); if(tg) tg.checked = onlyMissing;
  const rowsHtml = roster.map(st=>{
    const missing = acts.filter(a => savedScore(st.key, a.date) === null);
    if(missing.length===0) doneN++;
    if(!matchStudent(st, sq)) return "";                      // ค้นหาชื่อ → แสดงเฉพาะคนที่ตรง
    matched++;
    if(onlyMissing && !sq && missing.length===0) return "";   // ติ๊ก "เฉพาะคนที่มีงานค้าง" (ตอนค้นหาชื่อ จะโชว์คนนั้นเสมอ)
    shown++;
    const chips = missing.map(a=> `<span class="pend-chip">${fmtLong(a.date)}${a.name ? ` · ${esc(a.name)}` : ""}${a.extra ? " · ⭐ ส่ง 2 งาน" : ""}</span>`).join("");
    return `<tr><td class="name-cell">${snum(st.no)}${esc(st.label)}</td>
      <td class="pend-cell">${missing.length ? chips : `<span class="pend-ok">✅ ครบแล้ว</span>`}</td></tr>`;
  }).join("");
  wrap.innerHTML = shown
    ? `<table class="score-table pend-table"><thead><tr><th class="name-head">ชื่อ</th><th>งานที่ค้าง</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
    : (sq ? `<div class="empty-note">ไม่พบนักเรียนที่ชื่อหรือเลขที่ตรงกับ “${esc(sq)}”</div>`
          : `<div class="empty-note">ทุกคนส่งงานครบแล้ว 🎉<br><small>(ปิดสวิตช์ "เฉพาะคนที่มีงานค้าง" เพื่อดูทั้งห้อง)</small></div>`);
  qs("#pendInfo").textContent = `${acts.length} งาน · ครบแล้ว ${doneN}/${roster.length} คน` + (sq ? ` · พบ ${matched} คน` : onlyMissing ? ` · แสดง ${shown} คนที่ค้าง` : "");
}
qs("#pendModeSeg")?.addEventListener("click", e=>{
  const b = e.target.closest("button[data-pm]"); if(!b) return;
  try{ localStorage.setItem("kc_pendMode", b.dataset.pm); }catch(err){}
  renderPending();
});
/* ช่องค้นหาชื่อ: ตารางคะแนน + งานค้าง */
[["score","#scoreSearch","#scoreSearchClear",()=>renderScoreTable()],["pend","#pendSearch","#pendSearchClear",()=>renderPending()]].forEach(([kind,inSel,clrSel,fn])=>{
  const inp = qs(inSel), clr = qs(clrSel); if(!inp) return;
  inp.addEventListener("input", ()=>{ stuSearch[kind].q = inp.value; stuSearch[kind].key = `${state.score.room}|${state.score.subject}`; syncSearchBox(kind); fn(); });
  clr?.addEventListener("mousedown", e=> e.preventDefault());   // กดกากบาทแล้วไม่ให้ช่องเสียโฟกัส/เด้งคีย์บอร์ดซ้ำ
  clr?.addEventListener("click", ()=>{ inp.value = ""; stuSearch[kind].q = ""; syncSearchBox(kind); fn(); if(document.activeElement!==inp) inp.focus({ preventScroll:true }); });
});
qs("#pendOnly")?.addEventListener("change", e=>{ try{ localStorage.setItem("kc_pendOnly", e.target.checked ? "1" : "0"); }catch(err){} renderPending(); });
let pendBack = "view-scores-setup";
async function openPending(room, subject){
  exitFocusMode();
  if(!room || !subject){ toast("เลือกห้องและวิชาก่อนครับ"); return; }
  if(state.score.room!==room || state.score.subject!==subject){
    state.score.room = room; state.score.subject = subject; state.score.pending = new Map(); state.examUi.dirty = false;
  }
  showSaving("กำลังโหลดข้อมูลล่าสุด...");
  await loadAll(["activities","scores"]);
  hideSaving();
  renderPeriodBars();
  renderPending();
  showView("view-pending");
}
qs("#scorePendingBtn").addEventListener("click", ()=> openPending(qs("#scoreRoom").value, qs("#scoreSubject").value.trim()));
qs("#pendBackBtn").addEventListener("click", ()=> showView(pendBack));

/* ================= พิมพ์ตารางเช็คงาน (ใช้ได้จากหน้าลงคะแนน + หน้างานค้าง) =================
   ซ้าย: เลขที่ · ชื่อ · ระดับชั้น แล้วตามด้วยคอลัมน์ตามหัวคะแนนใน Act (หัวคอลัมน์ = วันที่)
   ช่องที่ส่งงานแล้ว = ✓ (ไม่แสดงคะแนน) · ช่องว่าง = ยังไม่ส่ง · เลือกช่วงได้ทั้ง "ตามงาน" และ "ตามวันที่" */
const PR_ST = { mode: (()=>{ try{ return localStorage.getItem("kc_prMode")==="date" ? "date" : "work"; }catch(e){ return "work"; } })(), names: (()=>{ try{ return localStorage.getItem("kc_prNames")==="1"; }catch(e){ return false; } })() };
/* งานทั้งหมดของ ห้อง+วิชา+ภาคเรียน/ประเภทที่เลือก เรียงตามวันที่ (อิงชีท Act) */
function printActs(){
  const { room, subject } = state.score;
  const list = state.activities
    .filter(a=> sameStr(a["รายวิชา"],subject) && sameStr(a["ระดับชั้น"],room) && inPeriod(a) && dateKey(a["วันที่"]))
    .map(a=> ({ date: dateKey(a["วันที่"]), name: String(a["งาน"]||"").trim(), extra: isExtraAct(a) }))
    .sort((x,y)=> x.date.localeCompare(y.date));
  if(list.length) return list;
  return (state.score.headers||[]).map(d=>({ date:d, name:"" })).sort((x,y)=> x.date.localeCompare(y.date));   // กันกรณี Act ยังไม่โหลด: ใช้หัวตารางที่เห็นอยู่
}
function ensurePrintModal(){
  if(qs("#modalPrintSheet")) return;
  const st = document.createElement("style");
  st.textContent = `
  #modalPrintSheet .pr-quick{display:flex; gap:8px; flex-wrap:wrap; margin:-6px 0 14px;}
  #modalPrintSheet .pr-quick button{border:1.5px solid #E1E7F3; background:#fff; border-radius:999px; padding:6px 14px; font:600 12.5px 'Noto Sans Thai',sans-serif; color:var(--c-ink,#0D652D); cursor:pointer;}
  #modalPrintSheet .pr-quick button:active{transform:scale(.95);}
  #modalPrintSheet .pr-row{display:grid; grid-template-columns:1fr 1fr; gap:10px;}
  #modalPrintSheet .pr-sum{margin:6px 0 12px; padding:10px 12px; border-radius:12px; background:#F1F8F3; color:#0D652D; font-size:13px; line-height:1.5;}
  #modalPrintSheet .pr-sum.bad{background:#FDECEC; color:#B3261E;}
  #modalPrintSheet .sw{margin:2px 0 6px;}`;
  document.head.appendChild(st);
  const m = document.createElement("div");
  m.className = "modal-backdrop"; m.id = "modalPrintSheet";
  m.innerHTML = `<div class="modal-sheet">
    <h3>🖨️ พิมพ์ / 📸 รูปตารางเช็คงาน</h3>
    <p class="hint" id="prSub" style="margin:-8px 0 12px;"></p>
    <div class="field"><label>เลือกช่วงโดย</label>
      <div class="seg" id="prMode"><button type="button" data-pm="work">📝 ตามงาน</button><button type="button" data-pm="date">📅 ตามวันที่</button></div>
    </div>
    <div id="prByWork" class="pr-row">
      <div class="field"><label>ตั้งแต่งาน</label><select id="prFromW"></select></div>
      <div class="field"><label>ถึงงาน</label><select id="prToW"></select></div>
    </div>
    <div id="prByDate" class="pr-row" style="display:none;">
      <div class="field"><label>ตั้งแต่วันที่</label><div class="date-disp"><input type="date" id="prFromD"><span class="dd-text" id="prFromDText"></span></div></div>
      <div class="field"><label>ถึงวันที่</label><div class="date-disp"><input type="date" id="prToD"><span class="dd-text" id="prToDText"></span></div></div>
    </div>
    <div class="pr-quick"><button type="button" data-q="all">📚 ทั้งเทอม</button><button type="button" data-q="today">📅 ถึงวันนี้</button></div>
    <label class="sw"><input type="checkbox" id="prNames"><span class="sw-track"></span>แสดงชื่องานในหัวคอลัมน์</label>
    <div class="pr-sum" id="prSum"></div>
    <div class="modal-actions" style="flex-wrap:wrap;">
      <button class="btn btn-outline" data-close>ยกเลิก</button>
      <button class="btn btn-outline" id="prGoBtn">🖨️ เปิดหน้าพิมพ์</button>
      <button class="btn btn-primary" id="prCopyBtn" style="flex-basis:100%;">📸 ดูรูป / คัดลอกไปวางในกลุ่ม</button>
    </div>
  </div>`;
  document.body.appendChild(m);
  qs("[data-close]", m).addEventListener("click", ()=> m.classList.remove("active"));
  m.addEventListener("click", e=>{ if(e.target===m) m.classList.remove("active"); });
  qs("#prMode", m).addEventListener("click", e=>{
    const b = e.target.closest("button[data-pm]"); if(!b) return;
    PR_ST.mode = b.dataset.pm; try{ localStorage.setItem("kc_prMode", PR_ST.mode); }catch(err){}
    prSyncMode();
  });
  ["#prFromW","#prToW","#prFromD","#prToD"].forEach(s=> qs(s,m).addEventListener("change", prUpdateSum));
  qs("#prNames", m).addEventListener("change", e=>{ PR_ST.names = e.target.checked; try{ localStorage.setItem("kc_prNames", PR_ST.names ? "1":"0"); }catch(err){} });
  qs(".pr-quick", m).addEventListener("click", e=>{
    const b = e.target.closest("button[data-q]"); if(!b) return;
    const acts = printActs(); if(!acts.length) return;
    const today = todayISO();
    let last = acts.length-1;
    if(b.dataset.q==="today"){ last = -1; acts.forEach((a,i)=>{ if(a.date<=today) last = i; }); if(last<0){ toast("ยังไม่ถึงวันของงานแรก"); return; } }
    qs("#prFromW",m).value = "0"; qs("#prToW",m).value = String(last);
    qs("#prFromD",m).value = acts[0].date; qs("#prToD",m).value = acts[last].date;
    prUpdateSum();
  });
  qs("#prGoBtn", m).addEventListener("click", ()=>{
    const sel = prSelected(); if(!sel.length){ toast("ช่วงที่เลือกไม่มีงานเลยครับ"); return; }
    printCheckSheet(sel, PR_ST.names);
  });
  qs("#prCopyBtn", m).addEventListener("click", ()=>{
    const sel = prSelected(); if(!sel.length){ toast("ช่วงที่เลือกไม่มีงานเลยครับ"); return; }
    copyCheckSheetImage(sel, PR_ST.names);
  });
}
function prSyncMode(){
  const m = qs("#modalPrintSheet"); if(!m) return;
  qsa("#prMode button", m).forEach(b=> b.classList.toggle("on", b.dataset.pm===PR_ST.mode));
  qs("#prByWork",m).style.display = PR_ST.mode==="work" ? "" : "none";
  qs("#prByDate",m).style.display = PR_ST.mode==="date" ? "" : "none";
  prUpdateSum();
}
/* งานที่ถูกเลือกตามโหมดปัจจุบัน (สลับช่วงต้น/ปลายให้เองถ้ากรอกกลับด้าน) */
function prSelected(){
  const m = qs("#modalPrintSheet"), acts = printActs();
  if(PR_ST.mode==="date"){
    let a = qs("#prFromD",m).value, b = qs("#prToD",m).value;
    if(!a || !b) return [];
    if(a>b) [a,b] = [b,a];
    return acts.filter(x=> x.date>=a && x.date<=b);
  }
  let i = +qs("#prFromW",m).value, j = +qs("#prToW",m).value;
  if(i>j) [i,j] = [j,i];
  return acts.slice(i, j+1);
}
function prUpdateSum(){
  const m = qs("#modalPrintSheet"), box = qs("#prSum", m), sel = prSelected();
  if(!sel.length){ box.className = "pr-sum bad"; box.textContent = "ช่วงที่เลือกไม่มีงานเลย — ลองเปลี่ยนช่วง"; return; }
  box.className = "pr-sum";
  box.textContent = `จะพิมพ์ ${sel.length} งาน · ${fmtLong(sel[0].date)}${sel.length>1 ? ` – ${fmtLong(sel[sel.length-1].date)}` : ""}`;
}
function openPrintModal(){
  const { room, subject } = state.score;
  if(!room || !subject){ toast("เลือกห้องและวิชาก่อนครับ"); return; }
  const acts = printActs();
  if(!acts.length){ toast("ยังไม่มีหัวคะแนนของวิชานี้ในภาคเรียน/ประเภทที่เลือก"); return; }
  ensurePrintModal();
  const m = qs("#modalPrintSheet");
  qs("#prSub", m).textContent = `${room} · ${subject} · ภาคเรียนที่ ${period.term} · ${period.type}`;
  const opts = acts.map((a,i)=> `<option value="${i}">${i+1}. ${esc(a.name || "(ไม่มีชื่องาน)")} · ${fmtShort(a.date)}</option>`).join("");
  qs("#prFromW",m).innerHTML = opts; qs("#prToW",m).innerHTML = opts;
  qs("#prFromW",m).value = "0"; qs("#prToW",m).value = String(acts.length-1);
  const lo = acts[0].date, hi = acts[acts.length-1].date;
  ["#prFromD","#prToD"].forEach(s=>{ const el = qs(s,m); el.min = lo; el.max = hi; bindDateDisplay(el, qs(s+"Text",m)); });
  qs("#prFromD",m).value = lo; qs("#prToD",m).value = hi;
  qs("#prNames",m).checked = PR_ST.names;
  prSyncMode();
  m.classList.add("active");
}
function buildCheckSheetHTML(acts, showNames){
  const { room, subject } = state.score;
  const roster = scoreRoster(room);
  const NOW = 9, NAMEW = 56, LVW = 15, AVAIL = 281 - NOW - NAMEW - LVW;   // A4 แนวนอน ขอบ 8 มม. (กว้างใช้งาน ~281 มม.)
  const MAXC = Math.floor(AVAIL / 7);                                      // ช่องละอย่างน้อย 7 มม.
  const nTab = Math.ceil(acts.length / MAXC), per = Math.ceil(acts.length / nTab);
  const cw = Math.min(12, +(AVAIL / per).toFixed(2));
  const headH = showNames ? 36 : 17;
  let tables = "";
  for(let t=0; t<nTab; t++){
    const part = acts.slice(t*per, (t+1)*per);
    const th = part.map(a=> `<th class="dc"><div class="vt">${fmtThShort(a.date)}${a.extra ? " ⭐×2" : ""}${showNames && a.name ? ` · ${esc(a.name)}` : ""}</div></th>`).join("");
    const body = roster.map(st=>{
      const tds = part.map(a=> `<td class="ck">${savedScore(st.key, a.date)!==null ? "✓" : ""}</td>`).join("");
      return `<tr><td class="no">${esc(st.no ?? "")}</td><td class="nm">${esc(st.label)}</td><td class="lv">${esc(room)}</td>${tds}</tr>`;
    }).join("");
    tables += `<div class="blk${t>0 ? " nb" : ""}">${nTab>1 ? `<div class="part">ส่วนที่ ${t+1}/${nTab} · ${fmtThShort(part[0].date)} – ${fmtThShort(part[part.length-1].date)}</div>` : ""}
      <table><colgroup><col style="width:${NOW}mm"><col style="width:${NAMEW}mm"><col style="width:${LVW}mm">${part.map(()=>`<col style="width:${cw}mm">`).join("")}</colgroup>
      <thead><tr><th>เลขที่</th><th class="nmh">ชื่อ-สกุล</th><th>ระดับชั้น</th>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  const title = `ตารางเช็คงาน · ${room} · ${subject}`;
  const sub = `ภาคเรียนที่ ${period.term} · ${period.type} · งาน ${acts.length} ครั้ง (${fmtLong(acts[0].date)}${acts.length>1 ? ` – ${fmtLong(acts[acts.length-1].date)}` : ""}) · ✓ = ส่งงานแล้ว`;
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page{ size:A4 landscape; margin:8mm; }
  *{box-sizing:border-box;}
  body{margin:0; font-family:'Noto Sans Thai','Sarabun',Tahoma,sans-serif; color:#111; -webkit-print-color-adjust:exact; print-color-adjust:exact;}
  .bar{ text-align:center; padding:10px; font-family:sans-serif; }
  .bar button{ font-size:16px; padding:8px 22px; cursor:pointer; }
  .bar p{ font-size:13px; color:#666; margin:6px 0 0; }
  @media print{ .bar{display:none;} }
  h1{ font-size:15px; margin:0 0 1mm; } .sub{ font-size:10.5px; color:#444; margin-bottom:2.5mm; }
  .part{ font-size:10.5px; font-weight:700; margin:0 0 1.5mm; }
  .blk.nb{ break-before:page; page-break-before:always; }
  table{ border-collapse:collapse; table-layout:fixed; width:auto; }
  th,td{ border:.25mm solid #333; padding:0; text-align:center; }
  thead{ display:table-header-group; } tr{ break-inside:avoid; page-break-inside:avoid; }
  th{ background:#EDEDED; font-size:9.5px; font-weight:700; height:${headH}mm; }
  th.nmh{ text-align:center; }
  th.dc{ padding:0; overflow:hidden; }
  .vt{ writing-mode:vertical-rl; transform:rotate(180deg); white-space:nowrap; margin:0 auto; font-size:9px; max-height:${headH-2}mm; overflow:hidden; text-overflow:ellipsis; }
  td{ height:6.3mm; font-size:10.5px; }
  tbody tr:nth-child(odd) td{ background:#fff; } tbody tr:nth-child(even) td{ background:#EFEFEF; }   /* แถวสลับสี ขาว/เทาอ่อน */
  td.no{ font-weight:700; } td.nm{ text-align:left; padding-left:1.5mm; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } td.lv{ font-size:9.5px; }
  td.ck{ font-family:'Segoe UI Symbol','Noto Sans Symbols2',sans-serif; font-size:12px; font-weight:700; }
</style></head><body>
  <div class="bar"><button onclick="window.print()">🖨 พิมพ์</button> <button onclick="window.close()" style="margin-left:8px;">‹ ปิดหน้านี้</button>
    <p>กระดาษ A4 แนวนอน · ตั้งค่าพิมพ์เป็นขนาด 100% และปิดส่วนหัว/ท้ายกระดาษของเบราว์เซอร์</p></div>
  <h1>${esc(title)}</h1><div class="sub">${esc(sub)}</div>
  ${tables}
</body></html>`;
}
/* ================= คัดลอกตารางเช็คงานเป็น "รูปภาพ" (เอาไปวางในกลุ่มนักเรียน) =================
   วาดลง canvas เอง (ไม่พึ่งไลบรารี) → ฟอนต์/สีออกเหมือนกันทุกเครื่อง · ช่องส่งแล้ว = วงเขียวติ๊กถูก · ไม่แสดงคะแนนจริง */
const CK_PAL = [["#FF6B6B","#FFE9E9"],["#FFA94D","#FFF1DE"],["#51CF66","#E5F8E9"],["#339AF0","#E3F1FD"],["#845EF7","#EEE8FE"],["#F06595","#FDE8F0"]];
async function buildCheckSheetImage(acts, showNames){
  const { room, subject } = state.score;
  const roster = scoreRoster(room);
  const FF = "'Noto Sans Thai','Sarabun',Tahoma,sans-serif";
  try{ await Promise.all(["500","700"].map(w=> document.fonts.load(`${w} 16px 'Noto Sans Thai'`, "กขคง"))); }catch(e){}
  const SC = 2, F = (w,s)=> `${w} ${s}px ${FF}`;
  const mctx = document.createElement("canvas").getContext("2d");
  const mw = (txt, font)=>{ mctx.font = font; return mctx.measureText(txt).width; };
  const ell = (txt, maxW, font)=>{ txt = String(txt); if(mw(txt,font) <= maxW) return txt; while(txt.length>1 && mw(txt+"…",font) > maxW) txt = txt.slice(0,-1); return txt+"…"; };

  // ---- ขนาด ----
  const PAD = 22, BAN_H = 78, LEG_H = 34, ROW_H = 34, NOW = 54, CELL = 34, TOTW = 76;
  const names = roster.map(st=> String(st.label ?? ""));
  const NAMEW = Math.min(340, Math.max(170, Math.ceil(Math.max(0, ...names.map(n=> mw(n, F(500,15))))) + 30));
  const labels = acts.map(a=> ({ txt: fmtThShort(a.date) + (showNames && a.name ? ` · ${a.name}` : ""), extra: !!a.extra }));
  const vMax = 210, vFont = F(600,13);
  const HEAD_H = Math.min(vMax+26, Math.max(74, Math.ceil(Math.max(0, ...labels.map(l=> mw(l.txt, vFont) + (l.extra ? 24 : 0)))) + 42));
  const title = `ตารางเช็คงาน · ${room} · ${subject}`;
  const sub = `ภาคเรียนที่ ${period.term} · ${period.type} · งาน ${acts.length} ครั้ง (${fmtThShort(acts[0].date)}${acts.length>1 ? ` – ${fmtThShort(acts[acts.length-1].date)}` : ""})`;
  const tblW = NOW + NAMEW + acts.length*CELL + TOTW;
  const W = Math.max(Math.ceil(tblW + PAD*2), Math.ceil(Math.max(mw(title, F(700,22)), mw(sub, F(500,13))) + PAD*2 + 60), 380);
  const H = PAD + BAN_H + 12 + LEG_H + 6 + HEAD_H + roster.length*ROW_H + PAD + 8;

  const cv = document.createElement("canvas"); cv.width = W*SC; cv.height = H*SC;
  const c = cv.getContext("2d"); c.scale(SC, SC); c.textBaseline = "middle";
  const rr = (x,y,w,h,r)=>{ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); };

  // พื้นหลังรวม
  const bg = c.createLinearGradient(0,0,W,H); bg.addColorStop(0,"#F3F7FF"); bg.addColorStop(1,"#FBF3FF");
  c.fillStyle = bg; c.fillRect(0,0,W,H);

  // แบนเนอร์หัวเรื่อง
  const bx = PAD, by = PAD, bw = W - PAD*2;
  c.save(); rr(bx,by,bw,BAN_H,20); c.clip();
  const bgr = c.createLinearGradient(bx,by,bx+bw,by+BAN_H); bgr.addColorStop(0,"#4C8DF6"); bgr.addColorStop(.55,"#7B61F0"); bgr.addColorStop(1,"#E85DA8");
  c.fillStyle = bgr; c.fillRect(bx,by,bw,BAN_H);
  c.fillStyle = "rgba(255,255,255,.14)"; c.beginPath(); c.arc(bx+bw-40,by+10,56,0,7); c.fill();
  c.fillStyle = "rgba(255,255,255,.10)"; c.beginPath(); c.arc(bx+bw-110,by+BAN_H+6,40,0,7); c.fill();
  c.fillStyle = "rgba(255,255,255,.10)"; c.beginPath(); c.arc(bx+30,by+BAN_H-4,30,0,7); c.fill();
  c.restore();
  c.fillStyle = "#fff"; c.textAlign = "left";
  c.font = F(700,22); c.fillText(ell(title, bw-36, F(700,22)), bx+20, by+29);
  c.font = F(500,13); c.globalAlpha = .92; c.fillText(ell(sub, bw-36, F(500,13)), bx+20, by+56); c.globalAlpha = 1;

  // คำอธิบายสัญลักษณ์
  const ly = by + BAN_H + 12 + LEG_H/2;
  const tick = (cx,cy,r)=>{ c.fillStyle = "#2FB863"; c.beginPath(); c.arc(cx,cy,r,0,7); c.fill();
    c.strokeStyle = "#fff"; c.lineWidth = r*.28; c.lineCap = "round"; c.lineJoin = "round";
    c.beginPath(); c.moveTo(cx-r*.42,cy+r*.02); c.lineTo(cx-r*.1,cy+r*.36); c.lineTo(cx+r*.48,cy-r*.32); c.stroke(); };
  tick(PAD+10, ly, 9); c.fillStyle = "#3B4A6B"; c.font = F(500,13); c.fillText("ส่งงานแล้ว", PAD+25, ly);
  const lx2 = PAD + 25 + mw("ส่งงานแล้ว", F(500,13)) + 22;
  c.fillStyle = "#D3DAEA"; c.beginPath(); c.arc(lx2, ly, 4, 0, 7); c.fill();
  c.fillStyle = "#3B4A6B"; c.fillText("ยังไม่ส่ง", lx2+11, ly);

  // ตัวตาราง (การ์ดขาวมีเงา)
  const tx = Math.round((W - tblW)/2), ty = by + BAN_H + 12 + LEG_H + 6, th = HEAD_H + roster.length*ROW_H;
  c.save(); c.shadowColor = "rgba(60,80,140,.18)"; c.shadowBlur = 16; c.shadowOffsetY = 4; c.fillStyle = "#fff"; rr(tx,ty,tblW,th,16); c.fill(); c.restore();
  c.save(); rr(tx,ty,tblW,th,16); c.clip();

  // หัวตาราง
  const hf = c.createLinearGradient(tx,ty,tx,ty+HEAD_H); hf.addColorStop(0,"#E6EDFC"); hf.addColorStop(1,"#D9E4FA");
  c.fillStyle = hf; c.fillRect(tx,ty,NOW+NAMEW,HEAD_H);
  c.fillStyle = "#2B3A67"; c.font = F(700,14); c.textAlign = "center";
  c.fillText("เลขที่", tx+NOW/2, ty+HEAD_H-20);
  c.fillText("ชื่อ-สกุล", tx+NOW+NAMEW/2, ty+HEAD_H-20);
  acts.forEach((a,i)=>{
    const x = tx + NOW + NAMEW + i*CELL, p = CK_PAL[i % CK_PAL.length];
    c.fillStyle = p[1]; c.fillRect(x,ty,CELL,HEAD_H);
    c.fillStyle = p[0]; c.fillRect(x,ty,CELL,5);
    // ข้อความแนวตั้ง (อ่านจากล่างขึ้นบน)
    const l = labels[i];
    c.save(); c.translate(x+CELL/2, ty+HEAD_H-10); c.rotate(-Math.PI/2); c.textAlign = "left";
    const maxT = HEAD_H - 30 - (l.extra ? 24 : 0);
    const txt = ell(l.txt, maxT, vFont);
    c.font = vFont; c.fillStyle = "#2B3445"; c.fillText(txt, 0, 0);
    if(l.extra){ const w0 = mw(txt, vFont) + 6; c.fillStyle = "#E8590C"; c.font = F(700,13); c.fillText("×2", w0, 0); }
    c.restore();
  });
  const tx0 = tx + NOW + NAMEW + acts.length*CELL;
  c.fillStyle = "#E6EDFC"; c.fillRect(tx0,ty,TOTW,HEAD_H);
  c.fillStyle = "#2B3A67"; c.font = F(700,14); c.textAlign = "center"; c.fillText("ส่งแล้ว", tx0+TOTW/2, ty+HEAD_H-20);

  // แถวนักเรียน (สลับขาว / เทาอ่อน)
  roster.forEach((st,r)=>{
    const y = ty + HEAD_H + r*ROW_H, cy = y + ROW_H/2;
    c.fillStyle = r%2 ? "#EFF2F8" : "#FFFFFF"; c.fillRect(tx,y,tblW,ROW_H);
    c.fillStyle = "#4A5778"; c.font = F(700,14); c.textAlign = "center"; c.fillText(String(st.no ?? ""), tx+NOW/2, cy);
    c.fillStyle = "#1F2A44"; c.font = F(500,15); c.textAlign = "left"; c.fillText(ell(names[r], NAMEW-24, F(500,15)), tx+NOW+12, cy);
    let done = 0;
    acts.forEach((a,i)=>{
      const cx = tx + NOW + NAMEW + i*CELL + CELL/2;
      if(savedScore(st.key, a.date) !== null){ done++; tick(cx, cy, 10); }
      else { c.fillStyle = "#D3DAEA"; c.beginPath(); c.arc(cx,cy,3.2,0,7); c.fill(); }
    });
    // ป้ายสรุปต่อคน
    const all = done === acts.length, none = done === 0;
    const bgc = all ? "#DDF6E4" : none ? "#FDE5E5" : "#FFF0D2", fgc = all ? "#1B8A43" : none ? "#C62828" : "#A65F00";
    const label = `${done}/${acts.length}`; c.font = F(700,13);
    const bwid = Math.max(44, mw(label, F(700,13)) + 18);
    c.fillStyle = bgc; rr(tx0 + (TOTW-bwid)/2, cy-11, bwid, 22, 11); c.fill();
    c.fillStyle = fgc; c.textAlign = "center"; c.fillText(label, tx0+TOTW/2, cy+.5);
  });
  // เส้นแบ่งคอลัมน์บางๆ
  c.strokeStyle = "rgba(120,140,190,.22)"; c.lineWidth = 1;
  for(let i=0;i<=acts.length;i++){ const x = Math.round(tx+NOW+NAMEW+i*CELL)+.5; c.beginPath(); c.moveTo(x,ty+5); c.lineTo(x,ty+th); c.stroke(); }
  c.beginPath(); c.moveTo(tx+NOW+.5,ty+5); c.lineTo(tx+NOW+.5,ty+th); c.stroke();
  c.restore();

  return await new Promise((ok, no)=> cv.toBlob(b=> b ? ok(b) : no(new Error("สร้างรูปไม่สำเร็จ")), "image/png"));
}
/* กดปุ่ม → สร้างรูปแล้ว "แสดงตัวอย่างก่อน" · ในหน้าตัวอย่างมีปุ่มคัดลอก / บันทึกรูป (ถ้าคัดลอกอัตโนมัติไม่ได้ ให้กดค้างที่รูป) */
async function copyCheckSheetImage(acts, showNames){
  const roster = scoreRoster(state.score.room);
  if(!roster.length){ toast("ไม่พบรายชื่อนักเรียนในห้องนี้"); return; }
  showSaving("กำลังสร้างรูป...");
  try{ const blob = await buildCheckSheetImage(acts, showNames); hideSaving(); showCheckImagePreview(blob); }
  catch(e){ hideSaving(); console.error(e); toast("สร้างรูปไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}
function showCheckImagePreview(blob){
  const old = qs("#modalCheckImg"); if(old){ const im = qs("img", old); if(im && im.dataset.url) URL.revokeObjectURL(im.dataset.url); old.remove(); }
  const url = URL.createObjectURL(blob), { room, subject } = state.score;
  const m = document.createElement("div"); m.className = "modal-backdrop"; m.id = "modalCheckImg";
  m.innerHTML = `<div class="modal-sheet"><h3>📸 ตัวอย่างรูปตารางเช็คงาน</h3>
    <p class="hint" id="ckHint" style="margin:-8px 0 10px;">ดูรูปให้เรียบร้อยก่อน แล้วกด “คัดลอกรูป” ไปวางในกลุ่มได้เลย (ถ้าคัดลอกไม่ได้ ให้กดค้างที่รูป หรือกดบันทึกรูป)</p>
    <div style="max-height:52vh; overflow:auto; border-radius:12px; border:1px solid #E1E7F3; margin-bottom:12px; background:#fff;"><img alt="ตารางเช็คงาน" style="display:block; width:100%; height:auto;"></div>
    <div class="modal-actions" style="flex-wrap:wrap;"><button class="btn btn-outline" data-close>ปิด</button><a class="btn btn-outline" id="ckSave" download="ตารางเช็คงาน-${esc(room)}-${esc(subject)}.png" style="text-align:center; text-decoration:none;">💾 บันทึกรูป</a><button class="btn btn-primary" id="ckCopy" style="flex-basis:100%;">📋 คัดลอกรูป</button></div></div>`;
  const img = qs("img", m); img.src = url; img.dataset.url = url; qs("#ckSave", m).href = url;
  document.body.appendChild(m);
  const close = ()=>{ m.classList.remove("active"); setTimeout(()=>{ URL.revokeObjectURL(url); m.remove(); }, 450); };
  qs("[data-close]", m).addEventListener("click", close);
  m.addEventListener("click", e=>{ if(e.target===m) close(); });
  qs("#ckCopy", m).addEventListener("click", async ()=>{
    try{
      if(!(navigator.clipboard && window.ClipboardItem)) throw new Error("no clipboard image");
      await navigator.clipboard.write([ new ClipboardItem({ "image/png": blob }) ]);
      toast("คัดลอกรูปแล้ว — ไปกดวางในกลุ่มได้เลย");
    }catch(e){
      console.warn("clipboard image failed", e);
      const h = qs("#ckHint", m); h.style.color = "#B3261E"; h.textContent = "เบราว์เซอร์นี้คัดลอกรูปอัตโนมัติไม่ได้ — กดค้างที่รูปแล้วเลือก “คัดลอก/บันทึกรูป” หรือกดปุ่มบันทึกรูปแทน";
    }
  });
  requestAnimationFrame(()=> m.classList.add("active"));
}
function printCheckSheet(acts, showNames){
  const roster = scoreRoster(state.score.room);
  if(!roster.length){ toast("ไม่พบรายชื่อนักเรียนในห้องนี้"); return; }
  const win = window.open("", "_blank");
  if(!win){ toast("เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตแล้วลองใหม่"); return; }
  win.document.open(); win.document.write(buildCheckSheetHTML(acts, showNames)); win.document.close();
}
/* ปุ่มพิมพ์: หน้าลงคะแนน + หน้างานค้าง (สร้างเองด้วย JS ไม่ต้องแก้ HTML) */
(function addPrintButtons(){
  const mk = () => { const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-outline btn-sm"; b.textContent = "🖨️ พิมพ์ / 📸 รูปตาราง"; b.addEventListener("click", openPrintModal); return b; };
  const a = qs("#addHeaderBtn"); if(a) a.after(mk());
  const tb = qs("#pendInfo")?.parentElement; if(tb) tb.insertBefore(mk(), qs("#pendInfo"));
})();


/* ================= รายชื่อ มส. / ติด 0 ทุกห้อง =================
   เก็บในชีท Blocked (แยกตาม ภาคเรียน + ห้อง + รายวิชา) · 1 แถว = นักเรียน 1 คน × ประเภท (มส / 0)
   สถานะ "รอแก้" / "แก้แล้ว" · ติด 0 ที่แก้แล้วเก็บ "คะแนนปลายภาคที่ต้องกรอก" (= 50 − รวมกลางภาค) ไว้ด้วย */
const BLK_FIELDS = {
  ms:   { kind:"มส", label:"มส.",   fixLabel:"ติ๊กว่าแก้ มส. แล้ว" },
  zero: { kind:"0",  label:"ติด 0", fixLabel:"ติ๊กว่าแก้ 0 แล้ว" }
};
const blk = { filter:"all", showFixed:false, items:[] };
const T2 = v => String(v ?? "").trim();

function findBlocked(term, room, subject, st, kind){
  return state.blocked.find(r =>
    sameStr(r["ภาคเรียนที่"],term) && sameStr(r["ระดับชั้น"],room) && sameStr(r["รายวิชา"],subject) &&
    T2(r["ชื่อ-สกุล"])===T2(st.label) && T2(r["เลขที่"])===T2(st.no) && T2(r["ประเภท"])===kind) || null;
}
const blkFromRec = rec => ({ on:!!rec, fixed: !!rec && T2(rec["สถานะ"])==="แก้แล้ว", rec });

/* บันทึก/ลบแถวในชีท Blocked แล้วอัปเดต state.blocked ในเครื่องทันที
   who = { term, room, subject, no, name } · opts = { fixed, remove, oldTotal, newFinal, newTotal } */
async function blkSave(who, kind, opts={}){
  showSaving("กำลังบันทึก...");
  const res = await apiPost({ type:"setBlocked", term:who.term, level:who.room, subject:who.subject, no:who.no, name:who.name, kind,
    fixed:!!opts.fixed, remove:!!opts.remove, oldTotal:opts.oldTotal ?? "", newFinal:opts.newFinal ?? "", newTotal:opts.newTotal ?? "" });
  hideSaving();
  if(!res || !res.success){ toast((res && res.message) || "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง"); return false; }
  const same = r => sameStr(r["ภาคเรียนที่"],who.term) && sameStr(r["ระดับชั้น"],who.room) && sameStr(r["รายวิชา"],who.subject) &&
                    T2(r["ชื่อ-สกุล"])===T2(who.name) && T2(r["เลขที่"])===T2(who.no) && T2(r["ประเภท"])===kind;
  state.blocked = state.blocked.filter(r => !same(r));
  if(!opts.remove) state.blocked.push({ "ภาคเรียนที่":who.term, "ระดับชั้น":who.room, "รายวิชา":who.subject, "เลขที่":who.no, "ชื่อ-สกุล":who.name, "ประเภท":kind,
    "สถานะ": opts.fixed ? "แก้แล้ว" : "รอแก้", "คะแนนรวมเดิม":opts.oldTotal ?? "", "คะแนนปลายภาคที่ต้องกรอก":opts.newFinal ?? "", "คะแนนรวมใหม่":opts.newTotal ?? "", "วันที่แก้":"" });
  return true;
}

/* รวมรายการของภาคเรียนปัจจุบัน เป็น "นักเรียน 1 คน ต่อ 1 วิชา" จาก 2 แหล่ง:
   1) ชีท Blocked (มส. ที่ให้ไว้ / ติด 0 ที่แก้แล้ว)
   2) คำนวณจากคะแนนจริงของนักเรียนทุกคน ทุกห้อง ทุกวิชา — ใครเกรด 0 ขึ้นรายการเอง (ข้อมูลอยู่ในเครื่องแล้ว ไม่ต้องเรียกเน็ตเพิ่ม)
   วิชาที่ยังไม่ได้ตั้งคะแนนเต็มสอบปลายภาค ถือว่ายังไม่จบภาค จะไม่นับ (ไม่งั้นทุกคนจะเป็น 0 หมด) */
function blkCollect(){
  const map = new Map(), list = [];
  const getItem = (room, subject, no, name)=>{
    const sig = `${room}#${subject}#${no}#${name}`;
    let it = map.get(sig);
    if(!it){ it = { room, subject, no, name, ms:{on:false,fixed:false,rec:null}, zero:{on:false,fixed:false,rec:null} }; map.set(sig, it); list.push(it); }
    return it;
  };
  state.blocked.forEach(r=>{
    if(!sameStr(rget(r,"ภาคเรียนที่"), period.term)) return;
    const room = T2(r["ระดับชั้น"]), subject = T2(r["รายวิชา"]), name = T2(r["ชื่อ-สกุล"]), no = r["เลขที่"];
    const key = T2(r["ประเภท"])==="มส" ? "ms" : T2(r["ประเภท"])==="0" ? "zero" : "";
    if(!room || !name || !key) return;
    getItem(room, subject, no, name)[key] = blkFromRec(r);
  });

  // ไล่คิดเกรดทุกห้อง/วิชาที่มีข้อมูลในภาคเรียนนี้ (สลับ state.score ชั่วคราวเพื่อใช้ computeSummary ตัวเดิม แล้วคืนค่าเสมอ)
  const pairs = new Map();
  const addPair = (room, subject)=>{ if(room && subject) pairs.set(room+"#"+subject, { room, subject }); };
  state.activities.forEach(a=>{ if(sameStr(a["ภาคเรียนที่"], period.term)) addPair(T2(a["ระดับชั้น"]), T2(a["รายวิชา"])); });
  state.examSetup.forEach(a=>{ if(sameStr(a["ภาคเรียนที่"], period.term)) addPair(T2(a["ระดับชั้น"]), T2(a["รายวิชา"])); });
  const saveRoom = state.score.room, saveSub = state.score.subject;
  try{
    pairs.forEach(({room, subject})=>{
      if(!scoreRoster(room).length) return;
      state.score.room = room; state.score.subject = subject;
      const S = computeSummary(loadWeights());
      if(!(S.full["ปลายภาค"] > 0)) return;
      S.rows.forEach(o=>{
        if(o.grade!=="0") return;
        const it = getItem(room, subject, o.st.no, o.st.label);
        const calc = { oldTotal:o.r, newFinal:Math.max(0, Math.round((PASS_MIN - o.mid)*10)/10), newTotal:PASS_MIN };
        it.zero = { on:true, fixed:o.zero.fixed, rec:o.zero.rec, calc };
      });
    });
  }catch(e){ console.error(e); }
  finally{ state.score.room = saveRoom; state.score.subject = saveSub; }
  return list;
}

/* tag ที่จะแสดงของนักเรียนคนหนึ่ง ตามตัวกรองปัจจุบัน */
function blkVisibleKeys(it){
  return ["ms","zero"].filter(k => it[k].on && (blk.filter==="all" || blk.filter===k) && (blk.showFixed || !it[k].fixed));
}

function renderBlocked(){
  const all = blkCollect();
  const act = k => all.filter(x=> x[k].on && !x[k].fixed).length;
  const fixedN = all.reduce((n,x)=> n + (x.ms.on && x.ms.fixed ? 1 : 0) + (x.zero.on && x.zero.fixed ? 1 : 0), 0);
  qs("#blkFilters").innerHTML =
    `<button type="button" data-f="all" class="${blk.filter==="all"?"on":""}">ทั้งหมด ${act("ms")+act("zero")}</button>` +
    `<button type="button" data-f="ms" class="${blk.filter==="ms"?"on":""}">มส. ${act("ms")}</button>` +
    `<button type="button" data-f="zero" class="${blk.filter==="zero"?"on":""}">ติด 0 ${act("zero")}</button>` +
    `<button type="button" data-fixed="1" class="fx ${blk.showFixed?"on":""}">${blk.showFixed?"✓ ":""}แสดงที่แก้แล้ว ${fixedN}</button>`;

  const wrap = qs("#blkWrap");
  // เรียงห้องตามลำดับใน Config ก่อน ห้องอื่นที่เหลือต่อท้าย
  const rooms = uniqueRooms().slice();
  all.forEach(x=>{ if(!rooms.includes(x.room)) rooms.push(x.room); });
  blk.items = [];
  let html = "";
  rooms.forEach(room=>{
    const mine = all.filter(x=> x.room===room)
      .sort((p,q)=> p.subject.localeCompare(q.subject, "th") || (Number(p.no)||0)-(Number(q.no)||0))
      .filter(x=> blkVisibleKeys(x).length);
    if(!mine.length) return;
    const cMs = mine.filter(x=> blkVisibleKeys(x).includes("ms")).length;
    const cZero = mine.filter(x=> blkVisibleKeys(x).includes("zero")).length;
    let lastSub = null;
    const rows = mine.map(it=>{
      const idx = blk.items.push(it) - 1;
      const tags = blkVisibleKeys(it).map(k=>{
        const f = BLK_FIELDS[k], d = it[k];
        const finVal = k==="zero" ? (d.calc ? d.calc.newFinal : (d.rec ? T2(d.rec["คะแนนปลายภาคที่ต้องกรอก"]) : "")) : "";
        const newFin = finVal!=="" && finVal!==undefined ? ` · ปลายภาคกรอก ${esc(fmt1(Number(finVal)))}` : "";
        return `<div class="blk-tag ${k} ${d.fixed?"fixed":""}">
          <span class="blk-lbl">${f.label}${d.fixed ? " · แก้แล้ว" : ""}${newFin}</span>
          <button type="button" class="blk-act" data-act="${d.fixed?"undo":"fix"}" data-k="${k}" data-i="${idx}">${d.fixed ? "↩ ยกเลิก" : "✓ " + f.fixLabel}</button>
        </div>`;
      }).join("");
      const subHead = it.subject!==lastSub ? `<div class="blk-sub">📘 ${esc(it.subject || "(ไม่ระบุวิชา)")}</div>` : "";
      lastSub = it.subject;
      return `${subHead}<div class="blk-row"><div class="blk-who">${snum(it.no)}<span>${esc(it.name)}</span></div><div class="blk-tags">${tags}</div></div>`;
    }).join("");
    const parts = [cMs ? `มส. ${cMs}` : "", cZero ? `ติด 0 ${cZero}` : ""].filter(Boolean).join(" · ");
    html += `<div class="blk-room">
      <div class="blk-head"><div><b>${esc(room)}</b><small>${mine.length} รายการ · ${parts}</small></div>
      <button type="button" class="btn btn-outline btn-sm blk-copy" data-room="${esc(room)}">📋 คัดลอก</button></div>
      <div class="blk-list">${rows}</div></div>`;
  });
  wrap.innerHTML = html || `<div class="empty-note">${blk.showFixed || !fixedN ? "ยังไม่มีนักเรียนที่ติด มส. / ติด 0 ในภาคเรียนนี้ 🎉<br><small>(ติด 0 คิดจากคะแนนจริง เฉพาะวิชาที่ตั้งคะแนนเต็มสอบปลายภาคแล้ว)</small>" : "ไม่มีรายการค้างแล้ว 🎉<br>กด “แสดงที่แก้แล้ว” เพื่อดูย้อนหลัง"}</div>`;
}

/* คัดลอก: เฉพาะคนที่ "ยังไม่แก้" ตามตัวกรองปัจจุบัน แยกตามห้อง แล้วแยกตามวิชา
   รูปแบบ:  นักเรียนที่ติด 0 รายวิชา "..." ดังนี้  →  บรรทัดละ "เลขที่ ชื่อ-สกุล" (ไม่ใส่ชื่อวิชาซ้ำทุกคน) */
function blkCopyText(room){
  const mine = blkCollect().filter(x=> x.room===room)
    .sort((p,q)=> p.subject.localeCompare(q.subject, "th") || (Number(p.no)||0)-(Number(q.no)||0));
  const blocks = [];
  ["ms","zero"].forEach(k=>{
    if(!(blk.filter==="all" || blk.filter===k)) return;
    const bySub = new Map();
    mine.filter(x=> x[k].on && !x[k].fixed).forEach(x=>{ if(!bySub.has(x.subject)) bySub.set(x.subject, []); bySub.get(x.subject).push(x); });
    bySub.forEach((arr, sub)=>{
      blocks.push([`นักเรียนที่ติด ${BLK_FIELDS[k].label} รายวิชา "${sub}" ดังนี้`]
        .concat(arr.map(x=> `${x.no!==undefined && x.no!=="" ? x.no + " " : ""}${x.name}`)).join("\n"));
    });
  });
  return blocks.length ? room + "\n" + blocks.join("\n\n") : "";
}
async function copyToClipboard(text){
  try{ await navigator.clipboard.writeText(text); return true; }catch(e){}
  try{
    const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); return ok;
  }catch(e){ return false; }
}

/* ปุ่มในหน้ารายชื่อ: fix = ทำเป็น "แก้แล้ว" · undo = มส. กลับเป็น "รอแก้" / ติด 0 ลบแถว (ติด 0 ที่ยังไม่แก้ไม่ต้องเก็บ) */
async function blkSetFixed(it, key, makeFixed){
  const f = BLK_FIELDS[key], rec = it[key].rec || {}, calc = it[key].calc || {};
  const who = { term:period.term, room:it.room, subject:it.subject, no:it.no, name:it.name };
  const keep = { oldTotal: calc.oldTotal ?? rec["คะแนนรวมเดิม"], newFinal: calc.newFinal ?? rec["คะแนนปลายภาคที่ต้องกรอก"], newTotal: calc.newTotal ?? rec["คะแนนรวมใหม่"] };
  const opts = makeFixed ? { fixed:true, ...keep } : (key==="zero" ? { remove:true } : { fixed:false, ...keep });
  if(!(await blkSave(who, f.kind, opts))) return;
  renderBlocked();
  toast(makeFixed ? `${it.name} · แก้ ${f.label} แล้ว ✓` : `ยกเลิกการแก้ ${f.label} ของ ${it.name} แล้ว`);
}

qs("#blkFilters").addEventListener("click", e=>{
  const b = e.target.closest("button"); if(!b) return;
  if(b.dataset.f) blk.filter = b.dataset.f;
  else if(b.dataset.fixed) blk.showFixed = !blk.showFixed;
  renderBlocked();
});
qs("#blkWrap").addEventListener("click", async e=>{
  const copy = e.target.closest(".blk-copy");
  if(copy){
    const text = blkCopyText(copy.dataset.room);
    if(!text){ toast("ไม่มีรายชื่อให้คัดลอก"); return; }
    toast((await copyToClipboard(text)) ? `คัดลอกรายชื่อ ${copy.dataset.room} แล้ว` : "คัดลอกไม่สำเร็จ");
    return;
  }
  const b = e.target.closest(".blk-act"); if(!b) return;
  const it = blk.items[Number(b.dataset.i)]; if(!it) return;
  await blkSetFixed(it, b.dataset.k, b.dataset.act==="fix");
});
async function openBlocked(){
  exitFocusMode();
  showSaving("กำลังโหลดรายชื่อล่าสุด...");
  await loadAll(["activities","attendance","scores","exam","examSetup","blocked"]);
  hideSaving();
  blk.filter = "all";
  renderBlocked();
  showView("view-blocked");
}
qs("#blockedBtn").addEventListener("click", openBlocked);

/* ================= ตรวจข้อสอบ : หน้าแรก (รายการชุดข้อสอบ) ================= */
function renderExamHome(){
  const wrap = qs("#examSetList");
  if(!state.examSets.length){
    wrap.innerHTML = `
      <div class="empty-state">
        <div class="es-ico">🧾</div>
        <h4>ยังไม่มีชุดข้อสอบ</h4>
        <p>กดปุ่ม "＋ สร้างชุดข้อสอบ" ด้านบนเพื่อเริ่มชุดแรก<br>เช่น ม.4, ม.5, คณิตศาสตร์ ม.2/1</p>
      </div>`;
    return;
  }
  wrap.innerHTML = state.examSets.map(s=>{
    const keyCount = Object.keys(s.answerKey||{}).length;
    const stCount = Object.values(s.students||{}).filter(st=>st && st.total!=null).length;
    const meta = (s.level || s.subject) ? `${esc(s.level||"")}${s.level && s.subject ? " · " : ""}${esc(s.subject||"")} · ` : "";
    return `<div class="examset-card" data-id="${s.id}">
      <div class="ec-main">
        <h3>${esc(s.name)}</h3>
        <p>${meta}เฉลยแล้ว ${keyCount}/${EXAM_QN} · สแกนแล้ว ${stCount}/20</p>
      </div>
      <button class="ec-del" type="button" data-id="${s.id}" title="ลบชุดข้อสอบ">🗑</button>
    </div>`;
  }).join("");
}
qs("#examNewBtn").addEventListener("click", ()=>{
  qs("#examNewName").value = "";
  fillRoomSelects(qs("#modalExamNew"));
  qs("#examNewRoom").value = ""; fillSubjectSelect(qs("#examNewRoom"));
  qs("#modalExamNew").classList.add("active");
  setTimeout(()=> qs("#examNewName").focus(), 200);
});
qsa("#modalExamNew [data-close]").forEach(b=> b.addEventListener("click", ()=> qs("#modalExamNew").classList.remove("active")));
qs("#examNewSaveBtn").addEventListener("click", async ()=>{
  const level = qs("#examNewRoom").value, subject = qs("#examNewSubject").value.trim(), name = qs("#examNewName").value.trim();
  if(!level || !subject){ toast("เลือกห้องและวิชาก่อนครับ"); return; }
  if(!name){ toast("ตั้งชื่อชุดข้อสอบก่อนครับ"); return; }
  const set = { id:"ex_"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), name, term:period.term, level, subject, answerKey:{}, students:{} };
  state.examSets.push(set);
  saveExamSets();
  qs("#modalExamNew").classList.remove("active");
  renderExamHome();
  toast(`สร้างชุด "${name}" แล้ว`);
  // สำรองห้อง/วิชา/ชื่อชุด ขึ้นชีท ExamKey ไว้ด้วย (เฉลยยังว่างอยู่ ค่อยอัปเดตตอนตั้งเฉลย) — ทำเบื้องหลัง ไม่บล็อกผู้ใช้
  const res = await apiPost({ type:"saveExamKey", id:set.id, term:set.term, level:set.level, subject:set.subject, name:set.name, answerKey:set.answerKey });
  if(!res.success) toast(res.message || "สำรองชุดข้อสอบขึ้นชีทไม่สำเร็จ (ยังใช้งานในเครื่องนี้ได้ตามปกติ)");
});
qs("#examSetList").addEventListener("click", async e=>{
  const del = e.target.closest(".ec-del");
  if(del){
    const set = state.examSets.find(s=>s.id===del.dataset.id);
    if(!set) return;
    const ok = await confirmDialog({
      title:"ลบชุดข้อสอบ", icon:"🗑", danger:true,
      message:`ต้องการลบ "${set.name}" ใช่ไหม\nเฉลยและคะแนนทั้งหมดในชุดนี้จะหายไปด้วย`,
      okText:"ลบเลย", cancelText:"ยกเลิก"
    });
    if(!ok) return;
    state.examSets = state.examSets.filter(s=>s.id!==set.id);
    saveExamSets();
    examDBDeletePrefix(set.id+"_"); // ลบรูปหัวกระดาษของชุดนี้ทิ้งด้วย กัน IndexedDB บวมไปเรื่อยๆ
    renderExamHome();
    apiPost({ type:"deleteExamKey", id:set.id });   // ลบเฉลยของชุดนี้ออกจากชีท ExamKey ด้วย (เบื้องหลัง)
    return;
  }
  const card = e.target.closest(".examset-card");
  if(card) openExamManage(card.dataset.id);
});

/* ================= ตรวจข้อสอบ : จัดการชุด (เฉลย / Scan / สรุปคะแนน) ================= */
function openExamManage(id){
  currentExamId = id;
  if(!currentExamSet()) return;
  renderExamManage();
  showView("view-exam-manage");
}
function renderExamManage(){
  const set = currentExamSet(); if(!set) return;
  qs("#emTitle").textContent = set.name;
  qs("#emSub").textContent = (set.level || set.subject)
    ? `${set.level||""}${set.level && set.subject ? " · " : ""}${set.subject||""} · ภาคเรียนที่ ${set.term||period.term}`
    : "เฉลย · สแกน · สรุปคะแนน";
  const keyCount = Object.keys(set.answerKey||{}).length;
  const scanned = Object.values(set.students||{}).filter(st=>st && st.total!=null).length;
  qs("#emKeySub").textContent = keyCount ? `เฉลยแล้ว ${keyCount}/${EXAM_QN} ข้อ · คะแนนเต็ม ${keyCount}` : "ยังไม่ได้ตั้งเฉลย";
  qs("#emSummarySub").textContent = scanned ? `สแกนแล้ว ${scanned}/20 คน` : "ยังไม่มีนักเรียนสแกน";
  qs("#emStats").innerHTML =
    `<div class="es-stat"><b>${keyCount}/${EXAM_QN}</b><span>เฉลยแล้ว</span></div>
     <div class="es-stat"><b>${scanned}/20</b><span>สแกนแล้ว</span></div>`;
}
qs("#emKeyBtn").addEventListener("click", ()=> openExamKey());
qs("#emScanBtn").addEventListener("click", ()=> showView("view-exam-scan"));
qs("#emSummaryBtn").addEventListener("click", ()=> openExamSummary());

/* ================= ตรวจข้อสอบ : ตั้งเฉลย 1-20 ================= */
function openExamKey(){
  if(!currentExamSet()) return;
  renderExamKey();
  showView("view-exam-key");
}
function renderExamKey(){
  const set = currentExamSet(); if(!set) return;
  const keyCount = Object.keys(set.answerKey||{}).length;
  const meta = (set.level || set.subject) ? `${set.level||""}${set.level && set.subject ? " · " : ""}${set.subject||""} · ` : "";
  qs("#ekSub").textContent = `${meta}${set.name} · เฉลยแล้ว ${keyCount}/${EXAM_QN} ข้อ · คะแนนเต็มปัจจุบัน ${keyCount}`;
  const rows = [];
  for(let i=1; i<=EXAM_QN; i++){
    const cur = set.answerKey ? set.answerKey[i] : null;
    const opts = EXAM_LETTERS.map(L=> `<button type="button" data-v="${L}" class="${cur===L?"on":""}">${L}</button>`).join("");
    rows.push(`<div class="ek-row" data-q="${i}"><div class="ek-num">${i}</div><div class="ek-opts">${opts}</div></div>`);
  }
  qs("#examKeyList").innerHTML = rows.join("");
}
qs("#examKeyList").addEventListener("click", e=>{
  const btn = e.target.closest(".ek-opts button"); if(!btn) return;
  const set = currentExamSet(); if(!set) return;
  const q = btn.closest(".ek-row").dataset.q;
  set.answerKey = set.answerKey || {};
  if(set.answerKey[q] === btn.dataset.v) delete set.answerKey[q]; // กดซ้ำที่เดิม = ยกเลิกเฉลยข้อนี้
  else set.answerKey[q] = btn.dataset.v;
  renderExamKey();
});
qs("#examKeySaveBtn").addEventListener("click", async ()=>{
  const set = currentExamSet(); if(!set) return;
  saveExamSets();
  if(set.level && set.subject){
    showSaving("กำลังบันทึกเฉลยขึ้นชีท...");
    const res = await apiPost({ type:"saveExamKey", id:set.id, term:set.term||period.term, level:set.level, subject:set.subject, name:set.name, answerKey:set.answerKey });
    hideSaving();
    toast(res.success ? "บันทึกเฉลยแล้ว" : (res.message || "บันทึกเฉลยขึ้นชีทไม่สำเร็จ (เก็บไว้ในเครื่องนี้แล้ว)"));
  } else {
    // ชุดข้อสอบที่สร้างไว้ก่อนอัปเดตนี้ ยังไม่ผูกห้อง/วิชา จึงยังไม่สำรองขึ้นชีท — เก็บในเครื่องได้ตามปกติ
    toast("บันทึกเฉลยแล้ว (ชุดนี้สร้างไว้ก่อนหน้า ยังไม่ผูกห้อง/วิชา จึงไม่ได้สำรองขึ้นชีท)");
  }
  renderExamManage();
  showView("view-exam-manage");
});

/* ================= ตรวจข้อสอบ : สรุปคะแนนเลขที่ 1-20 ================= */
function openExamSummary(){
  if(!currentExamSet()) return;
  renderExamSummary();
  showView("view-exam-summary");
}
function renderExamSummary(){
  const set = currentExamSet(); if(!set) return;
  qs("#esSub").textContent = set.name;
  const rows = [];
  for(let i=1; i<=20; i++){
    const st = set.students ? set.students[i] : null;
    const scoreTxt = (st && st.total!=null) ? `${st.score}/${st.total}` : `<span class="pend-ok" style="color:var(--ink-soft); font-weight:500;">ยังไม่มีข้อมูล</span>`;
    const thumb = (st && st.headerImage) ? `<img class="ec-thumb" data-img-key="${esc(st.headerImage)}" data-full-key="${esc(st.fullImage||"")}" title="แตะดูภาพเต็ม">` : `<div class="ec-thumb-empty">—</div>`;
    rows.push(`<tr><td>${i}</td><td class="ec-thumb-cell">${thumb}</td><td>${scoreTxt}</td></tr>`);
  }
  qs("#examSumWrap").innerHTML =
    `<table class="score-table exam-sum-table"><thead><tr><th>เลขที่</th><th>นักเรียน</th><th>คะแนน</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  /* รูปหัวกระดาษเก็บใน IndexedDB (ไม่ใช่ในตัว object นักเรียนโดยตรง) — โหลดทีหลังแบบ async กันหน้าเว็บค้างรอ
     ตอนตารางเพิ่งเรนเดอร์เสร็จใหม่ๆ ยังไม่มีรูป ก็ค่อยแปลง Blob เป็น URL ใส่ทีหลัง */
  qsa("#examSumWrap img[data-img-key]").forEach(async img=>{
    const key = img.dataset.imgKey;
    try{
      const blob = await examDBGet(key);
      if(blob){ img.src = URL.createObjectURL(blob); }
      else { img.outerHTML = `<div class="ec-thumb-empty">—</div>`; }
    }catch(e){ img.outerHTML = `<div class="ec-thumb-empty">—</div>`; }
  });
}
// แตะรูปหัวกระดาษในตารางสรุปคะแนน เพื่อดูภาพกระดาษคำตอบเต็มแผ่น (มีวงกลมคำตอบที่ตรวจแล้ว) — ผูก listener ครั้งเดียวแบบ delegation
qs("#examSumWrap").addEventListener("click", e=>{
  const img = e.target.closest("img.ec-thumb[data-full-key]");
  if(img && img.dataset.fullKey) openImgView(img.dataset.fullKey);
});

/* =====================================================================
   Round 17 : Scan กระดาษคำตอบด้วยกล้อง (OMR)
   ไอเดีย: กระดาษคำตอบมีจุดดำทึบสี่เหลี่ยม (marker) อยู่ 4 มุม → ใช้หาตำแหน่งกระดาษในภาพจากกล้อง
   เมื่อเจอครบ 4 มุมและถือนิ่งพอ จะถ่ายภาพ แล้วครอปเฉพาะกรอบที่ล้อมกระดาษออกมาก่อนแบบหยาบ (ตัดพื้นหลัง/สิ่งของสีดำอื่นๆ
   นอกกระดาษทิ้งไป กันปนกับการตรวจจับ) ตรวจจับหมุดซ้ำในภาพที่ครอปแล้วให้แม่นขึ้น แล้วค่อยคำนวณ perspective transform
   (homography) ปรับมุมภาพให้กระดาษเป็นสี่เหลี่ยมตรงมาตรฐาน จากนั้นอ่านความเข้มของวงกลมคำตอบแต่ละข้อเทียบกับเฉลย ให้คะแนนอัตโนมัติ
   พร้อม crop "หัวกระดาษ" (ช่องเขียนชื่อ/เลขที่) เก็บไว้เป็นรูปให้ครูดูทวนภายหลังได้
   นอกจากนี้ยังเก็บภาพกระดาษคำตอบเต็มแผ่นหลังปรับมุมแล้ว พร้อมวงกลมคำตอบที่ระบบอ่านได้ (เขียว=ตรงเฉลย, แดง=ไม่ตรงเฉลย)
   ไว้เป็น "fullImage" แยกอีกชุด ให้ครูแตะรูปหัวกระดาษเพื่อเปิดดูภาพเต็มย้อนหลังได้ว่าระบบตรวจข้อไหนลงไปว่าอย่างไร
   รูปภาพที่ crop ไว้ เก็บใน IndexedDB แยกจาก localStorage (ที่เก็บแค่ชุดข้อสอบ/คะแนน) เพราะรูปภาพหนักกว่ามาก
   หมายเหตุ: อัลกอริทึมตรวจจับ/อ่านค่าเป็นแบบง่าย ปรับ threshold ได้ตามการทดสอบจริงในรอบถัดไป
   ===================================================================== */

/* ---- IndexedDB: เก็บ/ดึง/ลบรูปหัวกระดาษ (key = "<examSetId>_<เลขที่>") ---- */
const EXAM_DB_NAME = "kc_exam_images", EXAM_DB_STORE = "images";
function examDBOpen(){
  return new Promise((resolve, reject)=>{
    if(!window.indexedDB){ reject(new Error("ไม่รองรับ IndexedDB")); return; }
    const req = indexedDB.open(EXAM_DB_NAME, 1);
    req.onupgradeneeded = ()=>{ if(!req.result.objectStoreNames.contains(EXAM_DB_STORE)) req.result.createObjectStore(EXAM_DB_STORE); };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error);
  });
}
async function examDBPut(key, blob){
  const db = await examDBOpen();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(EXAM_DB_STORE, "readwrite");
    tx.objectStore(EXAM_DB_STORE).put(blob, key);
    tx.oncomplete = ()=> resolve();
    tx.onerror = ()=> reject(tx.error);
  });
}
async function examDBGet(key){
  const db = await examDBOpen();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(EXAM_DB_STORE, "readonly");
    const req = tx.objectStore(EXAM_DB_STORE).get(key);
    req.onsuccess = ()=> resolve(req.result || null);
    req.onerror = ()=> reject(req.error);
  });
}
async function examDBDeletePrefix(prefix){
  try{
    const db = await examDBOpen();
    await new Promise((resolve, reject)=>{
      const tx = db.transaction(EXAM_DB_STORE, "readwrite");
      const store = tx.objectStore(EXAM_DB_STORE);
      const req = store.openCursor();
      req.onsuccess = e=>{
        const cur = e.target.result;
        if(cur){ if(String(cur.key).startsWith(prefix)) cur.delete(); cur.continue(); }
      };
      tx.oncomplete = ()=> resolve();
      tx.onerror = ()=> reject(tx.error);
    });
  }catch(e){ /* ไม่มี IndexedDB หรือเบราว์เซอร์บล็อกไว้ — ปล่อยผ่าน ไม่ให้กระทบการลบชุดข้อสอบ */ }
}

/* ---- ผังกระดาษคำตอบ: พิกัดสัดส่วน (0-1) เทียบกับกรอบสี่เหลี่ยมที่ล้อมด้วยจุดกึ่งกลางหมุดทั้ง 6 จุด
   (บนซ้าย/บนขวา, กลางซ้าย/กลางขวา, ล่างซ้าย/ล่างขวา — ไม่ใช่แค่ 4 มุมแบบเดิม)
   ค่าพิกัดด้านล่างวัดจากไฟล์ Answer.png จริง (1537x1911px) แล้วแปลงเป็นสัดส่วนเทียบกรอบหมุดนอกสุด (tl-tr-bl-br)
   กระดาษจริงเป็น "2 คอลัมน์ x 10 แถว" (ข้อ 1-10 คอลัมน์ซ้าย, ข้อ 11-20 คอลัมน์ขวา อยู่แถวเดียวกัน) ไม่ใช่คอลัมน์เดียว 20 แถวแบบที่โค้ดเดิมสมมติไว้ (นี่คือสาเหตุหลักที่อ่านค่าคลาดเคลื่อน)
   ใช้ชุดค่าเดียวกันทั้งตอน "พิมพ์แบบฟอร์มเปล่า" และตอน "อ่านผลจากภาพที่ปรับมุมแล้ว" กันพิกัดสองฝั่งเพี้ยนไม่ตรงกัน ---- */
const EXAM_LAYOUT = {
  markerFrac: 0.049,                                // ขนาดหมุดจริง (55px/1122px) — เก็บไว้อ้างอิงเฉยๆ ตอนนี้พิมพ์จากรูป Answer.png ตรงๆ เลยไม่ได้ใช้คำนวณ
  header: { x0:0.064, y0:0.0, x1:0.939, y1:0.150 },  // กรอบหัวกระดาษ (ชื่อ-สกุล/ชั้น/เลขที่ เขียนเอง) ที่จะ crop เก็บไว้ดู
  qStart: 1, qEnd: 20,
  rowsPerCol: 10,                                    // ข้อ 1-10 อยู่คอลัมน์ซ้าย, 11-20 อยู่คอลัมน์ขวา แถวตรงกัน
  rowY0: 0.279, rowY1: 0.893,                        // ช่วงแนวตั้งของแถวที่ 1-10 (ใช้ร่วมกันทั้ง 2 คอลัมน์)
  colLeft:  { x0:0.160, x1:0.362 },                  // ช่วงแนวนอนของ ก ข ค ง คอลัมน์ซ้าย (ข้อ 1-10)
  colRight: { x0:0.641, x1:0.845 },                  // ช่วงแนวนอนของ ก ข ค ง คอลัมน์ขวา (ข้อ 11-20)
  midYFrac: 0.5533,                                  // ตำแหน่งแนวตั้งของหมุดกลาง (ml/mr) เทียบกรอบ tl-tr-bl-br ใช้ตอนปรับมุมภาพแบบ 2 ช่วง
  lock: { x0:0.594, x1:0.710, y0:0.902, y1:0.963 },  // กรอบของ "ตัวล็อค" (ลวดลายขั้นบันไดใต้ Test Version) ใช้ตรวจสอบความถูกต้องของการปรับมุมภาพ
  bubbleR: 0.017                                     // รัศมีวงกลมคำตอบ (สัดส่วนความกว้างภาพที่ปรับมุมแล้ว)
};
function examBubblePos(q, k){ // q = 1..20, k = 0..3 (ก ข ค ง) -> {x,y} สัดส่วน 0-1
  const rowIdx = (q - EXAM_LAYOUT.qStart) % EXAM_LAYOUT.rowsPerCol;      // 0..9 ภายในคอลัมน์
  const col = (q - EXAM_LAYOUT.qStart) < EXAM_LAYOUT.rowsPerCol ? EXAM_LAYOUT.colLeft : EXAM_LAYOUT.colRight;
  const y = EXAM_LAYOUT.rowY0 + rowIdx * (EXAM_LAYOUT.rowY1 - EXAM_LAYOUT.rowY0) / (EXAM_LAYOUT.rowsPerCol - 1);
  const x = col.x0 + k * (col.x1 - col.x0) / (EXAM_LETTERS.length - 1);
  return { x, y };
}
const EXAM_RECT_W = 700, EXAM_RECT_H = Math.round(700 * 297/210); // ภาพหลังปรับมุม ~700x990 (สัดส่วน A4 แนวตั้ง)

/* ---- Homography 3x3 จากจุด 4 คู่ (src -> dst) : Direct Linear Transform เชิงเส้น 8 สมการ 8 ตัวไม่รู้ค่า (h33=1) ---- */
function solveLinear8(A, B){
  const n = 8;
  const M = A.map((row,i)=> [...row, B[i]]);
  for(let col=0; col<n; col++){
    let piv = col;
    for(let r=col+1; r<n; r++) if(Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if(Math.abs(M[piv][col]) < 1e-9) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for(let r=0; r<n; r++){
      if(r===col) continue;
      const f = M[r][col] / M[col][col];
      for(let c=col; c<=n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row,i)=> row[n] / row[i]);
}
function computeHomography(src, dst){
  const A = [], B = [];
  for(let i=0; i<4; i++){
    const {x,y} = src[i], X = dst[i].x, Y = dst[i].y;
    A.push([x,y,1,0,0,0,-x*X,-y*X]); B.push(X);
    A.push([0,0,0,x,y,1,-x*Y,-y*Y]); B.push(Y);
  }
  const h = solveLinear8(A, B);
  if(!h) return null;
  return [h[0],h[1],h[2], h[3],h[4],h[5], h[6],h[7],1];
}
function invertHomography(h){
  const [a,b,c,d,e,f,g,i,j] = h;
  const det = a*(e*j - f*i) - b*(d*j - f*g) + c*(d*i - e*g);
  if(Math.abs(det) < 1e-12) return null;
  const inv = 1/det;
  return [
    (e*j - f*i)*inv, (c*i - b*j)*inv, (b*f - c*e)*inv,
    (f*g - d*j)*inv, (a*j - c*g)*inv, (c*d - a*f)*inv,
    (d*i - e*g)*inv, (b*g - a*i)*inv, (a*e - b*d)*inv
  ];
}
function applyH(h, x, y){
  const w = h[6]*x + h[7]*y + h[8];
  return { x: (h[0]*x + h[1]*y + h[2]) / w, y: (h[3]*x + h[4]*y + h[5]) / w };
}

/* ---- ตรวจจับหมุด 6 จุดจากเฟรมวิดีโอปัจจุบัน (ทำงานบนภาพที่ย่อเล็กแล้ว เพื่อความเร็ว) ----
   วิธีคร่าวๆ: แบ่งภาพเป็นตารางช่องเล็กๆ, หาว่าช่องไหน "มืด" กว่าค่าเฉลี่ยทั้งภาพมากพอ,
   รวมกลุ่มช่องมืดที่ติดกัน (flood fill), กรองเอาก้อนที่ทรงเหมือนสี่เหลี่ยมจัตุรัสและขนาดสมเหตุสมผล,
   แล้วจัดกลุ่มเป็น 3 แถว (บน/กลาง/ล่าง) ตามช่องว่างแนวตั้งที่ห่างที่สุด 2 จุด (แทนที่จะหารครึ่งภาพตายตัว
   เพราะกระดาษอาจเอียง/ไม่เต็มเฟรม) แล้วแยกซ้าย/ขวาในแต่ละแถวด้วยตำแหน่ง x
   ถ้าหาครบ 6 จุดไม่ได้ (เช่น หมุดกลางโดนนิ้ว/เงาบัง) จะ fallback ใช้แค่ 4 มุมนอกสุดแทน เพื่อให้ยังสแกนได้
   แม้จะแม่นน้อยกว่า ---- */
function detectMarkers(procCtx, w, h){
  const img = procCtx.getImageData(0, 0, w, h).data;
  let sum = 0, n0 = 0;
  for(let p=0; p<img.length; p+=4*7){ sum += img[p]*0.299 + img[p+1]*0.587 + img[p+2]*0.114; n0++; }
  const avg = n0 ? sum/n0 : 128;
  const thresh = avg * 0.55; // เข้มกว่าค่าเฉลี่ยพอสมควรถึงจะนับเป็น "หมุดดำ" — ปรับตามแสงจริงได้ในรอบถัดไป
  const cell = 4;
  const cols = Math.floor(w/cell), rows = Math.floor(h/cell);
  const dark = new Uint8Array(cols*rows);
  for(let cy=0; cy<rows; cy++){
    for(let cx=0; cx<cols; cx++){
      let s=0, n=0;
      for(let yy=0; yy<cell; yy++){
        const py = cy*cell+yy; if(py>=h) continue;
        for(let xx=0; xx<cell; xx++){
          const px = cx*cell+xx; if(px>=w) continue;
          const idx = (py*w+px)*4;
          s += img[idx]*0.299 + img[idx+1]*0.587 + img[idx+2]*0.114; n++;
        }
      }
      dark[cy*cols+cx] = (n && s/n < thresh) ? 1 : 0;
    }
  }
  const seen = new Uint8Array(cols*rows);
  const comps = [];
  for(let idx0=0; idx0<cols*rows; idx0++){
    if(!dark[idx0] || seen[idx0]) continue;
    const stack = [idx0]; seen[idx0] = 1;
    let minX=cols, maxX=0, minY=rows, maxY=0, count=0;
    while(stack.length){
      const idx = stack.pop();
      const cx = idx % cols, cy = (idx / cols) | 0;
      count++;
      if(cx<minX) minX=cx; if(cx>maxX) maxX=cx; if(cy<minY) minY=cy; if(cy>maxY) maxY=cy;
      const nbrs = [[cx-1,cy],[cx+1,cy],[cx,cy-1],[cx,cy+1]];
      for(const [nx,ny] of nbrs){
        if(nx<0 || nx>=cols || ny<0 || ny>=rows) continue;
        const nb = ny*cols+nx;
        if(!seen[nb] && dark[nb]){ seen[nb]=1; stack.push(nb); }
      }
    }
    comps.push({minX,maxX,minY,maxY,count});
  }
  const minCells = 3, maxCells = Math.max(cols, rows) * 0.28;
  // ---- ตัวกรองเสริม: แยก "สี่เหลี่ยมทึบจริง" ออกจาก "วงกลมคำตอบที่ฝนเต็ม" ----
  // ปัญหาที่พบจริง: กระดาษที่ฝนคำตอบแล้วมีวงกลมดำเข้มกระจายอยู่ทั่วแผ่น (20 ข้อ) ซึ่งวงกลมที่ฝนเต็มก็ผ่านเกณฑ์
  // ขนาด/สัดส่วน/ความหนาแน่นด้านบนได้เหมือนกัน (วงกลมเต็มมีความหนาแน่นในกรอบสี่เหลี่ยมล้อมรอบสูงถึง ~0.785)
  // ทำให้ระบบสับสนระหว่างหมุดจริง 6 จุด กับวงกลมคำตอบที่ฝนแล้วนับสิบจุด แล้วจัดกลุ่มแถว/เลือกซ้าย-ขวาผิดไปหมด
  // (นี่คือสาเหตุหลักที่ภาพออกมาบิดเบี้ยวมากทั้งที่มีหมุดครบ ไม่ใช่แค่ความคลาดเคลื่อนเล็กน้อย)
  // จุดแยกที่ชัดเจน: สี่เหลี่ยมทึบมี "มุมทั้ง 4" ของกรอบมืดสนิท ส่วนวงกลมที่แนบสนิทกับกรอบสี่เหลี่ยมของตัวเอง
  // จะมี "มุมทั้ง 4" ว่างเป็นสีขาวเสมอ (เรขาคณิตของวงกลมในกรอบสี่เหลี่ยม) ใช้เช็คมุมเป็นตัวตัดสินหลัก
  function cornerDarkFrac(c){
    const cw = c.maxX-c.minX+1, ch = c.maxY-c.minY+1;
    const cs = Math.max(1, Math.round(Math.min(cw,ch)*0.3));
    function blockFrac(x0,y0){
      let s=0,n=0;
      for(let y=y0; y<y0+cs; y++){
        for(let x=x0; x<x0+cs; x++){
          if(x<0||x>=cols||y<0||y>=rows) continue;
          s += dark[y*cols+x]; n++;
        }
      }
      return n ? s/n : 0;
    }
    const tl = blockFrac(c.minX, c.minY), tr = blockFrac(c.maxX-cs+1, c.minY);
    const bl = blockFrac(c.minX, c.maxY-cs+1), br = blockFrac(c.maxX-cs+1, c.maxY-cs+1);
    return (tl+tr+bl+br)/4;
  }
  const candidates = comps.filter(c=>{
    const cw = c.maxX-c.minX+1, ch = c.maxY-c.minY+1;
    if(cw<minCells || ch<minCells || cw>maxCells || ch>maxCells) return false;
    const ratio = cw/ch;
    if(ratio<0.5 || ratio>2) return false;
    const fill = c.count/(cw*ch);
    if(fill < 0.55) return false; // สี่เหลี่ยมทึบควรมีความหนาแน่นพิกเซลมืดสูง
    return cornerDarkFrac(c) >= 0.6; // มุมทั้ง 4 ต้องมืดด้วย — กันวงกลมคำตอบที่ฝนเต็มหลุดมาปนเป็น "หมุด" ปลอม
  }).map(c=> ({
    cx: ((c.minX+c.maxX)/2 + 0.5) * cell,
    cy: ((c.minY+c.maxY)/2 + 0.5) * cell,
    area: (c.maxX-c.minX+1) * (c.maxY-c.minY+1)
  }));
  if(candidates.length < 4) return null;

  // จัดกลุ่มเป็นแถวตามช่องว่างแนวตั้งที่มากที่สุด (รองรับกระดาษเอียง/ไม่เต็มเฟรม ดีกว่าหารครึ่งภาพตายตัว)
  function splitByLargestGaps(items, nGroups, key){
    const sorted = [...items].sort((a,b)=> a[key]-b[key]);
    const gaps = [];
    for(let i=1;i<sorted.length;i++) gaps.push({i, gap: sorted[i][key]-sorted[i-1][key]});
    gaps.sort((a,b)=> b.gap-a.gap);
    const cuts = gaps.slice(0, nGroups-1).map(g=>g.i).sort((a,b)=>a-b);
    const groups = []; let start=0;
    for(const c of cuts){ groups.push(sorted.slice(start,c)); start=c; }
    groups.push(sorted.slice(start));
    return groups;
  }
  function pickLR(group){ // ในแต่ละแถว เลือกก้อนที่ใหญ่สุดฝั่งซ้ายและฝั่งขวา
    if(group.length < 2) return null;
    const byX = [...group].sort((a,b)=> a.cx-b.cx);
    const leftHalf = byX.slice(0, Math.ceil(byX.length/2));
    const rightHalf = byX.slice(Math.ceil(byX.length/2));
    const L = leftHalf.reduce((best,c)=> (!best||c.area>best.area)?c:best, null);
    const R = rightHalf.reduce((best,c)=> (!best||c.area>best.area)?c:best, null);
    if(!L || !R || L===R) return null;
    return {L, R};
  }
  // ตรวจสอบรูปทรงว่าสมเหตุสมผลกับ "กระดาษคำตอบจริง" ก่อนเชื่อ — กันเคสหลุดไปจับจุดดำ/เงาจากพื้นหลัง
  // นอกกระดาษ แล้วเอาไปครอป/ปรับมุมภาพผิดที่ (บทเรียนจากรอบก่อน: ต้องเช็คทรง ไม่ใช่แค่ "เจอครบจำนวนจุด")
  function validQuad(p, w, h){
    const {tl,tr,bl,br} = p;
    for(const pt of [tl,tr,bl,br]) if(!pt || !isFinite(pt.x) || !isFinite(pt.y)) return false;
    if(tl.x>=tr.x || bl.x>=br.x || tl.y>=bl.y || tr.y>=br.y) return false; // มุมต้องเรียงถูกทิศ ไม่ไขว้กัน
    const minX=Math.min(tl.x,bl.x), maxX=Math.max(tr.x,br.x);
    const minY=Math.min(tl.y,tr.y), maxY=Math.max(bl.y,br.y);
    const bw=maxX-minX, bh=maxY-minY;
    if(bw < w*0.25 || bh < h*0.25) return false;      // เล็กเกินไป — น่าจะเป็นจุดดำ/สิ่งอื่นที่ไม่ใช่ตัวกระดาษเต็มแผ่น
    const ratio = bw/bh;
    if(ratio < 0.35 || ratio > 1.3) return false;      // กระดาษ A4 แนวตั้งถ่ายเอียงยังไงก็ไม่ควรหลุดช่วงนี้
    if(Math.abs(tl.x-bl.x) > bw*0.5) return false;     // ขอบซ้าย (tl-bl) ควรตั้งฉากคร่าวๆ ไม่เอียงมาก
    if(Math.abs(tr.x-br.x) > bw*0.5) return false;     // ขอบขวา (tr-br) เช่นกัน
    if(p.ml && p.mr){
      if(p.ml.x > p.mr.x) return false;                // ml ต้องอยู่ซ้ายของ mr เสมอ
      if(Math.abs(p.ml.y - p.mr.y) > bh*0.25) return false; // หมุดกลางสองจุดควรสูงใกล้เคียงกัน
      const loY = minY + bh*0.25, hiY = minY + bh*0.85;
      if(p.ml.y < loY || p.ml.y > hiY || p.mr.y < loY || p.mr.y > hiY) return false; // ต้องอยู่แถวกลางจริงๆ ไม่ใช่หลุดไปแถวบน/ล่าง
    }
    return true;
  }

  // พยายามหาครบ 6 จุดก่อน (บน/กลาง/ล่าง)
  if(candidates.length >= 6){
    const rows3 = splitByLargestGaps(candidates, 3, "cy");
    if(rows3.length === 3){
      const top = pickLR(rows3[0]), mid = pickLR(rows3[1]), bot = pickLR(rows3[2]);
      if(top && mid && bot){
        const pts6 = {
          tl:{x:top.L.cx,y:top.L.cy}, tr:{x:top.R.cx,y:top.R.cy},
          ml:{x:mid.L.cx,y:mid.L.cy}, mr:{x:mid.R.cx,y:mid.R.cy},
          bl:{x:bot.L.cx,y:bot.L.cy}, br:{x:bot.R.cx,y:bot.R.cy}
        };
        if(validQuad(pts6, w, h)) return pts6;
      }
    }
  }
  // Fallback: หาไม่ครบ 6 จุด (เช่น หมุดกลางโดนบัง) หรือรูปทรง 6 จุดข้างบนไม่ผ่านการตรวจสอบ
  // → ใช้แค่ 4 มุมนอกสุด ยังสแกนได้แต่แม่นน้อยกว่า
  const rows2 = splitByLargestGaps(candidates, 2, "cy");
  if(rows2.length !== 2) return null;
  const top = pickLR(rows2[0]), bot = pickLR(rows2[1]);
  if(!top || !bot) return null;
  const pts4 = {
    tl:{x:top.L.cx,y:top.L.cy}, tr:{x:top.R.cx,y:top.R.cy},
    bl:{x:bot.L.cx,y:bot.L.cy}, br:{x:bot.R.cx,y:bot.R.cy}
  };
  return validQuad(pts4, w, h) ? pts4 : null;
}

/* ---- ปรับมุมภาพ (perspective correction) จากจุดหมุดที่ตรวจเจอ ให้เป็นสี่เหลี่ยมมาตรฐาน EXAM_RECT_W x EXAM_RECT_H
   ถ้ามีหมุดกลาง (ml/mr) ครบ จะปรับมุมแบบ "2 ช่วง" (บน: tl-tr-ml-mr, ล่าง: ml-mr-bl-br) แยกกัน
   ช่วยแก้ปัญหากระดาษโค้ง/งอตรงกลางตอนถ่ายด้วยมือ ซึ่ง homography เดียวจากแค่ 4 มุมนอกสุดแก้ไม่ได้
   ถ้าหาหมุดกลางไม่เจอ จะ fallback เป็น homography เดียวแบบเดิม ---- */
function rectifyImage(srcCanvas, srcPts){
  const sw = srcCanvas.width, sh = srcCanvas.height;
  const srcImg = srcCanvas.getContext("2d").getImageData(0, 0, sw, sh).data;
  const out = document.createElement("canvas");
  out.width = EXAM_RECT_W; out.height = EXAM_RECT_H;
  const octx = out.getContext("2d");
  const outImg = octx.createImageData(EXAM_RECT_W, EXAM_RECT_H);
  function sampleInto(Hinv, y0, y1){
    for(let y=y0; y<y1; y++){
      for(let x=0; x<EXAM_RECT_W; x++){
        const p = applyH(Hinv, x, y);
        const sx = Math.round(p.x), sy = Math.round(p.y);
        const di = (y*EXAM_RECT_W+x)*4;
        if(sx>=0 && sx<sw && sy>=0 && sy<sh){
          const si = (sy*sw+sx)*4;
          outImg.data[di]=srcImg[si]; outImg.data[di+1]=srcImg[si+1]; outImg.data[di+2]=srcImg[si+2]; outImg.data[di+3]=255;
        } else {
          outImg.data[di]=255; outImg.data[di+1]=255; outImg.data[di+2]=255; outImg.data[di+3]=255;
        }
      }
    }
  }
  const midY = Math.round(EXAM_RECT_H * EXAM_LAYOUT.midYFrac);
  if(srcPts.ml && srcPts.mr){
    const Htop = computeHomography(
      [srcPts.tl, srcPts.tr, srcPts.ml, srcPts.mr],
      [{x:0,y:0}, {x:EXAM_RECT_W,y:0}, {x:0,y:midY}, {x:EXAM_RECT_W,y:midY}]
    );
    const Hbot = computeHomography(
      [srcPts.ml, srcPts.mr, srcPts.bl, srcPts.br],
      [{x:0,y:midY}, {x:EXAM_RECT_W,y:midY}, {x:0,y:EXAM_RECT_H}, {x:EXAM_RECT_W,y:EXAM_RECT_H}]
    );
    const HtopInv = Htop && invertHomography(Htop), HbotInv = Hbot && invertHomography(Hbot);
    if(HtopInv && HbotInv){
      sampleInto(HtopInv, 0, midY);
      sampleInto(HbotInv, midY, EXAM_RECT_H);
      octx.putImageData(outImg, 0, 0);
      return out;
    }
    // ถ้าคำนวณ homography ช่วงใดช่วงหนึ่งไม่ได้ (จุดเรียงเสีย) ให้ตกไป fallback ด้านล่าง
  }
  const dst = [{x:0,y:0}, {x:EXAM_RECT_W,y:0}, {x:0,y:EXAM_RECT_H}, {x:EXAM_RECT_W,y:EXAM_RECT_H}];
  const src = [srcPts.tl, srcPts.tr, srcPts.bl, srcPts.br];
  const H = computeHomography(src, dst);
  if(!H) return null;
  const Hinv = invertHomography(H);
  if(!Hinv) return null;
  sampleInto(Hinv, 0, EXAM_RECT_H);
  octx.putImageData(outImg, 0, 0);
  return out;
}
function cropFraction(canvas, x0, y0, x1, y1){
  const w = canvas.width, h = canvas.height;
  const px0 = Math.round(x0*w), py0 = Math.round(y0*h), pw = Math.round((x1-x0)*w), ph = Math.round((y1-y0)*h);
  const out = document.createElement("canvas"); out.width = Math.max(1,pw); out.height = Math.max(1,ph);
  out.getContext("2d").drawImage(canvas, px0, py0, pw, ph, 0, 0, pw, ph);
  return out;
}

/* ---- อ่านวงกลมคำตอบ 20 ข้อ x 4 ตัวเลือก จากภาพที่ปรับมุมแล้ว เทียบกับเฉลย ----
   ปรับปรุงรอบนี้ (แก้ปัญหาฝนไม่เข้ม/ฝนไม่เต็มวงแล้วระบบอ่านไม่ออก):
   เดิมใช้ "ความสว่างเฉลี่ยทั้งวง" เทียบกับ "วงที่สว่างสุดในกระดาษทั้งแผ่น" เป็นเส้นฐานเดียวทั้งแผ่น
   ปัญหา 2 อย่าง:
   1) ถ้านักเรียนฝนไม่เต็มวง/ฝนเบา ค่าเฉลี่ยทั้งวงจะถูกพิกเซลขาวรอบๆ รอยฝนดึงขึ้นมาจนไม่ผ่าน threshold
   2) แสงบนกระดาษไม่สม่ำเสมอทั้งแผ่น (เงา/มุมกล้อง/ไฟส่องเฉียง) ทำให้ "วงที่สว่างสุดทั้งแผ่น" ใช้เป็นเส้นฐานรวมไม่แม่น
      บางแถวมืดกว่าแถวอื่นทั้งแถวโดยธรรมชาติ (ไม่เกี่ยวกับมีรอยฝนหรือไม่)
   แก้ใหม่:
   - หาเส้นฐาน "กระดาษเปล่า" แยกเป็นรายข้อ (เฉลี่ย 3 ตัวเลือกที่สว่างสุดในข้อนั้น สมมติฝนจริงไม่เกิน 1 ข้อ)
     แทนเส้นฐานรวมทั้งแผ่น ทนต่อแสง/เงาที่ไม่สม่ำเสมอในแต่ละส่วนของกระดาษได้ดีกว่า
   - เพิ่มการนับ "สัดส่วนพิกเซลในวงที่เข้มกว่าเส้นฐานอย่างมีนัยสำคัญ" (darkRatio) ควบคู่กับค่าเฉลี่ย
     จับรอยฝนที่ไม่เต็มวง/ฝนเบา/ฝนมุมเดียวได้ดีกว่าดูแค่ค่าเฉลี่ยทั้งวง
   - ขยายรัศมีเก็บค่าเล็กน้อย ทนต่อการเยื้องศูนย์เล็กน้อยจากการปรับมุมภาพ (perspective) ---- */
function sampleBubble(imgData, w, h, cx, cy, r){
  const r2=r*r;
  const x0=Math.max(0,Math.floor(cx-r)), x1=Math.min(w-1,Math.ceil(cx+r));
  const y0=Math.max(0,Math.floor(cy-r)), y1=Math.min(h-1,Math.ceil(cy+r));
  let sum=0, n=0; const vals=[];
  for(let y=y0; y<=y1; y++){
    for(let x=x0; x<=x1; x++){
      const dx=x-cx, dy=y-cy; if(dx*dx+dy*dy>r2) continue;
      const idx=(y*w+x)*4;
      const v = imgData[idx]*0.299 + imgData[idx+1]*0.587 + imgData[idx+2]*0.114;
      sum+=v; n++; vals.push(v);
    }
  }
  return { mean: n?sum/n:255, vals };
}
/* ตรวจสอบ "ตัวล็อค" (ลวดลายขั้นบันไดใต้ Test Version) หลังปรับมุมภาพแล้ว — ควรมีทั้งส่วนมืดและสว่างปนกันมาก
   (ค่าเบี่ยงเบนมาตรฐานของความสว่างในกรอบนี้สูง) ถ้าออกมาเรียบๆ (ขาวล้วน/เข้มล้วน) แปลว่าปรับมุมภาพพลาด/เอียง/เบลอ
   ใช้เป็นตัวเช็คความมั่นใจก่อนเชื่อผลอ่าน ไม่ใช่แค่พึ่งจำนวนหมุดที่เจอ ---- */
function checkLockMark(imgData, w, h){
  const x0 = Math.round(EXAM_LAYOUT.lock.x0*w), x1 = Math.round(EXAM_LAYOUT.lock.x1*w);
  const y0 = Math.round(EXAM_LAYOUT.lock.y0*h), y1 = Math.round(EXAM_LAYOUT.lock.y1*h);
  let sum=0, sum2=0, n=0;
  for(let y=Math.max(0,y0); y<Math.min(h,y1); y++){
    for(let x=Math.max(0,x0); x<Math.min(w,x1); x++){
      const idx=(y*w+x)*4;
      const v = imgData[idx]*0.299 + imgData[idx+1]*0.587 + imgData[idx+2]*0.114;
      sum+=v; sum2+=v*v; n++;
    }
  }
  if(!n) return { ok:false, std:0 };
  const mean = sum/n, variance = Math.max(0, sum2/n - mean*mean), std = Math.sqrt(variance);
  return { ok: std > 35, std }; // ลวดลายขั้นบันไดจริงมีคอนทราสต์สูง std ควรเกิน ~35 ชัดเจน
}
function readAnswers(rectCanvas){
  const w = rectCanvas.width, h = rectCanvas.height;
  const imgData = rectCanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const set = currentExamSet();
  const answerKey = (set && set.answerKey) || {};
  const total = Object.keys(answerKey).length;
  const r = EXAM_LAYOUT.bubbleR * w * 1.15; // ขยายรัศมีเก็บค่าเล็กน้อย ทนต่อการเยื้องศูนย์เล็กน้อยจากการปรับมุมภาพ

  const lock = checkLockMark(imgData, w, h);

  let score = 0;
  const answers = {};
  for(let q=EXAM_LAYOUT.qStart; q<=EXAM_LAYOUT.qEnd; q++){
    const samples = EXAM_LETTERS.map((L,k)=>{
      const {x,y} = examBubblePos(q,k);
      return sampleBubble(imgData, w, h, x*w, y*h, r);
    });
    const means = samples.map(s=>s.mean);

    // เส้นฐาน "กระดาษเปล่า" ของข้อนี้โดยเฉพาะ = ค่าเฉลี่ยของ 3 ตัวเลือกที่สว่างที่สุดในข้อเดียวกัน
    // (สมมติว่าฝนจริงไม่เกิน 1 ข้อ) แทนเส้นฐานรวมทั้งแผ่น เพื่อทนต่อแสง/เงาที่ไม่สม่ำเสมอในแต่ละจุดของกระดาษ
    const orderByMean = means.map((v,i)=>i).sort((a,b)=>means[a]-means[b]);
    const rowBlank = (means[orderByMean[1]] + means[orderByMean[2]] + means[orderByMean[3]]) / 3;
    const darkCut = rowBlank - 30; // พิกเซลเข้มกว่าเส้นฐานของข้อนี้เกิน 30 ระดับ ถือว่าเป็น "หมึก" ของรอยฝน

    // สัดส่วนพิกเซลในวงที่เข้มกว่าเส้นฐานอย่างมีนัยสำคัญ (จับรอยฝนไม่เต็มวง/ฝนเบาได้ดีกว่าดูแค่ค่าเฉลี่ยทั้งวง)
    const darkRatios = samples.map(s=> s.vals.length ? s.vals.filter(v=>v<darkCut).length/s.vals.length : 0);
    const orderByRatio = darkRatios.map((v,i)=>i).sort((a,b)=>darkRatios[b]-darkRatios[a]);
    const topIdx = orderByRatio[0], secondIdx = orderByRatio[1];
    const topRatio = darkRatios[topIdx], secondRatio = darkRatios[secondIdx];
    const fillDrop = rowBlank - means[topIdx]; // ตัวเลือกที่ฝนต้องเข้มกว่าเส้นฐานของข้อนี้ชัดเจนด้วย (กันรอยเปื้อน/เงาเล็กๆ)

    // เงื่อนไขฟันธงว่า "ฝนข้อนี้": (1) มีสัดส่วนหมึกในวงมากพอ (2) เข้มกว่าเส้นฐานของข้อนี้จริง (3) ทิ้งห่างจากตัวเลือกอันดับ 2
    // ชัดเจน ไม่งั้นถือว่าอ่านไม่ชัด/ไม่ได้ฝน (ปล่อยว่างให้ครูตรวจเองดีกว่าฟันธงผิด)
    let chosen = null;
    if(topRatio > 0.30 && fillDrop > 20 && (topRatio - secondRatio) > 0.15){
      chosen = EXAM_LETTERS[topIdx];
    }
    answers[q] = chosen;
    if(chosen && answerKey[q] && chosen===answerKey[q]) score++;
  }
  return { score, total, answers, lowConfidence: !lock.ok };
}

/* ---- วาดวงกลมทับตำแหน่งคำตอบที่ระบบอ่านได้ ลงบนภาพที่ปรับมุมแล้วทั้งแผ่น (เขียว=ตรงเฉลย, แดง=ไม่ตรงเฉลย)
   เก็บภาพนี้ไว้เป็น "fullImage" แยกจาก headerImage เพื่อให้ครูแตะดูย้อนหลังได้ว่าระบบตรวจข้อไหนว่าอย่างไร
   หมายเหตุเรื่องขอบเขตครอป: rectified ที่ส่งเข้ามาถูกปรับมุมด้วย homography ให้พอดีกับกรอบหมุดทั้ง 6 จุดอยู่แล้ว
   (มุม tl/tr/bl/br แม็ปตรงกับขอบภาพ 0..EXAM_RECT_W/H พอดี ไม่มีส่วนเกินขอบกระดาษหลุดเข้ามา) จึงใช้ทั้งภาพได้เลยไม่ต้อง crop ซ้ำ ---- */
function markAnswersOnImage(rectCanvas, answers, answerKey){
  const ctx = rectCanvas.getContext("2d");
  const w = rectCanvas.width;
  const r = EXAM_LAYOUT.bubbleR * w * 1.4; // วาดใหญ่กว่าวงจริงเล็กน้อยให้เห็นชัดตอนดูย้อนหลัง
  ctx.lineWidth = Math.max(2, w*0.007);
  for(let q=EXAM_LAYOUT.qStart; q<=EXAM_LAYOUT.qEnd; q++){
    const chosen = answers[q];
    if(!chosen) continue;
    const k = EXAM_LETTERS.indexOf(chosen);
    if(k < 0) continue;
    const { x, y } = examBubblePos(q, k);
    const correct = answerKey[q] && chosen === answerKey[q];
    ctx.strokeStyle = correct ? "#1E8E3E" : "#D93025";
    ctx.beginPath();
    ctx.arc(x*rectCanvas.width, y*rectCanvas.height, r, 0, Math.PI*2);
    ctx.stroke();
  }
  return rectCanvas;
}

/* ---- สถานะกล้อง/การสแกน ---- */
let scanStream=null, scanRAF=null, scanBusy=false, scanStableQueue=[], scanCurNum=1, scanFacing="environment";
let scanProcCanvas=null, scanProcCtx=null, scanOverlayCtx=null;
const SCAN_PROC_W = 200, SCAN_STABLE_FRAMES = 6, SCAN_STABLE_TOL = 3;

function examFirstUnscanned(set){
  for(let i=1; i<=20; i++){ if(!set.students || !set.students[i] || set.students[i].total==null) return i; }
  return 1;
}
function updateScanNumUI(){ const el = qs("#scanNumCur"); if(el) el.textContent = scanCurNum; }

async function startExamScan(){
  const set = currentExamSet();
  if(!set){ showView("view-exam"); return; }
  if(!Object.keys(set.answerKey||{}).length){
    toast("ตั้งเฉลยให้ครบก่อนถึงจะตรวจคะแนนได้ครับ");
    showView("view-exam-manage");
    return;
  }
  scanCurNum = examFirstUnscanned(set);
  updateScanNumUI();
  qs("#scanResult").style.display = "none";
  qs("#scanStatus").textContent = "กำลังเปิดกล้อง…";
  try{
    scanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode:{ideal:scanFacing}, width:{ideal:1280}, height:{ideal:960} },
      audio: false
    });
  }catch(err){
    qs("#scanStatus").textContent = "เปิดกล้องไม่สำเร็จ — ตรวจสิทธิ์การเข้าถึงกล้องในเบราว์เซอร์ (" + (err.message||"") + ")";
    return;
  }
  const video = qs("#scanVideo");
  video.srcObject = scanStream;
  video.onloadedmetadata = ()=>{
    const stage = qs("#scanStage");
    if(stage && video.videoWidth && video.videoHeight) stage.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
  };
  try{ await video.play(); }catch(e){}
  scanStableQueue = [];
  scanLoop();
}
function stopExamScan(){
  if(scanRAF){ cancelAnimationFrame(scanRAF); scanRAF=null; }
  if(scanStream){ scanStream.getTracks().forEach(t=>t.stop()); scanStream=null; }
  const video = qs("#scanVideo"); if(video) video.srcObject = null;
  scanStableQueue = []; scanBusy = false;
}
document.addEventListener("visibilitychange", ()=>{
  const inScan = qs("#view-exam-scan") && qs("#view-exam-scan").classList.contains("active");
  if(!inScan) return;
  if(document.hidden) stopExamScan(); else startExamScan();
});

/* ---- สี่เหลี่ยมไกด์สีเขียว 4 อัน ที่ "วิ่งเข้าไปเกาะ" จุดดำ 4 มุมที่ตรวจจับได้จริงในแต่ละเฟรม
   (เปลี่ยนจากกรอบไกด์คงที่แบบเดิมที่ค้างอยู่กับที่แล้วให้ผู้ใช้ขยับมือถือเข้าหา มาเป็นระบบช่วยตรวจจับที่ขยับตามภาพแทน)
   วาดเฉพาะตอนตรวจจับหมุดได้แล้วเท่านั้น — ถ้ายังไม่เจอจะไม่มีกรอบใดๆ ค้างอยู่ มีแต่ข้อความสถานะบอกให้เล็งกล้อง ---- */
function drawMarkerSquares(ctx, markers, sx, sy, w, h, color){
  const size = Math.max(14, Math.min(w,h) * 0.06); // ขนาดกรอบสัมพัทธ์กับพื้นที่วิดีโอที่แสดง
  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineJoin = "round";
  [markers.tl, markers.tr, markers.bl, markers.br].forEach(p=>{
    if(!p) return;
    const x = p.x*sx, y = p.y*sy;
    ctx.strokeRect(x-size/2, y-size/2, size, size);
  });
}

function scanLoop(){
  scanRAF = requestAnimationFrame(scanLoop);
  const video = qs("#scanVideo");
  if(!video || !video.videoWidth || scanBusy) return;
  if(!scanProcCanvas){ scanProcCanvas = document.createElement("canvas"); scanProcCtx = scanProcCanvas.getContext("2d", {willReadFrequently:true}); }
  const vw = video.videoWidth, vh = video.videoHeight;
  const pw = SCAN_PROC_W, ph = Math.max(1, Math.round(SCAN_PROC_W * vh/vw));
  scanProcCanvas.width = pw; scanProcCanvas.height = ph;
  scanProcCtx.drawImage(video, 0, 0, pw, ph);
  const markers = detectMarkers(scanProcCtx, pw, ph);

  const overlay = qs("#scanOverlay");
  if(overlay){
    if(overlay.width !== overlay.clientWidth) overlay.width = overlay.clientWidth;
    if(overlay.height !== overlay.clientHeight) overlay.height = overlay.clientHeight;
    if(!scanOverlayCtx) scanOverlayCtx = overlay.getContext("2d");
    scanOverlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    if(markers && overlay.width && overlay.height){
      const sx = overlay.width/pw, sy = overlay.height/ph;
      const hasMid = !!(markers.ml && markers.mr);
      const color = hasMid ? "#34D399" : "#FBBF24"; // เขียว = เจอครบ 6 จุด, เหลือง = เจอแค่ 4 มุมนอกสุด (fallback)
      drawMarkerSquares(scanOverlayCtx, markers, sx, sy, overlay.width, overlay.height, color);
      if(hasMid){
        // จุดกลางซ้าย/ขวา แสดงเป็นวงกลมเล็กแทนสี่เหลี่ยม (ไม่ใช่มุมกระดาษ ไว้ช่วยดูว่าเจอครบ 6 จุด)
        scanOverlayCtx.fillStyle = color;
        [markers.ml, markers.mr].forEach(p=>{
          scanOverlayCtx.beginPath(); scanOverlayCtx.arc(p.x*sx, p.y*sy, 5, 0, Math.PI*2); scanOverlayCtx.fill();
        });
      }
    }
  }

  const statusEl = qs("#scanStatus");
  if(!markers){
    scanStableQueue = [];
    if(statusEl) statusEl.textContent = "เล็งกล้องให้เห็นกระดาษคำตอบครบ (จุดดำ 6 จุด)";
    return;
  }
  scanStableQueue.push(markers);
  if(scanStableQueue.length > SCAN_STABLE_FRAMES) scanStableQueue.shift();
  if(scanStableQueue.length < SCAN_STABLE_FRAMES){
    if(statusEl) statusEl.textContent = "เจอกระดาษแล้ว ถือนิ่งๆ…";
    return;
  }
  // เทียบเฉพาะ key ที่มีอยู่ในทุกเฟรมของคิว (กันเคสสลับไปมาระหว่างเจอ 6 จุด/4 จุด)
  const commonKeys = Object.keys(scanStableQueue[scanStableQueue.length-1]).filter(k=> scanStableQueue.every(m=>m[k]));
  let maxMove = 0;
  for(const key of commonKeys){
    let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity;
    for(const m of scanStableQueue){ const p=m[key]; if(p.x<minX)minX=p.x; if(p.x>maxX)maxX=p.x; if(p.y<minY)minY=p.y; if(p.y>maxY)maxY=p.y; }
    maxMove = Math.max(maxMove, maxX-minX, maxY-minY);
  }
  if(maxMove > SCAN_STABLE_TOL){
    if(statusEl) statusEl.textContent = "ถือนิ่งๆ อีกนิดนะครับ";
    return;
  }
  if(statusEl) statusEl.textContent = "กำลังถ่าย…";
  scanBusy = true;
  const finalMarkers = scanStableQueue[scanStableQueue.length-1];
  const scaleX = vw/pw, scaleY = vh/ph;
  const scalePt = p=> ({x:p.x*scaleX, y:p.y*scaleY});
  const srcPts = {
    tl: scalePt(finalMarkers.tl), tr: scalePt(finalMarkers.tr),
    bl: scalePt(finalMarkers.bl), br: scalePt(finalMarkers.br),
    ml: finalMarkers.ml ? scalePt(finalMarkers.ml) : null,
    mr: finalMarkers.mr ? scalePt(finalMarkers.mr) : null
  };
  captureAndScore(video, srcPts).finally(()=>{ scanBusy=false; scanStableQueue=[]; });
}

/* ---- ครอปภาพแบบหยาบจากกรอบสี่เหลี่ยมที่ล้อมจุดหมุดทั้งหมดที่ตรวจเจอ (มีขอบเผื่อเล็กน้อย) ก่อนปรับมุมภาพแบบละเอียด
   เหตุผล: การตรวจจับหมุดตอนเล็งกล้อง (detectMarkers) ทำงานบนเฟรมที่ย่อเล็กมาก (SCAN_PROC_W=200px) เพื่อความเร็ว
   ถ้าเอาพิกัดหมุดที่ได้จากตรงนั้นไปคำนวณปรับมุมภาพ (perspective) กับเฟรมเต็มความละเอียดสูงทันทีเลย ตำแหน่งหมุดอาจคลาดเคลื่อนได้
   (โดยเฉพาะตอนถือมือถือเอียง) แถมพื้นหลังนอกกระดาษที่มีของสีดำอื่นๆ (เช่น เงา/ปากกา/เก้าอี้) ยังปนอยู่เต็มเฟรม
   ทำให้ระบบตรวจจับ/อ่านค่าคลาดเคลื่อนไปตรวจจับสิ่งอื่นที่ไม่ใช่หมุดจริงของเราปนเข้ามาได้
   วิธีแก้: ครอปเฉพาะกรอบที่ล้อมกระดาษออกมาก่อน (ตัดพื้นหลังทิ้ง) แล้วค่อยตรวจจับหมุดซ้ำในภาพที่ครอปแล้ว (ดูโค้ดใน captureAndScore)
   ซึ่งหมุดจะดูใหญ่ขึ้นชัดขึ้นเทียบกับเฟรม ทำให้ตำแหน่งหมุดที่ได้แม่นกว่า ก่อนจะนำไปปรับมุมภาพ (rectifyImage) จริงในขั้นสุดท้าย ---- */
function roughCropToMarkers(srcCanvas, pts){
  const all = [pts.tl, pts.tr, pts.bl, pts.br, pts.ml, pts.mr].filter(Boolean);
  if(all.length < 4) return null;
  let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity;
  all.forEach(p=>{ if(p.x<minX)minX=p.x; if(p.x>maxX)maxX=p.x; if(p.y<minY)minY=p.y; if(p.y>maxY)maxY=p.y; });
  const bw = maxX-minX, bh = maxY-minY;
  if(bw<=0 || bh<=0) return null;
  const padX = bw*0.08, padY = bh*0.08; // เผื่อขอบไว้เล็กน้อย กันหมุดโดนตัดขอบพอดี
  const x0 = Math.max(0, Math.floor(minX-padX)), y0 = Math.max(0, Math.floor(minY-padY));
  const x1 = Math.min(srcCanvas.width, Math.ceil(maxX+padX)), y1 = Math.min(srcCanvas.height, Math.ceil(maxY+padY));
  const cw = x1-x0, ch = y1-y0;
  if(cw<=0 || ch<=0) return null;
  const out = document.createElement("canvas"); out.width = cw; out.height = ch;
  out.getContext("2d").drawImage(srcCanvas, x0, y0, cw, ch, 0, 0, cw, ch);
  // แปลงพิกัดจุดหมุดเดิมให้อ้างอิงกับภาพที่ครอปแล้ว (ลบออฟเซ็ตมุมครอปออก) แทนภาพเต็มแบบเดิม
  const shift = p=> p ? {x:p.x-x0, y:p.y-y0} : null;
  return { canvas: out, pts: { tl:shift(pts.tl), tr:shift(pts.tr), bl:shift(pts.bl), br:shift(pts.br), ml:shift(pts.ml), mr:shift(pts.mr) } };
}

async function captureAndScore(video, srcPts){
  const vw = video.videoWidth, vh = video.videoHeight;
  const shot = document.createElement("canvas"); shot.width=vw; shot.height=vh;
  shot.getContext("2d").drawImage(video, 0, 0);

  // ---- ขั้นที่ 1: ครอปกระดาษออกมาก่อนแบบหยาบจากกรอบที่ล้อมจุดหมุด (ตัดพื้นหลัง/สิ่งของสีดำอื่นๆนอกกระดาษทิ้งไป)
  //      แล้วตรวจจับหมุดซ้ำในภาพที่ครอปแล้ว (ขยายให้ชัดขึ้น หมุดดูใหญ่ขึ้นเทียบเฟรม แม่นกว่าตรวจจับจากเฟรมเต็มตรงๆ
  //      โดยเฉพาะตอนมือถือเอียง) ก่อนค่อยปรับมุมภาพแบบละเอียดในขั้นที่ 2 ---- */
  const rough = roughCropToMarkers(shot, srcPts);
  const cropCanvas = rough ? rough.canvas : shot;
  let finalPts = rough ? rough.pts : srcPts;
  if(rough){
    const RECHECK_W = 500;
    const reCanvas = document.createElement("canvas");
    reCanvas.width = RECHECK_W;
    reCanvas.height = Math.max(1, Math.round(RECHECK_W * cropCanvas.height / cropCanvas.width));
    const reCtx = reCanvas.getContext("2d", {willReadFrequently:true});
    reCtx.drawImage(cropCanvas, 0, 0, reCanvas.width, reCanvas.height);
    const reMarkers = detectMarkers(reCtx, reCanvas.width, reCanvas.height);
    if(reMarkers){
      const rsx = cropCanvas.width/reCanvas.width, rsy = cropCanvas.height/reCanvas.height;
      const scaleBack = p=> p ? {x:p.x*rsx, y:p.y*rsy} : null;
      finalPts = {
        tl: scaleBack(reMarkers.tl), tr: scaleBack(reMarkers.tr),
        bl: scaleBack(reMarkers.bl), br: scaleBack(reMarkers.br),
        ml: reMarkers.ml ? scaleBack(reMarkers.ml) : null,
        mr: reMarkers.mr ? scaleBack(reMarkers.mr) : null
      };
    }
    // ตรวจซ้ำไม่เจอ (เช่นครอปพลาดหมุดบางจุดไปนิดหน่อย) ก็ยังใช้ finalPts จากขั้นแรก (rough.pts) ต่อได้ตามเดิม ไม่บล็อกการทำงาน
  }

  // ---- ขั้นที่ 2: ปรับมุมภาพ (perspective correction) แบบละเอียดจากภาพที่ครอปแล้วในขั้นที่ 1 ---- //
  const rectified = rectifyImage(cropCanvas, finalPts);
  if(!rectified){
    toast("คำนวณมุมภาพไม่สำเร็จ ลองถือกระดาษให้เห็นครบ 4 มุมอีกครั้ง");
    const statusEl = qs("#scanStatus"); if(statusEl) statusEl.textContent = "ลองอีกครั้งครับ";
    return;
  }
  const set = currentExamSet(); if(!set) return;
  const { score, total, answers, lowConfidence } = readAnswers(rectified);
  const headerCanvas = cropFraction(rectified, EXAM_LAYOUT.header.x0, EXAM_LAYOUT.header.y0, EXAM_LAYOUT.header.x1, EXAM_LAYOUT.header.y1);
  const headerBlob = await new Promise(res=> headerCanvas.toBlob(res, "image/jpeg", 0.85));
  // วงกลมคำตอบที่ตรวจได้ลงบนภาพเต็มแผ่น (rectified) หลังจาก crop หัวกระดาษออกไปแล้ว เพื่อเก็บไว้ให้ครูแตะดูย้อนหลังได้
  markAnswersOnImage(rectified, answers, set.answerKey || {});
  const fullBlob = await new Promise(res=> rectified.toBlob(res, "image/jpeg", 0.85));
  const imgKey = `${set.id}_${scanCurNum}`;
  const fullKey = `${imgKey}_full`;
  if(headerBlob){ try{ await examDBPut(imgKey, headerBlob); }catch(e){} }
  if(fullBlob){ try{ await examDBPut(fullKey, fullBlob); }catch(e){} }
  set.students = set.students || {};
  set.students[scanCurNum] = { score, total, headerImage: imgKey, fullImage: fullKey, scannedAt: Date.now() };
  saveExamSets();
  // ตัวล็อคใต้กระดาษไม่ชัด แปลว่าปรับมุมภาพอาจคลาดเคลื่อน (เอียง/เบลอ/แสงไม่พอ) — เตือนให้ครูตรวจซ้ำ ไม่บล็อกผลไว้เฉยๆ
  if(lowConfidence) toast("ภาพอาจไม่ชัดหรือมุมกระดาษเพี้ยน ลองตรวจคะแนนที่ได้เทียบกับกระดาษจริงอีกครั้ง");
  showScanResult(headerBlob, score, total, fullKey);
}
function showScanResult(headerBlob, score, total, fullKey){
  const res = qs("#scanResult"), thumb = qs("#scanResultThumb");
  if(headerBlob){
    if(thumb.dataset.url) URL.revokeObjectURL(thumb.dataset.url);
    const url = URL.createObjectURL(headerBlob);
    thumb.src = url; thumb.dataset.url = url;
  }
  thumb.dataset.fullKey = fullKey || "";
  qs("#scanResultScore").textContent = `เลขที่ ${scanCurNum} · ได้ ${score}/${total} คะแนน`;
  res.style.display = "flex";
  const statusEl = qs("#scanStatus"); if(statusEl) statusEl.textContent = 'แตะรูปเพื่อดูภาพเต็มและตรวจทาน แล้วกด "ถัดไป"';
}
/* ---- เปิด modal ดูภาพกระดาษคำตอบเต็มแผ่น (พร้อมวงกลมคำตอบที่ตรวจแล้ว) จาก key ใน IndexedDB ---- */
async function openImgView(key){
  if(!key) return;
  try{
    const blob = await examDBGet(key);
    if(!blob){ toast("ไม่พบภาพนี้ (อาจเป็นชุดข้อสอบเก่าก่อนมีฟีเจอร์นี้)"); return; }
    const img = qs("#imgViewPic");
    if(img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    const url = URL.createObjectURL(blob);
    img.src = url; img.dataset.url = url;
    qs("#modalImgView").classList.add("active");
  }catch(e){ toast("เปิดภาพไม่สำเร็จ"); }
}
qs("#scanResultThumb").addEventListener("click", ()=> openImgView(qs("#scanResultThumb").dataset.fullKey));
qsa("#modalImgView [data-close]").forEach(b=> b.addEventListener("click", ()=> qs("#modalImgView").classList.remove("active")));

qs("#scanNumPrev").addEventListener("click", ()=>{
  scanCurNum = scanCurNum>1 ? scanCurNum-1 : 20; updateScanNumUI(); qs("#scanResult").style.display="none";
});
qs("#scanNumNext").addEventListener("click", ()=>{
  scanCurNum = scanCurNum<20 ? scanCurNum+1 : 1; updateScanNumUI(); qs("#scanResult").style.display="none";
});
qs("#scanOkBtn").addEventListener("click", ()=>{
  renderExamManage();
  const set = currentExamSet();
  scanCurNum = set ? examFirstUnscanned(set) : (scanCurNum<20 ? scanCurNum+1 : 1);
  updateScanNumUI();
  qs("#scanResult").style.display = "none";
  const statusEl = qs("#scanStatus"); if(statusEl) statusEl.textContent = "เล็งกล้องให้เห็นกระดาษคำตอบครบทั้ง 4 มุม";
});
qs("#scanRedoBtn").addEventListener("click", ()=>{
  qs("#scanResult").style.display = "none";
  const statusEl = qs("#scanStatus"); if(statusEl) statusEl.textContent = "เล็งกล้องให้เห็นกระดาษคำตอบครบทั้ง 4 มุม";
});
qs("#scanManualBtn").addEventListener("click", ()=>{
  if(scanBusy) return;
  const video = qs("#scanVideo");
  if(!video || !video.videoWidth){ toast("กล้องยังไม่พร้อม"); return; }
  // ถ่ายเองแบบไม่ยึดหมุด (เผื่อกรณีตรวจจับหมุดยาก) — ใช้กรอบภาพทั้งหมดแทน 4 มุม เหมาะกับตอนถือกระดาษให้เต็มเฟรมพอดี
  scanBusy = true;
  const vw = video.videoWidth, vh = video.videoHeight;
  const srcPts = { tl:{x:0,y:0}, tr:{x:vw,y:0}, bl:{x:0,y:vh}, br:{x:vw,y:vh} };
  captureAndScore(video, srcPts).finally(()=>{ scanBusy=false; });
});
qs("#scanFlipBtn").addEventListener("click", async ()=>{
  scanFacing = scanFacing==="environment" ? "user" : "environment";
  stopExamScan();
  await startExamScan();
});

/* ---- พิมพ์กระดาษคำตอบเปล่า ----
   ใช้ไฟล์ภาพ Answer.png ตัวจริงเป็นแบบฟอร์มพิมพ์โดยตรง (ไม่ใช้ CSS วาดจุด/วงกลมเองแบบเดิมอีกต่อไป)
   เหตุผล: EXAM_LAYOUT ทั้งหมดด้านบน (ตำแหน่งหมุด 6 จุด/แถว/คอลัมน์/ตัวล็อค) คำนวณมาจากการวัดพิกเซลจริงของไฟล์นี้
   ถ้าให้เบราว์เซอร์ประกอบหน้าพิมพ์เองใหม่ด้วย CSS/font จะเสี่ยงคลาดเคลื่อนเล็กน้อยตามแต่ละเครื่อง/เบราว์เซอร์
   (ระยะขอบ, การเรนเดอร์ฟอนต์, ขนาดพิกเซลตอนพิมพ์) ซึ่งพอสะสมแล้วมีผลต่อความแม่นยำตอนสแกนอ่านค่ากลับ
   การพิมพ์รูปเดิมตรงๆ จึงรับประกันได้ว่ากระดาษที่พิมพ์ออกมาตรงกับพิกัดที่ใช้คำนวณในระบบสแกน 100%
   ครูต้องนำไฟล์ Answer.png ไปวางไว้โฟลเดอร์เดียวกับ KruChuay.html/script.js (หรือแก้ ANSWER_SHEET_IMG ด้านล่างเป็น URL อื่น) ---- */
const ANSWER_SHEET_IMG = "Answer.png";
function buildPrintSheetHTML(examName){
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8">
<title>กระดาษคำตอบ${examName ? ": "+examName : ""}</title>
<style>
  @page{ size:A4 portrait; margin:8mm; }
  *{box-sizing:border-box;}
  body{margin:0; font-family:'Noto Sans Thai',Tahoma,sans-serif;}
  .ps-title{ text-align:center; font-size:14px; font-weight:700; margin:2mm 0; }
  .ps-page{ width:100%; }
  .ps-page img{ display:block; width:100%; height:auto; }
  .ps-foot{ text-align:center; font-size:9px; color:#666; margin-top:1mm; }
  .ps-noprint{ text-align:center; padding:14px; font-family:sans-serif; }
  .ps-noprint .err{ color:#b91c1c; font-size:13px; }
  @media print{ .ps-noprint{display:none;} }
</style></head>
<body>
  <div class="ps-noprint">
    <button onclick="window.print()" style="font-size:16px; padding:8px 22px; cursor:pointer;">🖨 พิมพ์</button>
    <button onclick="window.close()" style="font-size:16px; padding:8px 22px; cursor:pointer; margin-left:8px;">‹ ปิดหน้านี้</button>
    <p style="font-size:13px;color:#666">ตั้งค่าพิมพ์เป็นขนาด 100% (ไม่ใช่ Fit to page) เพื่อให้ตำแหน่งจุดดำตรงตามที่ระบบสแกนคำนวณไว้</p>
    <p class="err" id="psImgErr" style="display:none">โหลดรูป ${esc(ANSWER_SHEET_IMG)} ไม่สำเร็จ — วางไฟล์นี้ไว้โฟลเดอร์เดียวกับหน้าเว็บ แล้วรีเฟรชอีกครั้ง</p>
  </div>
  ${examName ? `<div class="ps-title">${esc(examName)}</div>` : ""}
  <div class="ps-page"><img src="${esc(ANSWER_SHEET_IMG)}" alt="กระดาษคำตอบ" onerror="document.getElementById('psImgErr').style.display='block'"></div>
  <div class="ps-foot">ระบายวงกลมให้เข้มและเต็มวงด้วยปากกา/ดินสอเข้ม ห้ามพับหรือทำให้จุดดำเสียหาย</div>
</body></html>`;
}
function openPrintSheet(){
  const set = currentExamSet();
  const html = buildPrintSheetHTML(set ? set.name : "");
  const win = window.open("", "_blank");
  if(!win){ toast("เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตแล้วลองใหม่"); return; }
  win.document.open(); win.document.write(html); win.document.close();
}
qs("#emPrintBtn").addEventListener("click", openPrintSheet);

/* ================= ปุ่มขยายเต็มจอ: ยุบทุกอย่างเหลือแค่ตาราง (เลขที่/รายชื่อ/ช่องลงคะแนน/หัวตาราง)
   + ขอเข้าโหมด Fullscreen จริงของมือถือ (ซ่อนแถบที่อยู่/แถบเบราว์เซอร์ ให้เว็บกินเต็มจอจริง ๆ)
   - ไม่จำค่าไว้ข้ามหน้า: ทุกครั้งที่กด "เข้าดู/เข้าลงคะแนน" ใหม่ (จากหน้าเลือกห้อง) จะเริ่มแบบปกติเสมอ
   - ตอนโฟกัสอยู่ ปุ่มย้อนกลับ (back-btn) ในแถบหัวจะถูกซ่อนไปด้วย เหลือแค่ปุ่ม ⤡ นี้ปุ่มเดียวที่กดได้
     ต้องกดยุบโหมดนี้ออกก่อน ถึงจะเห็นปุ่มย้อนกลับแล้วกดออกจากหน้าได้ (กันกดย้อนกลับมาแล้วค้างเป็นเต็มจอ)
   - หมายเหตุ: Fullscreen API นี้ Android Chrome รองรับเต็มที่ (ซ่อนแถบด้านบน/ล่างจริง) ส่วน iPhone Safari
     ตัวเบราว์เซอร์เองยังไม่รองรับการขอ fullscreen ของหน้าเว็บทั่วไป (ข้อจำกัดจาก Apple) จึงจะเห็นแค่โหมดยุบ UI
     ให้ใหญ่/อ่านง่ายขึ้นตามปกติ แต่แถบที่อยู่ของ Safari จะไม่หายไป — ถ้าอยากได้เต็มจอจริงบน iPhone ต้องกด
     "แชร์ > เพิ่มไปยังหน้าจอโฮม" แล้วเปิดแอปจากไอคอนนั้นแทนการเปิดผ่าน Safari ตรง ๆ */
function requestFS(el){
  const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitEnterFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
  if(fn){ try{ const r = fn.call(el); if(r && r.catch) r.catch(()=>{}); }catch(e){} }
}
function exitFS(){
  if(!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement)) return;
  const fn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
  if(fn){ try{ const r = fn.call(document); if(r && r.catch) r.catch(()=>{}); }catch(e){} }
}
/* จอมือถือ (แคบ) เท่านั้นที่จะขอ Fullscreen API จริงของเบราว์เซอร์ — บนคอม/จอกว้าง ปุ่มนี้จะแค่สลับโหมด
   ย่อ UI (ตัวใหญ่ขึ้น/เคลียร์ส่วนที่ไม่จำเป็น) โดยไม่ยิงขอเต็มจอทั้งหน้าต่างเบราว์เซอร์ */
function isMobileViewport(){ return window.matchMedia("(max-width:600px)").matches; }
let focusMode = false;
function applyFocusMode(){
  document.body.classList.toggle("focus-mode", focusMode);
  qsa(".focus-btn").forEach(b=>{ b.textContent = focusMode ? "⤡" : "⤢"; b.title = focusMode ? "ย่อกลับ / ย้อนกลับได้" : "ขยายเต็มจอ"; });
}
function exitFocusMode(){ if(focusMode){ focusMode = false; applyFocusMode(); exitFS(); } }
qsa(".focus-btn").forEach(b=> b.addEventListener("click", ()=>{
  focusMode = !focusMode;
  applyFocusMode();
  if(focusMode){ if(isMobileViewport()) requestFS(document.documentElement); }
  else exitFS();
}));
/* เผื่อผู้ใช้กดออกจาก fullscreen เอง (เช่น ปุ่มย้อนกลับของระบบ Android) ให้ UI ย่อตามกลับมาปกติด้วย */
["fullscreenchange","webkitfullscreenchange","mozfullscreenchange","MSFullscreenChange"].forEach(ev=>
  document.addEventListener(ev, ()=>{
    const inFS = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
    if(!inFS && focusMode){ focusMode = false; applyFocusMode(); }
  })
);
applyFocusMode();

/* =====================================================================
   ครูประจำชั้น (Homeroom)
   - รายชื่อนักเรียนห้องประจำชั้น (รูป / ชื่อเล่น / โทรออก / แก้ข้อมูล)
   - เช็คเอกสาร (หัวตารางเพิ่มเองได้ ติ๊กแล้วบันทึกรวดเดียว)
   - เงินอุดหนุน (สั่งซื้อรายคน + สรุปรวมทั้งห้อง)
   ห้องประจำชั้นดูจากชีท Config : รายวิชา = Homeroom , ระดับชั้น = ห้อง
   ===================================================================== */
const HR_ROOM_KEY = "kc_hr_room";
const hr = { room:"", q:"", cur:null, edit:false, draft:{} };
const hrPhotoCache = new Map();   // รหัสไฟล์รูป -> data URL (ไฟล์ใหม่ = รหัสใหม่ จึงแคชได้ตลอด)
const hrPhotoPending = new Map();

const isHomeroomName = n => { const k = normKey(n); return !!k && k.length < 40 && (/home-?room/.test(k) || k.includes("โฮมรูม") || k.includes("ประจำชั้น")); };
function homeroomRooms(){
  const out = [];
  const add = c => { const lv = String(rget(c, "ระดับชั้น") ?? "").trim(); if(lv && !out.some(x=>sameLv(x, lv))) out.push(lv); };
  state.config.forEach(c=>{ if(isHomeroomName(rget(c, "รายวิชา"))) add(c); });
  if(!out.length){   // สำรอง: ชื่อหัวคอลัมน์ไม่ตรง → หาคำว่า Homeroom ในทุกช่องของแถว
    state.config.forEach(c=>{ if(Object.values(c).some(v=> typeof v==="string" && isHomeroomName(v))) add(c); });
  }
  return out;
}
function hrEnsureRoom(){
  const rooms = homeroomRooms();
  if(!rooms.includes(hr.room)){
    let saved = ""; try{ saved = localStorage.getItem(HR_ROOM_KEY) || ""; }catch(e){}
    hr.room = rooms.includes(saved) ? saved : (rooms[0] || "");
  }
  return rooms;
}

/* ---------- ตัวช่วยทั่วไป ---------- */
function fixPhone(v){
  let s = String(v ?? "").replace(/[^\d+]/g, "");
  if(/^\d{9}$/.test(s)) s = "0" + s;   // Google Sheet ชอบตัดเลข 0 หน้าเบอร์มือถือทิ้ง
  return s;
}
function fmtPhone(s){
  const d = String(s||"");
  if(/^0\d{9}$/.test(d)) return d.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3");
  if(/^0\d{8}$/.test(d)) return d.replace(/(\d{2})(\d{3})(\d{4})/, "$1-$2-$3");
  return d;
}
const baht = n => "฿" + Number(n||0).toLocaleString("en-US");
const PHONE_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25c1.1.37 2.3.57 3.6.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.6 21 3 13.4 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1z"/></svg>`;

function photoId(v){
  const s = String(v||"").trim(); if(!s) return "";
  const m = s.match(/(?:\/d\/|id=)([-\w]{20,})/); if(m) return m[1];
  return /^[-\w]{20,}$/.test(s) ? s : "";
}
function photoSrc(v){
  const s = String(v||"").trim(); if(!s) return "";
  const id = photoId(s);
  if(id) return hrPhotoCache.get(id) || `https://drive.google.com/thumbnail?id=${id}&sz=w400`;
  return /^(https?:|data:)/.test(s) ? s : "";
}
/* รูปจาก Drive โหลดตรงๆ ไม่ได้ (โดเมนโรงเรียนห้ามแชร์ลิงก์ ฯลฯ) → ขอผ่าน Apps Script แทน แล้วแคชไว้ */
document.addEventListener("error", e=>{
  const im = e.target;
  if(!(im instanceof HTMLImageElement) || !im.closest(".hr-av")) return;
  if(!im.dataset.pid || im.dataset.fb){ im.style.display = "none"; return; }   // โหลดไม่ได้จริงๆ → ซ่อนรูป เหลือตัวอักษรย่อ
  im.dataset.fb = "1";
  const id = im.dataset.pid;
  let p = hrPhotoPending.get(id);
  if(!p){
    p = apiGet("photo&id=" + encodeURIComponent(id)).then(r=>{
      if(r && r.dataUrl){ hrPhotoCache.set(id, r.dataUrl); return r.dataUrl; }
      return "";
    }).catch(()=>"");
    hrPhotoPending.set(id, p);
  }
  p.then(url=>{ if(url) im.src = url; else im.style.display = "none"; });
}, true);

const HR_AV_COLORS = [["#E8F0FE","#174EA6"],["#E6F4EA","#0D652D"],["#FEF3D0","#7A4F00"],["#F3E8FD","#6B21A8"],["#FFE9F1","#9D174D"],["#E0F7FA","#006064"],["#FFF0E0","#9A3412"]];
function hrInitial(st){
  const src = st.nick || st.name.replace(/^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|น\.ส\.|นาย|นาง)\s*/, "");
  const ch = [...src]; let i = 0;
  while(i < ch.length-1 && /[เแโใไ]/.test(ch[i])) i++;
  return ch[i] || "?";
}
function hrAvatar(st, cls="", badge=true){
  const [bg, fg] = HR_AV_COLORS[(Number(st.no) || st.name.length) % HR_AV_COLORS.length];
  const src = photoSrc(st.photo), pid = photoId(st.photo);
  return `<span class="hr-av ${cls}" style="--av-bg:${bg};--av-fg:${fg}"><i>${esc(hrInitial(st))}</i>` +
    (src ? `<img src="${esc(src)}" ${pid ? `data-pid="${pid}"` : ""} alt="">` : "") +
    (badge && st.no!=="" && st.no!=null ? `<b class="hr-badge">${esc(st.no)}</b>` : "") + `</span>`;
}

/* นักเรียนห้องประจำชั้น (ชื่อซ้ำ -> ต่อท้ายเลขที่ เหมือนหน้าลงคะแนน) */
function hrStudents(room=hr.room){
  const seen = new Set(), list = [];
  studentsOfRoom(room).forEach(r=>{
    const name = String(r["ชื่อ-สกุล"]||"").trim(), no = r["เลขที่"];
    const sig = `${name}#${no}`;
    if(!name || seen.has(sig)) return;
    seen.add(sig); list.push({ row:r, name, no });
  });
  const count = {}; list.forEach(x=>{ count[x.name] = (count[x.name]||0)+1; });
  list.forEach(x=>{
    x.key = count[x.name]>1 ? `${x.name} (เลขที่ ${x.no})` : x.name;
    x.get = k => String(x.row[k] ?? "").trim();
    x.nick = x.get("ชื่อเล่น"); x.photo = x.get("รูปภาพ"); x.code = x.get("รหัสนักเรียน"); x.hobby = x.get("งานอดิเรก");
    x.sphone = fixPhone(x.row["เบอร์โทรนักเรียน"]); x.pphone = fixPhone(x.row["เบอร์โทรผู้ปกครอง"]);
  });
  return list;
}
const hrFind = key => hrStudents().find(s=>s.key===key);
const hrLabel = st => st.nick ? `${st.nick} (${st.name})` : st.name;

/* ================= หน้าหลัก: รายชื่อห้องประจำชั้น ================= */
function openHomeroom(){
  exitFocusMode();
  ensureLoaded(HR_PARTS);   // เอกสาร/ใบสั่งซื้อ/เงินอุดหนุน โหลดตอนเข้าห้องประจำชั้น (เบื้องหลัง) ไม่โหลดตอนเปิดแอป
  hr.q = ""; const s = qs("#hrSearch"); if(s) s.value = "";
  renderHomeroom();
  showView("view-homeroom");
  apiGet("students").then(r=>{   // ดึงรายชื่อล่าสุดเงียบๆ (เผื่อแก้ในชีทมา) โดยไม่ขึ้นหน้าจอโหลด
    if(!Array.isArray(r)) return;
    state.students = r;
    if(qs("#view-homeroom").classList.contains("active")) renderHomeroom();
  }).catch(()=>{});
}
function hrCallBtns(st){   // หน้ารายชื่อ: โทรหานักเรียนปุ่มเดียว (โทรผู้ปกครองต้องเข้าไปในหน้าของนักเรียนคนนั้น)
  return st.sphone
    ? `<a class="hr-call stu" href="tel:${esc(st.sphone)}" title="โทรนักเรียน ${esc(fmtPhone(st.sphone))}">${PHONE_SVG}</a>`
    : `<button type="button" class="hr-call empty" data-add="เบอร์โทรนักเรียน" title="เพิ่มเบอร์นักเรียน">＋</button>`;
}
function renderHomeroom(){
  const rooms = hrEnsureRoom();
  const list = qs("#hrList"), body = qs("#hrBody"), empty = qs("#hrEmpty");
  if(!rooms.length){
    body.style.display = "none"; empty.style.display = "";
    const why = state.loadErr ? (state.loadErr === "SERVER_HTML"
        ? `Apps Script ตอบกลับเป็นหน้าเว็บแทนข้อมูล · ข้อความในหน้านั้นคือ: <b>${esc(state.loadDetail || "(ว่าง)")}</b>`
        : `ติดต่อ Apps Script ไม่สำเร็จ (${esc(state.loadErr)}) — เช็คอินเทอร์เน็ต และลิงก์ใน script.js ให้ตรงกับ Deploy ล่าสุด`)
      : state.gsOld ? "Apps Script ที่เชื่อมอยู่เป็นเวอร์ชันเก่า — วาง Appscript.txt ล่าสุดแล้ว Deploy ใหม่"
      : state.cfgMsg ? `${esc(state.cfgMsg)} — ตรวจชื่อชีทต้องเป็น Config`
      : "";
    const cfgInfo = why ? `<small style="opacity:.8;color:#C2410C">${why}</small>` : state.config.length ? `<small style="opacity:.7">อ่านชีท Config ได้ ${state.config.length} แถว · รายวิชาที่พบ: ${esc([...new Set(state.config.map(c=>String(rget(c,"รายวิชา")||"").trim()).filter(Boolean))].slice(0,6).join(", ") || "(ไม่มี)")}</small>` : `<small style="opacity:.7">อ่านชีท Config ไม่ได้เลย (0 แถว) — ลองรีเฟรชหน้า หรือตรวจว่า Deploy Apps Script เป็นเวอร์ชันล่าสุด</small>`;
    empty.innerHTML = `<div class="empty-state"><div class="es-ico">🏫</div><h4>ยังไม่ได้ตั้งห้องประจำชั้น</h4>
      <p>ที่ชีท <b>Config</b> เพิ่มแถวใหม่<br>คอลัมน์ <b>รายวิชา</b> พิมพ์ <b>Homeroom</b><br>คอลัมน์ <b>ระดับชั้น</b> พิมพ์ห้องประจำชั้นของคุณ (เช่น ม.1/2)<br>แล้วกลับมาเปิดหน้านี้ใหม่</p>${cfgInfo}</div>`;
    qs("#hrHeadSub").textContent = "Homeroom";
    return;
  }
  body.style.display = ""; empty.style.display = "none";
  qs("#hrHeadSub").textContent = `${hr.room} · ครูประจำชั้น`;
  qs("#hrRooms").innerHTML = rooms.length>1 ? rooms.map(r=>`<button type="button" data-room="${esc(r)}" class="${r===hr.room?"on":""}">${esc(r)}</button>`).join("") : "";

  const all = hrStudents();
  const withPhoto = all.filter(s=>photoSrc(s.photo)).length, withGdn = all.filter(s=>s.pphone).length;
  qs("#hrStats").innerHTML =
    `<div class="es-stat"><b>${all.length}</b><span>นักเรียน</span></div>` +
    `<div class="es-stat"><b>${withPhoto}/${all.length}</b><span>มีรูปแล้ว</span></div>` +
    `<div class="es-stat"><b>${withGdn}/${all.length}</b><span>เบอร์ผู้ปกครอง</span></div>`;

  const q = hr.q.trim().toLowerCase();
  const shown = !q ? all : all.filter(s=> [s.name, s.nick, String(s.no), s.code].some(v=>String(v||"").toLowerCase().includes(q)));
  if(all.length===0){ list.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนห้อง ${esc(hr.room)} ในชีท NameList<br><small>(คอลัมน์ ชั้นปี ต้องตรงกับ ระดับชั้น ใน Config)</small></div>`; return; }
  if(shown.length===0){ list.innerHTML = `<div class="empty-note">ไม่พบ "${esc(hr.q)}"</div>`; return; }
  list.innerHTML = shown.map(st=>`
    <div class="hr-row" data-k="${esc(st.key)}">
      ${hrAvatar(st)}
      <div class="hr-id">
        <div class="hr-nick ${st.nick?"":"noni"}">${esc(st.nick || st.name)}</div>
        <div class="hr-real">${st.nick ? esc(st.name) : "ยังไม่ได้ใส่ชื่อเล่น"}</div>
      </div>
      <div class="hr-calls">${hrCallBtns(st)}</div>
    </div>`).join("");
}
qs("#hrSearch")?.addEventListener("input", e=>{ hr.q = e.target.value; renderHomeroom(); });
qs("#hrRooms")?.addEventListener("click", e=>{
  const b = e.target.closest("[data-room]"); if(!b) return;
  hr.room = b.dataset.room; try{ localStorage.setItem(HR_ROOM_KEY, hr.room); }catch(err){}
  renderHomeroom();
});
qs("#hrList")?.addEventListener("click", e=>{
  if(e.target.closest("a.hr-call")) return;   // ลิงก์โทรออก ปล่อยให้ทำงานตามปกติ
  const row = e.target.closest(".hr-row"); if(!row) return;
  const add = e.target.closest("[data-add]");
  openHrDetail(row.dataset.k, add ? add.dataset.add : null);
});
qs("#hrGoDocs")?.addEventListener("click", openHrDocs);
/* ปริ้นใบรายชื่อนักเรียน (ขาว-ดำ): ลำดับที่ | เลขประจำตัว | ชื่อ-สกุล | ช่องว่าง 10 ช่องให้ครูท่านอื่นลงคะแนน */
function openHrPrintList(){
  const room = hr.room;
  if(!room){ toast("ยังไม่ได้เลือกห้อง"); return; }
  const stu = hrStudents(room).slice().sort((a,b)=> (Number(a.no)||0)-(Number(b.no)||0));
  if(!stu.length){ toast("ห้องนี้ยังไม่มีรายชื่อนักเรียน"); return; }
  const now = new Date(), yearBE = now.getFullYear() + 543 + (now.getMonth() < 4 ? -1 : 0);   // ปีการศึกษาเริ่ม พ.ค.
  const m = String(room).trim().match(/^ม\.?\s*(.+)$/);
  const levelTxt = m ? `ชั้นมัธยมศึกษาปีที่ ${m[1]}` : `ชั้น ${room}`;
  const COLS = 10;
  const blank = `<td></td>`.repeat(COLS);
  const rows = stu.map((s,i)=> `<tr><td class="c">${esc(s.no !== "" && s.no != null ? s.no : i+1)}</td><td class="c">${esc(s.code)}</td><td class="nm">${esc(s.name)}</td>${blank}</tr>`).join("")
    + Array.from({length:3}, ()=> `<tr><td></td><td></td><td></td>${blank}</tr>`).join("");
  const html = `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><title>รายชื่อนักเรียน ${esc(room)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet">
<style>
  @page{ size:A4 portrait; margin:12mm 10mm; }
  *{ box-sizing:border-box; }
  body{ margin:0; font-family:'TH Sarabun New','THSarabunNew','TH SarabunPSK','TH Sarabun PSK','Sarabun','Noto Sans Thai',Tahoma,sans-serif; color:#000; background:#fff; font-size:20px; }
  h1{ text-align:center; font-size:26px; margin:0 0 12px; }
  .meta{ text-align:center; margin:0 0 12px; font-size:21px; white-space:nowrap; overflow:hidden; }
  table{ width:100%; border-collapse:collapse; table-layout:fixed; }
  th,td{ border:1px solid #000; padding:0 4px; height:8.2mm; font-size:20px; overflow:hidden; }
  thead{ display:table-header-group; }
  thead th{ height:38mm; font-weight:400; }
  tr{ page-break-inside:avoid; }
  .c{ text-align:center; }
  .nm{ text-align:left; padding-left:8px; white-space:nowrap; }
  .noprint{ text-align:center; padding:12px; font-family:sans-serif; }
  @media print{ .noprint{ display:none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:16px;padding:8px 22px;cursor:pointer;">🖨 พิมพ์</button>
<button onclick="window.close()" style="font-size:16px;padding:8px 22px;cursor:pointer;margin-left:8px;">‹ ปิดหน้านี้</button></div>
<h1>รายชื่อนักเรียน${esc(levelTxt)} ปีการศึกษา ${yearBE}</h1>
<p class="meta">วิชา.................................................... ครูผู้สอน.............................................................................</p>
<table>
  <colgroup><col style="width:11.5%"><col style="width:13.5%"><col style="width:31%">${`<col>`.repeat(COLS)}</colgroup>
  <thead><tr><th>ลำดับที่</th><th>เลขประจำตัว</th><th>ชื่อ-สกุล</th>${`<th></th>`.repeat(COLS)}</tr></thead>
  <tbody>${rows}</tbody>
</table>
</body></html>`;
  const win = window.open("", "_blank");
  if(!win){ toast("เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตแล้วลองใหม่"); return; }
  win.document.open(); win.document.write(html); win.document.close();
}
qs("#hrPrintBtn")?.addEventListener("click", openHrPrintList);
qs("#hrGoSubsidy")?.addEventListener("click", openHrOrders);

/* ================= รายละเอียดนักเรียน ================= */
const HR_FIELDS = [
  { k:"รหัสนักเรียน", ico:"🪪", inputmode:"numeric" },
  { k:"เลขบัตรประจำตัวประชาชน", ico:"💳", idcard:true },
  { k:"ชื่อเล่น", ico:"😊" },
  { k:"เบอร์โทรนักเรียน", ico:"📱", phone:true },
  { k:"เบอร์โทรผู้ปกครอง", ico:"👪", phone:true },
  { k:"ที่อยู่", ico:"📍", area:true, rows:3 },
  { k:"งานอดิเรก", ico:"🎨", area:true }
];
/* เลขบัตรประชาชนไทย 13 หลัก: เก็บในชีทเป็นตัวเลขล้วน แสดงเป็น 1-2345-67890-12-3
   ถ้าค่าไม่ใช่เลขบัตร 13 หลัก (เช่น นร.แลกเปลี่ยนต่างชาติ รหัสพาสปอร์ต/รหัสอื่น) → แสดงและเก็บตามที่พิมพ์/ที่อยู่ในชีทเลย */
const isThaiId = v => { const s = String(v ?? "").trim(); return /^[\d\s-]+$/.test(s) && s.replace(/\D/g, "").length === 13; };
function fmtId(v){
  const s = String(v ?? "").trim();
  if(!isThaiId(s)) return s;
  const d = s.replace(/\D/g, ""); let i = 0; const out = [];
  [1,4,5,2,1].forEach(n=>{ const p = d.slice(i, i+n); if(p) out.push(p); i += n; });
  return out.join("-");
}
const hrNorm = (f, v) => f.idcard ? (isThaiId(v) ? String(v).replace(/\D/g, "") : String(v ?? "").trim()) : String(v ?? "").trim();
const hrOrig = (st, f) => f.phone ? (f.k==="เบอร์โทรนักเรียน" ? st.sphone : st.pphone) : f.idcard ? hrNorm(f, st.get(f.k)) : st.get(f.k);
const hrDirty = st => HR_FIELDS.some(f => f.k in hr.draft && hrNorm(f, hr.draft[f.k]) !== hrOrig(st, f));

function openHrDetail(key, focusField){
  hr.cur = key; hr.draft = {}; hr.edit = !!focusField;
  renderHrDetail();
  showView("view-hr-detail");
  if(focusField) setTimeout(()=>{ const el = qs(`#hrdForm [data-f="${focusField}"]`); if(el) el.focus(); }, 380);
}
function renderHrDetail(){
  const st = hrFind(hr.cur);
  if(!st){ showView("view-homeroom"); return; }
  qs("#hrdTitle").textContent = st.nick || st.name;
  qs("#hrdSub").textContent = `เลขที่ ${st.no ?? "-"} · ${hr.room}`;
  qs("#hrdEditBtn").textContent = hr.edit ? "✕" : "✏️";
  qs("#hrdEditBtn").title = hr.edit ? "ยกเลิกการแก้ไข" : "แก้ไขข้อมูล";
  const rows = HR_FIELDS.map(f=>{
    const orig = hrOrig(st, f), cur = f.k in hr.draft ? hr.draft[f.k] : (f.idcard ? fmtId(orig) : orig);
    const showInput = hr.edit || !orig;
    const val = f.phone ? fmtPhone(orig) : f.idcard ? fmtId(orig) : orig;
    const call = (f.phone && orig && !hr.edit) ? `<a class="hr-call ${f.k==="เบอร์โทรนักเรียน"?"stu":"gdn"} sm" href="tel:${esc(orig)}" title="โทร">${PHONE_SVG}</a>` : "";
    const input = f.area
      ? `<textarea data-f="${f.k}" rows="${f.rows||2}" placeholder="เพิ่ม${f.k}">${esc(cur)}</textarea>`
      : `<input data-f="${f.k}" value="${esc(cur)}" placeholder="เพิ่ม${f.k}" ${f.phone ? `type="tel" inputmode="tel" maxlength="14"` : f.idcard ? `inputmode="text" maxlength="30" autocomplete="off"` : `inputmode="${f.inputmode||"text"}"`}>`;
    return `<div class="hr-f"><div class="hr-f-ico">${f.ico}</div><div class="hr-f-main"><label>${f.k}</label>${showInput ? input : `<div class="hr-f-val">${esc(val)}</div>`}</div>${call}</div>`;
  }).join("");
  qs("#hrdBody").innerHTML = `
    <div class="hr-profile">
      ${hrAvatar(st, "xl", false)}
      <div class="hr-pbtns">
        <button type="button" class="btn btn-gold btn-sm" id="hrdCam">📷 ถ่ายรูป</button>
        <button type="button" class="btn btn-outline btn-sm" id="hrdPick">🖼 อัปโหลด</button>
      </div>
      <h3 class="hr-pname">${esc(st.nick || st.name)}</h3>
      ${st.nick ? `<div class="hr-pfull">${esc(st.name)}</div>` : ""}
      <div class="hr-chips"><span>เลขที่ ${esc(st.no ?? "-")}</span><span>${esc(hr.room)}</span></div>
    </div>
    <div class="card hr-info" id="hrdForm">${rows}</div>`;
  qs("#hrdCam").onclick = () => qs("#hrCamInput").click();
  qs("#hrdPick").onclick = () => qs("#hrFileInput").click();
  hrUpdateSaveBar();
}
function hrUpdateSaveBar(){
  const st = hrFind(hr.cur);
  const dirty = !!st && hrDirty(st);
  qs("#hrdSaveBar").style.display = (hr.edit || dirty) ? "" : "none";
  qs("#hrdSaveBtn").disabled = !dirty;
}
qs("#hrdBody")?.addEventListener("input", e=>{
  const el = e.target.closest("[data-f]"); if(!el) return;
  const fd = HR_FIELDS.find(x=>x.k===el.dataset.f);
  if(fd && fd.idcard) el.value = fmtId(el.value);
  hr.draft[el.dataset.f] = el.value;
  hrUpdateSaveBar();
});
qs("#hrdEditBtn")?.addEventListener("click", async ()=>{
  const st = hrFind(hr.cur); if(!st) return;
  if(hr.edit){
    if(hrDirty(st) && !(await confirmDialog({ title:"ยกเลิกการแก้ไข?", icon:"✏️", message:"ข้อมูลที่พิมพ์ไว้จะไม่ถูกบันทึก", okText:"ยกเลิกการแก้ไข", cancelText:"แก้ไขต่อ", danger:true }))) return;
    hr.edit = false; hr.draft = {};
  } else hr.edit = true;
  renderHrDetail();
});
qs("#hrdCancelBtn")?.addEventListener("click", ()=>{ hr.edit = false; hr.draft = {}; renderHrDetail(); });
qs("#hrdBack")?.addEventListener("click", async ()=>{
  const st = hrFind(hr.cur);
  if(st && hrDirty(st) && !(await confirmDialog({ title:"ยังไม่ได้บันทึก", icon:"📝", danger:true, message:"มีข้อมูลที่แก้ไว้แต่ยังไม่ได้กดบันทึก\nถ้าออกตอนนี้ข้อมูลจะหายไป", okText:"ออกโดยไม่บันทึก", cancelText:"อยู่ต่อ" }))) return;
  hr.edit = false; hr.draft = {};
  renderHomeroom(); showView("view-homeroom");
});
qs("#hrdSaveBtn")?.addEventListener("click", async ()=>{
  const st = hrFind(hr.cur); if(!st) return;
  const fields = {};
  for(const f of HR_FIELDS){
    if(!(f.k in hr.draft)) continue;
    let v = hrNorm(f, hr.draft[f.k]);
    if(f.phone){
      v = v.replace(/[^\d+]/g, "");
      if(v && !/^\+?\d{8,13}$/.test(v)){ toast(`${f.k} ไม่ถูกต้อง (ต้องเป็นตัวเลข 8-13 หลัก)`); return; }
    }
    if(v !== hrOrig(st, f)) fields[f.k] = v;
  }
  if(!Object.keys(fields).length){ hr.edit = false; hr.draft = {}; renderHrDetail(); return; }
  qs("#hrdSaveBtn").disabled = true;
  showSaving("กำลังบันทึกข้อมูลนักเรียน...");
  const res = await apiPost({ type:"saveStudentInfo", level:hr.room, no:st.no, name:st.name, fields });
  hideSaving();
  if(res.success){
    Object.assign(st.row, fields);
    hr.edit = false; hr.draft = {};
    renderHrDetail(); toast("บันทึกข้อมูลแล้ว ✓");
  } else { toast(res.message || "บันทึกไม่สำเร็จ"); hrUpdateSaveBar(); }
});

/* รูปภาพ: ถ่าย/เลือกไฟล์ → ย่อเป็นสี่เหลี่ยมจัตุรัส 480px (ไฟล์เล็ก ~30KB) → ส่งไปเก็บใน Google Drive */
function hrResize(file, size=480){
  return new Promise((resolve, reject)=>{
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = ()=>{
      const w = im.naturalWidth, h = im.naturalHeight, s = Math.min(w, h);
      const out = Math.min(size, s), c = document.createElement("canvas");
      c.width = c.height = out;
      c.getContext("2d").drawImage(im, (w-s)/2, (h-s)*0.3, s, s, 0, 0, out, out);   // ครอปตรงกลาง เอนไปทางด้านบน (ส่วนใหญ่หน้าอยู่ตอนบนของภาพ)
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    im.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error("อ่านไฟล์รูปไม่ได้")); };
    im.src = url;
  });
}
async function hrUploadPhoto(file){
  const st = hrFind(hr.cur);
  if(!st || !file) return;
  let dataUrl;
  try{ dataUrl = await hrResize(file); }catch(e){ toast(e.message || "อ่านไฟล์รูปไม่ได้"); return; }
  showSaving("กำลังอัปโหลดรูป...");
  const res = await apiPost({ type:"saveStudentPhoto", level:hr.room, no:st.no, name:st.name, image:dataUrl.split(",")[1] });
  hideSaving();
  if(res.success && res.photoId){
    hrPhotoCache.set(res.photoId, dataUrl);
    st.row["รูปภาพ"] = res.photoId;
    renderHrDetail(); toast("บันทึกรูปแล้ว ✓");
  } else toast(res.message || "อัปโหลดรูปไม่สำเร็จ (ตรวจว่าให้สิทธิ์ Drive กับ Apps Script แล้ว)");
}
["#hrCamInput", "#hrFileInput"].forEach(sel=> qs(sel)?.addEventListener("change", e=>{
  const f = e.target.files && e.target.files[0]; e.target.value = "";
  hrUploadPhoto(f);
}));

/* ================= เช็คเอกสาร ================= */
const hrd = { docs:[], snap:"", cur:null };
const HRD_SUGGEST = ["สำเนาบัตรประชาชนนักเรียน", "สำเนาบัตรประชาชนผู้ปกครอง", "สำเนาทะเบียนบ้าน", "ใบเซ็นรับทราบ"];
function hrDocsFromState(){
  return state.hrDocs
    .filter(r=> sameStr(rget(r,"ภาคเรียนที่"), period.term) && sameLv(rget(r,"ระดับชั้น"), hr.room))
    .sort((a,b)=> (Number(rget(a,"ลำดับ"))||0) - (Number(rget(b,"ลำดับ"))||0))
    .map(r=>({ title:String(rget(r,"เอกสาร")||"").trim(), set:new Set(String(rget(r,"ส่งแล้ว") ?? "").split(",").map(s=>s.trim()).filter(Boolean)) }))
    .filter(d=>d.title);
}
const hrdSerialize = () => JSON.stringify(hrd.docs.map(d=>[d.title, [...d.set].sort()]));
const hrdDirty = () => qs("#view-hr-docs").classList.contains("active") && hrdSerialize() !== hrd.snap;

async function openHrDocs(){
  exitFocusMode();
  if(HR_PARTS.some(k=>!loadedParts.has(k))){ showSaving("กำลังโหลดข้อมูล..."); await ensureLoaded(HR_PARTS); hideSaving(); }
  hrd.docs = hrDocsFromState(); hrd.snap = hrdSerialize();
  renderPeriodBars(); renderHrDocs();
  showView("view-hr-docs");
}
function renderHrDocs(){
  const roster = hrStudents(), wrap = qs("#hrdocsWrap");
  qs("#hrdocsSub").textContent = `${hr.room} · ภาคเรียนที่ ${period.term}`;
  if(roster.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; hrdPaint(); return; }
  if(hrd.docs.length===0){
    wrap.innerHTML = `<div class="empty-state"><div class="es-ico">📄</div><h4>ยังไม่มีหัวข้อเอกสาร</h4>
      <p>เพิ่มหัวข้อ เช่น "สำเนาบัตรประชาชน"<br>แล้วติ๊กว่าใครส่งแล้วบ้าง กดบันทึกครั้งเดียวจบ</p>
      <div class="es-actions"><button class="btn btn-primary btn-sm" id="hrdEmptyAdd">＋ เพิ่มหัวข้อเอกสาร</button></div></div>`;
    qs("#hrdEmptyAdd").addEventListener("click", ()=> openHrDocModal(null));
    hrdPaint(); return;
  }
  let thead = `<tr><th class="name-head">ชื่อ</th>`;
  hrd.docs.forEach((d,i)=>{ thead += `<th data-i="${i}"><span class="hd-title">${esc(d.title)}</span><span class="hd-cnt"></span><i class="hd-bar"><u></u></i><button type="button" class="hd-miss" data-i="${i}" title="ดูรายชื่อคนที่ยังไม่ส่ง"></button></th>`; });
  thead += `<th class="sum">ค้าง</th></tr>`;
  const rows = roster.map(st=>{
    let r = `<tr data-k="${esc(st.key)}"><td class="name-cell">${snum(st.no)}${esc(st.nick ? st.nick : st.name)}${st.nick ? `<small class="nm-sub">${esc(st.name)}</small>` : ""}</td>`;
    hrd.docs.forEach((d,i)=>{ r += `<td><div class="hr-chk" data-i="${i}" data-k="${esc(st.key)}"></div></td>`; });
    return r + `<td class="hr-miss"></td></tr>`;
  }).join("");
  wrap.innerHTML = `<table class="score-table hr-docs"><thead>${thead}</thead><tbody>${rows}</tbody></table>
    <div class="hint" style="padding:10px 12px 0;">แตะวงกลมเพื่อติ๊กว่าส่งแล้ว · แตะหัวคอลัมน์เพื่อแก้ชื่อ/ลบหัวข้อ · ติ๊กเสร็จกด "บันทึก" ด้านล่างครั้งเดียว</div>`;
  hrdPaint();
}
/* อัปเดตเฉพาะตัวเลข/สถานะติ๊ก ไม่วาดตารางใหม่ (เร็ว และเลื่อนค้างตำแหน่งเดิม) */
function hrdPaint(){
  const wrap = qs("#hrdocsWrap"), total = hrStudents().length;
  const missByKey = new Map();
  qsa(".hr-chk", wrap).forEach(c=>{
    const d = hrd.docs[+c.dataset.i], on = !!d && d.set.has(c.dataset.k);
    c.classList.toggle("on", on); c.textContent = on ? "✓" : "";
    if(!on) missByKey.set(c.dataset.k, (missByKey.get(c.dataset.k)||0)+1);
  });
  qsa("th[data-i]", wrap).forEach(th=>{
    const d = hrd.docs[+th.dataset.i]; if(!d) return;
    const n = hrStudents().filter(s=>d.set.has(s.key)).length;
    qs(".hd-cnt", th).textContent = `${n}/${total}`;
    qs(".hd-bar u", th).style.width = total ? (n/total*100)+"%" : "0";
    const mb = qs(".hd-miss", th), miss = total - n;
    if(mb){ mb.textContent = miss ? `👁 ค้าง ${miss}` : "ครบ ✓"; mb.classList.toggle("ok", !miss); }
    th.classList.toggle("done", total>0 && n===total);
  });
  qsa("tbody tr[data-k]", wrap).forEach(tr=>{
    const m = missByKey.get(tr.dataset.k) || 0, td = qs(".hr-miss", tr);
    td.innerHTML = m ? `<b class="miss-n">${m}</b>` : `<span class="miss-ok">✓</span>`;
  });
  const sum = qs("#hrdocsInfo");
  if(sum) sum.textContent = hrd.docs.length ? `${total} คน · ${hrd.docs.length} หัวข้อ` : "";
  const dirty = hrdSerialize() !== hrd.snap;
  qs("#hrdocsSaveBtn").disabled = !dirty;
}
qs("#hrdocsWrap")?.addEventListener("click", e=>{
  const c = e.target.closest(".hr-chk");
  if(c){
    const d = hrd.docs[+c.dataset.i]; if(!d) return;
    d.set.has(c.dataset.k) ? d.set.delete(c.dataset.k) : d.set.add(c.dataset.k);
    hrdPaint(); return;
  }
  const mb = e.target.closest(".hd-miss");
  if(mb){ showHrdMissing(+mb.dataset.i); return; }
  const th = e.target.closest("th[data-i]");
  if(th) openHrDocModal(+th.dataset.i);
});
qs("#hrdocsSumBtn")?.addEventListener("click", ()=> showHrdSummary());
qs("#hrdocsAddBtn")?.addEventListener("click", ()=> openHrDocModal(null));

/* หน้าต่าง: ใครยังไม่ส่งเอกสารชิ้นนี้ (ดูจากที่ติ๊กอยู่ตอนนี้ แม้ยังไม่ได้กดบันทึก) */
function showHrdMissing(i){
  const d = hrd.docs[i]; if(!d) return;
  const all = hrStudents(), miss = all.filter(s=>!d.set.has(s.key));
  const body = miss.length
    ? `<div class="hrm-list">${miss.map(s=>`<div class="hrm-row">${snum(s.no)}<span>${esc(hrLabel(s))}</span></div>`).join("")}</div>`
    : `<div class="hrm-done">🎉 ส่งครบทุกคนแล้ว</div>`;
  const actions = [{ text:"ปิด", cls:"btn-outline" }];
  if(miss.length) actions.unshift({ text:"📋 คัดลอกรายชื่อ", cls:"btn-primary", keep:true, fn: async ()=>{
    const txt = `${hr.room} · ยังไม่ส่ง "${d.title}" (${miss.length}/${all.length} คน)\n` + miss.map(s=>`${s.no!==undefined && s.no!=="" ? s.no+" " : ""}${s.name}`).join("\n");
    toast((await copyToClipboard(txt)) ? "คัดลอกรายชื่อแล้ว ✓" : "คัดลอกไม่สำเร็จ");
  } });
  openSheet({ title:`ยังไม่ส่ง: ${d.title}`, who:`${esc(hr.room)} · ค้าง ${miss.length} จาก ${all.length} คน`, body, actions });
}
/* หน้าต่างสรุปรวม: ใครค้างอะไรบ้าง — คนที่ส่งครบทุกชิ้นไม่แสดง */
function showHrdSummary(){
  if(!hrd.docs.length){ toast("ยังไม่มีหัวข้อเอกสาร"); return; }
  const rows = hrStudents().map(s=>({ s, miss: hrd.docs.filter(d=>!d.set.has(s.key)).map(d=>d.title) })).filter(r=>r.miss.length);
  const body = rows.length
    ? `<div class="hrm-list">${rows.map(r=>`<div class="hrm-row">${snum(r.s.no)}<div><span>${esc(hrLabel(r.s))}</span><div class="hrm-docs">${r.miss.map(t=>`<i>${esc(t)}</i>`).join("")}</div></div></div>`).join("")}</div>`
    : `<div class="hrm-done">🎉 ทุกคนส่งเอกสารครบแล้ว</div>`;
  const actions = [{ text:"ปิด", cls:"btn-outline" }];
  if(rows.length) actions.unshift({ text:"📋 คัดลอกสรุป", cls:"btn-primary", keep:true, fn: async ()=>{
    const all = hrStudents();
const txt = `📋 สรุปเอกสารที่ยังไม่ส่ง · ${hr.room}\n\n` + hrd.docs.map(d=>{
  const m = all.filter(s=>!d.set.has(s.key));
  return m.length ? `📄 ยังไม่ส่ง${d.title} (${m.length} คน)\n` + m.map(s=>`   ⏳ ${s.name}`).join("\n") : "";
}).filter(Boolean).join("\n\n");
    toast((await copyToClipboard(txt)) ? "คัดลอกสรุปแล้ว ✓" : "คัดลอกไม่สำเร็จ");
  } });
  openSheet({ title:"สรุปเอกสารที่ยังไม่ส่ง", who:`${esc(hr.room)} · ค้าง ${rows.length} คน (ส่งครบแล้วไม่แสดง)`, body, actions });
}

function openHrDocModal(i){
  hrd.cur = i;
  const edit = i!==null;
  qs("#hrDocTitle").textContent = edit ? "แก้ไขหัวข้อเอกสาร" : "เพิ่มหัวข้อเอกสาร";
  qs("#hrDocName").value = edit ? hrd.docs[i].title : "";
  qs("#hrDocSuggest").style.display = edit ? "none" : "";
  qs("#hrDocSuggest").innerHTML = HRD_SUGGEST.map(s=>`<button type="button" class="so-chip">${esc(s)}</button>`).join("");
  qs("#hrDocTools").style.display = edit ? "" : "none";
  qs("#hrDocOk").textContent = edit ? "ตกลง" : "เพิ่มหัวข้อ";
  qs("#modalHrDoc").classList.add("active");
  setTimeout(()=> qs("#hrDocName").focus(), 300);
}
const closeHrDocModal = () => qs("#modalHrDoc").classList.remove("active");
qsa("#modalHrDoc [data-close]").forEach(b=> b.addEventListener("click", closeHrDocModal));
qs("#modalHrDoc")?.addEventListener("click", e=>{ if(e.target.id==="modalHrDoc") closeHrDocModal(); });
qs("#hrDocSuggest")?.addEventListener("click", e=>{ const b = e.target.closest("button"); if(b) qs("#hrDocName").value = b.textContent; });
qs("#hrDocOk")?.addEventListener("click", ()=>{
  const title = qs("#hrDocName").value.trim();
  if(!title){ toast("ใส่ชื่อหัวข้อเอกสารก่อนครับ"); return; }
  if(hrd.docs.some((d,i)=> i!==hrd.cur && d.title.toLowerCase()===title.toLowerCase())){ toast("มีหัวข้อชื่อนี้อยู่แล้ว"); return; }
  if(hrd.cur===null){
    hrd.docs.push({ title, set:new Set() });
    closeHrDocModal(); renderHrDocs();
    const box = qs("#view-hr-docs .score-scroll"); if(box) requestAnimationFrame(()=>{ box.scrollLeft = box.scrollWidth; });
  } else { hrd.docs[hrd.cur].title = title; closeHrDocModal(); renderHrDocs(); }
});
qs("#hrDocAll")?.addEventListener("click", ()=>{ hrStudents().forEach(s=>hrd.docs[hrd.cur].set.add(s.key)); closeHrDocModal(); hrdPaint(); });
qs("#hrDocNone")?.addEventListener("click", ()=>{ hrd.docs[hrd.cur].set.clear(); closeHrDocModal(); hrdPaint(); });
qs("#hrDocDel")?.addEventListener("click", async ()=>{
  const d = hrd.docs[hrd.cur]; if(!d) return;
  closeHrDocModal();
  const ok = await confirmDialog({ title:"ลบหัวข้อเอกสาร?", icon:"🗑️", danger:true, message:`ลบ "${d.title}" และรายชื่อคนที่ติ๊กส่งแล้วทั้งหมด\n(จะถูกลบจริงในชีทตอนกดบันทึก)`, okText:"ลบหัวข้อ", cancelText:"ไม่ลบ" });
  if(!ok) return;
  hrd.docs.splice(hrd.cur, 1); renderHrDocs();
});
qs("#hrdocsSaveBtn")?.addEventListener("click", async ()=>{
  const roster = hrStudents();
  const docs = hrd.docs.map((d,i)=>{
    const picked = roster.filter(s=>d.set.has(s.key));
    return { title:d.title, order:i+1, keys:picked.map(s=>s.key), nos:picked.map(s=>s.no) };
  });
  qs("#hrdocsSaveBtn").disabled = true;
  showSaving("กำลังบันทึกเอกสาร...");
  const res = await apiPost({ type:"saveHomeroomDocs", term:period.term, level:hr.room, docs });
  if(res.success){
    /* ใส่ผลที่เพิ่งบันทึกลง state ทันที (กันกรณีโหลดซ้ำแล้วได้ข้อมูลเก่ากลับมา) */
    state.hrDocs = state.hrDocs.filter(r=> !(sameStr(rget(r,"ภาคเรียนที่"), period.term) && sameLv(rget(r,"ระดับชั้น"), hr.room)));
    docs.forEach((d,i)=> state.hrDocs.push({ "ภาคเรียนที่":period.term, "ระดับชั้น":hr.room, "ลำดับ":i+1, "เอกสาร":d.title, "ส่งแล้ว":d.keys.join(", "), "เลขที่ส่งแล้ว":d.nos.join(", ") }));
    hideSaving();
    hrd.docs = hrDocsFromState(); hrd.snap = hrdSerialize();
    renderHrDocs(); toast("บันทึกเอกสารแล้ว ✓");
  } else { hideSaving(); hrdPaint(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});
qs("#hrdocsBack")?.addEventListener("click", async ()=>{
  if(hrdDirty() && !(await confirmDialog({ title:"ยังไม่ได้บันทึก", icon:"📝", danger:true, message:"มีการติ๊กเอกสารที่ยังไม่ได้กดบันทึก\nถ้าออกตอนนี้จะหายไป", okText:"ออกโดยไม่บันทึก", cancelText:"อยู่ต่อ" }))) return;
  hrd.snap = hrdSerialize(); showView("view-homeroom");
});

/* ================= เงินอุดหนุน ================= */
const SUB_DEFAULT = 550;   // วงเงินเริ่มต้นต่อคน (เปลี่ยนในหน้าเงินอุดหนุนได้ เก็บแยกตามภาคเรียน+ห้อง)
const SHIRT_PRICES = { 28:285, 30:285, 32:285, 34:295, 36:305, 38:325, 40:335, 42:345, 44:355, 46:365, 48:375, 50:395, 52:425, 54:455 };
const PANTS_PRICES = { "20":320, "22":320, "24":320, "26":330, "28":330, "30":330, "S":340, "M":340, "L":340, "XL":350, "XXL":370 };
const BOW_COLORS = ["ขาว", "ดำ", "น้ำเงิน", "น้ำตาล"];
/* รายการสินค้า + ราคา — แก้ราคา/เพิ่มรายการที่นี่ที่เดียว (ใบสั่งที่บันทึกไปแล้วเก็บราคา ณ วันที่สั่งไว้ ไม่เปลี่ยนตาม) */
const SUB_ITEMS = [
  { id:"shirt",  name:"เสื้อพละ",              ico:"👕", levels:["ประถม","มัธยม"], sizeLabel:"รอบอก (นิ้ว)", sizes:Object.keys(SHIRT_PRICES), prices:SHIRT_PRICES, range:"฿285–455" },
  { id:"pants",  name:"กางเกงวอร์ม",           ico:"👖", levels:["ประถม","มัธยม"], sizeLabel:"ไซส์",         sizes:Object.keys(PANTS_PRICES), prices:PANTS_PRICES, range:"฿320–370" },
  { id:"socks",  name:"ถุงเท้านักเรียน",        ico:"🧦", sizeLabel:"ไซส์", sizes:["5-7","Free size"], unit:25 },
  { id:"bunny",  name:"โบว์หูกระต่าย",         ico:"🎀", unit:45 },
  { id:"buckle", name:"หัวเข็มขัด ตราโรงเรียน", ico:"🔘", unit:100 },
  { id:"pin",    name:"เข็มกลัด ตราโรงเรียน",   ico:"📌", unit:50 },
  { id:"belt",   name:"เข็มขัดหนังเทียมสีดำ",   ico:"🥋", waist:true, unit:25 },
  { id:"bowL",   name:"โบว์ผูกผม เส้นใหญ่ 1 เส้น", short:"โบว์เส้นใหญ่", ico:"🎗️", colors:true, unit:8 },
  { id:"bowS",   name:"โบว์ผูกผม เส้นเล็ก 2 เส้น", short:"โบว์เส้นเล็ก", ico:"🎗️", colors:true, unit:5 }
];
const SUB_BY_ID = Object.fromEntries(SUB_ITEMS.map(i=>[i.id, i]));
const itemShort = it => it.short || it.name;

function subsidyAmount(){
  const r = state.hrSetup.find(x=> sameStr(rget(x,"ภาคเรียนที่"), period.term) && sameLv(rget(x,"ระดับชั้น"), hr.room));
  const n = r ? Number(r["เงินอุดหนุน"]) : NaN;
  return Number.isFinite(n) && n>=0 ? n : SUB_DEFAULT;
}
const CASH_ID = "CASH";   // แถวพิเศษใน SubsidyOrders = นักเรียนคนนี้รับเงินสด (ไม่สั่งของ)
const hrOrderRows = st => state.hrOrders.filter(r=> String(r["รหัสรายการ"]||"").trim()!==CASH_ID &&  sameStr(rget(r,"ภาคเรียนที่"), period.term) && sameLv(rget(r,"ระดับชั้น"), hr.room) && sameStr(r["ชื่อ-สกุล"], st.name) && sameStr(r["เลขที่"], st.no));
const hrCashRow = st => state.hrOrders.find(r=> String(r["รหัสรายการ"]||"").trim()===CASH_ID && sameStr(rget(r,"ภาคเรียนที่"), period.term) && sameLv(rget(r,"ระดับชั้น"), hr.room) && sameStr(r["ชื่อ-สกุล"], st.name) && sameStr(r["เลขที่"], st.no));
const hrIsCash = st => !!hrCashRow(st);
const hrCashGot = st => { const r = hrCashRow(st); return !!r && Number(r["รับแล้ว"]) > 0; };   // รับเงินสดแล้วหรือยัง
const stOrderRows = st => hrIsCash(st) ? [] : hrOrderRows(st);   // คนที่รับเงินสด = ไม่มีรายการสั่งซื้อ
const rowsTotal = rows => rows.reduce((a,r)=> a + (Number(r["รวม"])||0), 0);
const extraPay = (total, sub) => Math.max(0, total - sub);

/* ---------- หน้ารายคน ---------- */
async function openHrOrders(){
  exitFocusMode();
  if(HR_PARTS.some(k=>!loadedParts.has(k))){ showSaving("กำลังโหลดข้อมูล..."); await ensureLoaded(HR_PARTS); hideSaving(); }
  renderPeriodBars(); renderHrOrders();
  showView("view-hr-orders");
}
function renderHrOrders(){
  const roster = hrStudents(), sub = subsidyAmount();
  qs("#hroSub").textContent = `${hr.room} · ภาคเรียนที่ ${period.term}`;
  const inp = qs("#hroSubInput");
  if(document.activeElement !== inp){ inp.value = sub; inp.dataset.saved = String(sub); }
  qs("#hroSubSave").style.display = String(inp.value) !== inp.dataset.saved ? "" : "none";
  let ordered = 0, sumAll = 0, sumExtra = 0, cashN = 0, cashGotN = 0;
  const rowsHtml = roster.map(st=>{
    const rows = stOrderRows(st), total = rowsTotal(rows), extra = extraPay(total, sub);
    const isCash = hrIsCash(st);
    if(isCash){ cashN++; if(hrCashGot(st)) cashGotN++; }
    if(rows.length){ ordered++; sumAll += total; sumExtra += extra; }
    const chip = isCash ? `<span class="o-chip ${hrCashGot(st) ? "ok" : "cash"}">💵 รับเงินสด${hrCashGot(st) ? " · รับเงินแล้ว ✓" : ""}</span>`
      : !rows.length ? `<span class="o-chip">ยังไม่สั่ง</span>`
      : `<span class="o-chip ${extra>0?"over":"ok"}">${baht(total)}${extra>0 ? ` · เพิ่ม ${baht(extra)}` : " · ในวงเงิน"}</span>`;
    return `<div class="hr-row" data-k="${esc(st.key)}">${hrAvatar(st, "sm")}
      <div class="hr-id"><div class="hr-nick">${esc(st.nick || st.name)}</div>
      <div class="hr-real">${isCash ? "ไม่ต้องสั่งของ" : rows.length ? `${rows.length} รายการ` : esc(st.nick ? st.name : "")}</div></div>${chip}</div>`;
  }).join("");
  qs("#hroStats").innerHTML =
    `<div class="es-stat"><b>${ordered}/${roster.length - cashN}</b><span>สั่งแล้ว (คน)</span></div>` +
    (cashN ? `<div class="es-stat"><b>${cashGotN}/${cashN}</b><span>รับเงินสดแล้ว (คน)</span></div>` : "") +
    `<div class="es-stat"><b>${baht(sumAll)}</b><span>ยอดรวมทั้งห้อง</span></div>` +
    `<div class="es-stat"><b>${baht(sumExtra)}</b><span>ต้องเก็บเพิ่ม</span></div>`;
  qs("#hroList").innerHTML = roster.length ? rowsHtml : `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`;
}
qs("#hroSubInput")?.addEventListener("input", e=>{
  qs("#hroSubSave").style.display = String(e.target.value) !== e.target.dataset.saved ? "" : "none";
});
qs("#hroSubSave")?.addEventListener("click", async ()=>{
  const inp = qs("#hroSubInput"), amount = Number(inp.value);
  if(inp.value==="" || !Number.isFinite(amount) || amount<0){ toast("ใส่จำนวนเงินเป็นตัวเลขครับ"); return; }
  showSaving("กำลังบันทึกเงินอุดหนุน...");
  const res = await apiPost({ type:"saveSubsidyCfg", term:period.term, level:hr.room, amount });
  hideSaving();
  if(res.success){
    const r = state.hrSetup.find(x=> sameStr(rget(x,"ภาคเรียนที่"), period.term) && sameLv(rget(x,"ระดับชั้น"), hr.room));
    if(r) r["เงินอุดหนุน"] = amount; else state.hrSetup.push({ "ภาคเรียนที่":period.term, "ระดับชั้น":hr.room, "เงินอุดหนุน":amount });
    inp.dataset.saved = String(amount); renderHrOrders(); toast("บันทึกเงินอุดหนุนแล้ว ✓");
  } else toast(res.message || "บันทึกไม่สำเร็จ");
});
qs("#hroList")?.addEventListener("click", e=>{ const r = e.target.closest(".hr-row"); if(r) openHrOrder(r.dataset.k); });
qs("#hroSummaryBtn")?.addEventListener("click", openHrSummary);
qs("#hrordersBack")?.addEventListener("click", ()=> showView("view-homeroom"));

/* ---------- ฟอร์มสั่งซื้อรายคน ---------- */
const hro = { key:null, lines:{}, cash:false, snap:"" };
const hroSerialize = () => JSON.stringify({ l:hro.lines, c:hro.cash });
const hroDirty = () => qs("#view-hr-order").classList.contains("active") && hroSerialize() !== hro.snap;

function linesFromRows(rows){
  const lines = {};
  rows.forEach(r=>{
    const id = String(r["รหัสรายการ"]||"").trim(), it = SUB_BY_ID[id]; if(!it) return;
    const ln = { level:String(r["ระดับ"]||"").trim(), size:String(r["ขนาด/ตัวเลือก"] ?? "").trim(), qty:Number(r["จำนวน"])||1, colors:{} };
    if(it.colors){
      ln.size.split(",").forEach(p=>{ const m = p.trim().match(/^(.+?)×\s*(\d+)$/); if(m) ln.colors[m[1].trim()] = Number(m[2]); });
      ln.size = "";
    }
    lines[id] = ln;
  });
  return lines;
}
function lineInfo(it, ln){
  const qty = it.colors ? Object.values(ln.colors).reduce((a,b)=>a+b, 0) : ln.qty;
  const unit = it.prices ? it.prices[ln.size] : it.unit;
  const ok = qty>0 && unit!=null && (!it.levels || !!ln.level) && (!it.sizes || !!ln.size) && (!it.waist || Number(ln.size)>0);
  return { qty, unit: unit||0, total:(unit||0)*qty, ok };
}
const lineSizeText = (it, ln) => it.colors ? BOW_COLORS.filter(c=>ln.colors[c]>0).map(c=>`${c}×${ln.colors[c]}`).join(", ") : String(ln.size ?? "");
const lineName = (it, ln) => it.levels && ln.level ? `${it.name} (${ln.level})` : it.name;
const defaultLevel = () => /^ป/.test(hr.room) ? "ประถม" : "มัธยม";

function openHrOrder(key){
  const st = hrFind(key); if(!st) return;
  hro.key = key; hro.cash = hrIsCash(st); hro.lines = linesFromRows(hrOrderRows(st)); hro.snap = hroSerialize();
  applyCashMode();
  qs("#hroWho").innerHTML = `${hrAvatar(st, "sm", false)}<div><div class="hr-nick">${esc(st.nick || st.name)}</div><div class="hr-real">${st.nick ? esc(st.name)+" · " : ""}เลขที่ ${esc(st.no ?? "-")}</div></div>`;
  qs("#hroTitle2").textContent = `เลขที่ ${st.no ?? "-"} · ${hr.room}`;
  renderOrderForm();
  showView("view-hr-order");
}
function applyCashMode(){
  const cb = qs("#hroCash"); if(cb) cb.checked = hro.cash;
  qs("#hroCashCard")?.classList.toggle("on", hro.cash);
  qs("#hroItems").style.display = hro.cash ? "none" : "";
  qs("#hroCashNote").style.display = hro.cash ? "" : "none";
  qs("#hroBar")?.classList.toggle("cash", hro.cash);
  paintOrderTotals();
}
qs("#hroCash")?.addEventListener("change", e=>{ hro.cash = e.target.checked; applyCashMode(); });
function orderCardHTML(it){
  const ln = hro.lines[it.id], on = !!ln;
  let body = "";
  if(on){
    const info = lineInfo(it, ln);
    if(it.levels) body += `<div class="so-sec"><label>ระดับ</label><div class="seg so-seg">${it.levels.map(l=>`<button type="button" data-act="lvl" data-id="${it.id}" data-v="${l}" class="${ln.level===l?"on":""}">${l}</button>`).join("")}</div></div>`;
    if(it.sizes) body += `<div class="so-sec"><label>${it.sizeLabel}</label><div class="so-chips">${it.sizes.map(s=>`<button type="button" data-act="size" data-id="${it.id}" data-v="${s}" class="so-chip ${ln.size===String(s)?"on":""}">${s}${it.prices ? `<small>${baht(it.prices[s])}</small>` : ""}</button>`).join("")}</div></div>`;
    if(it.waist) body += `<div class="so-sec"><label>รอบเอว (นิ้ว)</label><input class="so-input" type="number" inputmode="decimal" min="10" max="70" step="0.5" placeholder="เช่น 26" value="${esc(ln.size)}" data-act="waist" data-id="${it.id}"></div>`;
    if(it.colors) body += `<div class="so-sec"><label>เลือกสี (เลือกได้หลายสี ระบุจำนวนแต่ละสี)</label><div class="so-cols">${BOW_COLORS.map(c=>`<div class="so-col ${ln.colors[c]>0?"on":""}"><span>${c}</span><div class="so-step"><button type="button" data-act="col" data-id="${it.id}" data-c="${c}" data-d="-1">−</button><b>${ln.colors[c]||0}</b><button type="button" data-act="col" data-id="${it.id}" data-c="${c}" data-d="1">＋</button></div></div>`).join("")}</div></div>`;
    else body += `<div class="so-sec so-row"><label>จำนวน</label><div class="so-step"><button type="button" data-act="qty" data-id="${it.id}" data-d="-1">−</button><b>${ln.qty}</b><button type="button" data-act="qty" data-id="${it.id}" data-d="1">＋</button></div></div>`;
    body += `<div class="so-line ${info.ok?"":"warn"}">${info.ok ? `${baht(info.unit)} × ${info.qty} = <b>${baht(info.total)}</b>` : "เลือกรายละเอียดให้ครบเพื่อคิดราคา"}</div>`;
  }
  return `<div class="so-card ${on?"on":""}" data-card="${it.id}">
    <div class="so-head"><span class="so-ico">${it.ico}</span><div class="so-nm"><b>${esc(it.name)}</b><small>${it.range || baht(it.unit)}${it.range ? "" : " / ชิ้น"}</small></div>
    <label class="sw"><input type="checkbox" data-act="tog" data-id="${it.id}" ${on?"checked":""}><span class="sw-track"></span></label></div>${body}</div>`;
}
function renderOrderForm(){ qs("#hroItems").innerHTML = SUB_ITEMS.map(orderCardHTML).join(""); paintOrderTotals(); }
function repaintCard(id){ const el = qs(`#hroItems [data-card="${id}"]`); if(el) el.outerHTML = orderCardHTML(SUB_BY_ID[id]); paintOrderTotals(); }
function paintOrderTotals(){
  let total = 0, n = 0;
  SUB_ITEMS.forEach(it=>{ const ln = hro.lines[it.id]; if(!ln) return; const i = lineInfo(it, ln); if(i.ok){ total += i.total; n++; } });
  const sub = subsidyAmount(), extra = extraPay(total, sub);
  qs("#hroTotal").textContent = baht(total);
  qs("#hroSubTxt").textContent = baht(sub);
  const ex = qs("#hroExtra"); ex.textContent = baht(extra); ex.parentElement.classList.toggle("over", extra>0);
  qs("#hroSaveBtn").textContent = hro.cash ? "บันทึก (รับเงินสด)" : Object.keys(hro.lines).length ? `บันทึกรายการสั่งซื้อ (${n} รายการ)` : "บันทึก (ไม่มีรายการสั่งซื้อ)";
}
qs("#hroItems")?.addEventListener("click", e=>{
  const b = e.target.closest("button[data-act]"); if(!b) return;
  const it = SUB_BY_ID[b.dataset.id], ln = hro.lines[b.dataset.id]; if(!it || !ln) return;
  const act = b.dataset.act;
  if(act==="lvl") ln.level = b.dataset.v;
  else if(act==="size") ln.size = b.dataset.v;
  else if(act==="qty") ln.qty = Math.max(1, Math.min(99, ln.qty + Number(b.dataset.d)));
  else if(act==="col"){ const c = b.dataset.c; ln.colors[c] = Math.max(0, Math.min(99, (ln.colors[c]||0) + Number(b.dataset.d))); if(!ln.colors[c]) delete ln.colors[c]; }
  repaintCard(it.id);
});
qs("#hroItems")?.addEventListener("change", e=>{
  const t = e.target.closest("input[data-act='tog']"); if(!t) return;
  const it = SUB_BY_ID[t.dataset.id];
  if(t.checked) hro.lines[it.id] = { level: it.levels ? defaultLevel() : "", size:"", qty:1, colors:{} };
  else delete hro.lines[it.id];
  repaintCard(it.id);
});
qs("#hroItems")?.addEventListener("input", e=>{
  const w = e.target.closest("input[data-act='waist']"); if(!w) return;
  const ln = hro.lines[w.dataset.id]; if(!ln) return;
  ln.size = w.value; paintOrderTotals();
  const line = w.closest(".so-card").querySelector(".so-line"), it = SUB_BY_ID[w.dataset.id], i = lineInfo(it, ln);
  if(line){ line.classList.toggle("warn", !i.ok); line.innerHTML = i.ok ? `${baht(i.unit)} × ${i.qty} = <b>${baht(i.total)}</b>` : "เลือกรายละเอียดให้ครบเพื่อคิดราคา"; }
});
qs("#hroSaveBtn")?.addEventListener("click", async ()=>{
  const st = hrFind(hro.key); if(!st) return;
  const lines = [];
  for(const it of (hro.cash ? [] : SUB_ITEMS)){
    const ln = hro.lines[it.id]; if(!ln) continue;
    const i = lineInfo(it, ln);
    if(!i.ok){
      const why = it.levels && !ln.level ? "เลือกระดับ" : it.waist ? "ใส่รอบเอว" : it.sizes && !ln.size ? "เลือกไซส์" : it.colors ? "เลือกสีอย่างน้อย 1 สี" : "ตรวจรายละเอียด";
      toast(`${it.name}: ${why}ก่อนครับ (หรือปิดสวิตช์รายการนี้)`); 
      qs(`#hroItems [data-card="${it.id}"]`)?.scrollIntoView({ behavior:"smooth", block:"center" });
      return;
    }
    lines.push({ id:it.id, name:lineName(it, ln), level:ln.level || "", size:lineSizeText(it, ln), qty:i.qty, unit:i.unit, total:i.total });
  }
  qs("#hroSaveBtn").disabled = true;
  showSaving("กำลังบันทึกรายการสั่งซื้อ...");
  const res = await apiPost({ type:"saveSubsidyOrder", term:period.term, level:hr.room, no:st.no, name:st.name, cash:hro.cash, lines });
  qs("#hroSaveBtn").disabled = false;
  if(res.success){
    await loadAll(["hrOrders"]); hideSaving();
    hro.snap = hroSerialize();
    renderHrOrders(); showView("view-hr-orders"); toast(hro.cash ? "บันทึกแล้ว · รับเงินสด ✓" : "บันทึกรายการสั่งซื้อแล้ว ✓");
  } else { hideSaving(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});
qs("#hroBack")?.addEventListener("click", async ()=>{
  if(hroDirty() && !(await confirmDialog({ title:"ยังไม่ได้บันทึก", icon:"📝", danger:true, message:"รายการสั่งซื้อที่แก้ไว้ยังไม่ได้กดบันทึก\nถ้าออกตอนนี้จะหายไป", okText:"ออกโดยไม่บันทึก", cancelText:"อยู่ต่อ" }))) return;
  hro.snap = hroSerialize(); showView("view-hr-orders");
});

/* ---------- สรุปรวมทั้งห้อง ---------- */
const hrs = { tab:"table" };
function openHrSummary(){
  exitFocusMode();
  renderPeriodBars(); setHrsTab(hrs.tab);
  showView("view-hr-summary");
}
function setHrsTab(t){
  hrs.tab = t;
  qsa("#hrsTabs [data-t]").forEach(b=> b.classList.toggle("on", b.dataset.t===t));
  qs("#hrsPaneTable").style.display = t==="table" ? "" : "none";
  qs("#hrsPaneTotal").style.display = t==="total" ? "" : "none";
  renderHrSummary();
}
qs("#hrsTabs")?.addEventListener("click", e=>{ const b = e.target.closest("[data-t]"); if(b) setHrsTab(b.dataset.t); });
qs("#hrsBack")?.addEventListener("click", ()=>{ renderHrOrders(); showView("view-hr-orders"); });

/* ข้อความในช่องของแต่ละรายการ */
function cellParts(it, r){
  const size = String(r["ขนาด/ตัวเลือก"] ?? "").trim(), lvl = String(r["ระดับ"]||"").trim(), qty = Number(r["จำนวน"])||0;
  const main = it.colors ? size.replace(/, /g, " · ") : it.waist ? `เอว ${size}″` : size;
  return { main, sub: [lvl, `×${qty}`].filter(Boolean).join(" "), total: Number(r["รวม"])||0 };
}
/* โบว์: "รับแล้ว" เก็บแยกสีเป็นข้อความ "ขาว×1, ดำ×2" · ถ้าเป็นเลขล้วน (ข้อมูลเก่าไม่ระบุสี) → ให้รับไปสักสีก่อน (กระจายไปตามสีที่สั่งตามลำดับ) แล้วค่อยเข้าไปแก้เอง */
const BOW_HEX = { "ขาว":"#FFFFFF", "ดำ":"#23252B", "น้ำเงิน":"#2453D6", "น้ำตาล":"#8A5A2B" };
const bowDot = c => `<i class="cdot" style="--cc:${BOW_HEX[c] || "#ccc"}"></i>`;
function parseColorQty(str){
  const o = {};
  String(str ?? "").split(",").forEach(p=>{ const m = p.trim().match(/^(.+?)×\s*(\d+)$/); if(m){ const k = m[1].trim(); o[k] = (o[k]||0) + Number(m[2]); } });
  return o;
}
function bowRcvMap(r){
  const ord = parseColorQty(r["ขนาด/ตัวเลือก"]), raw = String(r["รับแล้ว"] ?? "").trim(), out = {};
  BOW_COLORS.forEach(c=> out[c] = 0);
  if(raw.indexOf("×") >= 0){
    const g = parseColorQty(raw);
    BOW_COLORS.forEach(c=>{ out[c] = Math.min(ord[c]||0, g[c]||0); });
    return { map:out, legacy:false };
  }
  let left = Math.max(0, Math.round(Number(raw)||0)); const legacy = left > 0;
  BOW_COLORS.forEach(c=>{ const take = Math.min(ord[c]||0, left); out[c] = take; left -= take; });
  return { map:out, legacy };
}
const bowStr = got => BOW_COLORS.filter(c=>got[c]>0).map(c=>`${c}×${got[c]}`).join(", ");
const bowSum = got => BOW_COLORS.reduce((a,c)=> a + (got[c]||0), 0);
function bowCellHtml(r){
  const ord = parseColorQty(r["ขนาด/ตัวเลือก"]), g = bowRcvMap(r).map;
  return `<div class="bw-list">` + BOW_COLORS.filter(c=>ord[c]>0).map(c=>`<span class="bw ${g[c]>=ord[c] ? "f" : g[c]>0 ? "p" : ""}">${bowDot(c)}${c} ${g[c]>=ord[c] ? "✓" : `${g[c]}/${ord[c]}`}</span>`).join("") + `</div>`;
}
const bowRcvText = r => { const ord = parseColorQty(r["ขนาด/ตัวเลือก"]), g = bowRcvMap(r).map; return BOW_COLORS.filter(c=>ord[c]>0).map(c=>`${c} ${g[c]}/${ord[c]}`).join(", "); };
const rcvOf = r => {   // จำนวนชิ้นที่รับแล้ว (ไม่เกินที่สั่ง)
  const id = String(r["รหัสรายการ"]||"").trim();
  if(SUB_BY_ID[id] && SUB_BY_ID[id].colors) return bowSum(bowRcvMap(r).map);
  return Math.max(0, Math.min(Number(r["จำนวน"])||0, Number(r["รับแล้ว"])||0));
};
function cashCellHtml(d, sub){
  const got = d.cashGot;
  return `<td colspan="${SUB_ITEMS.length}" class="rcv-td cash-td ${got ? "done" : "none"}" data-k="${esc(d.st.key)}" data-id="${CASH_ID}"><div class="cash-cell"><span class="cash-ico">💵</span><div class="cash-tx"><b>รับเป็นเงินสด · ${baht(sub)}</b><u class="rcv-tag">${got ? "✓ รับเงินแล้ว" : "ยังไม่ได้รับเงิน"}</u></div></div></td>`;
}
function summaryData(){
  const sub = subsidyAmount();
  return hrStudents().map(st=>{
    const rows = stOrderRows(st), byId = {};
    rows.forEach(r=>{ byId[String(r["รหัสรายการ"]||"").trim()] = r; });
    const total = rowsTotal(rows);
    return { st, rows, byId, total, extra:extraPay(total, sub), cash:hrIsCash(st), cashGot:hrCashGot(st) };
  });
}
function renderHrSummary(){
  const data = summaryData(), sub = subsidyAmount();
  const cashN = data.filter(d=>d.cash).length;
  qs("#hrsSub").textContent = `${hr.room} · ภาคเรียนที่ ${period.term} · เงินอุดหนุนคนละ ${baht(sub)}${cashN ? ` · รับเงินสด ${cashN} คน (รับเงินแล้ว ${data.filter(d=>d.cashGot).length})` : ""}`;
  if(hrs.tab==="total") return renderHrTotals(data);
  const wrap = qs("#hrsTableWrap");
  if(data.length===0){ wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; return; }
  let thead = `<tr><th class="name-head">ชื่อ</th>` + SUB_ITEMS.map(it=>`<th>${it.ico}<span class="hd-title">${esc(itemShort(it))}</span></th>`).join("") + `<th class="sum">รวม</th><th class="sum">ชำระเพิ่ม</th></tr>`;
  const cnt = {}, money = {}, rcvCnt = {}; let gTotal = 0, gExtra = 0;
  const body = data.map(d=>{
    gTotal += d.total; gExtra += d.extra;
    const cells = d.cash ? cashCellHtml(d, sub) : SUB_ITEMS.map(it=>{
      const r = d.byId[it.id];
      if(!r) return `<td class="sub-none">·</td>`;
      const p = cellParts(it, r), q = Number(r["จำนวน"])||0, got = rcvOf(r);
      cnt[it.id] = (cnt[it.id]||0) + q; money[it.id] = (money[it.id]||0) + p.total; rcvCnt[it.id] = (rcvCnt[it.id]||0) + got;
      const st3 = got>=q && q>0 ? "done" : got>0 ? "part" : "none";
      return `<td class="rcv-td ${st3}" data-k="${esc(d.st.key)}" data-id="${it.id}"><div class="sub-cell">${it.colors ? bowCellHtml(r) : p.main ? `<b>${esc(p.main)}</b>` : ""}<span>${esc(p.sub)}</span><em>${baht(p.total)}</em><u class="rcv-tag">${st3==="done" ? "✓ รับครบ" : st3==="part" ? `รับ ${got}/${q}` : "ยังไม่รับ"}</u></div></td>`;
    }).join("");
    return `<tr><td class="name-cell">${snum(d.st.no)}${esc(d.st.nick || d.st.name)}${d.st.nick ? `<small class="nm-sub">${esc(d.st.name)}</small>` : ""}</td>${cells}
      <td class="sub-total">${d.cash ? `<span class="o-chip cash">💵 เงินสด</span>` : d.rows.length ? baht(d.total) : `<span class="o-chip">ยังไม่สั่ง</span>`}</td>
      <td class="sub-extra ${d.extra>0?"over":""}">${d.cash ? "" : d.rows.length ? (d.extra>0 ? baht(d.extra) : "—") : ""}</td></tr>`;
  }).join("");
  const foot = `<tr><td class="name-cell">รวมทั้งห้อง</td>` + SUB_ITEMS.map(it=> cnt[it.id] ? `<td><div class="sub-cell"><b>${cnt[it.id]} ชิ้น</b><em>${baht(money[it.id])}</em><span>รับแล้ว ${rcvCnt[it.id]||0}/${cnt[it.id]}</span></div></td>` : `<td class="sub-none">·</td>`).join("") +
    `<td class="sub-total">${baht(gTotal)}</td><td class="sub-extra ${gExtra>0?"over":""}">${baht(gExtra)}</td></tr>`;
  wrap.innerHTML = `<div class="hint" style="margin:0 2px 10px;">แตะช่องของแต่ละรายการเพื่อบันทึกว่านักเรียนรับของไปแล้วกี่ชิ้น</div><table class="score-table hr-sum"><thead>${thead}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table>`;
}
/* ---------- บันทึกการรับของ (แตะช่องในตารางสรุป) ---------- */
const rcv = { key:null, id:null, mode:"num", qty:0, n:0, orig:0, ord:{}, got:{}, origStr:"", legacy:false };   // mode: num = ของทั่วไป · color = โบว์แยกสี · cash = รับเงินสด
function paintRcv(){
  const m = rcv.mode;
  qs("#hrRcvPaneNum").style.display = m==="num" ? "" : "none";
  qs("#hrRcvPaneColors").style.display = m==="color" ? "" : "none";
  qs("#hrRcvPaneCash").style.display = m==="cash" ? "" : "none";
  qs("#hrRcvNone").textContent = m==="cash" ? "ยังไม่รับเงิน" : "ยังไม่รับ";
  qs("#hrRcvAll").textContent = m==="cash" ? "✓ รับเงินแล้ว" : "✓ รับครบ";
  if(m==="num"){
    qs("#hrRcvNum").textContent = rcv.n;
    qs("#hrRcvOf").textContent = `จากที่สั่ง ${rcv.qty} ชิ้น`;
    qs("#hrRcvMinus").disabled = rcv.n<=0; qs("#hrRcvPlus").disabled = rcv.n>=rcv.qty;
  } else if(m==="color"){
    qs("#hrRcvColors").innerHTML = BOW_COLORS.filter(c=>rcv.ord[c]>0).map(c=>{
      const n = rcv.got[c]||0, q = rcv.ord[c];
      return `<div class="rcv-col ${n>=q ? "full" : n>0 ? "part" : ""}"><span class="rc-nm">${bowDot(c)}<span><b>${c}</b><small>สั่ง ${q} ชิ้น</small></span></span>
        <div class="rc-step"><button type="button" data-c="${c}" data-d="-1" ${n<=0 ? "disabled" : ""}>−</button><b>${n}</b><button type="button" data-c="${c}" data-d="1" ${n>=q ? "disabled" : ""}>＋</button></div></div>`;
    }).join("");
    qs("#hrRcvSum").textContent = `รับแล้ว ${bowSum(rcv.got)} จากที่สั่ง ${rcv.qty} ชิ้น`;
    qs("#hrRcvLegacy").style.display = rcv.legacy ? "" : "none";
  } else {
    const on = rcv.n > 0;
    qs("#hrRcvCashState").classList.toggle("on", on);
    qs("#hrRcvCashTxt").textContent = on ? "รับเงินสดแล้ว ✓" : "ยังไม่ได้รับเงิน";
  }
}
function openHrRcv(key, id){
  const st = hrFind(key); if(!st) return;
  rcv.key = key; rcv.id = id; rcv.legacy = false;
  if(id === CASH_ID){
    rcv.mode = "cash"; rcv.qty = 1; rcv.orig = rcv.n = hrCashGot(st) ? 1 : 0;
    qs("#hrRcvTitle").textContent = "💵 รับเงินสด";
    qs("#hrRcvWho").textContent = `${st.nick || st.name} · เงินอุดหนุน ${baht(subsidyAmount())}`;
  } else {
    const it = SUB_BY_ID[id]; if(!it) return;
    const r = hrOrderRows(st).find(x=> String(x["รหัสรายการ"]||"").trim()===id); if(!r) return;
    rcv.qty = Number(r["จำนวน"])||0;
    if(it.colors){
      const o = bowRcvMap(r);
      rcv.mode = "color"; rcv.ord = parseColorQty(r["ขนาด/ตัวเลือก"]); rcv.got = { ...o.map }; rcv.legacy = o.legacy;
      rcv.origStr = o.legacy ? "\u0000legacy" : bowStr(rcv.got);   // ข้อมูลเก่าไม่ระบุสี → ถือว่าเปลี่ยนเสมอ เพื่อให้กดบันทึกแล้วเก็บเป็นรูปแบบแยกสี
      qs("#hrRcvWho").textContent = `${st.nick || st.name} · สั่ง ${rcv.qty} ชิ้น`;
    } else {
      const p = cellParts(it, r);
      rcv.mode = "num"; rcv.orig = rcv.n = rcvOf(r);
      qs("#hrRcvWho").textContent = `${st.nick || st.name}${p.main ? " · " + p.main : ""} · สั่ง ${rcv.qty} ชิ้น`;
    }
    qs("#hrRcvTitle").textContent = `${it.ico} ${r["รายการ"] || it.name}`;
  }
  paintRcv();
  qs("#modalHrRcv").classList.add("active");
}
const closeHrRcv = () => qs("#modalHrRcv").classList.remove("active");
qsa("#modalHrRcv [data-close]").forEach(b=> b.addEventListener("click", closeHrRcv));
qs("#modalHrRcv")?.addEventListener("click", e=>{ if(e.target.id==="modalHrRcv") closeHrRcv(); });
qs("#hrRcvMinus")?.addEventListener("click", ()=>{ rcv.n = Math.max(0, rcv.n-1); paintRcv(); });
qs("#hrRcvPlus")?.addEventListener("click", ()=>{ rcv.n = Math.min(rcv.qty, rcv.n+1); paintRcv(); });
qs("#hrRcvColors")?.addEventListener("click", e=>{
  const b = e.target.closest("button[data-c]"); if(!b || b.disabled) return;
  const c = b.dataset.c, d = Number(b.dataset.d);
  rcv.got[c] = Math.max(0, Math.min(rcv.ord[c]||0, (rcv.got[c]||0) + d)); paintRcv();
});
qs("#hrRcvCashState")?.addEventListener("click", ()=>{ rcv.n = rcv.n>0 ? 0 : 1; paintRcv(); });
qs("#hrRcvNone")?.addEventListener("click", ()=>{ if(rcv.mode==="color") rcv.got = {}; else rcv.n = 0; paintRcv(); });
qs("#hrRcvAll")?.addEventListener("click", ()=>{ if(rcv.mode==="color") rcv.got = { ...rcv.ord }; else rcv.n = rcv.qty; paintRcv(); });
qs("#hrRcvOk")?.addEventListener("click", async ()=>{
  const st = hrFind(rcv.key); if(!st){ closeHrRcv(); return; }
  const mode = rcv.mode, id = rcv.id;
  const payload = mode==="color" ? bowStr(rcv.got) : rcv.n;
  const changed = mode==="color" ? payload !== rcv.origStr : rcv.n !== rcv.orig;
  if(!changed){ closeHrRcv(); return; }
  closeHrRcv(); showSaving(mode==="cash" ? "กำลังบันทึกการรับเงิน..." : "กำลังบันทึกการรับของ...");
  const res = await apiPost({ type:"saveSubsidyReceived", term:period.term, level:hr.room, no:st.no, name:st.name, id, received:payload });
  hideSaving();
  if(res.success){
    const r = id===CASH_ID ? hrCashRow(st) : hrOrderRows(st).find(x=> String(x["รหัสรายการ"]||"").trim()===id);
    if(r) r["รับแล้ว"] = res.received ?? payload;
    renderHrSummary(); toast(mode==="cash" ? "บันทึกการรับเงินแล้ว ✓" : "บันทึกการรับของแล้ว ✓");
  } else toast(res.message || "บันทึกไม่สำเร็จ");
});
qs("#hrsTableWrap")?.addEventListener("click", e=>{ const td = e.target.closest("td[data-id]"); if(td) openHrRcv(td.dataset.k, td.dataset.id); });

/* ยอดสั่งรวมแยกตามรายการ/ไซส์ — เอาไว้สั่งของจากร้าน */
function renderHrTotals(data){
  const box = qs("#hrsPaneTotal");
  const groups = SUB_ITEMS.map(it=>{
    const map = new Map();
    data.forEach(d=>{
      const r = d.byId[it.id]; if(!r) return;
      const lvl = String(r["ระดับ"]||"").trim(), size = String(r["ขนาด/ตัวเลือก"] ?? "").trim(), qty = Number(r["จำนวน"])||0;
      const add = (label, n, sortKey)=>{ const o = map.get(label) || { n:0, sortKey }; o.n += n; map.set(label, o); };
      if(it.colors){ size.split(",").forEach(p=>{ const m = p.trim().match(/^(.+?)×\s*(\d+)$/); if(m) add(m[1].trim(), Number(m[2]), BOW_COLORS.indexOf(m[1].trim())); }); }
      else {
        const label = [lvl, it.waist ? (size ? `เอว ${size}″` : "") : size].filter(Boolean).join(" · ") || "ทั้งหมด";
        const idx = it.sizes ? it.sizes.indexOf(size) : 0;
        add(label, qty, (it.levels ? it.levels.indexOf(lvl)*100 : 0) + (idx<0 ? 99 : idx) + (it.waist ? Number(size)||0 : 0));
      }
    });
    if(!map.size) return null;
    const items = [...map.entries()].sort((a,b)=> a[1].sortKey - b[1].sortKey);
    const pieces = items.reduce((s,[,o])=>s+o.n, 0);
    const money = data.reduce((s,d)=> s + (d.byId[it.id] ? Number(d.byId[it.id]["รวม"])||0 : 0), 0);
    return `<div class="tot-card"><div class="tot-head"><span class="so-ico">${it.ico}</span><b>${esc(it.name)}</b><span class="tot-sum">${pieces} ชิ้น · ${baht(money)}</span></div>
      <div class="tot-chips">${items.map(([label,o])=>`<span class="tot-chip">${esc(label)} <b>×${o.n}</b></span>`).join("")}</div></div>`;
  }).filter(Boolean);
  box.innerHTML = groups.length ? groups.join("") : `<div class="empty-note">ยังไม่มีใครสั่งอะไรในภาคเรียนนี้</div>`;
}
/* ดาวน์โหลด CSV (เปิดใน Excel / Google Sheet ได้ ภาษาไทยไม่เพี้ยน) */
qs("#hrsCsv")?.addEventListener("click", ()=>{
  const data = summaryData(), sub = subsidyAmount();
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["เลขที่", "ชื่อ-สกุล", "ชื่อเล่น", ...SUB_ITEMS.map(i=>i.name), "รวม", "เงินอุดหนุน", "ชำระเพิ่ม", "วิธีรับ"];
  const lines = [head.map(q).join(",")];
  data.forEach(d=>{
    const cells = SUB_ITEMS.map(it=>{ const r = d.byId[it.id]; if(!r) return ""; const p = cellParts(it, r); return [p.main, p.sub, baht(p.total), (it.colors ? `รับ ${bowRcvText(r)}` : `รับ ${rcvOf(r)}/${Number(r["จำนวน"])||0}`)].filter(Boolean).join(" "); });
    lines.push([d.st.no, d.st.name, d.st.nick, ...cells, d.cash ? "" : d.total, d.cash ? "" : sub, d.cash ? "" : d.extra, d.cash ? (d.cashGot ? "เงินสด (รับเงินแล้ว)" : "เงินสด (ยังไม่รับเงิน)") : "สั่งของ"].map(q).join(","));
  });
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type:"text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `เงินอุดหนุน_${hr.room.replace(/[\\/:*?"<>|]/g,"-")}_ภาค${period.term}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
});

/* ================= ตารางเรียนนักเรียน (ลากวางวิชาลงช่อง) =================
   - วิชาคณิต (M..) มาจากชีท Config เหมือนเดิม · วิชาอื่นๆ (T..) เพิ่ม/ลด/แก้ไขได้ เก็บในชีท Config แถว ID = T1, T2, ...
   - ตารางเก็บในชีท Setup ชนิด hrTable (1 แถว = ภาคเรียน + ห้อง)  ช่อง = { "วัน-คาบ": ID วิชา }  วัน 1-5 = จ-ศ · คาบ 1-6
   - หน้าลงคะแนน/เช็คชื่อยังใช้เฉพาะวิชา M.. (วิชา T.. ถูกตัดออกจาก type=config ที่ฝั่ง Apps Script แล้ว) */
const TT_PARTS = ["hrTable", "hrSubjects"];
const TT_DAYS = [["1","จันทร์","จ"],["2","อังคาร","อ"],["3","พุธ","พ"],["4","พฤหัสบดี","พฤ"],["5","ศุกร์","ศ"]];
const TT_PERIODS = [
  { n:1, from:"8.25",  to:"9.25"  },
  { n:2, from:"9.25",  to:"10.25" },
  { n:3, from:"10.45", to:"11.45" },
  { n:4, from:"11.45", to:"12.35" },
  { n:5, from:"13.20", to:"14.20" },
  { n:6, from:"14.40", to:"15.30" }
];
const TT_BREAKS = { 2:"☕ พัก 20 นาที", 4:"🍱 พักเที่ยง 45 นาที" };   // แถวพักที่แทรกหลังคาบนั้น
const TT_SUGGEST = ["ภาษาไทย","ภาษาอังกฤษ","วิทยาศาสตร์","สังคมศึกษา","พลศึกษา","ศิลปะ","ดนตรี","การงานอาชีพ","คอมพิวเตอร์","ภาษาจีน","แนะแนว","ลูกเสือ","ชุมนุม","โฮมรูม"];
const TT_KEY_RE = /^[1-5]-[1-6]$/;
const hrt = { slots:{}, snap:"", sel:null, manage:false, curSub:null };

const hrtSerialize = () => JSON.stringify(Object.keys(hrt.slots).sort().map(k=>[k, hrt.slots[k]]));
const hrtDirty = () => qs("#view-hr-table").classList.contains("active") && hrtSerialize() !== hrt.snap;

/* วิชาคณิตของห้องนี้ (จาก Config) — ใช้ ID (M1, M2, ...) เป็นตัวอ้างอิง ถ้าแถวไหนยังไม่มี ID ใช้ชื่อวิชาแทน */
function hrtMathSubjects(){
  const rows = state.config.filter(c=>{ const n = String(rget(c, "รายวิชา") ?? "").trim(); return n && !isHomeroomName(n); });
  const lv = c => String(rget(c, "ระดับชั้น") ?? "").trim();
  let use = rows.filter(c=> lv(c)==="" || sameLv(lv(c), hr.room));
  if(!use.length) use = rows;
  const map = new Map();
  use.forEach(c=>{
    const name = String(rget(c, "รายวิชา")).trim(), idRaw = String(rget(c, "ID") ?? "").trim();
    const id = idRaw || name;
    if(!map.has(id)) map.set(id, { id, name, short:"", code:String(rget(c, "รหัสวิชา") ?? "").trim(), kind:"M" });
  });
  return [...map.values()];
}
const hrtOtherSubjects = () => state.hrSubjects.map(s=>({ id:String(s.id), name:String(s.name||""), short:String(s.short||""), code:"", kind:"T" }));
function hrtLookup(id){
  const all = [...hrtMathSubjects(), ...hrtOtherSubjects()];
  return all.find(s=>s.id===id) || { id, name:"(วิชาที่ถูกลบแล้ว)", short:"?", code:"", kind:"X" };
}
const hrtLabel = s => s.short || s.name;
/* สีวิชา: สุ่มเฉดสีให้แต่ละวิชา โดยเลือกเฉดที่ห่างจากวิชาอื่นมากที่สุด (ไม่ซ้ำ/ไม่ใกล้กัน) แล้วจำไว้ในเครื่อง · กด 🎲 เพื่อสุ่มใหม่ */
const TT_COLOR_KEY = "kc_tt_colors";
let ttHue = {}; try{ ttHue = JSON.parse(localStorage.getItem(TT_COLOR_KEY)) || {}; }catch(e){ ttHue = {}; }
const ttSaveHue = () => { try{ localStorage.setItem(TT_COLOR_KEY, JSON.stringify(ttHue)); }catch(e){} };
const ttDist = (a, b) => { const x = Math.abs(a - b) % 360; return Math.min(x, 360 - x); };
function hrtHue(id){
  if(ttHue[id] == null){
    const used = Object.values(ttHue);
    let best = Math.random() * 360, bd = -1;
    for(let i=0; i<60; i++){
      const h = Math.random() * 360, d = used.length ? Math.min(...used.map(u=>ttDist(u, h))) : 360;
      if(d > bd){ bd = d; best = h; }
    }
    ttHue[id] = Math.round(best); ttSaveHue();
  }
  return ttHue[id];
}
function hrtColor(s){
  if(s.kind === "X") return { cls:"tt-x0", st:"" };
  const h = hrtHue(s.id);
  return { cls:"", st:`--tb:hsl(${h},80%,85%);--tf:hsl(${h},70%,20%)` };
}
function hrtShuffleColors(){
  const ids = [...hrtMathSubjects(), ...hrtOtherSubjects()].map(x=>x.id).sort(()=>Math.random() - .5);
  ttHue = {}; ids.forEach(id=>hrtHue(id)); ttSaveHue();
}

function hrtFromState(){
  const r = state.hrTable.find(x=> sameStr(rget(x, "ภาคเรียนที่"), period.term) && sameLv(rget(x, "ระดับชั้น"), hr.room));
  let src = r ? rget(r, "ช่อง") : null;
  if(typeof src === "string"){ try{ src = JSON.parse(src); }catch(e){ src = null; } }
  const out = {};
  if(src && typeof src === "object") Object.keys(src).forEach(k=>{ const v = String(src[k] ?? "").trim(); if(TT_KEY_RE.test(k) && v) out[k] = v; });
  return out;
}

async function openHrTable(){
  exitFocusMode();
  if(!hr.room){ toast("ยังไม่ได้เลือกห้องประจำชั้น"); return; }
  if(TT_PARTS.some(k=>!loadedParts.has(k))){ showSaving("กำลังโหลดตารางเรียน..."); await ensureLoaded(TT_PARTS); hideSaving(); }
  hrt.slots = hrtFromState(); hrt.snap = hrtSerialize(); hrt.sel = null; hrt.manage = false;
  renderPeriodBars(); renderHrTable();
  showView("view-hr-table");
}

/* ---------- วาด ---------- */
function hrtChip(s){
  const c = hrtColor(s), on = hrt.sel===s.id;
  return `<div class="tt-chip ${c.cls}${on ? " sel" : ""}${hrt.manage && s.kind==="T" ? " edit" : ""}" data-id="${esc(s.id)}" style="${c.st}"><span>${esc(hrtLabel(s))}</span>${hrt.manage && s.kind==="T" ? `<i>✏️</i>` : ""}</div>`;
}
function renderHrtPalette(){
  const math = hrtMathSubjects(), other = hrtOtherSubjects();
  qs("#hrtPal").innerHTML =
    `<div class="tt-grp">วิชาคณิต</div>` + (math.length ? math.map(hrtChip).join("") : `<span class="tt-none">ยังไม่มีวิชาใน Config</span>`) +
    `<div class="tt-grp">วิชาอื่นๆ${hrt.manage ? " · แตะวิชาเพื่อแก้ไข/ลบ" : ""}</div>` + (other.length ? other.map(hrtChip).join("") : `<span class="tt-none">ยังไม่มี — กด “＋ เพิ่มวิชา” ด้านล่าง</span>`);
  const eb = qs("#hrtEditSub"); if(eb){ eb.textContent = hrt.manage ? "✓ เสร็จ" : "✏️ แก้ไขวิชา"; eb.classList.toggle("on", hrt.manage); }
}
function renderHrtGrid(){
  const brk = n => !!TT_BREAKS[n];
  let h = `<table class="tt-table"><thead><tr><th class="tt-corner"></th>`;
  TT_PERIODS.forEach(p=>{
    h += `<th class="tt-ph"><b>คาบ ${p.n}</b><small>${p.from}<br>${p.to}</small></th>`;
    if(brk(p.n)) h += `<th class="tt-bh"></th>`;
  });
  h += `</tr></thead><tbody>`;
  TT_DAYS.forEach((d, di)=>{
    h += `<tr><th class="tt-dh"><span class="tt-dfull">${d[1]}</span><span class="tt-dshort">${d[2]}</span></th>`;
    TT_PERIODS.forEach(p=>{
      const k = `${d[0]}-${p.n}`, id = hrt.slots[k];
      if(!id) h += `<td class="tt-cell" data-k="${k}"></td>`;
      else {
        const s = hrtLookup(id), c = hrtColor(s);
        h += `<td class="tt-cell has" data-k="${k}"><div class="tt-it ${c.cls}${hrt.sel===id ? " sel" : ""}" data-k="${k}" data-id="${esc(id)}" style="${c.st}" title="${esc(s.name)}"><span>${esc(hrtLabel(s))}</span><button type="button" class="tt-rm" data-x="${k}" aria-label="ลบออกจากช่อง">×</button></div></td>`;
      }
      if(brk(p.n) && di===0) h += `<td class="tt-break" rowspan="${TT_DAYS.length}"><span>${TT_BREAKS[p.n].replace(/^\S+\s/, "")}</span></td>`;
    });
    h += `</tr>`;
  });
  qs("#hrtWrap").innerHTML = h + `</tbody></table>`;
}
function hrtUpdateBar(){
  const n = Object.keys(hrt.slots).length, dirty = hrtSerialize() !== hrt.snap;
  qs("#hrtInfo").textContent = `จัดแล้ว ${n}/${TT_DAYS.length * TT_PERIODS.length} คาบ` + (hrt.sel ? ` · เลือก: ${hrtLabel(hrtLookup(hrt.sel))} (แตะช่องเพื่อวาง)` : "");
  const b = qs("#hrtSaveBtn"); b.disabled = !dirty; b.textContent = dirty ? "บันทึกตารางเรียน" : "บันทึกแล้ว ✓";
}
function renderHrTable(){
  qs("#hrtSub").textContent = `${hr.room} · ภาคเรียนที่ ${period.term}`;
  renderHrtPalette(); renderHrtGrid(); hrtUpdateBar();
}
function hrtRefresh(){ renderHrtPalette(); renderHrtGrid(); hrtUpdateBar(); }

/* ---------- วาง / ย้าย / ลบ ---------- */
function hrtPlace(k, id){ if(TT_KEY_RE.test(k) && id){ hrt.slots[k] = id; } }
function hrtMove(from, to){
  if(from===to) return;
  const a = hrt.slots[from], b = hrt.slots[to];
  if(!a) return;
  hrt.slots[to] = a;
  if(b) hrt.slots[from] = b; else delete hrt.slots[from];   // ช่องปลายทางมีวิชาอยู่แล้ว = สลับกัน
}

/* ---------- ลากวาง (Pointer Events: ใช้ได้ทั้งเมาส์และนิ้วบนมือถือ) ---------- */
let hrtDrag = null;
function hrtTargetAt(x, y){
  const el = document.elementFromPoint(x, y); if(!el) return null;
  const cell = el.closest("#view-hr-table .tt-cell"); if(cell) return { type:"cell", el:cell, k:cell.dataset.k };
  const pal = el.closest("#view-hr-table .tt-palbox"); if(pal) return { type:"pal", el:pal };
  return null;
}
function hrtDragEnd(){
  if(!hrtDrag) return;
  if(hrtDrag.ghost) hrtDrag.ghost.remove();
  if(hrtDrag.src) hrtDrag.src.classList.remove("tt-src");
  qsa(".tt-over").forEach(e=>e.classList.remove("tt-over"));
  document.body.classList.remove("tt-dragging");
  hrtDrag = null;
}
document.addEventListener("pointerdown", e=>{
  if(!qs("#view-hr-table").classList.contains("active")) return;
  if(e.pointerType==="mouse" && e.button!==0) return;
  if(e.target.closest("[data-x]")) return;
  const src = e.target.closest("#view-hr-table .tt-chip, #view-hr-table .tt-it"); if(!src) return;
  if(src.classList.contains("edit")) return;   // โหมดแก้ไขวิชา: แตะเพื่อแก้ (ไม่ลาก)
  hrtDrag = { src, id:src.dataset.id, from:src.classList.contains("tt-it") ? src.dataset.k : null, sx:e.clientX, sy:e.clientY, started:false, ghost:null, pid:e.pointerId };
});
document.addEventListener("pointermove", e=>{
  const d = hrtDrag; if(!d || e.pointerId!==d.pid) return;
  if(!d.started){
    if(Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 7) return;
    d.started = true;
    const s = hrtLookup(d.id), c = hrtColor(s);
    const g = document.createElement("div");
    g.className = `tt-ghost ${c.cls}`; g.style.cssText = c.st; g.textContent = hrtLabel(s);
    document.body.appendChild(g); d.ghost = g;
    d.src.classList.add("tt-src"); document.body.classList.add("tt-dragging");
  }
  e.preventDefault();
  d.ghost.style.left = e.clientX + "px"; d.ghost.style.top = e.clientY + "px";
  qsa(".tt-over").forEach(x=>x.classList.remove("tt-over"));
  const t = hrtTargetAt(e.clientX, e.clientY);
  if(t && (t.type==="cell" || d.from)) t.el.classList.add("tt-over");   // กล่องวิชาเป็นที่ทิ้งได้เฉพาะตอนลากออกจากช่อง (= ลบ)
  const edge = 70;   // ลากใกล้ขอบจอ → เลื่อนหน้าตาม
  if(e.clientY < edge) window.scrollBy(0, -14); else if(e.clientY > innerHeight - edge) window.scrollBy(0, 14);
}, { passive:false });
document.addEventListener("pointerup", e=>{
  const d = hrtDrag; if(!d || e.pointerId!==d.pid) return;
  if(!d.started){ hrtDrag = null; hrtTap(d); return; }
  const t = hrtTargetAt(e.clientX, e.clientY);
  hrtDragEnd();
  if(!t) return;
  if(t.type==="cell"){ if(d.from) hrtMove(d.from, t.k); else hrtPlace(t.k, d.id); hrtRefresh(); }
  else if(t.type==="pal" && d.from){ delete hrt.slots[d.from]; hrtRefresh(); }   // ลากกลับกล่องวิชา = ลบออกจากช่อง
});
document.addEventListener("pointercancel", ()=> hrtDragEnd());
/* กันเมนูค้างนิ้ว/ลากรูปของเบราว์เซอร์รบกวนตอนลาก */
document.addEventListener("contextmenu", e=>{ if(hrtDrag && hrtDrag.started) e.preventDefault(); });
document.addEventListener("dragstart", e=>{ if(e.target.closest && e.target.closest("#view-hr-table")) e.preventDefault(); });

/* แตะ (ไม่ได้ลาก) : แตะวิชา → เลือก แล้วแตะช่องเพื่อวาง · โหมดแก้ไขวิชา → เปิดหน้าต่างแก้ */
function hrtTap(d){
  if(d.from){   // แตะวิชาที่อยู่ในช่อง
    if(hrt.sel && hrt.sel!==d.id){ hrt.slots[d.from] = hrt.sel; }   // มีวิชาที่เลือกไว้ → แทนที่
    else hrt.sel = (hrt.sel===d.id) ? null : d.id;                   // ไม่มี → เลือกวิชานี้ไว้ไปวางช่องอื่นต่อ
  } else hrt.sel = (hrt.sel===d.id) ? null : d.id;
  hrtRefresh();
}
qs("#view-hr-table")?.addEventListener("click", e=>{
  const x = e.target.closest("[data-x]");
  if(x){ delete hrt.slots[x.dataset.x]; hrtRefresh(); return; }
  const chip = e.target.closest(".tt-chip.edit");
  if(chip){ openHrtSub(chip.dataset.id); return; }
  if(e.target.closest(".tt-it, .tt-chip")) return;   // จัดการใน pointerup แล้ว
  const cell = e.target.closest(".tt-cell");
  if(cell && hrt.sel){ hrtPlace(cell.dataset.k, hrt.sel); hrtRefresh(); }
});

/* ---------- วิชาอื่นๆ : เพิ่ม / แก้ไข / ลบ ---------- */
function openHrtSub(id){
  const cur = id ? state.hrSubjects.find(s=>String(s.id)===String(id)) : null;
  hrt.curSub = cur ? String(cur.id) : null;
  qs("#hrtSubTitle").textContent = cur ? "แก้ไขวิชา" : "เพิ่มวิชาอื่นๆ";
  qs("#hrtSubName").value = cur ? cur.name : "";
  qs("#hrtSubShort").value = cur ? (cur.short || "") : "";
  const have = new Set(state.hrSubjects.map(s=>String(s.name).trim().toLowerCase()));
  const sug = cur ? [] : TT_SUGGEST.filter(n=>!have.has(n.toLowerCase()));
  qs("#hrtSubSuggest").style.display = sug.length ? "" : "none";
  qs("#hrtSubSuggest").innerHTML = sug.map(n=>`<button type="button" class="so-chip">${esc(n)}</button>`).join("");
  qs("#hrtSubTools").style.display = cur ? "" : "none";
  qs("#hrtSubOk").textContent = cur ? "บันทึก" : "เพิ่มวิชา";
  qs("#modalHrtSub").classList.add("active");
  setTimeout(()=> qs("#hrtSubName").focus(), 300);
}
const closeHrtSub = () => qs("#modalHrtSub").classList.remove("active");
qsa("#modalHrtSub [data-close]").forEach(b=> b.addEventListener("click", closeHrtSub));
qs("#modalHrtSub")?.addEventListener("click", e=>{ if(e.target.id==="modalHrtSub") closeHrtSub(); });
qs("#hrtSubSuggest")?.addEventListener("click", e=>{ const b = e.target.closest("button"); if(b) qs("#hrtSubName").value = b.textContent; });
qs("#hrtAddSub")?.addEventListener("click", ()=> openHrtSub(null));
qs("#hrtShuffle")?.addEventListener("click", ()=>{ hrtShuffleColors(); hrtRefresh(); toast("สุ่มสีวิชาใหม่แล้ว 🎲"); });
qs("#hrtEditSub")?.addEventListener("click", ()=>{ hrt.manage = !hrt.manage; renderHrtPalette(); });
qs("#hrtSubOk")?.addEventListener("click", async ()=>{
  const name = qs("#hrtSubName").value.trim().replace(/\s+/g, " "), short = qs("#hrtSubShort").value.trim();
  if(!name){ toast("ใส่ชื่อวิชาก่อนครับ"); return; }
  if(state.hrSubjects.some(s=> String(s.id)!==hrt.curSub && String(s.name).trim().toLowerCase()===name.toLowerCase())){ toast("มีวิชาชื่อนี้อยู่แล้ว"); return; }
  closeHrtSub(); showSaving("กำลังบันทึกวิชา...");
  const res = await apiPost({ type:"saveTtSubject", id:hrt.curSub || "", name, short });
  hideSaving();
  if(!res.success){ toast(res.message || "บันทึกวิชาไม่สำเร็จ"); return; }
  const row = state.hrSubjects.find(s=>String(s.id)===String(res.id));
  if(row){ row.name = name; row.short = short; } else state.hrSubjects.push({ id:res.id, name, short });
  state.hrSubjects.sort((a,b)=> (parseInt(String(a.id).slice(1),10)||0) - (parseInt(String(b.id).slice(1),10)||0));
  hrtRefresh(); toast(res.message || "บันทึกวิชาแล้ว ✓");
});
qs("#hrtSubDel")?.addEventListener("click", async ()=>{
  const s = state.hrSubjects.find(x=>String(x.id)===hrt.curSub); if(!s) return;
  closeHrtSub();
  const ok = await confirmDialog({ title:"ลบวิชา?", icon:"🗑️", danger:true, message:`ลบวิชา "${s.name}" ออกจากรายการวิชา\nช่องที่ใช้วิชานี้ในตารางห้องนี้จะถูกเอาออกด้วย\n(ตารางของห้อง/ภาคเรียนอื่นที่ใช้วิชานี้จะแสดงเป็น "วิชาที่ถูกลบแล้ว")`, okText:"ลบวิชา", cancelText:"ไม่ลบ" });
  if(!ok) return;
  showSaving("กำลังลบวิชา...");
  const res = await apiPost({ type:"deleteTtSubject", id:s.id });
  hideSaving();
  if(!res.success){ toast(res.message || "ลบวิชาไม่สำเร็จ"); return; }
  state.hrSubjects = state.hrSubjects.filter(x=>String(x.id)!==String(s.id));
  Object.keys(hrt.slots).forEach(k=>{ if(hrt.slots[k]===String(s.id)) delete hrt.slots[k]; });
  if(hrt.sel===String(s.id)) hrt.sel = null;
  hrtRefresh(); toast("ลบวิชาแล้ว (ช่องที่ใช้วิชานี้ต้องกดบันทึกตารางด้วย)");
});

/* ---------- บันทึก / ล้าง / พิมพ์ / กลับ ---------- */
qs("#hrtSaveBtn")?.addEventListener("click", async ()=>{
  const slots = { ...hrt.slots };
  qs("#hrtSaveBtn").disabled = true;
  showSaving("กำลังบันทึกตารางเรียน...");
  const res = await apiPost({ type:"saveHomeroomTable", term:period.term, level:hr.room, slots });
  hideSaving();
  if(res.success){
    state.hrTable = state.hrTable.filter(r=> !(sameStr(rget(r, "ภาคเรียนที่"), period.term) && sameLv(rget(r, "ระดับชั้น"), hr.room)));
    if(Object.keys(slots).length) state.hrTable.push({ "ภาคเรียนที่":String(period.term), "ระดับชั้น":hr.room, "ช่อง":slots });
    hrt.snap = hrtSerialize(); hrtUpdateBar(); toast("บันทึกตารางเรียนแล้ว ✓");
  } else { hrtUpdateBar(); toast(res.message || "บันทึกไม่สำเร็จ"); }
});
qs("#hrtClear")?.addEventListener("click", async ()=>{
  if(!Object.keys(hrt.slots).length){ toast("ตารางยังว่างอยู่แล้ว"); return; }
  const ok = await confirmDialog({ title:"ล้างตารางเรียน?", icon:"🧹", danger:true, message:"เอาวิชาออกจากทุกช่องในตารางนี้\n(ยังไม่ลบจริงในชีทจนกว่าจะกดบันทึก)", okText:"ล้างตาราง", cancelText:"ไม่ล้าง" });
  if(!ok) return;
  hrt.slots = {}; hrt.sel = null; hrtRefresh();
});
qs("#hrtBack")?.addEventListener("click", async ()=>{
  if(hrtDirty() && !(await confirmDialog({ title:"ยังไม่ได้บันทึก", icon:"📝", danger:true, message:"มีการจัดตารางที่ยังไม่ได้กดบันทึก\nถ้าออกตอนนี้จะหายไป", okText:"ออกโดยไม่บันทึก", cancelText:"อยู่ต่อ" }))) return;
  hrt.snap = hrtSerialize(); hrt.manage = false; showView("view-homeroom");
});
qs("#hrGoTable")?.addEventListener("click", openHrTable);
qs("#hrtPrint")?.addEventListener("click", ()=>{
  if(!Object.keys(hrt.slots).length){ toast("ตารางยังว่างอยู่ — จัดตารางก่อนพิมพ์ครับ"); return; }
  const now = new Date(), yearBE = now.getFullYear() + 543 + (now.getMonth() < 4 ? -1 : 0);
  let head = `<tr><th></th>`;
  TT_PERIODS.forEach(p=>{
    head += `<th>คาบ ${p.n}<br><small>${p.from}–${p.to}</small></th>`;
    if(TT_BREAKS[p.n]) head += `<th class="brk"></th>`;
  });
  head += `</tr>`;
  let rows = "";
  TT_DAYS.forEach((d, di)=>{
    rows += `<tr><th>${d[1]}</th>`;
    TT_PERIODS.forEach(p=>{
      const id = hrt.slots[`${d[0]}-${p.n}`];
      rows += `<td>${id ? esc(hrtLabel(hrtLookup(id))) : ""}</td>`;
      if(TT_BREAKS[p.n] && di===0) rows += `<td class="brk" rowspan="${TT_DAYS.length}"><span>${TT_BREAKS[p.n].replace(/^\S+\s/, "")}</span></td>`;
    });
    rows += `</tr>`;
  });
  const html = `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><title>ตารางเรียน ${esc(hr.room)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet">
<style>
  @page{ size:A4 landscape; margin:12mm; }
  *{ box-sizing:border-box; }
  body{ margin:0; font-family:'TH Sarabun New','THSarabunNew','TH SarabunPSK','TH Sarabun PSK','Sarabun','Noto Sans Thai',Tahoma,sans-serif; color:#000; background:#fff; font-size:22px; }
  h1{ text-align:center; font-size:28px; margin:0 0 4px; } .meta{ text-align:center; margin:0 0 12px; font-size:21px; }
  table{ width:100%; border-collapse:collapse; table-layout:fixed; }
  th,td{ border:1px solid #000; text-align:center; vertical-align:middle; padding:2px 4px; font-size:22px; }
  thead th{ height:16mm; } tbody tr{ height:24mm; } th small{ font-size:16px; font-weight:400; }
  th:first-child{ width:22mm; } .brk{ width:9mm; background:#eee; font-size:17px; padding:0; } .brk span{ writing-mode:vertical-rl; display:inline-block; }
  .noprint{ text-align:center; padding:12px; font-family:sans-serif; } @media print{ .noprint{ display:none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:16px;padding:8px 22px;cursor:pointer;">🖨 พิมพ์</button>
<button onclick="window.close()" style="font-size:16px;padding:8px 22px;cursor:pointer;margin-left:8px;">‹ ปิดหน้านี้</button></div>
<h1>ตารางเรียน ${esc(hr.room)}</h1><p class="meta">ภาคเรียนที่ ${esc(period.term)} ปีการศึกษา ${yearBE}</p>
<table><thead>${head}</thead><tbody>${rows}</tbody></table>
</body></html>`;
  const win = window.open("", "_blank");
  if(!win){ toast("เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตแล้วลองใหม่"); return; }
  win.document.open(); win.document.write(html); win.document.close();
});

/* ================= วิเคราะห์ขาด ลา สาย จากคาบ Homeroom เทียบตารางเรียน (ครูประจำชั้น) =================
   ใช้การเช็คชื่อคาบ Homeroom (ชีท Attend วิชา Homeroom) ซึ่งเช็คทุกวันอยู่แล้ว
   → แปลงวันที่เป็นวัน จ-ศ → เทียบกับตารางเรียนของห้อง
   ตัวอย่าง: ขาดวันจันทร์ 2 ครั้ง · วันจันทร์เรียนคณิต 1 คาบ + อังกฤษ 2 คาบ
            → คณิตขาด 2 คาบ · อังกฤษขาด 4 คาบ  (นับเป็น "คาบ" = จำนวนครั้งที่ขาดวันนั้น × จำนวนคาบของวิชานั้นในวันนั้น) */
const AB_PARTS = ["hrTable", "hrSubjects"];
const AB_DAYS = [[1, "จ", "จันทร์"], [2, "อ", "อังคาร"], [3, "พ", "พุธ"], [4, "พฤ", "พฤหัสบดี"], [5, "ศ", "ศุกร์"]];
const AB_KIND = { absent:["ขาดเรียน", "เลขที่ขาดเรียน", "ขาด"], leave:["ลา", "เลขที่ลา", "ลา"], late:["สาย", "เลขที่สาย", "สาย"] };
const AB_MODES = { al:["ขาด+ลา", ["absent", "leave"]], ab:["ขาด", ["absent"]], lv:["ลา", ["leave"]], lt:["สาย", ["late"]] };
const AB_COL = { absent:"#EC4899", leave:"#F59E0B", late:"#38BDF8" };
const hra = { mode:"al", view:"day", sort:"no", sortCol:null, dayDesc:false, msAll:false, data:null };
const abList = v => String(v ?? "").split(",").map(x=>x.trim()).filter(Boolean);
/* ชุดคีย์ของคนที่ขาด/ลา/สายในรายการเช็คชื่อหนึ่งรายการ (ถ้ามีเลขที่ใช้ "เลขที่|ชื่อ" แยกชื่อซ้ำ) */
function abKeySet(rec, kind){
  const n = abList(rget(rec, AB_KIND[kind][0])), o = abList(rget(rec, AB_KIND[kind][1]));
  return new Set(n.map((nm, i)=> o.length === n.length ? `${o[i]}|${nm}` : nm));
}
/* ลิมิต มส. ต่อวิชา = คาบ/สัปดาห์ × 18 สัปดาห์ × 20%  (1 คาบ = 18 → 3.6 ปัดขึ้น 4 · 2 คาบ = 36 → 7.2 ปัดขึ้น 8 · 3 คาบ = 54 → 10.8 ปัดขึ้น 11)
   นับเฉพาะ "ขาด + ลา" (สายไม่นับ) · ขาด+ลา มากกว่าลิมิตที่ปัดขึ้นแล้ว = ติด มส. (เช่น ลิมิต 8 → คาบที่ 9 ติด) · เท่าลิมิตพอดียังไม่ติด */
const abTotal = s => s.week * GEN_WEEKS;
const abRaw = s => abTotal(s) * 0.2;                              // 20% ดิบ เช่น 7.2
const abLimit = s => Math.ceil(abRaw(s) - 1e-9);                  // ปัดขึ้นเสมอ: 3.6→4 · 7.2→8 · 10.8→11
const abMaxOk = s => abLimit(s);                                  // ขาด/ลาได้สูงสุดกี่คาบ (คาบถัดไปติด มส.)
const abFmt = n => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
function abMs(s, u){
  const used = u ? (u.absent || 0) + (u.leave || 0) : 0, lim = abLimit(s), ok = abMaxOk(s);
  const st = used > lim ? "over" : (used > 0 && ok - used <= 1) ? "warn" : "ok";
  return { used, lim, ok, left: Math.max(0, ok - used), over: Math.max(0, used - ok), pct: Math.round(used / abTotal(s) * 1000) / 10, st };
}
const AB_MS_TXT = { over:"ติด มส.", warn:"เสี่ยง มส.", ok:"ปกติ" };
const abHas = (set, st) => set.has(`${st.no}|${st.name}`) || set.has(st.name);
const abSum = (o, kinds) => kinds.reduce((t, k)=> t + (o ? (o[k] || 0) : 0), 0);
const abHeat = n => n >= 6 ? "h4" : n >= 4 ? "h3" : n >= 2 ? "h2" : n >= 1 ? "h1" : "";
const abSeg = (o, kinds, max, dir) => kinds.map(k=> (o && o[k]) ? `<u style="${dir === "v" ? "height" : "width"}:${(o[k] / max * 100).toFixed(1)}%;background:${AB_COL[k]}" title="${AB_KIND[k][2]} ${o[k]}"></u>` : "").join("");

/* ---------- รวมข้อมูล ---------- */
function hraCompute(){
  const roster = hrStudents().slice().sort((a, b)=> (Number(a.no) || 0) - (Number(b.no) || 0));
  const byName = new Map();
  roster.forEach(s=>{ if(!byName.has(s.name)) byName.set(s.name, []); byName.get(s.name).push(s); });
  const stat = new Map(roster.map(s=>[s.key, { st:s, days:{}, subs:{}, list:[] }]));
  /* ตารางเรียน: วัน -> { วิชา(id) -> จำนวนคาบในวันนั้น } */
  const slots = hrtFromState(), dayMap = {}, subj = new Map();   // subj: id -> { id, name, perDay:{dow:n}, week }
  Object.keys(slots).forEach(k=>{
    const [d] = k.split("-").map(Number), s = hrtLookup(slots[k]); if(s.kind === "X") return;
    (dayMap[d] = dayMap[d] || {})[s.id] = (dayMap[d][s.id] || 0) + 1;
    const o = subj.get(s.id) || { id:s.id, name:s.name, perDay:{}, week:0 };
    o.perDay[d] = (o.perDay[d] || 0) + 1; o.week++; subj.set(s.id, o);
  });
  const checksByDay = {}; let weekend = 0, records = 0;
  state.attendance.forEach(a=>{
    if(!sameLv(rget(a, "ระดับชั้น"), hr.room) || !inTerm(a) || !isHomeroomName(rget(a, "รายวิชา"))) return;
    const date = dateKey(rget(a, "วันที่")); if(!date) return;
    const dow = new Date(date + "T00:00:00").getDay();
    if(dow === 0 || dow === 6){ weekend++; return; }
    records++; checksByDay[dow] = (checksByDay[dow] || 0) + 1;
    Object.keys(AB_KIND).forEach(kind=>{
      const names = abList(rget(a, AB_KIND[kind][0])), nos = abList(rget(a, AB_KIND[kind][1]));
      names.forEach((nm, i)=>{
        const c = byName.get(nm); if(!c) return;
        const st = c.length === 1 ? c[0] : (c.find(x=>sameStr(x.no, nos[i])) || c[0]);
        const S = stat.get(st.key); if(!S) return;
        const d = S.days[dow] = S.days[dow] || { absent:0, leave:0, late:0 }; d[kind]++;
        S.list.push({ date, kind, dow });
      });
    });
  });
  /* วิชา: จำนวนคาบที่พลาด = Σ (ขาดวันนั้น × คาบของวิชานั้นในวันนั้น) */
  stat.forEach(S=>{
    subj.forEach(o=>{
      const u = { absent:0, leave:0, late:0, parts:[] };
      Object.keys(o.perDay).forEach(d=>{
        const x = S.days[d]; if(!x) return;
        ["absent", "leave"].forEach(k=>{ u[k] += x[k] * o.perDay[d]; });   // รายวิชาไม่นับ "สาย" (สายใช้กับ Homeroom เท่านั้น)
        u.parts.push({ d:Number(d), per:o.perDay[d], x });
      });
      if(u.absent || u.leave) S.subs[o.id] = u;
    });
  });
  const subjects = [...subj.values()].sort((a, b)=> b.week - a.week || a.name.localeCompare(b.name, "th"));
  return { rows:[...stat.values()], subjects, dayMap, checksByDay, weekend, records, hasTable:subj.size > 0 };
}

async function openHrAbsent(){
  exitFocusMode();
  if(!hr.room){ toast("ยังไม่ได้เลือกห้องประจำชั้น"); return; }
  showSaving("กำลังโหลดข้อมูลการเช็คชื่อ...");
  await ensureLoaded(AB_PARTS);
  try{ const a = await apiGet("attendance"); if(Array.isArray(a)) state.attendance = a; }catch(err){ /* ใช้ข้อมูลที่โหลดไว้ */ }
  hideSaving();
  renderPeriodBars(); renderHrAbsent();
  showView("view-hr-absent");
}
const abDayName = d => AB_DAYS.find(x=>x[0] === Number(d))[2];
const abSubNames = (D, d) => Object.keys(D.dayMap[d] || {}).map(id=>{ const s = D.subjects.find(x=>x.id === id); const n = D.dayMap[d][id]; return s ? esc(s.name) + (n > 1 ? ` ×${n}` : "") : ""; }).filter(Boolean).join(" · ");

/* ---------- วาดหน้าวิเคราะห์ ---------- */
function renderHrAbsent(){
  if(hra.mode === "lt" && hra.view === "sub") hra.view = "day";   // สายไม่มีแยกตามวิชา
  const kinds = AB_MODES[hra.mode][1], D = hra.data = hraCompute();
  const subBtn = qs('#hraView [data-v="sub"]'); if(subBtn){ subBtn.disabled = hra.mode === "lt"; subBtn.title = hra.mode === "lt" ? "สายใช้กับ Homeroom (ตามวัน) เท่านั้น" : ""; subBtn.style.opacity = hra.mode === "lt" ? ".45" : ""; }
  qs("#hraSub").textContent = `${hr.room} · ภาคเรียนที่ ${period.term}`;
  qsa("#hraMode [data-m]").forEach(b=> b.classList.toggle("on", b.dataset.m === hra.mode));
  qsa("#hraView [data-v]").forEach(b=> b.classList.toggle("on", b.dataset.v === hra.view));
  qs("#hraSort").textContent = hra.sort === "most" && !hra.sortCol ? "↕ เรียง: มาก→น้อย" : "↕ เรียง: เลขที่";
  hra.last = null;
  const wrap = qs("#hraWrap"), ov = qs("#hraOverview"), info = qs("#hraInfo");
  if(!D.rows.length){ ov.innerHTML = ""; info.textContent = ""; wrap.innerHTML = `<div class="empty-note">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`; return; }
  if(!D.records){
    ov.innerHTML = ""; info.textContent = "";
    wrap.innerHTML = `<div class="empty-state"><div class="es-ico">📊</div><h4>ยังไม่มีข้อมูลการเช็คชื่อคาบ Homeroom</h4><p>ห้อง ${esc(hr.room)} ภาคเรียนที่ ${esc(period.term)}<br>เช็คชื่อวิชา Homeroom ในหน้าเช็คชื่อก่อน แล้วกลับมาดูสรุปที่นี่</p></div>`;
    return;
  }
  const noTable = !D.hasTable ? `<div class="hint" style="margin:0 0 10px;">⚠️ ยังไม่ได้จัดตารางเรียน — ยังดูแบบ “ตามวัน” ได้ แต่แบบ “ตามวิชา” ต้องจัดตารางเรียนก่อน <button type="button" class="ab-mini" id="hraGoTable">🗓️ ไปจัดตาราง</button></div>` : "";
  /* รวมทั้งห้อง */
  const AL = ["absent", "leave"];
  const dayAgg = AB_DAYS.map(d=>{ const o = { absent:0, leave:0, late:0 }; D.rows.forEach(r=>{ const x = r.days[d[0]]; if(x) Object.keys(o).forEach(k=> o[k] += x[k]); }); return { d, o, n:abSum(o, kinds), checks:D.checksByDay[d[0]] || 0 }; });
  const subAgg = D.subjects.map(s=>{ const o = { absent:0, leave:0, late:0 }; D.rows.forEach(r=>{ const x = r.subs[s.id]; if(x) Object.keys(o).forEach(k=> o[k] += x[k]); }); return { s, o, n:abSum(o, kinds) }; })
    .sort((a, b)=> b.n - a.n || b.s.week - a.s.week || a.s.name.localeCompare(b.s.name, "th"));
  const chartSub = hra.view === "sub" && D.hasTable;
  /* รายวิชา: คนที่ขาด+ลามากสุด เทียบลิมิต (เส้นประ) */
  const subStat = D.hasTable ? D.subjects.map(s=>{
    let worst = null, over = 0;
    D.rows.forEach(r=>{ const u = r.subs[s.id]; if(!u) return; const m = abMs(s, u); if(m.st === "over") over++; if(!worst || m.used > worst.m.used) worst = { r, u, m }; });
    return { s, worst, over, lim:abLimit(s), top:worst ? worst.m.used : 0 };
  }).sort((a, b)=> b.over - a.over || b.top - a.top || b.s.week - a.s.week || a.s.name.localeCompare(b.s.name, "th")) : [];
  /* รายคน: เกินเกณฑ์ / ใกล้เกณฑ์ (เรียงคนที่เหลือน้อยสุดขึ้นก่อน) */
  const msStu = D.hasTable ? D.rows.map(r=>{
    const items = D.subjects.map(s=>({ s, m:abMs(s, r.subs[s.id]) })).sort((a, b)=> (a.m.lim - a.m.used) - (b.m.lim - b.m.used) || a.s.name.localeCompare(b.s.name, "th"));
    return { r, items, over:items.filter(x=>x.m.st === "over"), min:items.length ? items[0].m.lim - items[0].m.used : 999 };
  }).sort((a, b)=> a.min - b.min || (Number(a.r.st.no) || 0) - (Number(b.r.st.no) || 0)) : [];
  const msOverStu = msStu.filter(x=>x.over.length);
  const dayShow = hra.dayDesc ? dayAgg.slice().sort((a, b)=> b.n - a.n || a.d[0] - b.d[0]) : dayAgg;
  const maxD = Math.max(1, ...dayAgg.map(x=>x.n));
  const maxV = Math.max(1, ...subStat.map(x=> Math.max(x.lim, x.top))) * 1.08;
  const topDay = Math.max(...dayAgg.map(x=>x.n)) > 0 ? dayAgg.slice().sort((a, b)=> b.n - a.n)[0].d[2] : "";
  const legend = chartSub
    ? `<div class="ab-lg"><span><i style="background:${AB_COL.absent}"></i>ขาด</span><span><i style="background:${AB_COL.leave}"></i>ลา</span><span><i class="abx-dash"></i>ลิมิต มส. (20% ปัดขึ้น)</span></div>`
    : `<div class="ab-lg">${kinds.map(k=>`<span><i style="background:${AB_COL[k]}"></i>${AB_KIND[k][2]}</span>`).join("")}</div>`;
  const chart = chartSub
    ? `<div class="ab-subs">${subStat.map(x=>`<div class="abx-row"><span class="n">${esc(x.s.name)}<small>${x.s.week} คาบ/สัปดาห์</small></span><i class="abx-bar" title="${x.worst ? esc(x.worst.r.st.nick || x.worst.r.st.name) + " ขาด+ลามากสุด" : "ยังไม่มีใครขาด/ลา"}"><span class="f">${x.worst ? abSeg(x.worst.u, AL, maxV, "h") : ""}</span><s style="left:${(x.lim / maxV * 100).toFixed(1)}%"></s></i><span class="abx-end ${x.over ? "over" : ""}"><b>${x.top}</b>/${x.lim}${x.over ? `<small>เกิน ${x.over} คน</small>` : ""}</span></div>`).join("")}</div>
       <div class="hint" style="margin:6px 0 0;">แท่ง = คนที่ขาด+ลามากสุดในวิชานั้น (คาบ) · เส้นประ = ลิมิต มส. ต่อท้ายแท่ง · ไม่นับสาย</div>`
    : `<div class="ab-subs">${dayShow.map(x=>`<div class="ab-sub"><span class="n">${x.d[2]}<small>เช็ค Homeroom ${x.checks} ครั้ง</small></span><i>${abSeg(x.o, kinds, maxD, "h")}</i><b>${x.n}</b></div>`).join("")}</div>
       <div style="text-align:right; margin-top:6px;"><button type="button" class="ab-mini" id="hraDayDesc">${hra.dayDesc ? "เรียง จ-ศ" : "เรียงมาก→น้อย"}</button></div>`;
  /* คนเกินเกณฑ์ (ปุ่มแสดงเพิ่มเติม = ทุกคน ว่าขาด/ลาได้อีกกี่คาบ) */
  const chip = (x, over)=> `<span class="abx-chip ${over ? "over" : x.m.st}">${esc(x.s.name)} ${over ? `${x.m.used}/${x.m.lim}` : `เหลือ ${x.m.left}`}</span>`;
  const stuRow = x=>{
    const chips = x.over.length ? x.over.map(o=> chip(o, true)).join("") : x.items.filter(i=>i.m.st !== "over").slice(0, 2).map(i=> chip(i, false)).join("");
    return `<div class="abx-st ab-row" data-k="${esc(x.r.st.key)}"><span class="nm">${snum(x.r.st.no)}${esc(x.r.st.nick || x.r.st.name)}</span><span class="chips">${chips || `<span class="abx-chip ok">ปกติ</span>`}</span></div>`;
  };
  const msHtml = D.hasTable ? `<div class="ab-h2">เกินเกณฑ์ มส. แล้ว <small>${msOverStu.length ? msOverStu.length + " คน · แตะชื่อเพื่อดูรายคน" : ""}</small></div>
    ${msOverStu.length ? `<div class="ab-subs">${msOverStu.map(stuRow).join("")}</div>` : `<div class="hrm-done">🎉 ยังไม่มีใครเกินลิมิต มส. ในวิชาใดเลย</div>`}
    <div style="text-align:center; margin-top:8px;"><button type="button" class="ab-mini" id="hraMsMore">${hra.msAll ? "ซ่อน ▴" : "แสดงเพิ่มเติม · ดูทุกคนว่าเหลือขาด/ลาได้อีกกี่คาบ ▾"}</button></div>
    ${hra.msAll ? `<div class="ab-subs" style="margin-top:8px;">${msStu.map(stuRow).join("")}</div><div class="hint" style="margin:6px 0 0;">แสดง 2 วิชาที่เหลือน้อยสุดของแต่ละคน · “เหลือ N” = ขาด/ลาได้อีก N คาบ ก่อนติด มส.</div>` : ""}` : "";
  ov.innerHTML = noTable + `<div class="ab-ov">
    <div class="ab-ov-h"><b>ภาพรวมทั้งห้อง · ${esc(chartSub ? "ขาด+ลา เทียบเกณฑ์ มส." : AB_MODES[hra.mode][0] + " ตามวัน")}</b>${chartSub ? `<span>เกิน ${msOverStu.length} คน</span>` : topDay ? `<span>วัน${esc(topDay)}มากที่สุด</span>` : `<span>ยังไม่มีรายการ 🎉</span>`}</div>${legend}
    ${chart}
    ${msHtml}
  </div>`;
  info.textContent = `ข้อมูลจากเช็คชื่อ Homeroom ${D.records} ครั้ง` + (D.weekend ? ` · ข้ามวันเสาร์-อาทิตย์ ${D.weekend}` : "") + (hra.view === "sub" ? " · ตัวเลข = คาบ" : " · ตัวเลข = วัน");
  /* ตารางรายคน */
  const cols = hra.view === "day" ? AB_DAYS.map(d=>({ key:d[0], label:d[1], title:d[2] })) : subAgg.map(x=>({ key:x.s.id, label:x.s.name, title:x.s.name + " (คาบ) · ลิมิต มส. " + abFmt(abLimit(x.s)) + " คาบ จาก " + abTotal(x.s) }));
  const cell = (r, c) => abSum(hra.view === "day" ? r.days[c.key] : r.subs[c.key], kinds);
  let rows = D.rows.map(r=>({ r, total:cols.reduce((t, c)=> t + cell(r, c), 0) }));
  const col = hra.sortCol != null ? cols.find(c=>String(c.key) === String(hra.sortCol)) : null;
  if(col) rows.sort((a, b)=> cell(b.r, col) - cell(a.r, col) || b.total - a.total || (Number(a.r.st.no) || 0) - (Number(b.r.st.no) || 0));
  else if(hra.sort === "most") rows.sort((a, b)=> b.total - a.total || (Number(a.r.st.no) || 0) - (Number(b.r.st.no) || 0));
  const thead = `<tr><th class="name-head">ชื่อ</th>${cols.map(c=>`<th class="ab-col${hra.view === "sub" ? " sub" : ""}${col && col.key === c.key ? " on" : ""}" data-c="${esc(c.key)}" title="แตะเพื่อเรียงมาก→น้อย: ${esc(c.title)}">${esc(c.label)}${col && col.key === c.key ? " ▼" : ""}</th>`).join("")}<th class="sum">รวม</th></tr>`;
  const tbody = rows.map(({ r, total })=>{
    const st = r.st;
    return `<tr class="ab-row" data-k="${esc(st.key)}"><td class="name-cell">${snum(st.no)}${esc(st.nick || st.name)}${st.nick ? `<small class="nm-sub">${esc(st.name)}</small>` : ""}</td>` +
      cols.map(c=>{
        const v = cell(r, c); let ms = "";
        if(hra.view === "sub"){ const sj = D.subjects.find(x=>x.id === c.key); if(sj){ const m = abMs(sj, r.subs[sj.id]); if(m.st !== "ok") ms = " abx-" + m.st; } }
        return `<td class="ab-c ${abHeat(v)}${ms}">${v || "·"}${ms ? `<b class="abx-tag ${ms.trim() === "abx-over" ? "o" : "w"}">${ms.trim() === "abx-over" ? "มส." : "ใกล้"}</b>` : ""}</td>`;
      }).join("") +
      `<td class="ab-c tot ${abHeat(total)}">${total || "·"}</td></tr>`;
  }).join("");
  hra.last = { rows, cols, cell, D };
  wrap.innerHTML = `<table class="score-table ab-table"><thead>${thead}</thead><tbody>${tbody}</tbody></table>
    <div class="hint" style="padding:10px 12px 0;">แตะหัวคอลัมน์เพื่อเรียงมาก→น้อย · แตะชื่อนักเรียนเพื่อดูรายคน · สีเข้มขึ้น = ครั้งมากขึ้น<br>“ตามวิชา” คำนวณจาก: ขาดวันนั้นกี่ครั้ง × วิชานั้นเรียนกี่คาบในวันนั้นตามตารางเรียน${hra.view === "sub" ? `<br><b class="abx-tag o" style="position:static;">มส.</b> กรอบแดง = ขาด+ลาเกินลิมิต (20% ปัดขึ้น) · <b class="abx-tag w" style="position:static;">ใกล้</b> กรอบส้ม = เหลือขาด/ลาได้อีกไม่เกิน 1 คาบ` : ""}</div>`;
}

/* ---------- รายละเอียดรายคน (มีกราฟ) ---------- */
function openHrAbsentDetail(key){
  const D = hra.data; if(!D) return;
  const r = D.rows.find(x=>x.st.key === key); if(!r) return;
  const ALL = ["absent", "leave", "late"];
  const tot = { absent:0, leave:0, late:0 };
  Object.values(r.days).forEach(x=> ALL.forEach(k=> tot[k] += x[k]));
  const dayRows = AB_DAYS.map(d=>({ d, o:r.days[d[0]] || {}, n:abSum(r.days[d[0]], ALL) }));
  const dayShow = hra.dayDesc ? dayRows.slice().sort((a, b)=> b.n - a.n || a.d[0] - b.d[0]) : dayRows;
  const maxD = Math.max(1, ...dayRows.map(x=>x.n));
  const AL = ["absent", "leave"];
  const MS_ORD = { over:0, warn:1, ok:2 };
  const subRows = D.subjects.map(s=>({ s, u:r.subs[s.id], ms:abMs(s, r.subs[s.id]) })).filter(x=>x.ms.used > 0)
    .sort((a, b)=> MS_ORD[a.ms.st] - MS_ORD[b.ms.st] || b.ms.used - a.ms.used || a.s.name.localeCompare(b.s.name, "th"));
  const msBad = subRows.filter(x=>x.ms.st === "over");
  const maxS = Math.max(1, ...D.subjects.map(s=>abLimit(s)), ...subRows.map(x=>x.ms.used)) * 1.08;
  const limNote = [...new Set(D.subjects.map(s=>s.week))].sort((a, b)=> a - b).map(w=> `${w} คาบ/สัปดาห์ = ${abLimit({ week:w })}`).join(" · ");
  const txt = o => ALL.map(k=> o && o[k] ? `${AB_KIND[k][2]} ${o[k]}` : "").filter(Boolean).join(" · ") || "·";
  const recent = r.list.slice().sort((a, b)=> a.date < b.date ? 1 : -1).slice(0, 15).map(x=>
    `<div class="ab-ev ${x.kind}"><b>${fmtThShort(x.date)} (${AB_DAYS.find(d=>d[0] === x.dow)[1]})</b><span>วัน${abDayName(x.dow)}${abSubNames(D, x.dow) ? " · " + abSubNames(D, x.dow) : ""}</span><i>${AB_KIND[x.kind][2]}</i></div>`).join("");
  const none = !r.list.length;
  const body = `<div class="ab-chips"><span class="a">ขาด <b>${tot.absent}</b></span><span class="l">ลา <b>${tot.leave}</b></span><span class="s">สาย <b>${tot.late}</b></span></div>` +
    (none ? `<div class="hrm-done">🎉 ยังไม่เคยขาด ลา หรือสาย</div>` :
    `<div class="ab-h2">ตามวัน (จำนวนวัน) ${hra.dayDesc ? "· มาก→น้อย" : ""}</div>
     <div class="ab-subs">${dayShow.map(x=>`<div class="ab-sub"><span class="n">${x.d[2]}</span><i>${abSeg(x.o, ALL, maxD, "h")}</i><b class="t">${x.n || "·"}</b></div>`).join("")}</div>
     ${D.hasTable ? `<div class="ab-h2">ตามวิชา · ขาด+ลา เทียบเกณฑ์ มส. <small>${msBad.length ? "ติด มส. " + msBad.length + " วิชา" : "ยังไม่เกินลิมิต"}</small></div>
     <div class="ab-lg"><span><i style="background:${AB_COL.absent}"></i>ขาด</span><span><i style="background:${AB_COL.leave}"></i>ลา</span><span><i class="abx-dash"></i>ลิมิต มส.</span></div>
     ${subRows.length ? `<div class="ab-subs">${subRows.map(x=>`<div class="abx-row"><span class="n">${esc(x.s.name)}<small>ขาด ${x.u.absent || 0} · ลา ${x.u.leave || 0}</small></span><i class="abx-bar"><span class="f">${abSeg(x.u, AL, maxS, "h")}</span><s style="left:${(abLimit(x.s) / maxS * 100).toFixed(1)}%"></s></i><span class="abx-end ${x.ms.st}"><b>${x.ms.used}</b>/${abLimit(x.s)}<small>${x.ms.st === "over" ? "ติด มส." : "เหลือ " + x.ms.left}</small></span></div>`).join("")}</div>` : `<div class="hint" style="margin:0;">ยังไม่ขาด/ลาในวิชาใดเลย</div>`}
     <div class="hint" style="margin:6px 0 0;">ลิมิต = คาบ/สัปดาห์ × 18 × 20% ปัดขึ้น (${esc(limNote)})</div>` : ""}
     <div class="ab-h2">ล่าสุด</div><div class="ab-evs">${recent}</div>`);
  const actions = [{ text:"📋 คัดลอกสรุป", cls:"btn-primary", keep:true, fn: async ()=>{
    const lines = [`📊 ${hrLabel(r.st)} · ${hr.room} · ภาคเรียนที่ ${period.term}`, `ขาด ${tot.absent} · ลา ${tot.leave} · สาย ${tot.late} (วัน)`, "", "ตามวัน:"];
    dayRows.forEach(x=>{ if(x.n) lines.push(`  ${x.d[2]}: ${txt(x.o)}`); });
    if(D.hasTable){
      lines.push("", `ตามวิชา เทียบเกณฑ์ มส. (ขาด+ลา · ลิมิต 20% ปัดขึ้น):`);
      subRows.forEach(x=> lines.push(`  ${x.s.name}: ${x.ms.used}/${abLimit(x.s)} คาบ → ${x.ms.st === "over" ? "ติด มส. (เกิน " + x.ms.over + " คาบ)" : "เหลือขาด/ลาได้อีก " + x.ms.left + " คาบ"}`));
      if(!subRows.length) lines.push("  ยังไม่ขาด/ลาในวิชาใดเลย");
    }
    toast((await copyToClipboard(lines.join("\n"))) ? "คัดลอกสรุปแล้ว ✓" : "คัดลอกไม่สำเร็จ");
  } }, { text:"ปิด", cls:"btn-outline" }];
  actions.splice(1, 0, { text:"📸 รูปคนนี้", cls:"btn-outline", fn: ()=> hraShowStudentImage(key) });
  if(none) actions.shift();
  openSheet({ title:"ขาด ลา สาย รายคน", who:`${snum(r.st.no)}${esc(hrLabel(r.st))}`, body, actions });
}

/* ================= รูปสรุปขาด ลา สาย (แสดงตัวอย่าง → คัดลอกรูป / บันทึกรูป / แชร์) =================
   วาดตามที่เลือกอยู่บนจอ: โหมด (ขาด+ลา / ขาด / ลา / สาย) · มุมมอง (ตามวัน / ตามวิชา) · การเรียงลำดับ */
const AB_IMG_PAL = {
  al:{ acc:"#E11D74", cells:[["#FFE4EF","#9D174D"],["#FFC2DA","#831843"],["#FF8FBC","#FFFFFF"],["#E11D74","#FFFFFF"]] },
  lv:{ acc:"#D97706", cells:[["#FEF3D0","#7A4F00"],["#FDE29A","#6B4200"],["#F8BE4B","#FFFFFF"],["#D97706","#FFFFFF"]] },
  lt:{ acc:"#0284C7", cells:[["#E0F2FE","#075985"],["#BAE3FB","#06476B"],["#6CC3F2","#FFFFFF"],["#0284C7","#FFFFFF"]] }
};
AB_IMG_PAL.ab = AB_IMG_PAL.al;
const abLevel = n => n >= 6 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : n >= 1 ? 0 : -1;

async function drawHrAbsentCanvas(ov){
  const L = (ov && ov.L) || hra.last; if(!L) throw new Error("ไม่มีข้อมูล");
  const mode = (ov && ov.mode) || hra.mode, view = (ov && ov.view) || hra.view;
  const { rows, cols, cell, D } = L, isSub = view === "sub";
  const pal = AB_IMG_PAL[mode];
  const msOn = isSub && mode === "al" && D.hasTable;   // หน้า ขาด+ลา ตามวิชา: ใส่กรอบ/ป้าย มส. และแถวลิมิต
  const FF = "'Noto Sans Thai','Sarabun',Tahoma,sans-serif";
  try{ await Promise.all(["500","700"].map(w=> document.fonts.load(`${w} 16px 'Noto Sans Thai'`, "กขคง"))); }catch(e){}
  const SC = 2, F = (w,s)=> `${w} ${s}px ${FF}`;
  const mctx = document.createElement("canvas").getContext("2d");
  const mw = (t, f)=>{ mctx.font = f; return mctx.measureText(t).width; };
  const ell = (t, maxW, f)=>{ t = String(t); if(mw(t,f) <= maxW) return t; while(t.length>1 && mw(t+"…",f) > maxW) t = t.slice(0,-1); return t+"…"; };

  // ---- ขนาด ----
  const PAD = 22, BAN_H = 84, CHIP_H = 60, ROW_H = 32, NOW = 46, CELL = isSub ? 46 : 58, TOTW = 70, FOOT_H = isSub ? (msOn ? 84 : 60) : 44;
  const names = rows.map(x=> String(hrLabel(x.r.st) ?? ""));
  const NAMEW = Math.min(300, Math.max(160, Math.ceil(Math.max(0, ...names.map(n=> mw(n, F(500,15))))) + 28));
  const vFont = F(600,12.5);
  const HEAD_H = isSub ? Math.min(190, Math.max(80, Math.ceil(Math.max(0, ...cols.map(c=> mw(c.label, vFont)))) + 34)) : 46;
  const tblW = NOW + NAMEW + cols.length*CELL + TOTW;
  const MT = { al:["📊","สรุปการขาด + ลา"], ab:["🚫","สรุปการขาดเรียน"], lv:["📝","สรุปการลา"] }[mode] || ["📊","สรุปขาด ลา"];
  const title = `${MT[1]} · ${hr.room}`;
  const BANNER = { al:["#7B61F0","#D6489B","#FF8A5B"], ab:["#BE185D","#E11D74","#FF6B9A"], lv:["#C2570C","#E08A0B","#FBBF24"] }[mode] || ["#7B61F0","#D6489B","#FF8A5B"];
  const sub = `ภาคเรียนที่ ${period.term} · ${AB_MODES[mode][0]} · ${isSub ? "ตามวิชา (จำนวนคาบ)" : "ตามวัน (จำนวนวัน)"} · เช็คชื่อ Homeroom ${D.records} ครั้ง`;
  const W = Math.max(Math.ceil(tblW + PAD*2), Math.ceil(Math.max(mw(title, F(700,24)), mw(sub, F(500,13))) + PAD*2 + 80), 520);
  const nRows = rows.length + (msOn ? 2 : 1);   // + แถวรวมทั้งห้อง (+ แถวลิมิต มส.)
  const ty = PAD + BAN_H + 12 + CHIP_H + 12, th = HEAD_H + nRows*ROW_H;
  const H = ty + th + 14 + FOOT_H;

  const cv = document.createElement("canvas"); cv.width = W*SC; cv.height = H*SC;
  const c = cv.getContext("2d"); c.scale(SC, SC); c.textBaseline = "middle";
  const rr = (x,y,w,h,r)=>{ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); };

  // พื้นหลังรวม
  const bg = c.createLinearGradient(0,0,W,H); bg.addColorStop(0,"#F3F7FF"); bg.addColorStop(1,"#FFF3F9");
  c.fillStyle = bg; c.fillRect(0,0,W,H);

  // แบนเนอร์หัวเรื่อง
  const bx = PAD, by = PAD, bw = W - PAD*2;
  c.save(); rr(bx,by,bw,BAN_H,20); c.clip();
  const bgr = c.createLinearGradient(bx,by,bx+bw,by+BAN_H); bgr.addColorStop(0,BANNER[0]); bgr.addColorStop(.55,BANNER[1]); bgr.addColorStop(1,BANNER[2]);
  c.fillStyle = bgr; c.fillRect(bx,by,bw,BAN_H);
  c.fillStyle = "rgba(255,255,255,.14)"; c.beginPath(); c.arc(bx+bw-40,by+10,60,0,7); c.fill();
  c.fillStyle = "rgba(255,255,255,.10)"; c.beginPath(); c.arc(bx+bw-120,by+BAN_H+8,42,0,7); c.fill();
  c.fillStyle = "rgba(255,255,255,.10)"; c.beginPath(); c.arc(bx+30,by+BAN_H-2,32,0,7); c.fill();
  c.restore();
  c.fillStyle = "#fff"; c.textAlign = "left";
  c.font = F(700,24); c.fillText(ell(MT[0] + " " + title, bw-40, F(700,24)), bx+22, by+31);
  c.font = F(500,13); c.globalAlpha = .93; c.fillText(ell(sub, bw-40, F(500,13)), bx+22, by+61); c.globalAlpha = 1;

  // การ์ดสรุปทั้งห้อง (วัน)
  const tot = { absent:0, leave:0, late:0 };
  D.rows.forEach(r=> Object.values(r.days).forEach(x=> Object.keys(tot).forEach(k=> tot[k] += x[k])));
  const nHit = rows.filter(x=> x.total > 0).length;
  const chips = [
    ["ขาด (วัน)", tot.absent, "#FFE4EF", "#9D174D"],
    ["ลา (วัน)", tot.leave, "#FEF3D0", "#7A4F00"],
    ["นักเรียนที่มีรายการ", `${nHit}/${rows.length}`, "#EDE9FE", "#5B21B6"]
  ];
  const gap = 10, cw = (W - PAD*2 - gap*(chips.length-1)) / chips.length, cy0 = by + BAN_H + 12;
  chips.forEach((ch, i)=>{
    const x = PAD + i*(cw+gap);
    c.save(); c.shadowColor = "rgba(60,80,140,.10)"; c.shadowBlur = 8; c.shadowOffsetY = 2; c.fillStyle = ch[2]; rr(x,cy0,cw,CHIP_H,16); c.fill(); c.restore();
    c.textAlign = "center"; c.fillStyle = ch[3];
    c.font = F(600,12); c.globalAlpha = .85; c.fillText(ell(ch[0], cw-12, F(600,12)), x+cw/2, cy0+17); c.globalAlpha = 1;
    c.font = F(700,24); c.fillText(String(ch[1]), x+cw/2, cy0+40);
  });

  // ตัวตาราง (การ์ดขาวมีเงา)
  const tx = Math.round((W - tblW)/2);
  c.save(); c.shadowColor = "rgba(60,80,140,.18)"; c.shadowBlur = 16; c.shadowOffsetY = 4; c.fillStyle = "#fff"; rr(tx,ty,tblW,th,16); c.fill(); c.restore();
  c.save(); rr(tx,ty,tblW,th,16); c.clip();

  // หัวตาราง
  const hf = c.createLinearGradient(tx,ty,tx,ty+HEAD_H); hf.addColorStop(0,"#EEF1FC"); hf.addColorStop(1,"#DFE6FA");
  c.fillStyle = hf; c.fillRect(tx,ty,tblW,HEAD_H);
  c.fillStyle = pal.acc; c.fillRect(tx,ty,tblW,4);
  c.fillStyle = "#2B3A67"; c.font = F(700,14); c.textAlign = "center";
  const hy = isSub ? ty+HEAD_H-20 : ty+HEAD_H/2+2;
  c.fillText("เลขที่", tx+NOW/2, hy); c.fillText("ชื่อ-สกุล", tx+NOW+NAMEW/2, hy);
  cols.forEach((col, i)=>{
    const x = tx + NOW + NAMEW + i*CELL;
    if(isSub){
      c.save(); c.translate(x+CELL/2, ty+HEAD_H-10); c.rotate(-Math.PI/2); c.textAlign = "left";
      c.font = vFont; c.fillStyle = "#2B3445"; c.fillText(ell(col.label, HEAD_H-30, vFont), 0, 0); c.restore();
    }else{
      c.fillStyle = "#2B3A67"; c.font = F(700,14); c.textAlign = "center"; c.fillText(col.title, x+CELL/2, hy);
    }
  });
  c.fillStyle = "#2B3A67"; c.font = F(700,14); c.textAlign = "center"; c.fillText("รวม", tx+tblW-TOTW/2, hy);

  // แถวนักเรียน
  const maxTot = Math.max(0, ...rows.map(x=> x.total));
  rows.forEach(({ r, total }, i)=>{
    const y = ty + HEAD_H + i*ROW_H, cy = y + ROW_H/2, st = r.st;
    c.fillStyle = i%2 ? "#F4F6FC" : "#FFFFFF"; c.fillRect(tx,y,tblW,ROW_H);
    c.fillStyle = "#4A5778"; c.font = F(700,13); c.textAlign = "center"; c.fillText(String(st.no ?? ""), tx+NOW/2, cy);
    c.fillStyle = total ? "#1F2A44" : "#7C879F"; c.font = F(total ? 600 : 500, 15); c.textAlign = "left";
    c.fillText(ell(names[i], NAMEW-22, F(total ? 600 : 500, 15)), tx+NOW+12, cy);
    cols.forEach((col, j)=>{
      const v = cell(r, col), x = tx + NOW + NAMEW + j*CELL, lv = abLevel(v);
      c.textAlign = "center";
      if(lv >= 0){
        c.fillStyle = pal.cells[lv][0]; rr(x+4, y+4, CELL-8, ROW_H-8, 8); c.fill();
        c.fillStyle = pal.cells[lv][1]; c.font = F(700,14); c.fillText(String(v), x+CELL/2, cy+.5);
      }else{ c.fillStyle = "#C5CCDD"; c.font = F(500,14); c.fillText("·", x+CELL/2, cy); }
      if(msOn){
        const sj = D.subjects.find(z=> z.id === col.key), m = sj ? abMs(sj, r.subs[sj.id]) : null;
        if(m && m.st !== "ok"){
          const cc = m.st === "over" ? "#B3261E" : "#F59E0B", tg = m.st === "over" ? "มส." : "ใกล้", tw = mw(tg, F(700,8.5)) + 6;
          c.strokeStyle = cc; c.lineWidth = 2.2; rr(x+3, y+3, CELL-6, ROW_H-6, 8); c.stroke();
          c.fillStyle = cc; rr(x+CELL-tw-2, y+1, tw, 11, 4); c.fill();
          c.fillStyle = "#fff"; c.font = F(700,8.5); c.textAlign = "center"; c.fillText(tg, x+CELL-tw/2-2, y+6.5);
        }
      }
    });
    const xt = tx + tblW - TOTW;
    c.textAlign = "center";
    if(total > 0){
      const top = total === maxTot, lbl = String(total), pw = Math.max(36, mw(lbl, F(700,14)) + 20);
      c.fillStyle = top ? pal.acc : "#E6EBF8"; rr(xt+(TOTW-pw)/2, cy-11, pw, 22, 11); c.fill();
      c.fillStyle = top ? "#FFFFFF" : "#2B3A67"; c.font = F(700,14); c.fillText(lbl, xt+TOTW/2, cy+.5);
    }else{ c.fillStyle = "#C5CCDD"; c.font = F(500,14); c.fillText("·", xt+TOTW/2, cy); }
  });

  // แถวรวมทั้งห้อง
  const sy = ty + HEAD_H + rows.length*ROW_H, scy = sy + ROW_H/2;
  c.fillStyle = "#E8ECFA"; c.fillRect(tx,sy,tblW,ROW_H);
  c.fillStyle = "#2B3A67"; c.font = F(700,14); c.textAlign = "center";
  c.fillText("รวมทั้งห้อง", tx+(NOW+NAMEW)/2, scy);
  cols.forEach((col, j)=>{
    const n = rows.reduce((t, x)=> t + cell(x.r, col), 0), x = tx + NOW + NAMEW + j*CELL;
    c.fillStyle = n ? "#2B3A67" : "#A5AEC6"; c.fillText(n ? String(n) : "·", x+CELL/2, scy);
  });
  c.fillStyle = pal.acc; c.fillText(String(rows.reduce((t, x)=> t + x.total, 0)), tx+tblW-TOTW/2, scy);

  // แถวลิมิต มส. (เฉพาะหน้า ขาด+ลา ตามวิชา)
  if(msOn){
    const ly = sy + ROW_H, lcy = ly + ROW_H/2;
    c.fillStyle = "#FDE8E8"; c.fillRect(tx, ly, tblW, ROW_H);
    c.fillStyle = "#B3261E"; c.font = F(700,13); c.textAlign = "center"; c.fillText("ลิมิต มส. (20% ปัดขึ้น)", tx+(NOW+NAMEW)/2, lcy);
    cols.forEach((col, j)=>{ const sj = D.subjects.find(z=> z.id === col.key); if(sj){ c.font = F(700,14); c.fillText(String(abLimit(sj)), tx+NOW+NAMEW+j*CELL+CELL/2, lcy); } });
  }

  c.fillStyle = pal.acc; c.fillText(String(rows.reduce((t, x)=> t + x.total, 0)), tx+tblW-TOTW/2, scy);

  // เส้นแบ่งคอลัมน์บางๆ
  c.strokeStyle = "rgba(120,140,190,.20)"; c.lineWidth = 1;
  for(let j=0;j<=cols.length;j++){ const x = Math.round(tx+NOW+NAMEW+j*CELL)+.5; c.beginPath(); c.moveTo(x,ty+HEAD_H); c.lineTo(x,ty+th); c.stroke(); }
  c.beginPath(); c.moveTo(tx+NOW+.5,ty+HEAD_H); c.lineTo(tx+NOW+.5,ty+th); c.stroke();
  c.restore();

  // ท้ายภาพ: คำอธิบายสี + วันที่สร้าง
  const fy = ty + th + 14 + 16;
  c.textAlign = "left"; c.fillStyle = "#4A5778"; c.font = F(600,12); c.fillText("ระดับสี", tx, fy);
  let lx = tx + mw("ระดับสี", F(600,12)) + 12;
  [["1",0],["2–3",1],["4–5",2],["6+",3]].forEach(([t, lv])=>{
    c.fillStyle = pal.cells[lv][0]; rr(lx, fy-9, 18, 18, 6); c.fill();
    c.fillStyle = "#4A5778"; c.font = F(500,12); c.fillText(t, lx+24, fy); lx += 24 + mw(t, F(500,12)) + 14;
  });
  const dt = fmtToday();
  c.textAlign = "right"; c.fillStyle = "#7C879F"; c.font = F(500,12); c.fillText(`สร้างเมื่อ ${dt}`, tx+tblW, fy);
  if(isSub){
    c.textAlign = "left"; c.fillStyle = "#7C879F"; c.font = F(500,11.5);
    c.fillText(ell("คาบที่ขาด = จำนวนครั้งที่ขาดวันนั้น × จำนวนคาบของวิชานั้นในวันนั้นตามตารางเรียน", tblW, F(500,11.5)), tx, fy+24);
    if(msOn){
      c.fillStyle = "#B3261E"; c.font = F(700,11.5); c.fillText(ell("มส. (กรอบแดง) = ขาด+ลาเกินลิมิต   ·   ใกล้ (กรอบส้ม) = เหลือขาด/ลาได้อีกไม่เกิน 1 คาบ", tblW, F(700,11.5)), tx, fy+44);
      c.fillStyle = "#7C879F"; c.font = F(500,11.5); c.fillText(ell(abLimNote(D), tblW, F(500,11.5)), tx, fy+62);
    }
  }
  return cv;
}
const abPng = cv => new Promise((ok, no)=> cv.toBlob(b=> b ? ok(b) : no(new Error("สร้างรูปไม่สำเร็จ")), "image/png"));
async function buildHrAbsentImage(ov){ return abPng(await drawHrAbsentCanvas(ov)); }

/* หน้าตัวอย่างรูป: คัดลอกรูป / บันทึกรูป / แชร์ (ถ้าเครื่องรองรับ) */
function showImgPreview(blob, o){
  const old = qs("#modalImgPrev"); if(old){ const im = qs("img", old); if(im && im.dataset.url) URL.revokeObjectURL(im.dataset.url); old.remove(); }
  const url = URL.createObjectURL(blob);
  const file = (window.File ? new File([blob], o.filename, { type:"image/png" }) : null);
  const canShare = !!(file && navigator.canShare && navigator.canShare({ files:[file] }));
  const m = document.createElement("div"); m.className = "modal-backdrop"; m.id = "modalImgPrev";
  m.innerHTML = `<div class="modal-sheet"><h3>📸 ${esc(o.title)}</h3>
    <p class="hint" id="ipHint" style="margin:-8px 0 10px;">ดูรูปให้เรียบร้อยก่อน แล้วกด “คัดลอกรูป” ไปวางในกลุ่มได้เลย (ถ้าคัดลอกไม่ได้ ให้กดค้างที่รูป หรือกดบันทึกรูป)</p>
    <div style="max-height:52vh; overflow:auto; border-radius:12px; border:1px solid #E1E7F3; margin-bottom:12px; background:#fff;"><img alt="${esc(o.title)}" style="display:block; width:100%; height:auto;"></div>
    <div class="modal-actions" style="flex-wrap:wrap;"><button class="btn btn-outline" data-close>ปิด</button><a class="btn btn-outline" id="ipSave" download="${esc(o.filename)}" style="text-align:center; text-decoration:none;">💾 บันทึกรูป</a>${canShare ? `<button class="btn btn-outline" id="ipShare">📤 แชร์</button>` : ""}<button class="btn btn-primary" id="ipCopy" style="flex-basis:100%;">📋 คัดลอกรูป</button></div></div>`;
  const img = qs("img", m); img.src = url; img.dataset.url = url; qs("#ipSave", m).href = url;
  document.body.appendChild(m);
  const close = ()=>{ m.classList.remove("active"); setTimeout(()=>{ URL.revokeObjectURL(url); m.remove(); }, 450); };
  qs("[data-close]", m).addEventListener("click", close);
  m.addEventListener("click", e=>{ if(e.target===m) close(); });
  qs("#ipCopy", m).addEventListener("click", async ()=>{
    try{
      if(!(navigator.clipboard && window.ClipboardItem)) throw new Error("no clipboard image");
      await navigator.clipboard.write([ new ClipboardItem({ "image/png": blob }) ]);
      toast("คัดลอกรูปแล้ว — ไปกดวางในกลุ่มได้เลย");
    }catch(e){
      console.warn("clipboard image failed", e);
      const h = qs("#ipHint", m); h.style.color = "#B3261E"; h.textContent = "เบราว์เซอร์นี้คัดลอกรูปอัตโนมัติไม่ได้ — กดค้างที่รูปแล้วเลือก “คัดลอก/บันทึกรูป” หรือกดบันทึกรูปแทน";
    }
  });
  if(canShare) qs("#ipShare", m).addEventListener("click", async ()=>{ try{ await navigator.share({ files:[file], title:o.title }); }catch(e){ /* ผู้ใช้ยกเลิก */ } });
  requestAnimationFrame(()=> m.classList.add("active"));
}

async function hraShowImage(){
  if(hra.mode === "lt"){ toast("รูปสรุปไม่รวมข้อมูล “สาย” — เลือกโหมด ขาด / ลา / ขาด+ลา ก่อนครับ"); return; }
  if(!hra.last){ toast("ยังไม่มีข้อมูลให้สร้างรูป"); return; }
  showSaving("กำลังสร้างรูป...");
  try{
    const blob = await buildHrAbsentImage(); hideSaving();
    showImgPreview(blob, { title:"ตัวอย่างรูปสรุปขาด ลา", filename:`ขาดลา-${abSafe(hr.room)}-ภาค${period.term}-${abSafe(AB_MODES[hra.mode][0])}.png` });
  }catch(e){ hideSaving(); console.error(e); toast("สร้างรูปไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}
/* ================= ภาพรวมทั้งห้อง · รูปรายคน · ZIP แยกไฟล์ · สรุป PDF =================
   ทุกภาพวาดด้วย canvas (สไตล์เดียวกับรูปตาราง) · PDF/ZIP สร้างเองในเบราว์เซอร์ ไม่ต้องใช้ไลบรารี/เน็ต */
const AB_FF = "'Noto Sans Thai','Sarabun',Tahoma,sans-serif";
const AB_TXT = { absent:"#9D174D", leave:"#7A4F00", late:"#075985" };
const AB_PALK = { absent:"al", leave:"lv", late:"lt" };
const AB_ALL = ["absent", "leave"];   // รูป/PDF สรุป: ไม่นับ "สาย" เลย
/* สำเนาข้อมูลสรุปที่ตัด "สาย" ออกทั้งหมด (ใช้เฉพาะตอนสร้างรูป / ZIP / PDF — หน้าจอวิเคราะห์ยังเหมือนเดิม) */
function hraNoLate(D){
  const rows = D.rows.map(r=>{
    const days = {}, subs = {};
    Object.keys(r.days).forEach(d=>{ const x = r.days[d]; if(x.absent || x.leave) days[d] = { absent:x.absent, leave:x.leave, late:0 }; });
    Object.keys(r.subs).forEach(id=>{
      const u = r.subs[id]; if(!(u.absent || u.leave)) return;
      subs[id] = { absent:u.absent, leave:u.leave, late:0, parts:u.parts.map(p=> ({ d:p.d, per:p.per, x:{ absent:p.x.absent, leave:p.x.leave, late:0 } })).filter(p=> p.x.absent || p.x.leave) };
    });
    return { ...r, days, subs, list:r.list.filter(e=> e.kind !== "late") };
  });
  return { ...D, rows };
}
const AB_PAD = 22, AB_BAN = 84, AB_CHIP = 60;
const abSafe = t => String(t ?? "").replace(/[\\\/:*?"<>|]+/g, "-").trim();
const abDate = () => fmtToday();
let _abFonts = false;
async function abKit(){
  if(!_abFonts){ try{ await Promise.all(["500","600","700"].map(w=> document.fonts.load(`${w} 16px 'Noto Sans Thai'`, "กขคง"))); }catch(e){} _abFonts = true; }
  const SC = 2, F = (w,s)=> `${w} ${s}px ${AB_FF}`;
  const mctx = document.createElement("canvas").getContext("2d");
  const mw = (t, f)=>{ mctx.font = f; return mctx.measureText(String(t)).width; };
  const ell = (t, maxW, f)=>{ t = String(t); if(mw(t,f) <= maxW) return t; while(t.length>1 && mw(t+"…",f) > maxW) t = t.slice(0,-1); return t+"…"; };
  const make = (W, H)=>{
    H = Math.ceil(H);
    const cv = document.createElement("canvas"); cv.width = W*SC; cv.height = H*SC;
    const c = cv.getContext("2d"); c.scale(SC, SC); c.textBaseline = "middle";
    const rr = (x,y,w,h,r)=>{ r = Math.min(r, w/2, h/2); c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); };
    const bg = c.createLinearGradient(0,0,W,H); bg.addColorStop(0,"#F3F7FF"); bg.addColorStop(1,"#FFF3F9"); c.fillStyle = bg; c.fillRect(0,0,W,H);
    return { cv, c, rr, W, H };
  };
  return { F, mw, ell, make };
}
function abBanner(K, g, title, sub){
  const { c, rr, W } = g, { F, ell } = K, bx = AB_PAD, by = AB_PAD, bw = W - AB_PAD*2, bh = AB_BAN;
  c.save(); rr(bx,by,bw,bh,20); c.clip();
  const gr = c.createLinearGradient(bx,by,bx+bw,by+bh); gr.addColorStop(0,"#7B61F0"); gr.addColorStop(.55,"#D6489B"); gr.addColorStop(1,"#FF8A5B");
  c.fillStyle = gr; c.fillRect(bx,by,bw,bh);
  c.fillStyle = "rgba(255,255,255,.14)"; c.beginPath(); c.arc(bx+bw-40,by+10,60,0,7); c.fill();
  c.fillStyle = "rgba(255,255,255,.10)"; c.beginPath(); c.arc(bx+bw-120,by+bh+8,42,0,7); c.fill();
  c.fillStyle = "rgba(255,255,255,.10)"; c.beginPath(); c.arc(bx+30,by+bh-2,32,0,7); c.fill();
  c.restore();
  c.fillStyle = "#fff"; c.textAlign = "left";
  c.font = F(700,24); c.fillText(ell(title, bw-44, F(700,24)), bx+22, by+31);
  c.font = F(500,13); c.globalAlpha = .93; c.fillText(ell(sub, bw-44, F(500,13)), bx+22, by+61); c.globalAlpha = 1;
}
function abChips(K, g, y, items){
  const { c, rr, W } = g, { F, ell } = K, gap = 10, cw = (W - AB_PAD*2 - gap*(items.length-1)) / items.length;
  items.forEach((ch, i)=>{
    const x = AB_PAD + i*(cw+gap);
    c.save(); c.shadowColor = "rgba(60,80,140,.10)"; c.shadowBlur = 8; c.shadowOffsetY = 2; c.fillStyle = ch[2]; rr(x,y,cw,AB_CHIP,16); c.fill(); c.restore();
    c.textAlign = "center"; c.fillStyle = ch[3];
    c.font = F(600,12); c.globalAlpha = .85; c.fillText(ell(ch[0], cw-12, F(600,12)), x+cw/2, y+17); c.globalAlpha = 1;
    c.font = F(700,24); c.fillText(String(ch[1]), x+cw/2, y+40);
  });
}
function abCard(g, x, y, w, h){ const { c, rr } = g; c.save(); c.shadowColor = "rgba(60,80,140,.16)"; c.shadowBlur = 14; c.shadowOffsetY = 3; c.fillStyle = "#fff"; rr(x,y,w,h,16); c.fill(); c.restore(); }
function abSecTitle(K, g, x, y, text, note){
  const { c } = g, { F, mw } = K; c.textAlign = "left"; c.fillStyle = "#2B3A67"; c.font = F(700,16); c.fillText(text, x, y);
  if(note){ c.fillStyle = "#7C879F"; c.font = F(500,12); c.fillText(note, x + mw(text, F(700,16)) + 10, y+1); }
}
function abStack(g, x, y, w, h, o, kinds, max){
  const { c, rr } = g; c.save(); rr(x,y,w,h,h/2); c.fillStyle = "#EDF0F8"; c.fill(); c.clip();
  let cx = x; kinds.forEach(k=>{ const v = (o && o[k]) || 0; if(!v) return; const sw = v / max * w; c.fillStyle = AB_COL[k]; c.fillRect(cx,y,sw,h); cx += sw; });
  c.restore();
}
/* แท่งซ้อน (ขาด/ลา) + เส้นประแดง = ลิมิต มส. ต่อท้ายแท่ง */
function abLimBar(g, x, y, w, h, o, kinds, max, lim){
  abStack(g, x, y, w, h, o, kinds, max);
  const { c } = g, lx = x + Math.min(w, lim / max * w);
  c.save(); c.strokeStyle = "#B3261E"; c.lineWidth = 2; c.setLineDash([3, 2]); c.beginPath(); c.moveTo(lx, y - 5); c.lineTo(lx, y + h + 5); c.stroke(); c.restore();
}
function abMsPill(K, g, cx, cy, st, text){
  const { c, rr } = g, { F } = K, pw = 72, P = { over:["#B3261E", "#FFFFFF"], warn:["#FDE29A", "#6B4200"], ok:["#E7F6EC", "#166534"] }[st];
  c.fillStyle = P[0]; rr(cx - pw/2, cy - 11, pw, 22, 11); c.fill(); c.fillStyle = P[1]; c.textAlign = "center"; c.font = F(700,12); c.fillText(text, cx, cy + .5);
}
const abLimNote = D => { const w = [...new Set(D.subjects.map(s=> s.week))].sort((a, b)=> a - b); return `ลิมิต มส. = คาบ/สัปดาห์ × 18 × 20% ปัดขึ้น (${w.map(n=> `${n} คาบ = ${abLimit({ week:n })}`).join(" · ")}) · นับเฉพาะขาด+ลา ไม่นับสาย`; };
function abNum(K, g, cx, cy, v, kind){
  const { c, rr } = g, { F } = K, lv = abLevel(v); c.textAlign = "center";
  if(lv >= 0){ const p = AB_IMG_PAL[AB_PALK[kind]].cells[lv]; c.fillStyle = p[0]; rr(cx-19,cy-12,38,24,9); c.fill(); c.fillStyle = p[1]; c.font = F(700,14); c.fillText(String(v), cx, cy+.5); }
  else{ c.fillStyle = "#C5CCDD"; c.font = F(500,14); c.fillText("·", cx, cy); }
}
function abTot(K, g, cx, cy, v, hot){
  const { c, rr } = g, { F, mw } = K; c.textAlign = "center";
  if(v > 0){ const t = String(v), pw = Math.max(38, mw(t, F(700,14)) + 20); c.fillStyle = hot ? "#E11D74" : "#E6EBF8"; rr(cx-pw/2,cy-12,pw,24,12); c.fill(); c.fillStyle = hot ? "#fff" : "#2B3A67"; c.font = F(700,14); c.fillText(t, cx, cy+.5); }
  else{ c.fillStyle = "#C5CCDD"; c.font = F(500,14); c.fillText("·", cx, cy); }
}
function abCounts(K, g, x, cy, o){
  const { c } = g, { F, mw } = K; c.textAlign = "left"; let px = x, any = false;
  AB_ALL.forEach(k=>{ const v = (o && o[k]) || 0; if(!v) return; any = true; const t = `${AB_KIND[k][2]} ${v}`; c.fillStyle = AB_TXT[k]; c.font = F(700,13); c.fillText(t, px, cy); px += mw(t, F(700,13)) + 12; });
  if(!any){ c.fillStyle = "#B4BCD0"; c.font = F(500,13); c.fillText("—", x, cy); }
}
function abFooter(K, g, y, note){
  const { c, W } = g, { F, ell } = K;
  c.textAlign = "right"; c.fillStyle = "#7C879F"; c.font = F(500,12); c.fillText(`สร้างเมื่อ ${abDate()}`, W-AB_PAD-4, y);
  if(note){ c.textAlign = "left"; c.fillText(ell(note, W - AB_PAD*2 - 150, F(500,12)), AB_PAD+4, y); }
}
const abSubPlain = (D, d) => Object.keys(D.dayMap[d] || {}).map(id=>{ const s = D.subjects.find(x=>x.id === id), n = D.dayMap[d][id]; return s ? s.name + (n > 1 ? ` ×${n}` : "") : ""; }).filter(Boolean).join(" · ");
const abSumAll = o => AB_ALL.reduce((t, k)=> t + ((o && o[k]) || 0), 0);

/* ---------- ภาพรวมทั้งห้อง: ตามวัน + ตามวิชา (ขาด/ลา/สาย แยกคอลัมน์) + นักเรียนมากสุด 5 อันดับ ---------- */
async function drawHrOverviewCanvas(){
  const K = await abKit(), { F, mw, ell } = K, D = hraNoLate(hra.data || hraCompute());
  const W = 820, CW = W - AB_PAD*2, X0 = AB_PAD + 16, IW = CW - 32;
  const agg = f => { const o = { absent:0, leave:0, late:0 }; D.rows.forEach(r=>{ const x = f(r); if(x) AB_ALL.forEach(k=> o[k] += x[k]); }); return o; };
  const dayAgg = AB_DAYS.map(d=>{ const o = agg(r=> r.days[d[0]]); return { d, o, n:abSumAll(o) }; });
  const tot = agg(r=> { const o = { absent:0, leave:0, late:0 }; Object.values(r.days).forEach(x=> AB_ALL.forEach(k=> o[k] += x[k])); return o; });
  const nHit = D.rows.filter(r=> r.list.length).length;
  const maxD = Math.max(1, ...dayAgg.map(x=> x.n));
  /* ตามวิชา: คนที่ขาด+ลามากสุดเทียบลิมิต มส. */
  const subStat = D.hasTable ? D.subjects.map(s=>{
    let worst = null, over = 0;
    D.rows.forEach(r=>{ const u = r.subs[s.id]; if(!u) return; const m = abMs(s, u); if(m.st === "over") over++; if(!worst || m.used > worst.m.used) worst = { r, u, m }; });
    return { s, worst, over, lim:abLimit(s), top:worst ? worst.m.used : 0 };
  }).sort((a, b)=> b.over - a.over || b.top - a.top || b.s.week - a.s.week || a.s.name.localeCompare(b.s.name, "th")) : [];
  const maxV = Math.max(1, ...subStat.map(x=> Math.max(x.lim, x.top))) * 1.08;
  /* คนที่เกินเกณฑ์แล้ว */
  const msStu = D.hasTable ? D.rows.map(r=>({ r, over:D.subjects.map(s=>({ s, m:abMs(s, r.subs[s.id]) })).filter(x=> x.m.st === "over") })).filter(x=> x.over.length)
    .sort((a, b)=> b.over.length - a.over.length || (Number(a.r.st.no) || 0) - (Number(b.r.st.no) || 0)) : [];
  const MS_MAX = 16, msShow = msStu.slice(0, MS_MAX);

  const HEAD = 46, ROW_D = 36, ROW_S = 44, ROW_M = 32, GAP = 14;
  const hDay = HEAD + AB_DAYS.length*ROW_D + 10;
  const hSub = D.hasTable ? HEAD + subStat.length*ROW_S + 10 : HEAD + 46;
  const hMs = D.hasTable ? (msStu.length ? HEAD + msShow.length*ROW_M + (msStu.length > MS_MAX ? 26 : 0) + 10 : HEAD + 44) : 0;
  const top = AB_PAD + AB_BAN + 12 + AB_CHIP + 16;
  const H = top + hDay + GAP + hSub + (hMs ? GAP + hMs : 0) + 22 + 26;
  const g = K.make(W, H), { c, rr } = g;

  abBanner(K, g, `ภาพรวมขาด ลา ทั้งห้อง · ${hr.room}`, `ภาคเรียนที่ ${period.term} · เช็คชื่อ Homeroom ${D.records} ครั้ง · นักเรียน ${D.rows.length} คน`);
  abChips(K, g, AB_PAD + AB_BAN + 12, [
    ["ขาด (วัน)", tot.absent, "#FFE4EF", "#9D174D"], ["ลา (วัน)", tot.leave, "#FEF3D0", "#7A4F00"],
    D.hasTable ? ["เกินเกณฑ์ มส. (คน)", msStu.length, msStu.length ? "#FDE8E8" : "#E7F6EC", msStu.length ? "#B3261E" : "#166534"] : ["นักเรียนที่มีรายการ", `${nHit}/${D.rows.length}`, "#EDE9FE", "#5B21B6"]
  ]);

  // การ์ด 1: ตามวัน
  let y = top; abCard(g, AB_PAD, y, CW, hDay);
  abSecTitle(K, g, X0, y+23, "ตามวัน", "(จำนวนวัน)");
  dayAgg.forEach((x, i)=>{
    const y0 = y + HEAD + i*ROW_D, cy = y0 + ROW_D/2;
    if(i){ c.strokeStyle = "#EEF1F8"; c.lineWidth = 1; c.beginPath(); c.moveTo(X0, y0-.5); c.lineTo(X0+IW, y0-.5); c.stroke(); }
    c.textAlign = "left"; c.fillStyle = "#1F2A44"; c.font = F(700,15); c.fillText(x.d[2], X0, cy);
    abStack(g, X0+96, cy-6, 250, 12, x.o, AB_ALL, maxD);
    abCounts(K, g, X0+96+250+14, cy, x.o);
    abTot(K, g, X0+IW-22, cy, x.n, x.n === maxD && x.n > 0);
  });

  // การ์ด 2: ตามวิชา เทียบเกณฑ์ มส. (เส้นประ)
  y += hDay + GAP; abCard(g, AB_PAD, y, CW, hSub);
  abSecTitle(K, g, X0, y+23, "ตามวิชา · เทียบเกณฑ์ มส.", "(แท่ง = คนที่ขาด+ลามากสุดในวิชา · เส้นประแดง = ลิมิต)");
  if(!D.hasTable){
    c.textAlign = "left"; c.fillStyle = "#B3261E"; c.font = F(500,13.5); c.fillText("ยังไม่ได้จัดตารางเรียน — จัดตารางเรียนก่อน ระบบจึงจะคำนวณเป็นรายวิชาและเกณฑ์ มส. ได้", X0, y+HEAD+10);
  }else{
    subStat.forEach((x, i)=>{
      const y0 = y + HEAD + i*ROW_S, cy = y0 + ROW_S/2;
      if(i){ c.strokeStyle = "#EEF1F8"; c.lineWidth = 1; c.beginPath(); c.moveTo(X0, y0-.5); c.lineTo(X0+IW, y0-.5); c.stroke(); }
      c.textAlign = "left"; c.fillStyle = "#1F2A44"; c.font = F(700,14); c.fillText(ell(x.s.name, 246, F(700,14)), X0, y0+15);
      c.fillStyle = "#7C879F"; c.font = F(500,11.5); c.fillText(ell(`${x.s.week} คาบ/สัปดาห์ · ลิมิต ${x.lim} คาบ`, 246, F(500,11.5)), X0, y0+32);
      abLimBar(g, X0+256, cy-6, 280, 12, x.worst ? x.worst.u : null, AB_ALL, maxV, x.lim);
      c.textAlign = "center"; c.fillStyle = x.over ? "#B3261E" : "#1F2A44"; c.font = F(700,15); c.fillText(`${x.top}/${x.lim}`, X0+574, cy);
      abMsPill(K, g, X0+IW-42, cy, x.over ? "over" : "ok", x.over ? `เกิน ${x.over} คน` : "ปกติ");
    });
  }

  // การ์ด 3: เฉพาะคนที่เกินเกณฑ์แล้ว
  if(hMs){
    y += hSub + GAP; abCard(g, AB_PAD, y, CW, hMs);
    abSecTitle(K, g, X0, y+23, "เกินเกณฑ์ มส. แล้ว", msStu.length ? `(${msStu.length} คน · ขาด+ลา เกินลิมิตของวิชานั้น)` : "");
    if(!msStu.length){
      c.textAlign = "center"; c.fillStyle = "#1B8A43"; c.font = F(700,16); c.fillText("🎉 ยังไม่มีใครเกินลิมิต มส. ในวิชาใดเลย", W/2, y + HEAD + 12);
    }else{
      msShow.forEach((x, i)=>{
        const y0 = y + HEAD + i*ROW_M, cy = y0 + ROW_M/2;
        if(i){ c.strokeStyle = "#EEF1F8"; c.lineWidth = 1; c.beginPath(); c.moveTo(X0, y0-.5); c.lineTo(X0+IW, y0-.5); c.stroke(); }
        c.textAlign = "left"; c.fillStyle = "#1F2A44"; c.font = F(600,14); c.fillText(ell(`${x.r.st.no}. ${hrLabel(x.r.st)}`, 236, F(600,14)), X0, cy);
        const t = x.over.map(o=> `${o.s.name} ${o.m.used}/${o.m.lim}`).join(" · ");
        c.fillStyle = "#B3261E"; c.font = F(700,12.5); c.fillText(ell(t, IW - 250, F(700,12.5)), X0+250, cy);
      });
      if(msStu.length > MS_MAX){ c.textAlign = "left"; c.fillStyle = "#7C879F"; c.font = F(500,12.5); c.fillText(`…และอีก ${msStu.length - MS_MAX} คน (ดูรายคนในหน้าถัดไป)`, X0, y + HEAD + msShow.length*ROW_M + 14); }
    }
  }
  abFooter(K, g, H - 22, D.hasTable ? abLimNote(D) : "");
  return g.cv;
}

/* ---------- รูปรายคน: ตามวัน · ตามวิชา · รายการล่าสุด ---------- */
async function drawHrStudentCanvas(key){
  const D = hraNoLate(hra.data || hraCompute()), r = D.rows.find(x=> x.st.key === key); if(!r) throw new Error("ไม่พบนักเรียน");
  const K = await abKit(), { F, mw, ell } = K, st = r.st;
  const W = 760, CW = W - AB_PAD*2, X0 = AB_PAD + 16, IW = CW - 32;
  const tot = { absent:0, leave:0, late:0 }; Object.values(r.days).forEach(x=> AB_ALL.forEach(k=> tot[k] += x[k]));
  const all = abSumAll(tot), none = !r.list.length;
  const dayRows = AB_DAYS.map(d=>({ d, o:r.days[d[0]] || {}, n:abSumAll(r.days[d[0]]) }));
  const MS_ORD = { over:0, warn:1, ok:2 };
  const subRows = D.subjects.map(s=>({ s, u:r.subs[s.id], ms:abMs(s, r.subs[s.id]) })).filter(x=> x.u && x.ms.used > 0).map(x=> ({ ...x, n:abSumAll(x.u) }))
    .sort((a, b)=> MS_ORD[a.ms.st] - MS_ORD[b.ms.st] || b.ms.used - a.ms.used || a.s.name.localeCompare(b.s.name, "th"));
  const evs = r.list.slice().sort((a, b)=> a.date < b.date ? 1 : -1);
  const evShow = evs.slice(0, 12);
  const maxD = Math.max(1, ...dayRows.map(x=> x.n));
  const maxS = Math.max(1, ...D.subjects.map(s=> abLimit(s)), ...subRows.map(x=> x.ms.used)) * 1.08;

  const HEAD = 46, ROW_D = 50, ROW_S = 44, ROW_E = 30, GAP = 14;
  const hDay = HEAD + dayRows.length*ROW_D + 10;
  const hSub = D.hasTable ? (subRows.length ? HEAD + 26 + subRows.length*ROW_S + 10 : 0) : HEAD + 34;
  const hEv = evShow.length ? HEAD + Math.ceil(evShow.length/2)*ROW_E + 10 : 0;
  const hNone = 120;
  const top = AB_PAD + AB_BAN + 12 + AB_CHIP + 16;
  const H = top + (none ? hNone : hDay + (hSub ? GAP + hSub : 0) + (hEv ? GAP + hEv : 0)) + 22 + 26;
  const g = K.make(W, H), { c, rr } = g;

  abBanner(K, g, hrLabel(st), `เลขที่ ${st.no} · ห้อง ${hr.room} · ภาคเรียนที่ ${period.term} · สรุปขาด ลา`);
  abChips(K, g, AB_PAD + AB_BAN + 12, [
    ["ขาด (วัน)", tot.absent, "#FFE4EF", "#9D174D"], ["ลา (วัน)", tot.leave, "#FEF3D0", "#7A4F00"],
    ["รวมทั้งหมด (ครั้ง)", all, "#EDE9FE", "#5B21B6"]
  ]);
  let y = top;
  if(none){
    abCard(g, AB_PAD, y, CW, hNone);
    c.textAlign = "center"; c.fillStyle = "#1B8A43"; c.font = F(700,22); c.fillText("🎉 ยังไม่เคยขาดหรือลา", W/2, y+48);
    c.fillStyle = "#7C879F"; c.font = F(500,13); c.fillText(`จากการเช็คชื่อ Homeroom ${D.records} ครั้ง ภาคเรียนที่ ${period.term}`, W/2, y+82);
    abFooter(K, g, H - 22, "");
    return g.cv;
  }
  // ตามวัน
  abCard(g, AB_PAD, y, CW, hDay);
  abSecTitle(K, g, X0, y+23, "ตามวัน", "(จำนวนวัน)");
  dayRows.forEach((x, i)=>{
    const y0 = y + HEAD + i*ROW_D;
    if(i){ c.strokeStyle = "#EEF1F8"; c.lineWidth = 1; c.beginPath(); c.moveTo(X0, y0-.5); c.lineTo(X0+IW, y0-.5); c.stroke(); }
    c.textAlign = "left"; c.fillStyle = x.n ? "#1F2A44" : "#7C879F"; c.font = F(700,15); c.fillText(x.d[2], X0, y0+17);
    abStack(g, X0+96, y0+11, 230, 12, x.o, AB_ALL, maxD);
    abCounts(K, g, X0+96+230+14, y0+17, x.o);
    abTot(K, g, X0+IW-22, y0+17, x.n, x.n === maxD && x.n > 0);
    c.textAlign = "left"; c.fillStyle = "#6B7690"; c.font = F(500,12.5);
    c.fillText(ell(abSubPlain(D, x.d[0]) || "ไม่มีในตาราง", IW-10, F(500,12.5)), X0, y0+37);
  });
  // ตามวิชา
  if(hSub){
    y += hDay + GAP; abCard(g, AB_PAD, y, CW, hSub);
    abSecTitle(K, g, X0, y+23, "ตามวิชา · เทียบเกณฑ์ มส.", "(ขาด+ลา · เส้นประแดง = ลิมิต)");
    if(!D.hasTable){
      c.textAlign = "left"; c.fillStyle = "#B3261E"; c.font = F(500,13.5); c.fillText("ยังไม่ได้จัดตารางเรียน จึงยังแยกเป็นรายวิชาไม่ได้", X0, y+HEAD+8);
    }else{
      c.textAlign = "center"; c.fillStyle = "#7C879F"; c.font = F(700,12); const hy = y + HEAD + 8;
      c.fillText("ใช้/ลิมิต", X0+520, hy); c.fillText("สถานะ", X0+IW-44, hy);
      subRows.forEach((x, i)=>{
        const y0 = y + HEAD + 26 + i*ROW_S, cy = y0 + ROW_S/2, lim = abLimit(x.s), over = x.ms.st === "over";
        if(i){ c.strokeStyle = "#EEF1F8"; c.lineWidth = 1; c.beginPath(); c.moveTo(X0, y0-.5); c.lineTo(X0+IW, y0-.5); c.stroke(); }
        c.textAlign = "left"; c.fillStyle = "#1F2A44"; c.font = F(700,14); c.fillText(ell(x.s.name, 226, F(700,14)), X0, y0+15);
        c.fillStyle = "#7C879F"; c.font = F(500,11.5); c.fillText(ell(`ขาด ${x.u.absent || 0} · ลา ${x.u.leave || 0} · ${x.s.week} คาบ/สัปดาห์`, 226, F(500,11.5)), X0, y0+32);
        abLimBar(g, X0+236, cy-6, 230, 12, x.u, AB_ALL, maxS, lim);
        c.textAlign = "center"; c.fillStyle = over ? "#B3261E" : "#1F2A44"; c.font = F(700,15); c.fillText(`${x.ms.used}/${lim}`, X0+520, cy);
        abMsPill(K, g, X0+IW-44, cy, x.ms.st, over ? "ติด มส." : `เหลือ ${x.ms.left}`);
      });
    }
  }
  // รายการล่าสุด
  if(hEv){
    y += (hSub ? hSub : hDay) + GAP;
    abCard(g, AB_PAD, y, CW, hEv);
    abSecTitle(K, g, X0, y+23, "รายการล่าสุด", evs.length > evShow.length ? `(แสดง ${evShow.length} จาก ${evs.length} รายการ)` : `(${evs.length} รายการ)`);
    evShow.forEach((ev, i)=>{
      const col = i % 2, row = Math.floor(i/2), x = X0 + col*(IW/2 + 4), cy = y + HEAD + row*ROW_E + ROW_E/2;
      c.fillStyle = AB_COL[ev.kind]; c.beginPath(); c.arc(x+5, cy, 5, 0, 7); c.fill();
      c.textAlign = "left"; c.fillStyle = "#2B3445"; c.font = F(600,13);
      c.fillText(ell(`${fmtThShort(ev.date)} (${AB_DAYS.find(d=> d[0] === ev.dow)[1]})`, IW/2 - 96, F(600,13)), x+18, cy);
      const lbl = AB_KIND[ev.kind][2], pw = 46, px = x + IW/2 - 30 - pw;
      c.fillStyle = AB_IMG_PAL[AB_PALK[ev.kind]].cells[0][0]; rr(px, cy-11, pw, 22, 11); c.fill();
      c.textAlign = "center"; c.fillStyle = AB_TXT[ev.kind]; c.font = F(700,12); c.fillText(lbl, px+pw/2, cy+.5);
    });
  }
  abFooter(K, g, H - 22, D.hasTable ? abLimNote(D) : "");
  return g.cv;
}

/* ---------- ตารางทั้งห้องแบบกำหนดโหมด/มุมมองเอง (ใช้ในรายงาน PDF) ---------- */
function hraMatrix(D, mode, view){
  const kinds = AB_MODES[mode][1];
  const subAgg = D.subjects.map(s=>{ const o = { absent:0, leave:0, late:0 }; D.rows.forEach(r=>{ const x = r.subs[s.id]; if(x) Object.keys(o).forEach(k=> o[k] += x[k]); }); return { s, n:abSum(o, kinds) }; })
    .sort((a, b)=> b.n - a.n || b.s.week - a.s.week || a.s.name.localeCompare(b.s.name, "th"));
  const cols = view === "day" ? AB_DAYS.map(d=>({ key:d[0], label:d[1], title:d[2] })) : subAgg.map(x=>({ key:x.s.id, label:x.s.name, title:x.s.name + " (คาบ)" }));
  const cell = (r, c) => abSum(view === "day" ? r.days[c.key] : r.subs[c.key], kinds);
  const rows = D.rows.map(r=>({ r, total:cols.reduce((t, c)=> t + cell(r, c), 0) })).sort((a, b)=> (Number(a.r.st.no) || 0) - (Number(b.r.st.no) || 0));
  return { rows, cols, cell, D };
}

/* ---------- เขียนไฟล์ ZIP (เก็บแบบไม่บีบอัด) และ PDF (ฝังภาพ JPEG หน้าละภาพ) เอง ---------- */
const _crcT = (()=>{ const t = new Uint32Array(256); for(let n=0;n<256;n++){ let c = n; for(let k=0;k<8;k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const abCrc = u8 => { let c = 0xFFFFFFFF; for(let i=0;i<u8.length;i++) c = _crcT[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function abZip(files){
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  files.forEach(f=>{
    const nm = enc.encode(f.name), crc = abCrc(f.data), sz = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0,0x04034b50,true); lh.setUint16(4,20,true); lh.setUint16(6,0x0800,true); lh.setUint16(8,0,true); lh.setUint16(10,dt,true); lh.setUint16(12,dd,true);
    lh.setUint32(14,crc,true); lh.setUint32(18,sz,true); lh.setUint32(22,sz,true); lh.setUint16(26,nm.length,true); lh.setUint16(28,0,true);
    parts.push(new Uint8Array(lh.buffer), nm, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0,0x02014b50,true); ch.setUint16(4,20,true); ch.setUint16(6,20,true); ch.setUint16(8,0x0800,true); ch.setUint16(10,0,true); ch.setUint16(12,dt,true); ch.setUint16(14,dd,true);
    ch.setUint32(16,crc,true); ch.setUint32(20,sz,true); ch.setUint32(24,sz,true); ch.setUint16(28,nm.length,true); ch.setUint16(30,0,true); ch.setUint16(32,0,true); ch.setUint16(34,0,true); ch.setUint16(36,0,true); ch.setUint32(38,0,true); ch.setUint32(42,off,true);
    cen.push(new Uint8Array(ch.buffer), nm);
    off += 30 + nm.length + sz;
  });
  const cdSize = cen.reduce((t, u)=> t + u.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true); end.setUint16(4,0,true); end.setUint16(6,0,true); end.setUint16(8,files.length,true); end.setUint16(10,files.length,true); end.setUint32(12,cdSize,true); end.setUint32(16,off,true); end.setUint16(20,0,true);
  return new Blob([...parts, ...cen, new Uint8Array(end.buffer)], { type:"application/zip" });
}
const AB_PW = 1654, AB_PH = 2339;   // A4 ที่ 200 dpi
function abPdf(pages){
  const PW = 595.28, PH = 841.89, enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const push = u8 => { parts.push(u8); len += u8.length; }, str = t => push(enc.encode(t));
  const obj = (id, fn)=>{ offs[id] = len; str(`${id} 0 obj\n`); fn(); str("\nendobj\n"); };
  const n = pages.length;
  str("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  obj(1, ()=> str("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, ()=> str(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i)=> `${3 + 3*i} 0 R`).join(" ")}] >>`));
  pages.forEach((p, i)=>{
    const pid = 3 + 3*i, cid = 4 + 3*i, iid = 5 + 3*i, content = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
    obj(pid, ()=> str(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${iid} 0 R >> >> /Contents ${cid} 0 R >>`));
    obj(cid, ()=> str(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(iid, ()=>{ str(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`); push(p.jpeg); str("\nendstream"); });
  });
  const xref = len, total = 3*n + 3;
  str(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for(let id = 1; id < total; id++) str(String(offs[id]).padStart(10, "0") + " 00000 n \n");
  str(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type:"application/pdf" });
}
/* วางภาพลงหน้า A4 (พื้นหลังไล่สีเดียวกัน + เลขหน้า) แล้วแปลงเป็น JPEG */
async function abPageJpeg(src, i, n){
  const cv = document.createElement("canvas"); cv.width = AB_PW; cv.height = AB_PH;
  const c = cv.getContext("2d"), M = 48;
  const bg = c.createLinearGradient(0,0,AB_PW,AB_PH); bg.addColorStop(0,"#F3F7FF"); bg.addColorStop(1,"#FFF3F9"); c.fillStyle = bg; c.fillRect(0,0,AB_PW,AB_PH);
  const sw = src.width / 2, sh = src.height / 2, sc = Math.min((AB_PW - M*2) / sw, (AB_PH - M*2 - 36) / sh, 2.1), w = sw*sc, h = sh*sc;
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high"; c.drawImage(src, (AB_PW - w)/2, M, w, h);
  c.fillStyle = "#8A94AD"; c.font = `500 22px ${AB_FF}`; c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(`${hr.room} · ภาคเรียนที่ ${period.term} · หน้า ${i}/${n}`, AB_PW/2, AB_PH - 38);
  const blob = await new Promise(ok=> cv.toBlob(ok, "image/jpeg", 0.9));
  return { jpeg:new Uint8Array(await blob.arrayBuffer()), w:AB_PW, h:AB_PH };
}

/* ---------- หน้าต่างผลลัพธ์ไฟล์ (บันทึก / แชร์) ---------- */
function showFileResult(blob, o){
  const old = qs("#modalFileRes"); if(old){ const a = qs("#frSave", old); if(a && a.dataset.url) URL.revokeObjectURL(a.dataset.url); old.remove(); }
  const url = URL.createObjectURL(blob);
  const file = (window.File ? new File([blob], o.filename, { type:o.mime }) : null);
  const canShare = !!(file && navigator.canShare && navigator.canShare({ files:[file] }));
  const m = document.createElement("div"); m.className = "modal-backdrop"; m.id = "modalFileRes";
  m.innerHTML = `<div class="modal-sheet"><h3>${o.icon} ${esc(o.title)}</h3>
    <p class="hint" style="margin:-8px 0 14px;">${esc(o.note)} · ขนาด ${(blob.size/1048576).toFixed(1)} MB</p>
    <div class="modal-actions" style="flex-wrap:wrap;"><button class="btn btn-outline" data-close>ปิด</button>${canShare ? `<button class="btn btn-outline" id="frShare">📤 แชร์</button>` : ""}<a class="btn btn-primary" id="frSave" download="${esc(o.filename)}" style="text-align:center; text-decoration:none;">💾 บันทึกไฟล์</a></div></div>`;
  const a = qs("#frSave", m); a.href = url; a.dataset.url = url;
  document.body.appendChild(m);
  const close = ()=>{ m.classList.remove("active"); setTimeout(()=>{ URL.revokeObjectURL(url); m.remove(); }, 450); };
  qs("[data-close]", m).addEventListener("click", close);
  m.addEventListener("click", e=>{ if(e.target===m) close(); });
  if(canShare) qs("#frShare", m).addEventListener("click", async ()=>{ try{ await navigator.share({ files:[file], title:o.title }); }catch(e){ /* ผู้ใช้ยกเลิก */ } });
  requestAnimationFrame(()=> m.classList.add("active"));
}
const abTick = () => new Promise(r=> setTimeout(r, 0));
const abProgress = t => { const el = qs("#savingMsg"); if(el) el.textContent = t; };

/* ---------- คำสั่งที่ปุ่มเรียก ---------- */
async function hraShowOverviewImage(){
  showSaving("กำลังสร้างรูป...");
  try{
    const blob = await abPng(await drawHrOverviewCanvas()); hideSaving();
    showImgPreview(blob, { title:"ตัวอย่างรูปภาพรวมทั้งห้อง", filename:`ภาพรวมขาดลา-${abSafe(hr.room)}-ภาค${period.term}.png` });
  }catch(e){ hideSaving(); console.error(e); toast("สร้างรูปไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}
async function hraShowStudentImage(key){
  showSaving("กำลังสร้างรูป...");
  try{
    const D = hra.data || hraCompute(), r = D.rows.find(x=> x.st.key === key);
    const blob = await abPng(await drawHrStudentCanvas(key)); hideSaving();
    showImgPreview(blob, { title:"ตัวอย่างรูปรายคน", filename:`${String(r.st.no).padStart(2, "0")}-${abSafe(r.st.name)}-ขาดลา.png` });
  }catch(e){ hideSaving(); console.error(e); toast("สร้างรูปไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}
async function hraStudentsZip(){
  const D = hra.data || hraCompute(), rows = D.rows.slice().sort((a, b)=> (Number(a.st?.no ?? a.no) || 0) - (Number(b.st?.no ?? b.no) || 0));
  if(!rows.length){ toast("ไม่พบรายชื่อนักเรียน"); return; }
  showSaving("กำลังสร้างรูปรายคน...");
  try{
    const files = [];
    for(let i = 0; i < rows.length; i++){
      abProgress(`กำลังสร้างรูปรายคน ${i+1}/${rows.length}`); await abTick();
      const st = rows[i].st, blob = await abPng(await drawHrStudentCanvas(st.key));
      files.push({ name:`${String(st.no).padStart(2, "0")}-${abSafe(st.name)}.png`, data:new Uint8Array(await blob.arrayBuffer()) });
    }
    const zip = abZip(files); hideSaving();
    showFileResult(zip, { icon:"🗂️", title:"รูปรายคนทั้งห้อง (ZIP)", note:`${files.length} รูป แยกไฟล์ตามเลขที่ — แตกไฟล์แล้วส่งให้นักเรียน/ผู้ปกครองรายคนได้`, filename:`รูปรายคน-ขาดลา-${abSafe(hr.room)}-ภาค${period.term}.zip`, mime:"application/zip" });
  }catch(e){ hideSaving(); console.error(e); toast("สร้างไฟล์ ZIP ไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}
function hraPdfOptions(){
  openSheet({ title:"สรุป PDF ขาด ลา", who:`${esc(hr.room)} · ภาคเรียนที่ ${esc(period.term)}`,
    body:`<div style="display:flex; flex-direction:column; gap:10px; margin-bottom:14px; font-size:14.5px;">
      <label style="display:flex; gap:10px; align-items:flex-start;"><input type="checkbox" id="pdfOv" checked style="margin-top:4px;"><span><b>ภาพรวมทั้งห้อง</b><br><small style="color:var(--ink-soft);">ตามวัน · ตามวิชาเทียบเกณฑ์ มส. (เส้นประ) · คนที่เกินเกณฑ์แล้ว</small></span></label>
      <label style="display:flex; gap:10px; align-items:flex-start;"><input type="checkbox" id="pdfSub" checked style="margin-top:4px;"><span><b>ตารางทั้งห้องแยกตามวิชา</b><br><small style="color:var(--ink-soft);">หน้า “ขาด+ลา” (กรอบ/ป้าย มส. + แถวลิมิต) · หน้า “ขาด” · หน้า “ลา” — นักเรียนทุกคน × ทุกวิชา</small></span></label>
      <label style="display:flex; gap:10px; align-items:flex-start;"><input type="checkbox" id="pdfStu" checked style="margin-top:4px;"><span><b>รายคน (หน้าละ 1 คน)</b><br><small style="color:var(--ink-soft);">ขาด ลา แต่ละวัน · แต่ละวิชาเทียบเกณฑ์ มส. · รายการล่าสุด</small></span></label>
      <label style="display:flex; gap:10px; align-items:flex-start; margin-left:28px;"><input type="checkbox" id="pdfAll" checked style="margin-top:4px;"><span>รวมคนที่ไม่เคยขาด ลา ด้วย <small style="color:var(--ink-soft);">(ปิดเพื่อให้ไฟล์สั้นลง)</small></span></label>
    </div>`,
    actions:[{ text:"ยกเลิก", cls:"btn-outline" }, { text:"📄 สร้าง PDF", cls:"btn-primary", fn: ()=>{
      hraMakePdf({ overview:qs("#pdfOv").checked, subjects:qs("#pdfSub").checked, students:qs("#pdfStu").checked, all:qs("#pdfAll").checked });
    } }] });
}
async function hraMakePdf(opt){
  const D = hraNoLate(hra.data || hraCompute()), jobs = [];
  if(opt.overview) jobs.push(()=> drawHrOverviewCanvas());
  if(opt.subjects){
    if(D.hasTable){ ["al", "ab", "lv"].forEach(m=>{ const L = hraMatrix(D, m, "sub"); if(L.rows.some(x=> x.total > 0)) jobs.push(()=> drawHrAbsentCanvas({ mode:m, view:"sub", L })); }); }
    else{ const L = hraMatrix(D, "al", "day"); if(L.rows.some(x=> x.total > 0)) jobs.push(()=> drawHrAbsentCanvas({ mode:"al", view:"day", L })); }
  }
  if(opt.students){
    D.rows.slice().sort((a, b)=> (Number(a.st.no) || 0) - (Number(b.st.no) || 0)).filter(r=> opt.all || r.list.length).forEach(r=> jobs.push(()=> drawHrStudentCanvas(r.st.key)));
  }
  if(!jobs.length){ toast("ไม่มีหน้าให้สร้าง — เลือกอย่างน้อยหนึ่งส่วน"); return; }
  showSaving("กำลังสร้าง PDF...");
  try{
    const pages = [];
    for(let i = 0; i < jobs.length; i++){
      abProgress(`กำลังสร้าง PDF หน้า ${i+1}/${jobs.length}`); await abTick();
      pages.push(await abPageJpeg(await jobs[i](), i+1, jobs.length));
    }
    const blob = abPdf(pages); hideSaving();
    showFileResult(blob, { icon:"📄", title:"สรุปขาด ลา (PDF)", note:`${pages.length} หน้า · ขนาด A4`, filename:`สรุปขาดลา-${abSafe(hr.room)}-ภาค${period.term}.pdf`, mime:"application/pdf" });
  }catch(e){ hideSaving(); console.error(e); toast("สร้าง PDF ไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}
function hraMenu(){
  if(!hra.last){ toast("ยังไม่มีข้อมูลให้สร้างรูป"); return; }
  const items = [
    ["table", "🖼️", "รูปตารางที่เห็นอยู่", "ตามโหมด/มุมมองที่เลือกบนจอ · คัดลอกหรือบันทึกรูป"],
    ["overview", "🏫", "รูปภาพรวมทั้งห้อง", "ตามวัน · ตามวิชาเทียบเกณฑ์ มส. · คนที่เกินเกณฑ์แล้ว"],
    ["zip", "🗂️", "รูปรายคนทั้งห้อง (แยกไฟล์ ZIP)", "1 คน = 1 รูป ตั้งชื่อไฟล์ตามเลขที่และชื่อ"],
    ["pdf", "📄", "สรุปรวมเป็น PDF", "ภาพรวม + ตารางรายวิชา (มี มส.) + รายคน ในไฟล์เดียว"]
  ];
  openSheet({ title:"รูป / PDF สรุปขาด ลา", who:`${esc(hr.room)} · ภาคเรียนที่ ${esc(period.term)}`,
    body:`<div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">${items.map(x=> `<button type="button" class="btn btn-outline" data-hm="${x[0]}" style="text-align:left; height:auto; padding:11px 14px; line-height:1.35;"><b>${x[1]} ${x[2]}</b><small style="display:block; font-weight:400; color:var(--ink-soft);">${x[3]}</small></button>`).join("")}</div>`,
    actions:[{ text:"ปิด", cls:"btn-outline" }] });
  qs("#sgBody").onclick = e=>{
    const b = e.target.closest("[data-hm]"); if(!b) return;
    closeSheet();
    ({ table:hraShowImage, overview:hraShowOverviewImage, zip:hraStudentsZip, pdf:hraPdfOptions })[b.dataset.hm]();
  };
}

/* ปุ่มรูป: สร้างด้วย JS ต่อท้ายปุ่มเรียงลำดับ (ไม่ต้องแก้ HTML) */
(function addHraImgBtn(){
  const sortBtn = qs("#hraSort"); if(!sortBtn || qs("#hraImg")) return;
  const b = document.createElement("button"); b.id = "hraImg"; b.type = "button"; b.className = "btn btn-primary btn-sm"; b.textContent = "📸 รูป / PDF";
  sortBtn.after(b); b.addEventListener("click", hraMenu);
})();

qs("#hrGoAbsent")?.addEventListener("click", openHrAbsent);
qs("#hraBack")?.addEventListener("click", ()=> showView("view-homeroom"));
qs("#hraMode")?.addEventListener("click", e=>{ const b = e.target.closest("[data-m]"); if(b){ hra.mode = b.dataset.m; renderHrAbsent(); } });
qs("#hraView")?.addEventListener("click", e=>{ const b = e.target.closest("[data-v]"); if(b){ hra.view = b.dataset.v; hra.sortCol = null; renderHrAbsent(); } });
qs("#hraSort")?.addEventListener("click", ()=>{ hra.sort = (hra.sort === "no" || hra.sortCol != null) ? "most" : "no"; hra.sortCol = null; renderHrAbsent(); });
qs("#view-hr-absent")?.addEventListener("click", e=>{
  if(e.target.closest("#hraGoTable")){ openHrTable(); return; }
  if(e.target.closest("#hraDayDesc")){ hra.dayDesc = !hra.dayDesc; renderHrAbsent(); return; }
  if(e.target.closest("#hraMsMore")){ hra.msAll = !hra.msAll; renderHrAbsent(); return; }
  const th = e.target.closest("th.ab-col");
  if(th){ hra.sortCol = (String(hra.sortCol) === th.dataset.c) ? null : th.dataset.c; renderHrAbsent(); return; }
  const tr = e.target.closest(".ab-row");
  if(tr) openHrAbsentDetail(tr.dataset.k);
});

/* ================= จัดที่นั่งนักเรียน (ผังห้องมุมมองจากด้านบน) =================
   ลากโต๊ะมาวางในผัง · ลากนักเรียนไปวางที่โต๊ะ (มีรูป = ใช้รูปเป็นไอคอน · ไม่มีรูป = ใช้ชื่อ) · มีโต๊ะครูหน้าห้อง
   ผังเก็บไว้ในเครื่อง (localStorage) แยกตามห้อง + ภาคเรียน และบันทึกอัตโนมัติทุกครั้งที่แก้ */
const HSE_W = 920, HSE_GRID = 10, HSE_MIN_H = 560;
const HSE_DESK = { 1:{ w:96, h:88 }, 2:{ w:192, h:88 } };
const HSE_TEACHER = { w:176, h:56 };
const HSE_TITLE_RE = /^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|น\.ส\.|นาย|นาง)\s*/;
const hse = { desks:[], teacher:{ x:372, y:50 }, sel:null, pick:null, z:1, drag:null, roster:[], byKey:new Map(), full:false, fs:false };
const hseStoreKey = () => `kc_seat_v1|${period.term}|${hr.room}`;
const hseActive = () => qs("#view-hr-seat").classList.contains("active");
const hseSnap = v => Math.round(v / HSE_GRID) * HSE_GRID;
const hseUid = () => "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hseDesk = id => hse.desks.find(d=> d.id === id);
const hseDim = d => HSE_DESK[d.t];
const hseShort = st => st.nick || st.name.replace(HSE_TITLE_RE, "");
const hseClampX = (x, w) => Math.max(0, Math.min(HSE_W - w, x));
const hseClampY = y => Math.max(44, Math.min(2400, y));

function hseRoster(){
  hse.roster = hrStudents().slice().sort((a, b)=> (Number(a.no) || 0) - (Number(b.no) || 0));
  hse.byKey = new Map(hse.roster.map(s=> [s.key, s]));
}
function hseLoad(){
  hse.desks = []; hse.sel = hse.pick = null;
  hse.teacher = { x:Math.round((HSE_W - HSE_TEACHER.w) / 2 / HSE_GRID) * HSE_GRID, y:50 };
  let raw = null; try{ raw = JSON.parse(localStorage.getItem(hseStoreKey())); }catch(e){ raw = null; }
  if(!raw || !Array.isArray(raw.desks)) return;
  const seen = new Set();
  raw.desks.forEach(d=>{
    const t = d && d.t === 2 ? 2 : 1, x = Number(d && d.x), y = Number(d && d.y);
    if(!isFinite(x) || !isFinite(y)) return;
    const seats = [];
    for(let i = 0; i < t; i++){
      const k = d.s && d.s[i];
      if(k && hse.byKey.has(k) && !seen.has(k)){ seen.add(k); seats.push(k); } else seats.push(null);   // นักเรียนที่ไม่อยู่ในห้องแล้ว/ซ้ำ → ปล่อยที่นั่งว่าง
    }
    hse.desks.push({ id:String(d.id || hseUid()), t, x:hseClampX(x, HSE_DESK[t].w), y:hseClampY(y), seats });
  });
  const T = raw.teacher;
  if(T && isFinite(T.x) && isFinite(T.y)) hse.teacher = { x:hseClampX(Number(T.x), HSE_TEACHER.w), y:hseClampY(Number(T.y)) };
}
let _hseWarned = false;
function hseSave(){
  try{
    localStorage.setItem(hseStoreKey(), JSON.stringify({ v:1, teacher:hse.teacher, desks:hse.desks.map(d=> ({ id:d.id, t:d.t, x:d.x, y:d.y, s:d.seats })) }));
  }catch(e){ if(!_hseWarned){ _hseWarned = true; toast("เก็บผังในเครื่องไม่ได้ (พื้นที่เต็ม/ปิดการเก็บข้อมูล)"); } }
}

/* ---------- ตำแหน่งนักเรียน / ที่นั่ง ---------- */
function hseWhere(key){
  for(const d of hse.desks){ const i = d.seats.indexOf(key); if(i >= 0) return { type:"slot", d:d.id, i }; }
  return { type:"tray" };
}
function hseSeatList(){   // ที่นั่งเรียงตามลำดับการอ่าน (แถวหน้า→หลัง ซ้าย→ขวา)
  const ds = hse.desks.slice().sort((a, b)=> Math.round(a.y / 40) - Math.round(b.y / 40) || a.x - b.x);
  const out = []; ds.forEach(d=> d.seats.forEach((_, i)=> out.push({ d:d.id, i }))); return out;
}
function hsePlace(key, to){
  const from = hseWhere(key);
  if(to.type === "tray"){ if(from.type === "slot") hseDesk(from.d).seats[from.i] = null; }
  else{
    const dd = hseDesk(to.d); if(!dd) return;
    const occ = dd.seats[to.i];
    if(occ === key) return;
    dd.seats[to.i] = key;
    if(from.type === "slot") hseDesk(from.d).seats[from.i] = occ || null;   // ที่นั่งปลายทางมีคนอยู่ = สลับที่กัน
  }
  hseSave(); hseRender();
}

/* ---------- วาด ---------- */
function hseStageH(){
  let b = hse.teacher.y + HSE_TEACHER.h;
  hse.desks.forEach(d=>{ b = Math.max(b, d.y + hseDim(d).h); });
  return Math.max(HSE_MIN_H, b + 110);
}
function hseStuHTML(st, from){
  const photo = !!photoSrc(st.photo), nm = hseShort(st);
  return `<div class="hse-stu${hse.pick === st.key ? " pick" : ""}" data-k="${esc(st.key)}" data-from="${esc(from)}" title="${esc(hrLabel(st))}">` +
    (photo ? hrAvatar(st, "hse-av", true) + `<span class="hse-nm">${esc(nm)}</span>`
           : `<span class="hse-chip">${st.no !== "" && st.no != null ? `<b>${esc(st.no)}</b>` : ""}<span>${esc(nm)}</span></span>`) + `</div>`;
}
function hseDeskHTML(d){
  const dim = hseDim(d);
  let h = `<div class="hse-desk ${d.t === 2 ? "double" : "single"}${hse.sel === d.id ? " sel" : ""}" data-id="${esc(d.id)}" style="left:${d.x}px;top:${d.y}px;width:${dim.w}px;height:${dim.h}px;">`;
  d.seats.forEach((k, i)=>{
    const st = k && hse.byKey.get(k);
    h += st ? `<div class="hse-slot" data-d="${esc(d.id)}" data-i="${i}">${hseStuHTML(st, d.id + ":" + i)}</div>`
            : `<div class="hse-slot empty" data-d="${esc(d.id)}" data-i="${i}">＋</div>`;
  });
  return h + `</div>`;
}
function hseApplyZoom(){
  const H = hseStageH(), z = hse.z, st = qs("#hseStage"), zw = qs("#hseZwrap");
  st.style.height = H + "px"; st.style.transform = `scale(${z})`;
  zw.style.width = Math.round(HSE_W * z) + "px"; zw.style.height = Math.round(H * z) + "px";
}
function renderHseStage(){
  const T = HSE_TEACHER;
  let h = `<div class="hse-board">กระดาน · หน้าห้อง</div>` +
    `<div class="hse-desk teacher${hse.sel === "T" ? " sel" : ""}" data-id="T" style="left:${hse.teacher.x}px;top:${hse.teacher.y}px;width:${T.w}px;height:${T.h}px;">🧑‍🏫 โต๊ะครู</div>`;
  hse.desks.forEach(d=>{ h += hseDeskHTML(d); });
  if(!hse.desks.length) h += `<div class="hse-hint">ยังไม่มีโต๊ะในผัง<br>กด “＋ โต๊ะเดี่ยว / ＋ โต๊ะคู่” แล้วลากไปวางตามต้องการ<br>หรือกด “⚡ สร้างแถวอัตโนมัติ” ให้ครบทั้งห้องในครั้งเดียว</div>`;
  qs("#hseStage").innerHTML = h + `<div class="hse-back">ท้ายห้อง</div>`;
}
function renderHseTray(){
  const seated = new Set(); hse.desks.forEach(d=> d.seats.forEach(k=>{ if(k) seated.add(k); }));
  const left = hse.roster.filter(s=> !seated.has(s.key));
  qs("#hseTrayN").textContent = left.length ? `${left.length} คน · ลากไปวางที่โต๊ะ หรือแตะชื่อแล้วแตะที่นั่ง` : "";
  qs("#hseTray").innerHTML = !hse.roster.length ? `<div class="hse-tray-done" style="color:var(--ink-soft);">ไม่พบรายชื่อนักเรียนในห้องนี้</div>`
    : left.length ? left.map(s=> hseStuHTML(s, "tray")).join("") : `<div class="hse-tray-done">✓ จัดที่นั่งครบทุกคนแล้ว</div>`;
}
function renderHseInfo(){
  const seats = hse.desks.reduce((t, d)=> t + d.t, 0);
  const seated = hse.desks.reduce((t, d)=> t + d.seats.filter(k=> k && hse.byKey.has(k)).length, 0);
  qs("#hseInfo").innerHTML = `<span>โต๊ะ <b>${hse.desks.length}</b> ตัว</span><span>ที่นั่ง <b>${seats}</b></span><span>นั่งแล้ว <b>${seated}/${hse.roster.length}</b> คน</span>` +
    (seats < hse.roster.length ? `<span style="color:#B3261E;">ที่นั่งยังไม่พอ ขาดอีก ${hse.roster.length - seats} ที่</span>` : "");
}
function renderHseSelBar(){
  const bar = qs("#hseSelBar");
  if(hse.pick && hse.byKey.has(hse.pick)){
    const st = hse.byKey.get(hse.pick), seated = hseWhere(hse.pick).type === "slot";
    bar.innerHTML = `<span>📌 เลือก <b>${esc(hseShort(st))}</b> · แตะที่นั่งเพื่อวาง</span>${seated ? `<button type="button" data-s="unseatpick">↩ เก็บออกจากที่นั่ง</button>` : ""}<button type="button" data-s="unpick">ยกเลิก</button>`;
    bar.classList.add("on"); return;
  }
  if(!hse.sel){ bar.classList.remove("on"); bar.innerHTML = ""; return; }
  bar.classList.add("on");
  if(hse.sel === "T"){ bar.innerHTML = `<span>🧑‍🏫 เลือกโต๊ะครู · ลากเพื่อย้าย</span><button type="button" data-s="off">✓ เสร็จ</button>`; return; }
  const d = hseDesk(hse.sel); if(!d){ hse.sel = null; bar.classList.remove("on"); bar.innerHTML = ""; return; }
  bar.innerHTML = `<span>เลือก${d.t === 2 ? "โต๊ะคู่" : "โต๊ะเดี่ยว"} · ลากเพื่อย้าย</span><button type="button" data-s="dup">⧉ ทำสำเนา</button><button type="button" data-s="empty">↩ เก็บนักเรียนออก</button><button type="button" class="danger" data-s="del">🗑 ลบโต๊ะ</button><button type="button" data-s="off">✓ เสร็จ</button>`;
}
function hseRender(){ renderHseStage(); renderHseTray(); renderHseInfo(); renderHseSelBar(); hseApplyZoom(); }

function hseFit(minZ){
  const sc = qs("#hseScroll"), w = sc.clientWidth;
  if(hse.full){   // โหมดเต็มจอ: ย่อ/ขยายให้เห็นทั้งผังพอดีทั้งกว้างและสูง (ไม่ต้องเลื่อน)
    const h = sc.clientHeight;
    hse.z = (w && h) ? Math.max(.2, Math.min(1.6, (w - 2) / HSE_W, (h - 2) / hseStageH())) : .5;
    hseApplyZoom(); return;
  }
  hse.z = w ? Math.min(1, Math.max(minZ, (w - 2) / HSE_W)) : .5;
  hseApplyZoom();
}
/* ---------- โหมดเต็มจอ: เครื่องมืออยู่แถบบน · ผังอยู่กลาง · รูปนักเรียนอยู่ล่าง ---------- */
function hseSetFull(on){
  on = !!on; if(on === hse.full) return;
  hse.full = on;
  document.body.classList.toggle("hse-full", on);
  const b = qs('#hseBar [data-a="full"]'); if(b) b.textContent = on ? "⤡ ออกจากเต็มจอ" : "⤢ เต็มจอ";
  hse.sel = hse.pick = null;
  if(on){ hse.fs = true; requestFS(document.documentElement); } else { hse.fs = false; exitFS(); }
  hseRender();
  const refit = ()=>{ if(hseActive()) hseFit(on ? .2 : .45); };
  requestAnimationFrame(refit); setTimeout(refit, 150); setTimeout(refit, 450);   // รอเบราว์เซอร์สลับ fullscreen เสร็จแล้ววัดขนาดซ้ำ
}
[ "fullscreenchange","webkitfullscreenchange","mozfullscreenchange","MSFullscreenChange" ].forEach(ev=>
  document.addEventListener(ev, ()=>{
    const inFS = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
    if(!inFS && hse.full && hse.fs) hseSetFull(false);   // กด Esc / ปุ่มย้อนกลับของระบบ → ออกจากโหมดเต็มจอของผังด้วย
  })
);
let _hseRz = 0;
window.addEventListener("resize", ()=>{
  if(!hse.full || !hseActive()) return;
  cancelAnimationFrame(_hseRz); _hseRz = requestAnimationFrame(()=> hseFit(.2));   // หมุนจอ/ย่อขยายหน้าต่าง → จัดผังให้พอดีใหม่
});
function hseZoom(dz){ hse.z = Math.max(.3, Math.min(1.6, Math.round((hse.z + dz) * 100) / 100)); hseApplyZoom(); }

async function openHrSeat(){
  exitFocusMode();
  if(!hr.room){ toast("ยังไม่ได้เลือกห้องประจำชั้น"); return; }
  hseRoster(); hseLoad();
  qs("#hseSub").textContent = `${hr.room} · ภาคเรียนที่ ${period.term}`;
  renderPeriodBars();
  showView("view-hr-seat");
  hseRender();
  requestAnimationFrame(()=> hseFit(.45));
}

/* ---------- เพิ่ม / ลบโต๊ะ ---------- */
function hseFreeSpot(t){
  const w = HSE_DESK[t].w, h = HSE_DESK[t].h, gap = 14;
  const rects = hse.desks.map(d=> ({ x:d.x, y:d.y, w:hseDim(d).w, h:hseDim(d).h })).concat([{ x:hse.teacher.x, y:hse.teacher.y, w:HSE_TEACHER.w, h:HSE_TEACHER.h }]);
  const hit = (x, y)=> rects.some(r=> x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y);
  for(let y = 130; y < 2400; y += h + gap) for(let x = 30; x + w <= HSE_W - 30; x += 10) if(!hit(x, y)) return { x:hseSnap(x), y:hseSnap(y) };
  return { x:30, y:130 };
}
function hseAddDesk(t){
  const p = hseFreeSpot(t), d = { id:hseUid(), t, x:p.x, y:p.y, seats:Array(t).fill(null) };
  hse.desks.push(d); hse.sel = d.id; hse.pick = null; hseSave(); hseRender();
  const el = qs(`#hseStage .hse-desk[data-id="${d.id}"]`); if(el && el.scrollIntoView) el.scrollIntoView({ block:"nearest", inline:"nearest" });
}
function hseDelDesk(id){
  const i = hse.desks.findIndex(d=> d.id === id); if(i < 0) return;
  hse.desks.splice(i, 1); hse.sel = null; hseSave(); hseRender(); toast("ลบโต๊ะแล้ว (นักเรียนกลับไปอยู่ในกล่องด้านล่าง)");
}

/* ---------- สร้างแถวอัตโนมัติ ---------- */
function hseAutoOpen(){
  const N = hse.roster.length;
  if(!N){ toast("ไม่พบรายชื่อนักเรียนในห้องนี้"); return; }
  let t = 2, cols = 3;
  const gapOf = tt => tt === 2 ? 28 : 18;
  const maxCols = tt => Math.max(1, Math.floor((HSE_W - 40 + gapOf(tt)) / (HSE_DESK[tt].w + gapOf(tt))));
  openSheet({ title:"สร้างแถวโต๊ะอัตโนมัติ", who:`${esc(hr.room)} · นักเรียน ${N} คน`,
    body:`<div class="field"><label>แบบโต๊ะ</label><div class="seg" id="hseAutoT"><button type="button" data-n="2" class="on">โต๊ะคู่</button><button type="button" data-n="1">โต๊ะเดี่ยว</button></div></div>
      <div class="field"><label>จำนวนโต๊ะต่อแถว</label><input id="hseAutoCols" type="number" inputmode="numeric" min="1" max="8" value="3"></div>
      <label style="display:flex; gap:10px; align-items:center; margin:2px 0 10px; font-size:14px;"><input type="checkbox" id="hseAutoFill"> จัดนักเรียนเข้าที่นั่งตามเลขที่ให้เลย</label>
      <div class="hint" id="hseAutoPrev"></div>`,
    actions:[{ text:"ยกเลิก", cls:"btn-outline" }, { text:"⚡ สร้างผัง", cls:"btn-primary", fn:()=> hseAutoBuild(t, cols, qs("#hseAutoFill").checked) }] });
  const prev = ()=>{
    cols = Math.max(1, Math.min(maxCols(t), Math.floor(Number(qs("#hseAutoCols").value)) || 1));
    const nDesk = Math.ceil(N / t);
    qs("#hseAutoPrev").textContent = `จะได้ ${Math.ceil(nDesk / cols)} แถว · ${nDesk} โต๊ะ · ${nDesk * t} ที่นั่ง (สูงสุด ${maxCols(t)} โต๊ะต่อแถว)`;
  };
  qsa("#hseAutoT button").forEach(b=> b.addEventListener("click", ()=>{
    t = Number(b.dataset.n); qsa("#hseAutoT button").forEach(x=> x.classList.toggle("on", x === b));
    qs("#hseAutoCols").value = t === 2 ? 3 : 6; prev();
  }));
  qs("#hseAutoCols").addEventListener("input", prev);
  prev();
}
async function hseAutoBuild(t, cols, fill){
  const N = hse.roster.length, dw = HSE_DESK[t].w, gx = t === 2 ? 28 : 18, rowH = HSE_DESK[t].h + 24;
  cols = Math.max(1, Math.min(cols, Math.floor((HSE_W - 40 + gx) / (dw + gx))));
  if(hse.desks.length && !(await confirmDialog({ title:"สร้างแถวโต๊ะใหม่?", icon:"⚡", message:"โต๊ะที่จัดไว้เดิมจะถูกแทนที่ด้วยแถวใหม่\n(คนที่นั่งอยู่แล้วจะเรียงเข้าที่นั่งใหม่ตามลำดับเดิม)", okText:"สร้างใหม่", cancelText:"ยกเลิก" }))) return;
  const prev = hseSeatList().map(s=> hseDesk(s.d).seats[s.i]).filter(Boolean);
  const nDesk = Math.ceil(N / t), x0 = (HSE_W - (cols * dw + (cols - 1) * gx)) / 2, desks = [];
  for(let i = 0; i < nDesk; i++){
    desks.push({ id:hseUid() + i, t, x:hseClampX(hseSnap(x0 + (i % cols) * (dw + gx)), dw), y:140 + Math.floor(i / cols) * rowH, seats:Array(t).fill(null) });
  }
  const order = fill ? hse.roster.map(s=> s.key) : prev;
  let n = 0; desks.forEach(d=> d.seats.forEach((_, i)=>{ if(n < order.length) d.seats[i] = order[n++]; }));
  hse.desks = desks; hse.sel = hse.pick = null; hseSave(); hseRender();
  toast(`สร้างแล้ว ${nDesk} โต๊ะ ✓`);
}

/* ---------- สุ่ม / เก็บออก / ล้าง ---------- */
async function hseRandom(){
  const seats = hseSeatList();
  if(!seats.length){ toast("ยังไม่มีโต๊ะ — เพิ่มโต๊ะก่อนครับ"); return; }
  if(hse.desks.some(d=> d.seats.some(Boolean)) && !(await confirmDialog({ title:"สุ่มที่นั่งใหม่?", icon:"🎲", message:"ที่นั่งที่จัดไว้ตอนนี้จะถูกสับใหม่ทั้งหมด", okText:"สุ่มเลย", cancelText:"ยกเลิก" }))) return;
  const keys = hse.roster.map(s=> s.key);
  for(let i = keys.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  hse.desks.forEach(d=>{ d.seats = d.seats.map(()=> null); });
  seats.forEach((s, i)=>{ if(keys[i]) hseDesk(s.d).seats[s.i] = keys[i]; });
  hse.pick = null; hseSave(); hseRender();
  toast(keys.length > seats.length ? `สุ่มแล้ว · ที่นั่งไม่พอ เหลือ ${keys.length - seats.length} คนอยู่ในกล่องด้านล่าง` : "สุ่มที่นั่งแล้ว 🎲");
}
async function hseUnseatAll(){
  if(!hse.desks.some(d=> d.seats.some(Boolean))){ toast("ยังไม่มีนักเรียนนั่งที่โต๊ะ"); return; }
  if(!(await confirmDialog({ title:"เก็บนักเรียนออกทั้งหมด?", icon:"↩", message:"นักเรียนทุกคนจะกลับไปอยู่ในกล่องด้านล่าง\n(โต๊ะยังอยู่ที่เดิม)", okText:"เก็บออก", cancelText:"ไม่เก็บ" }))) return;
  hse.desks.forEach(d=>{ d.seats = d.seats.map(()=> null); }); hse.pick = null; hseSave(); hseRender();
}
async function hseClearAll(){
  if(!hse.desks.length){ toast("ผังยังว่างอยู่แล้ว"); return; }
  if(!(await confirmDialog({ title:"ล้างผังที่นั่ง?", icon:"🧹", danger:true, message:"ลบโต๊ะทั้งหมดและเอานักเรียนออกจากที่นั่ง\n(โต๊ะครูยังอยู่)", okText:"ล้างผัง", cancelText:"ไม่ล้าง" }))) return;
  hse.desks = []; hse.sel = hse.pick = null; hseSave(); hseRender();
}

/* ---------- ลากวาง (Pointer Events: ใช้ได้ทั้งเมาส์และนิ้วบนมือถือ) ---------- */
function hseTargetAt(x, y){
  const el = document.elementFromPoint(x, y); if(!el) return null;
  if(el.closest("#hseTrayW")) return { type:"tray", el:qs("#hseTrayW") };
  const slot = el.closest("#view-hr-seat .hse-slot");
  if(slot) return { type:"slot", d:slot.dataset.d, i:Number(slot.dataset.i), el:slot };
  const desk = el.closest("#view-hr-seat .hse-desk:not(.teacher)");
  if(desk){   // วางบนโต๊ะแต่ไม่โดนช่อง → เลือกช่องที่ใกล้ที่สุด
    let best = null, bd = 1e9;
    qsa(".hse-slot", desk).forEach(s=>{ const r = s.getBoundingClientRect(), dd = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)); if(dd < bd){ bd = dd; best = s; } });
    if(best) return { type:"slot", d:best.dataset.d, i:Number(best.dataset.i), el:best };
  }
  return null;
}
function hseDragEnd(){
  const d = hse.drag; if(!d) return;
  if(d.ghost) d.ghost.remove();
  if(d.src) d.src.classList.remove("hse-src");
  if(d.el) d.el.classList.remove("dragging");
  qsa(".hse-slot.over, #hseTrayW.over").forEach(x=> x.classList.remove("over"));
  document.body.classList.remove("hse-dragging");
  hse.drag = null;
}
function hseAutoScroll(e){
  const edge = 70, tr = qs("#hseTrayW").getBoundingClientRect();
  if(e.clientY < edge) window.scrollBy(0, -14); else if(e.clientY > tr.top - 50 && e.clientY < tr.top) window.scrollBy(0, 14);
  const sc = qs("#hseScroll"), r = sc.getBoundingClientRect();
  if(sc.scrollWidth > sc.clientWidth){ if(e.clientX < r.left + 40) sc.scrollLeft -= 14; else if(e.clientX > r.right - 40) sc.scrollLeft += 14; }
}
document.addEventListener("pointerdown", e=>{
  if(!hseActive()) return;
  if(e.pointerType === "mouse" && e.button !== 0) return;
  if(hse.drag){ if(!e.isPrimary) return; hseDragEnd(); }   // ปล่อยค้างจากครั้งก่อน (เช่น ปล่อยนิ้วนอกจอ) → เริ่มใหม่
  const stu = e.target.closest("#view-hr-seat .hse-stu");
  if(stu){ hse.drag = { kind:"stu", key:stu.dataset.k, src:stu, sx:e.clientX, sy:e.clientY, started:false, ghost:null, pid:e.pointerId }; return; }
  const desk = e.target.closest("#view-hr-seat .hse-desk"); if(!desk) return;
  const id = desk.dataset.id, o = id === "T" ? hse.teacher : hseDesk(id); if(!o) return;
  hse.drag = { kind:"desk", id, el:desk, ox:o.x, oy:o.y, nx:o.x, ny:o.y, w:id === "T" ? HSE_TEACHER.w : hseDim(o).w, sx:e.clientX, sy:e.clientY, started:false, pid:e.pointerId, target:e.target };
});
document.addEventListener("pointermove", e=>{
  const d = hse.drag; if(!d || e.pointerId !== d.pid) return;
  if(!d.started){
    if(Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < (e.pointerType === "mouse" ? 5 : 8)) return;
    d.started = true; document.body.classList.add("hse-dragging");
    if(d.kind === "stu"){
      const g = document.createElement("div"); g.className = "hse-ghost"; g.innerHTML = d.src.innerHTML;
      document.body.appendChild(g); d.ghost = g; d.src.classList.add("hse-src");
    }else d.el.classList.add("dragging");
  }
  e.preventDefault();
  if(d.kind === "stu"){
    d.ghost.style.left = e.clientX + "px"; d.ghost.style.top = e.clientY + "px";
    qsa(".hse-slot.over, #hseTrayW.over").forEach(x=> x.classList.remove("over"));
    const t = hseTargetAt(e.clientX, e.clientY); if(t) t.el.classList.add("over");
  }else{
    d.nx = hseClampX(hseSnap(d.ox + (e.clientX - d.sx) / hse.z), d.w); d.ny = hseClampY(hseSnap(d.oy + (e.clientY - d.sy) / hse.z));
    d.el.style.left = d.nx + "px"; d.el.style.top = d.ny + "px";
  }
  hseAutoScroll(e);
}, { passive:false });
document.addEventListener("pointerup", e=>{
  const d = hse.drag; if(!d || e.pointerId !== d.pid) return;
  if(!d.started){ hseDragEnd(); hseTap(d); return; }
  if(d.kind === "stu"){
    const t = hseTargetAt(e.clientX, e.clientY); hseDragEnd();
    if(t) hsePlace(d.key, t.type === "tray" ? { type:"tray" } : { type:"slot", d:t.d, i:t.i });
  }else{
    const o = d.id === "T" ? hse.teacher : hseDesk(d.id); if(o){ o.x = d.nx; o.y = d.ny; }
    hseDragEnd(); hseSave(); hseRender();
  }
});
document.addEventListener("pointercancel", ()=> hseDragEnd());
document.addEventListener("contextmenu", e=>{ if(hse.drag && hse.drag.started) e.preventDefault(); });
document.addEventListener("dragstart", e=>{ if(e.target.closest && e.target.closest("#view-hr-seat")) e.preventDefault(); });

/* แตะ (ไม่ได้ลาก): แตะนักเรียน → เลือกไว้ แล้วแตะที่นั่งเพื่อวาง · แตะโต๊ะ → เลือกโต๊ะ (มีปุ่มทำสำเนา/ลบ) */
function hseTap(d){
  if(d.kind === "stu"){
    const w = hseWhere(d.key);
    if(hse.pick && hse.pick !== d.key && w.type === "slot"){ const k = hse.pick; hse.pick = null; hsePlace(k, w); return; }   // เลือกคนไว้แล้วแตะคนที่นั่งอยู่ = สลับที่
    hse.pick = hse.pick === d.key ? null : d.key; hse.sel = null; hseRender(); return;
  }
  const slot = d.target && d.target.closest ? d.target.closest(".hse-slot") : null;
  if(hse.pick && slot){ const k = hse.pick; hse.pick = null; hsePlace(k, { type:"slot", d:slot.dataset.d, i:Number(slot.dataset.i) }); return; }
  hse.pick = null; hse.sel = hse.sel === d.id ? null : d.id; hseRender();
}
qs("#hseSelBar")?.addEventListener("click", e=>{
  const b = e.target.closest("[data-s]"); if(!b) return;
  const a = b.dataset.s, d = hse.sel && hse.sel !== "T" ? hseDesk(hse.sel) : null;
  if(a === "unpick"){ hse.pick = null; hseRender(); }
  else if(a === "unseatpick"){ const k = hse.pick; hse.pick = null; if(k) hsePlace(k, { type:"tray" }); }
  else if(a === "off"){ hse.sel = null; hseRender(); }
  else if(a === "del" && d) hseDelDesk(d.id);
  else if(a === "empty" && d){ d.seats = d.seats.map(()=> null); hseSave(); hseRender(); }
  else if(a === "dup" && d){
    const p = hseFreeSpot(d.t), n = { id:hseUid(), t:d.t, x:p.x, y:p.y, seats:Array(d.t).fill(null) };
    hse.desks.push(n); hse.sel = n.id; hseSave(); hseRender();
  }
});
document.addEventListener("keydown", e=>{
  if(!hseActive()) return;
  if(/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement && document.activeElement.tagName) || "")) return;
  if(e.key === "Escape"){ hse.sel = null; hse.pick = null; hseRender(); }
  else if((e.key === "Delete" || e.key === "Backspace") && hse.sel && hse.sel !== "T"){ e.preventDefault(); hseDelDesk(hse.sel); }
});

/* ---------- รูปผังที่นั่ง (แสดงตัวอย่าง → คัดลอกรูป / บันทึกรูป / แชร์) ---------- */
async function hseLoadPhoto(st){
  const raw = String(st.photo || "").trim(); if(!raw) return null;
  const id = photoId(raw); let url = "";
  if(id){
    url = hrPhotoCache.get(id) || "";
    if(!url){ try{ const r = await apiGet("photo&id=" + encodeURIComponent(id), 2); if(r && r.dataUrl){ url = r.dataUrl; hrPhotoCache.set(id, url); } }catch(e){} }
  }else if(/^data:/.test(raw)) url = raw;
  if(!url) return null;
  return new Promise(ok=>{ const im = new Image(); im.onload = ()=> ok(im); im.onerror = ()=> ok(null); im.src = url; });
}
async function hseDrawCanvas(){
  const K = await abKit(), { F, mw, ell } = K;
  const seatedKeys = []; hse.desks.forEach(d=> d.seats.forEach(k=>{ if(k && hse.byKey.has(k)) seatedKeys.push(k); }));
  const seatedSet = new Set(seatedKeys), left = hse.roster.filter(s=> !seatedSet.has(s.key));
  const imgs = new Map(), need = seatedKeys.map(k=> hse.byKey.get(k)).filter(s=> s.photo);
  for(let i = 0; i < need.length; i += 5){
    abProgress(`กำลังโหลดรูปนักเรียน ${Math.min(i + 5, need.length)}/${need.length}`);
    await Promise.all(need.slice(i, i + 5).map(async s=>{ imgs.set(s.key, await hseLoadPhoto(s)); }));
  }
  const T = HSE_TEACHER;
  const parts = hse.desks.map(d=> ({ x:d.x, y:d.y, w:hseDim(d).w, h:hseDim(d).h })).concat([{ x:hse.teacher.x, y:hse.teacher.y, w:T.w, h:T.h }]);
  let minX = Math.min(...parts.map(p=> p.x)) - 24, maxX = Math.max(...parts.map(p=> p.x + p.w)) + 24;
  if(maxX - minX < 560){ const ex = (560 - (maxX - minX)) / 2; minX -= ex; maxX += ex; }
  const PY0 = Math.min(...parts.map(p=> p.y)) - 48, PY1 = Math.max(...parts.map(p=> p.y + p.h)) + 36;
  const planW = maxX - minX, planH = PY1 - PY0;
  const W = 960, CW = W - AB_PAD * 2, s = Math.min(1.35, (CW - 32) / planW), cardH = planH * s + 28;
  const unLines = [];
  if(left.length){
    let line = "";
    left.map(x=> `${x.no}. ${hseShort(x)}`).forEach(t=>{
      const next = line ? line + "    " + t : t;
      if(line && mw(next, F(500, 13)) > CW - 44){ unLines.push(line); line = t; } else line = next;
    });
    if(line) unLines.push(line);
  }
  const unH = left.length ? 46 + unLines.length * 24 : 0;
  const top = AB_PAD + AB_BAN + 14, H = top + cardH + (unH ? 14 + unH : 0) + 22 + 26;
  const g = K.make(W, H), { c, rr } = g;
  abBanner(K, g, `ผังที่นั่งนักเรียน · ${hr.room}`, `ภาคเรียนที่ ${period.term} · นักเรียน ${hse.roster.length} คน · นั่งแล้ว ${seatedKeys.length} คน`);
  abCard(g, AB_PAD, top, CW, cardH);

  c.save(); rr(AB_PAD + 8, top + 8, CW - 16, cardH - 16, 12); c.clip();
  c.fillStyle = "#FBFCFF"; c.fillRect(AB_PAD, top, CW, cardH);
  c.translate(AB_PAD + (CW - planW * s) / 2 - minX * s, top + 14 - PY0 * s); c.scale(s, s);
  // กระดาน + ท้ายห้อง
  const bg = c.createLinearGradient(0, PY0 + 8, 0, PY0 + 36); bg.addColorStop(0, "#35705A"); bg.addColorStop(1, "#2B5C49");
  c.fillStyle = bg; rr(minX + 24, PY0 + 8, planW - 48, 28, 9); c.fill();
  c.fillStyle = "#fff"; c.font = F(700, 13); c.textAlign = "center"; c.fillText("กระดาน · หน้าห้อง", minX + planW / 2, PY0 + 22.5);
  c.fillStyle = "#9AA6C2"; c.font = F(500, 12); c.fillText("ท้ายห้อง", minX + planW / 2, PY1 - 14);
  // โต๊ะครู
  const tg = c.createLinearGradient(0, hse.teacher.y, 0, hse.teacher.y + T.h); tg.addColorStop(0, "#EEE6FB"); tg.addColorStop(1, "#E0D4F6");
  c.fillStyle = tg; rr(hse.teacher.x, hse.teacher.y, T.w, T.h, 12); c.fill(); c.strokeStyle = "#A18BDB"; c.lineWidth = 2; c.stroke();
  c.fillStyle = "#4B3A8C"; c.font = F(700, 14); c.fillText("โต๊ะครู", hse.teacher.x + T.w / 2, hse.teacher.y + T.h / 2 + .5);
  // โต๊ะนักเรียน
  hse.desks.forEach(d=>{
    const dim = hseDim(d), dg = c.createLinearGradient(0, d.y, 0, d.y + dim.h); dg.addColorStop(0, "#F8EBD3"); dg.addColorStop(1, "#F0DDBC");
    c.fillStyle = dg; rr(d.x, d.y, dim.w, dim.h, 12); c.fill(); c.strokeStyle = "#D8BC8C"; c.lineWidth = 2; c.stroke();
    const sw = (dim.w - 12 - (d.t - 1) * 4) / d.t, sh = dim.h - 12;
    d.seats.forEach((k, i)=>{
      const sx = d.x + 6 + i * (sw + 4), sy = d.y + 6, st = k && hse.byKey.get(k), cx = sx + sw / 2;
      if(!st){ c.save(); c.setLineDash([5, 4]); c.strokeStyle = "#D3B57C"; c.lineWidth = 1.5; rr(sx, sy, sw, sh, 9); c.stroke(); c.restore(); return; }
      const im = imgs.get(st.key), nm = hseShort(st);
      if(im){
        const r = 19, cy = sy + sh / 2 - 8, m = Math.min(im.naturalWidth, im.naturalHeight);
        c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
        c.drawImage(im, (im.naturalWidth - m) / 2, (im.naturalHeight - m) * .25, m, m, cx - r, cy - r, r * 2, r * 2); c.restore();
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke();
        if(st.no !== "" && st.no != null){
          c.fillStyle = "#fff"; c.beginPath(); c.arc(cx + r - 2, cy + r - 2, 8.5, 0, Math.PI * 2); c.fill();
          c.fillStyle = "#1B2233"; c.font = F(700, 10); c.textAlign = "center"; c.fillText(String(st.no), cx + r - 2, cy + r - 1.5);
        }
        c.fillStyle = "#3B2F1E"; c.font = F(600, 11.5); c.textAlign = "center"; c.fillText(ell(nm, sw - 6, F(600, 11.5)), cx, sy + sh - 12);
      }else{
        c.fillStyle = "#fff"; rr(sx + 5, sy + sh / 2 - 20, sw - 10, 40, 10); c.fill(); c.strokeStyle = "#E5D3AE"; c.lineWidth = 1; c.stroke();
        c.textAlign = "center";
        if(st.no !== "" && st.no != null){ c.fillStyle = "#7C879F"; c.font = F(700, 10.5); c.fillText(String(st.no), cx, sy + sh / 2 - 9); }
        c.fillStyle = "#3B2F1E"; c.font = F(700, 12.5); c.fillText(ell(nm, sw - 20, F(700, 12.5)), cx, sy + sh / 2 + 8);
      }
    });
  });
  c.restore();

  if(left.length){
    const y = top + cardH + 14; abCard(g, AB_PAD, y, CW, unH);
    abSecTitle(K, g, AB_PAD + 20, y + 23, "ยังไม่มีที่นั่ง", `(${left.length} คน)`);
    c.textAlign = "left"; c.fillStyle = "#4A5778"; c.font = F(500, 13);
    unLines.forEach((ln, i)=> c.fillText(ln, AB_PAD + 20, y + 52 + i * 24));
  }
  abFooter(K, g, H - 22, "");
  return g.cv;
}
async function hseShowImage(){
  if(!hse.desks.length){ toast("ยังไม่มีโต๊ะในผัง"); return; }
  showSaving("กำลังสร้างรูปผังที่นั่ง...");
  try{
    const blob = await abPng(await hseDrawCanvas()); hideSaving();
    showImgPreview(blob, { title:"ตัวอย่างรูปผังที่นั่ง", filename:`ผังที่นั่ง-${abSafe(hr.room)}-ภาค${period.term}.png` });
  }catch(e){ hideSaving(); console.error(e); toast("สร้างรูปไม่สำเร็จ ลองใหม่อีกครั้ง"); }
}

qs("#hrGoSeat")?.addEventListener("click", openHrSeat);
qs("#hseBack")?.addEventListener("click", ()=>{ hseSetFull(false); hse.sel = hse.pick = null; showView("view-homeroom"); });
qs("#hseBar")?.addEventListener("click", e=>{
  const b = e.target.closest("[data-a]"); if(!b) return;
  const act = { add1:()=> hseAddDesk(1), add2:()=> hseAddDesk(2), auto:hseAutoOpen, rand:hseRandom, unseat:hseUnseatAll, clear:hseClearAll, img:hseShowImage,
    zout:()=> hseZoom(-.1), zin:()=> hseZoom(.1), zfit:()=> hseFit(.3), full:()=> hseSetFull(!hse.full) }[b.dataset.a];
  if(act) act();
});

/* เปลี่ยนภาคเรียนจากแถบด้านบนขณะอยู่หน้าเหล่านี้ → วาดข้อมูลของภาคเรียนใหม่ */
function hrOnPeriodChanged(){
  const act = id => qs("#"+id).classList.contains("active");
  if(act("view-hr-docs")){ hrd.docs = hrDocsFromState(); hrd.snap = hrdSerialize(); renderHrDocs(); }
  if(act("view-hr-orders")) renderHrOrders();
  if(act("view-hr-absent")) renderHrAbsent();
  if(act("view-hr-table")){ hrt.slots = hrtFromState(); hrt.snap = hrtSerialize(); hrt.sel = null; renderHrTable(); }
  if(act("view-hr-seat")){ hseRoster(); hseLoad(); hseRender(); }
  if(act("view-hr-summary")) renderHrSummary();
}

/* ================= โหมดหน้าจอ PC / มือถือ ================= */
const MODE_KEY = "kc_mode";
function currentMode(){ return document.documentElement.classList.contains("mode-pc") ? "pc" : "mobile"; }
function paintModeSwitch(){ qsa("#modeSwitch [data-mode]").forEach(b=> b.classList.toggle("on", b.dataset.mode===currentMode())); }
function setMode(m){
  const root = document.documentElement;
  root.classList.remove("mode-pc","mode-mobile"); root.classList.add("mode-"+m);
  try{ localStorage.setItem(MODE_KEY, m); }catch(e){}
  paintModeSwitch();
  window.dispatchEvent(new Event("resize"));   // ให้ส่วนที่คำนวณขนาดตามจอ (กราฟ ฯลฯ) วัดใหม่
}
qs("#modeSwitch")?.addEventListener("click", e=>{ const b = e.target.closest("[data-mode]"); if(b && b.dataset.mode!==currentMode()) setMode(b.dataset.mode); });
paintModeSwitch();   // ไฮไลต์ปุ่มโหมดที่ใช้อยู่ตั้งแต่เปิดแอป

/* ===== ธีมสี 5 แบบ: สว่าง / ครีม / เข้ม / ดำ / แฟนตาซี ===== */
const THEME_COLORS = { light:"#d7defc", cream:"#efe3c4", dark:"#121624", black:"#000000", fantasy:"#2a74d6" };
function currentTheme(){ const t = document.documentElement.dataset.theme; return THEME_COLORS[t] ? t : "light"; }
function paintThemeSwitch(){ qsa("#themeGrid [data-theme]").forEach(b=>{ const on = b.dataset.theme===currentTheme(); b.classList.toggle("on", on); b.setAttribute("aria-checked", on); }); }
/* ===== เพลงประกอบโหมดแฟนตาซี: image/music.mp3 วนซ้ำไปเรื่อยๆ (เล่นเฉพาะตอนใช้ธีมแฟนตาซี) ===== */
const fantasyMusic = new Audio("image/music.mp3");
fantasyMusic.loop = true; fantasyMusic.preload = "auto"; fantasyMusic.volume = 0.5;
let musicWaitGesture = false;
function syncMusic(){
  if(currentTheme() === "fantasy" && !document.hidden){
    const p = fantasyMusic.play();
    if(p && p.catch) p.catch(()=>{   // เบราว์เซอร์บล็อกเล่นเอง → รอให้ผู้ใช้แตะ/กดอะไรสักครั้งแล้วค่อยเริ่ม
      if(musicWaitGesture) return; musicWaitGesture = true;
      const go = ()=>{ musicWaitGesture = false; ["pointerdown","keydown","touchend"].forEach(ev=> document.removeEventListener(ev, go, true)); syncMusic(); };
      ["pointerdown","keydown","touchend"].forEach(ev=> document.addEventListener(ev, go, true));
    });
  }else{
    fantasyMusic.pause();
  }
}
document.addEventListener("visibilitychange", syncMusic);   // พักเพลงตอนสลับแท็บ/ล็อกจอ แล้วเล่นต่อเมื่อกลับมา
/* ===== ฉากเปลี่ยนเข้าโหมดแฟนตาซี: ซูมภาพพื้นหลังเข้าที่เมืองบนหน้าผา แล้วค่อยๆ ไล่ลงมาพร้อมซูมออก จนลงตัวเป็นหน้าจริง ===== */
let fantasyIntroBusy = false;
function playFantasyIntro(applyFn){
  if(fantasyIntroBusy) return;
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(reduce || !Element.prototype.animate){ applyFn(); return; }
  fantasyIntroBusy = true;
  const pc = currentMode() === "pc";
  const src = pc ? "image/OceanPC.png" : "image/OceanMB.png";   // ใช้ภาพเดียวกับพื้นหลังธีมจริง จะได้ต่อกันพอดี
  const img = new Image();
  let started = false;
  const bail = ()=>{ if(started) return; started = true; fantasyIntroBusy = false; applyFn(); };   // ภาพโหลดไม่ขึ้น → สลับธีมเฉยๆ
  img.onerror = bail; setTimeout(bail, 2500);
  img.onload = ()=>{ if(started) return; started = true; run(); };
  img.src = src;

  function run(){
    if(!document.getElementById("fxZoomCss")){
      const st = document.createElement("style"); st.id = "fxZoomCss";
      st.textContent = `
#fxZoom{position:fixed; inset:0; z-index:100000; overflow:hidden; background:#1c63c8; opacity:0; pointer-events:auto; touch-action:none;}
#fxZoom .fx-img{position:absolute; inset:0; background-repeat:no-repeat; will-change:transform;}
#fxZoom .fx-vig{position:absolute; inset:0; pointer-events:none; background:radial-gradient(ellipse at center,rgba(6,32,78,0) 50%,rgba(6,32,78,.6) 100%); animation:fxVig 3.2s ease-out forwards;}
@keyframes fxVig{to{opacity:0;}}
#fxZoom .fx-msg{position:absolute; left:0; right:0; bottom:13%; text-align:center; color:#fff; opacity:0; pointer-events:none; animation:fxTitle 2.6s ease-in-out .5s forwards;
  font-family:'Cinzel','Noto Serif Thai',serif; text-shadow:0 2px 18px rgba(6,32,78,.8);}
#fxZoom .fx-msg b{display:block; font-size:clamp(26px,7vw,46px); letter-spacing:1.5px; font-weight:700;}
#fxZoom .fx-msg small{display:block; margin-top:6px; font-size:clamp(13px,3.2vw,16px); letter-spacing:.8px; opacity:.92; font-family:'Sarabun','Noto Sans Thai',sans-serif;}
@keyframes fxTitle{0%{opacity:0; transform:translateY(10px);} 22%{opacity:1; transform:none;} 72%{opacity:1;} 100%{opacity:0;}}`;
      document.head.appendChild(st);
    }
    const ov = document.createElement("div"); ov.id = "fxZoom";
    ov.innerHTML = `<div class="fx-img"></div><div class="fx-vig"></div><div class="fx-msg"><b>โหมดแฟนตาซี</b><small>ล่องเรือออกสู่ท้องทะเล…</small></div>`;
    document.body.appendChild(ov);
    const W = ov.clientWidth, H = ov.clientHeight, el = ov.firstChild;
    el.style.backgroundImage = `url("${src}")`;
    el.style.backgroundSize = "cover";
    el.style.backgroundPosition = pc ? "center" : "center bottom";   // ตรงกับ body::before ของธีมแฟนตาซี
    /* หาตำแหน่งเมืองบนหน้าผาในจอ (ภาพ cover) เพื่อใช้เป็นจุดศูนย์กลางการซูม */
    const iw = img.naturalWidth, ih = img.naturalHeight, sc = Math.max(W/iw, H/ih);
    const offX = (W - iw*sc)/2, offY = pc ? (H - ih*sc)/2 : (H - ih*sc);
    const CITY_X = 0.64, CITY_Y = 0.30;   // ตำแหน่งเมืองในภาพ (สัดส่วน กว้าง/สูง) — ปรับตรงนี้ถ้าอยากเปลี่ยนจุดที่ซูมเข้าไป
    const ox = Math.min(W*0.9, Math.max(W*0.3, offX + iw*sc*CITY_X));
    const oy = Math.min(H*0.9, Math.max(H*0.25, offY + ih*sc*CITY_Y));
    const z0 = pc ? 2.3 : 1.8;
    const tx = W*0.5 - ox, ty = H*0.42 - oy;
    el.style.transformOrigin = `${ox}px ${oy}px`;
    const from = `translate(${tx}px,${ty}px) scale(${z0})`;
    el.style.transform = from;
    (async ()=>{
      try{
        el.animate([{transform:from},{transform:"translate(0px,0px) scale(1)"}], {duration:3400, easing:"cubic-bezier(.45,0,.2,1)", fill:"forwards"});
        await ov.animate([{opacity:0},{opacity:1}], {duration:280, fill:"forwards"}).finished;
        applyFn();   // จอถูกภาพคลุมเต็มแล้ว สลับธีมข้างหลังได้เลย
        await new Promise(r=>setTimeout(r, 2800));
        await ov.animate([{opacity:1},{opacity:0}], {duration:550, fill:"forwards"}).finished;
      }catch(e){ try{ applyFn(); }catch(_){} }
      ov.remove(); fantasyIntroBusy = false;
    })();
  }
}
function setTheme(t){
  if(!THEME_COLORS[t]) t = "light";
  if(t === "fantasy" && currentTheme() !== "fantasy" && !fantasyIntroBusy){
    try{ fantasyMusic.volume = 0; const p = fantasyMusic.play(); if(p && p.catch) p.catch(()=>{}); }catch(e){}   // เริ่มเพลงตอนกด (ยังอยู่ในจังหวะที่ผู้ใช้แตะ) แล้วค่อยๆ ดังขึ้น
    const tgt = 0.5, t0 = performance.now();
    (function up(now){ const k = Math.min(1, ((now||performance.now()) - t0)/2500); fantasyMusic.volume = tgt*k; if(k<1) requestAnimationFrame(up); })(t0);
    playFantasyIntro(()=> applyTheme(t));
    return;
  }
  applyTheme(t);
}
function applyTheme(t){
  document.documentElement.dataset.theme = t;
  try{ localStorage.setItem("kc_theme", t); }catch(e){}
  const mt = document.querySelector('meta[name="theme-color"]'); if(mt) mt.setAttribute("content", THEME_COLORS[t]);
  paintThemeSwitch();
  syncMusic();
}
qs("#themeBtn")?.addEventListener("click", ()=>{ paintThemeSwitch(); qs("#modalTheme").classList.add("active"); });
qs("#modalTheme")?.addEventListener("click", e=>{
  if(e.target.id==="modalTheme"){ e.target.classList.remove("active"); return; }   // แตะพื้นหลังเพื่อปิด
  const b = e.target.closest("#themeGrid [data-theme]");
  if(b){ if(b.dataset.theme!==currentTheme()) setTheme(b.dataset.theme); setTimeout(()=> qs("#modalTheme").classList.remove("active"), 220); }
});
qsa("#modalTheme [data-close]").forEach(b=> b.addEventListener("click", ()=> qs("#modalTheme").classList.remove("active")));
paintThemeSwitch();
syncMusic();   // เปิดแอปมาด้วยธีมแฟนตาซีอยู่แล้วก็เล่นเพลงเลย

/* ================= SPLASH (ค้างจนกว่าจะโหลดข้อมูลเสร็จ) ================= */
(async function splash(){
  const sp = qs("#splash"), logo = qs("#splashLogo"), mark = qs(".brand .mark");
  const loadingEl = qs("#splashLoading");
  const done = ()=>{ document.body.classList.add("ready"); if(sp) sp.remove(); };
  try{
    if(document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(r=>setTimeout(r,1500))]);
    logo.classList.add("show");
    qs("#splashIcon")?.classList.add("show"); qs("#splashTag")?.classList.add("show");
    await new Promise(r=>setTimeout(r,500)); // ให้โลโก้เด้งขึ้นมาก่อนค่อยโชว์ข้อความโหลด
    if(loadingEl) loadingEl.classList.add("show");

    // ค้างอยู่หน้านี้จนกว่าจะโหลดข้อมูลจาก Google Sheet เสร็จจริงๆ (กันปัญหา dropdown ว่างเพราะ config ยังไม่มา)
    await loadAll();

    if(loadingEl) loadingEl.classList.remove("show");
    await new Promise(r=>setTimeout(r,250));
    const m = mark.getBoundingClientRect();
    const dx = m.left + m.width/2 - innerWidth/2, dy = m.top + m.height/2 - innerHeight/2;
    logo.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1)`;
    logo.classList.add("go");
    qs("#splashIcon")?.classList.add("gone"); qs("#splashTag")?.classList.add("gone");
    qs("#splashBg").classList.add("fade");
    setTimeout(done, 1000);
  }catch(e){ done(); }
})();

/* Dock.js — ตัวเลือกห้อง/ชั้นปีแบบ "ลูกบอลเลื่อน" (Meniscus) แทน <select class="room-select">
   select เดิมยังอยู่ (ซ่อนไว้) โค้ดเดิมทุกอย่างยังอ่านค่าจาก select ได้เหมือนเดิม — dock แค่ตั้งค่าแล้วยิง change */
(function(){
  const CELL = 38, SIDE = 34, TOP = 30, TAB_H = 90, DEPTH = 34, RAD = 22, BEAD = 52;
  let uid = 0;
  const strip = r => String(r).replace(/^\s*ม\.?\s*/, "");
  /* ลำดับห้องบนแถบเลือก (ตามคาบที่สอน) — แก้ลำดับตรงนี้ได้ ห้องที่ไม่อยู่ในรายการจะต่อท้ายตามลำดับเดิม */
  const DOCK_ORDER = ["4", "5", "6", "2/1", "2/2", "3/1", "3/2"];
  const orderOf = r => { const i = DOCK_ORDER.indexOf(strip(r)); return i < 0 ? 999 : i; };
  const docks = [];
  let raf = 0;

  function make(sel){
    const field = sel.closest(".field"); if(!field) return;
    const wrap = document.createElement("div");
    wrap.className = "mn-wrap";
    wrap.innerHTML = `<div class="mn-scroll"><div class="mn-dock"><svg class="mn-skin"><defs><linearGradient id="mnG${++uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="s1"/><stop offset="1" class="s2"/></linearGradient></defs><path style="fill:url(#mnG${uid})"/></svg><span class="mn-bead"></span><div class="mn-tabs" role="tablist"></div><div class="mn-sub"></div></div></div>`;
    /* ถ้าอยู่ในการ์ดขาว ให้ดึงแถบออกมาวางเหนือการ์ด (ไม่มีกรอบขาวล้อม) แล้วซ่อนการ์ดถ้าเหลือว่างเปล่า */
    const card = field.closest(".card");
    if(card && card.parentNode) card.parentNode.insertBefore(wrap, card); else field.parentNode.insertBefore(wrap, field);
    field.style.display = "none";
    /* ย้ายช่องรายวิชาเข้ามาอยู่ในกรอบเดียวกับแถบห้อง (select เดิมยังเป็นตัวเดิม โค้ดเดิมใช้ต่อได้) */
    const view = sel.closest(".view, .modal-sheet"), subSel = view && view.querySelector("select.subject-select"), subField = subSel && subSel.closest(".field");
    if(subField && !subField.closest(".mn-sub")) wrap.querySelector(".mn-sub").appendChild(subField);
    const d = { sel, wrap, card, scroll:wrap.querySelector(".mn-scroll"), dock:wrap.querySelector(".mn-dock"),
      svg:wrap.querySelector("svg"), path:wrap.querySelector("path"), H:TAB_H, bead:wrap.querySelector(".mn-bead"),
      tabsEl:wrap.querySelector(".mn-tabs"), rooms:[], W:0, x:-200, tx:-200, v:0, active:-1, drag:false, down:false, sx:0, pid:null, key:"" };
    docks.push(d);
    d.dock.addEventListener("pointerdown", e=>{ d.down = true; d.sx = e.clientX; d.pid = e.pointerId; });
    d.dock.addEventListener("pointermove", e=>{
      if(!d.down || !d.W) return;
      if(!d.drag){ if(Math.abs(e.clientX - d.sx) < 6) return; d.drag = true; d.dock.setPointerCapture(d.pid); d.dock.classList.add("grab"); }
      const nx = Math.max(cx(d, 0), Math.min(cx(d, d.rooms.length - 1), e.clientX - d.dock.getBoundingClientRect().left));
      d.v = nx - d.x; d.x = nx;
      const i = Math.max(0, Math.min(d.rooms.length - 1, Math.floor((d.x - SIDE) / ((d.W - 2 * SIDE) / d.rooms.length))));
      if(i !== d.active) paint(d, i);
      kick();
    });
    const end = ()=>{
      d.down = false;
      if(d.drag){ d.drag = false; d.dock.classList.remove("grab"); commit(d, d.active); }
    };
    d.dock.addEventListener("pointerup", end); d.dock.addEventListener("pointercancel", end);
    const ro = new ResizeObserver(()=>layout(d)); ro.observe(d.scroll); ro.observe(d.dock);
    rebuild(d);
  }

  function rebuild(d){
    const raw = [...d.sel.options].map(o=>o.value).filter(Boolean);
    d.key = raw.join("|");
    const rooms = raw.map((r,i)=>({ r, i })).sort((a,b)=> orderOf(a.r) - orderOf(b.r) || a.i - b.i).map(x=>x.r);
    d.rooms = rooms;
    d.tabsEl.innerHTML = "";
    rooms.forEach((r,i)=>{
      const b = document.createElement("button");
      b.type = "button"; b.className = "mn-tab"; b.role = "tab"; b.setAttribute("aria-label", r);
      b.innerHTML = `<span class="mn-lb">${strip(r).replace(/</g,"&lt;")}</span>`;
      b.addEventListener("click", ()=>{ if(!d.drag) commit(d, i); });
      d.tabsEl.appendChild(b);
    });
    d.wrap.style.display = rooms.length ? "" : "none";
    layout(d); sync(d, true);
  }

  function layout(d){
    const n = d.rooms.length; if(!n) return;
    const w = d.scroll.clientWidth - 8; if(w <= 0) return;   // 8 = padding ซ้าย/ขวาของ .mn-scroll
    d.W = Math.max(w, n * CELL + 2 * SIDE);
    d.tabsEl.style.boxSizing = "border-box"; d.tabsEl.style.padding = `0 ${SIDE}px`;
    d.dock.style.width = d.W + "px"; d.dock.style.setProperty("--vw", w + "px");
    d.H = d.dock.offsetHeight || TAB_H;
    d.svg.setAttribute("viewBox", `0 0 ${d.W} ${d.H}`); d.svg.setAttribute("width", d.W); d.svg.setAttribute("height", d.H);
    d.tabsEl.style.gridTemplateColumns = `repeat(${n},1fr)`;
    d.tx = d.active >= 0 ? cx(d, d.active) : -200; d.x = d.tx; draw(d);
  }
  const cx = (d, i) => SIDE + (i + .5) * (d.W - 2 * SIDE) / d.rooms.length;

  /* แต่ละห้องมีสีของตัวเอง ไล่เฉดอ่อนๆ จากเขียวอมฟ้า → ฟ้า → ม่วง → ชมพู ตามลำดับบนแถบ */
  function tone(i, n){
    const h = n > 1 ? 170 + (i / (n - 1)) * 160 : 215;
    return `hsl(${Math.round(h)} 68% 60%)`;
  }
  function paint(d, i){
    d.active = i;
    if(i >= 0) d.dock.style.setProperty("--mn-c", tone(i, d.rooms.length));
    [...d.tabsEl.children].forEach((b,k)=> b.setAttribute("aria-selected", k === i));
    d.dock.classList.toggle("empty", i < 0);
  }
  function commit(d, i){
    if(i < 0) return;
    paint(d, i); d.tx = cx(d, i);
    if(d.sel.value !== d.rooms[i]){ d.sel.value = d.rooms[i]; d.sel.dispatchEvent(new Event("change", { bubbles:true })); }
    const t = d.tabsEl.children[i];
    if(t) d.scroll.scrollTo({ left: Math.max(0, cx(d, i) - w0(d)/2), behavior:"smooth" });
    kick();
  }
  const w0 = d => d.scroll.clientWidth;
  function sync(d, first){
    const i = d.rooms.indexOf(d.sel.value);
    if(i === d.active && !first) return;
    paint(d, i); d.tx = i >= 0 ? cx(d, i) : -200;
    if(first) d.x = d.tx;
    kick();
  }

  function draw(d){
    const W = d.W; if(!W) return;
    const st = Math.min(Math.abs(d.v) * 1.2, 22), w = 30 + st * .6, lean = Math.max(-10, Math.min(10, d.v * .8)), c = d.x;
    const hi = W - RAD, cl = x => Math.max(RAD, Math.min(hi, x)), bot = d.H;
    /* ใกล้ขอบแถบ → รอยเว้าบีบแคบ+ตื้นลงตามพื้นที่ที่เหลือ (ไม่ล้นมุมโค้ง) · อยู่นอกแถบ (ยังไม่เลือกห้อง) → ขอบเรียบ */
    const room = Math.min(c - RAD, W - c - RAD) / 1.15, ww = Math.max(0, Math.min(w, room)), dep = DEPTH * (ww / w);
    const top = ww < 1 ? `L${hi},${TOP}` :
      `L${cl(c - ww*1.7 + lean*.3)},${TOP} C${cl(c - ww*.7)},${TOP} ${cl(c - ww)},${TOP+dep} ${c},${TOP+dep}`+
      ` C${cl(c + ww)},${TOP+dep} ${cl(c + ww*.7)},${TOP} ${cl(c + ww*1.7 + lean*.3)},${TOP} L${hi},${TOP}`;
    d.path.setAttribute("d",
      `M0,${TOP+RAD} Q0,${TOP} ${RAD},${TOP} ${top} Q${W},${TOP} ${W},${TOP+RAD}`+
      ` L${W},${bot-RAD} Q${W},${bot} ${W-RAD},${bot} L${RAD},${bot} Q0,${bot} 0,${bot-RAD} Z`);
    d.bead.style.transform = `translate(${c - BEAD/2}px,0) scale(${1 + st/90},${1 - st/140})`;
  }

  function loop(){
    raf = 0; let busy = false;
    docks.forEach(d=>{
      if(!d.W) return;
      if(!d.drag){ d.v += (d.tx - d.x) * .12; d.v *= .72; d.x += d.v; }
      if(d.drag || Math.abs(d.tx - d.x) > .2 || Math.abs(d.v) > .2) busy = true; else { d.x = d.tx; d.v = 0; }
      draw(d);
    });
    if(busy) raf = requestAnimationFrame(loop);
  }
  function kick(){ if(!raf) raf = requestAnimationFrame(loop); }

  function scan(){
    document.querySelectorAll("select.room-select").forEach(sel=>{
      if(!docks.some(d=>d.sel === sel)) make(sel);
    });
    docks.forEach(d=>{
      if(d.card){ const empty = [...d.card.children].every(c=> c.style.display === "none" || !c.firstElementChild && !c.textContent.trim()); d.card.style.display = empty ? "none" : ""; }
      const key = [...d.sel.options].map(o=>o.value).filter(Boolean).join("|");
      if(key !== d.key) rebuild(d); else sync(d, false);
    });
  }
  scan(); setInterval(scan, 350);
})();
