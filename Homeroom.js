/* =====================================================================
   Homeroom.js — ครูประจำชั้นทั้งหมด (รวมกีฬาสี)
   ต้องเรียกใน KruChuay.html "ต่อจาก" ScriptKruChauy.js เสมอ (ใช้ตัวช่วยกลางจากไฟล์นั้น)
   ===================================================================== */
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

/* ================= กีฬาสี (ครูประจำชั้น) =================
   ไฟล์นี้สร้างปุ่มและหน้าจอเอง
   ข้อมูลเก็บแยกตาม ภาคเรียน + ห้อง ในชีท Setup ชนิด hrSport */
(function(){
  const SIZES = ["S","M","L","XL","XXL"];
  const NONE = "-";   // ค่า "ไม่สั่งเสื้อ"
  const PALETTE = ["#E5484D","#F5B90A","#1E9E6A","#2F9BEB","#8B5CF6","#EC4899","#F97316","#64748B"];
  const PRESETS = {
    letter: ["A","B","C","D"].map((n,i)=>({ name:"สี"+n, hex:PALETTE[[0,1,2,3][i]] })),
    color:  [["แดง",0],["เหลือง",1],["เขียว",2],["ฟ้า",3]].map(([n,i])=>({ name:"สี"+n, hex:PALETTE[i] }))
  };
  const sd = { term:"", level:"", teams:[], rows:{}, snap:"", loaded:false, tab:"list", filter:"all", q:"", seq:0 };

  const style = document.createElement("style");
  style.textContent = `
  .hr-tile.sport{background:#FDE8F1;color:#9D174D}
  .hr-tile.sport .t-ico{background:#EC4899}
  .sd-tabs{display:flex;gap:8px;margin-bottom:12px}
  .sd-tabs button,.sd-filter button,.sd-pick button{border:1.5px solid var(--line);background:var(--surface);color:var(--ink);border-radius:12px;padding:8px 12px;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
  .sd-tabs button{flex:1}
  .sd-tabs button.on,.sd-filter button.on,.sd-pick button.on{background:var(--ink);border-color:var(--ink);color:var(--surface)}
  .sd-filter,.sd-pick{display:flex;flex-wrap:wrap;gap:6px}
  .sd-filter{margin:10px 0}
  .sd-box{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:12px;margin-bottom:10px}
  .sd-name{font-weight:600;font-size:14.5px;margin-bottom:8px}
  .sd-lbl{font-size:11.5px;color:var(--ink-soft);margin:8px 0 5px}
  .sd-pick button{min-width:44px}
  .sd-pick button[data-team].on{background:var(--tc);border-color:var(--tc);color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.45)}
  .sd-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:var(--tc)}
  .sd-team{display:flex;gap:8px;margin-bottom:8px;align-items:center}
  .sd-team input[type=text]{flex:1;min-width:0;padding:10px 12px;border:1px solid var(--line);border-radius:12px;font:inherit;background:var(--surface);color:var(--ink)}
  .sd-team input[type=color]{width:44px;height:40px;border:none;background:none;padding:0}
  .sd-table{width:100%;border-collapse:collapse;font-size:13px;text-align:center}
  .sd-table th,.sd-table td{border-bottom:1px solid var(--line);padding:8px 3px}
  .sd-table td:first-child,.sd-table th:first-child{text-align:left}
  .sd-save{position:sticky;bottom:10px;margin-top:12px}
  #sdSearch{width:100%;padding:11px 14px;border:1px solid var(--line);border-radius:14px;font:inherit;background:var(--surface);color:var(--ink)}`;
  document.head.appendChild(style);

  const anchor = qs("#hrGoSeat");
  if(!anchor){ console.warn("SportsDay: ไม่พบปุ่ม #hrGoSeat"); return; }
  const tile = document.createElement("button");
  tile.type = "button"; tile.id = "hrGoSport";
  tile.className = anchor.classList.contains("hr-tile") ? "hr-tile sport" : anchor.className;
  tile.innerHTML = `<span class="t-ico">🏅</span><b>กีฬาสี</b><small>แบ่งสี · สั่งเสื้อ</small>`;
  anchor.insertAdjacentElement("afterend", tile);

  const view = document.createElement("section");
  view.className = "view"; view.id = "view-hr-sport";
  view.innerHTML = `
    <div class="topbar"><button type="button" class="back-btn" id="sdBack" aria-label="กลับ">‹</button>
      <div class="tb-txt"><h2>กีฬาสี</h2><div class="sub" id="sdSub"></div></div></div>
    <div class="sd-tabs"><button type="button" data-tab="list">นักเรียน</button><button type="button" data-tab="teams">ตั้งค่าสี</button><button type="button" data-tab="sum">สรุป</button></div>
    <div id="sdBody"></div>
    <button type="button" class="btn btn-primary sd-save" id="sdSave">💾 บันทึก</button>`;
  qs("#app").appendChild(view);

  const newId = () => "t" + Date.now().toString(36) + (sd.seq++);
  const makeTeams = list => list.map(t=>({ id:newId(), name:t.name, hex:t.hex }));
  const roster = () => hrStudents(sd.level).slice().sort((a,b)=>(Number(a.no)||0)-(Number(b.no)||0));
  const rowOf = st => sd.rows[st.key] || { team:"", size:"" };
  const teamOf = id => sd.teams.find(t=>t.id===id);
  const serialize = () => JSON.stringify([sd.teams, Object.keys(sd.rows).sort().map(k=>[k, sd.rows[k].team, sd.rows[k].size])]);
  const dirty = () => sd.loaded && serialize() !== sd.snap;
  const safeHex = h => /^#[0-9a-f]{6}$/i.test(h) ? h : "#64748B";
  const dot = t => `<span class="sd-dot" style="--tc:${safeHex(t.hex)}"></span>`;

  async function open(){
    if(!hr.room){ toast("ยังไม่ได้เลือกห้องประจำชั้น"); return; }
    Object.assign(sd, { term:period.term, level:hr.room, teams:[], rows:{}, loaded:false, tab:"list", filter:"all", q:"" });
    showSaving("กำลังโหลดข้อมูล...");
    let res = null;
    try{ res = await apiGet("hrSport", 3); }catch(e){}
    hideSaving();
    /* โหลดไม่สำเร็จ = ไม่เปิดหน้า กันการบันทึกทับข้อมูลเดิมด้วยข้อมูลว่าง */
    if(!Array.isArray(res)){ toast("โหลดกีฬาสีไม่สำเร็จ — ตรวจเน็ต และตรวจว่า Deploy Apps Script เวอร์ชันใหม่แล้ว"); return; }
    const rec = res.find(r=>sameStr(r["ภาคเรียนที่"], sd.term) && sameLv(r["ระดับชั้น"], sd.level)) || {};
    const teams = rec["สี"] || [];
    sd.teams = teams.length ? teams.map(t=>({ id:String(t.id), name:String(t.name), hex:safeHex(t.hex) })) : makeTeams(PRESETS.color);
    const byRow = {}; (rec["นักเรียน"] || []).forEach(r=>{ byRow[`${String(r.name).trim()}#${r.no}`] = r; });
    roster().forEach(st=>{
      const r = byRow[`${st.name}#${st.no}`];
      if(r) sd.rows[st.key] = { team:teamOf(String(r.team)) ? String(r.team) : "", size:String(r.size||"") };
    });
    sd.loaded = true; sd.snap = serialize();
    if(!teams.length) sd.tab = "teams";   // ครั้งแรก ให้เลือกชื่อสีก่อน
    qs("#sdSub").textContent = `${sd.level} · ภาคเรียนที่ ${sd.term}`;
    render(); showView("view-hr-sport");
  }

  function render(){
    qsa(".sd-tabs button", view).forEach(b=>b.classList.toggle("on", b.dataset.tab===sd.tab));
    ({ list:renderList, teams:renderTeams, sum:renderSum })[sd.tab]();
    paintSave();
  }
  function paintSave(){ const b = qs("#sdSave"); b.disabled = !dirty() && sd.snap!==""; b.textContent = dirty() ? "💾 บันทึก" : "บันทึกแล้ว ✓"; }

  function renderList(){
    qs("#sdBody").innerHTML = `<input type="search" id="sdSearch" placeholder="ค้นหาชื่อ ชื่อเล่น หรือเลขที่" value="${esc(sd.q)}">
      <div class="sd-filter" id="sdFilter"></div><div id="sdList"></div>`;
    paintList();
  }
  function paintList(){
    const all = roster();
    const filters = [["all","ทั้งหมด"],["noteam","ยังไม่มีสี"],["nosize","ยังไม่เลือกไซส์"], ...sd.teams.map(t=>[t.id, t.name])];
    qs("#sdFilter").innerHTML = filters.map(([k,n])=>`<button type="button" data-f="${esc(k)}" class="${sd.filter===k?"on":""}">${esc(n)}</button>`).join("");
    const q = sd.q.trim().toLowerCase();
    const shown = all.filter(st=>{
      const r = rowOf(st);
      if(q && !(st.name.toLowerCase().includes(q) || String(st.nick).toLowerCase().includes(q) || String(st.no)===q)) return false;
      return sd.filter==="all" || (sd.filter==="noteam" ? !r.team : sd.filter==="nosize" ? !r.size : r.team===sd.filter);
    });
    qs("#sdList").innerHTML = shown.map(st=>{
      const r = rowOf(st);
      return `<div class="sd-box" data-k="${esc(st.key)}">
        <div class="sd-name">${snum(st.no)} ${esc(st.name)}${st.nick ? ` (${esc(st.nick)})` : ""}</div>
        <div class="sd-lbl">สี</div><div class="sd-pick">${sd.teams.map(t=>`<button type="button" data-team="${esc(t.id)}" style="--tc:${safeHex(t.hex)}" class="${r.team===t.id?"on":""}">${r.team===t.id?"":dot(t)}${esc(t.name)}</button>`).join("")}</div>
        <div class="sd-lbl">ไซส์เสื้อ</div><div class="sd-pick">${[...SIZES, NONE].map(s=>`<button type="button" data-size="${s}" class="${r.size===s?"on":""}">${s===NONE?"ไม่สั่ง":s}</button>`).join("")}</div>
      </div>`;
    }).join("") || `<div class="empty-note">${all.length ? "ไม่มีนักเรียนตามตัวกรองนี้" : "ไม่พบรายชื่อนักเรียนในห้องนี้"}</div>`;
  }

  function renderTeams(){
    qs("#sdBody").innerHTML = `<div class="sd-box"><div class="sd-lbl">ใช้ชุดสำเร็จรูป</div>
        <div class="sd-pick"><button type="button" data-preset="color">แดง เหลือง เขียว ฟ้า</button><button type="button" data-preset="letter">A B C D</button></div></div>
      <div class="sd-box"><div class="sd-lbl">ชื่อสี (พิมพ์แก้ได้ตามต้องการ)</div>
        ${sd.teams.map(t=>`<div class="sd-team" data-id="${esc(t.id)}"><input type="color" value="${safeHex(t.hex)}" aria-label="เฉดสี"><input type="text" value="${esc(t.name)}" maxlength="20" aria-label="ชื่อสี"><button type="button" class="btn btn-outline btn-sm" data-del>ลบ</button></div>`).join("")}
        <button type="button" class="btn btn-outline btn-sm" data-addteam>＋ เพิ่มสี</button></div>`;
  }

  function counts(){
    const cols = [...SIZES, NONE, ""];
    const line = id => {
      const list = roster().filter(st=>rowOf(st).team===id);
      return { total:list.length, by:cols.map(s=>list.filter(st=>rowOf(st).size===s).length), list };
    };
    return [...sd.teams.map(t=>({ t, ...line(t.id) })), { t:{ name:"ยังไม่มีสี", hex:"#CBD5E1" }, ...line("") }];
  }
  function renderSum(){
    const data = counts(), head = [...SIZES, "ไม่สั่ง", "ยังไม่เลือก"];
    const totals = head.map((_,i)=>data.reduce((a,d)=>a+d.by[i],0));
    qs("#sdBody").innerHTML = `<div class="sd-box"><table class="sd-table">
        <tr><th>สี</th>${head.map(h=>`<th>${h}</th>`).join("")}<th>รวม</th></tr>
        ${data.map(d=>`<tr><td>${dot(d.t)}${esc(d.t.name)}</td>${d.by.map(n=>`<td>${n||"·"}</td>`).join("")}<td><b>${d.total}</b></td></tr>`).join("")}
        <tr><td><b>รวม</b></td>${totals.map(n=>`<td><b>${n}</b></td>`).join("")}<td><b>${roster().length}</b></td></tr>
      </table></div>
      <button type="button" class="btn btn-outline btn-block" id="sdCopy">📋 คัดลอกรายชื่อแยกสี</button>
      ${data.filter(d=>d.total).map(d=>`<div class="sd-box" style="margin-top:10px"><div class="sd-name">${dot(d.t)}${esc(d.t.name)} (${d.total} คน)</div>
        ${d.list.map(st=>{ const s = rowOf(st).size; return `<div>${snum(st.no)} ${esc(st.name)} — ${s===NONE?"ไม่สั่ง":s||"ยังไม่เลือกไซส์"}</div>`; }).join("")}</div>`).join("")}`;
  }
  function summaryText(){
    const label = s => s===NONE ? "ไม่สั่ง" : s || "ยังไม่เลือกไซส์";
    return `กีฬาสี ${sd.level} ภาคเรียนที่ ${sd.term}\n` + counts().filter(d=>d.total).map(d=>
      `\n${d.t.name} (${d.total} คน)\n` +
      SIZES.map((s,i)=>d.by[i] ? `${s}=${d.by[i]}` : "").filter(Boolean).join(", ") + "\n" +
      d.list.map(st=>`${st.no}. ${st.name} - ${label(rowOf(st).size)}`).join("\n")).join("\n");
  }

  async function save(){
    if(!dirty() && sd.snap!=="") return;
    const names = sd.teams.map(t=>t.name.trim());
    if(names.some(n=>!n)){ toast("มีสีที่ยังไม่ได้ใส่ชื่อ"); return; }
    if(new Set(names).size !== names.length){ toast("ชื่อสีซ้ำกัน กรุณาแก้ก่อนบันทึก"); return; }
    const rows = roster().map(st=>{ const r = rowOf(st); return { no:st.no, name:st.name, team:r.team, teamName:teamOf(r.team)?.name || "", size:r.size }; })
      .filter(r=>r.team || r.size);
    const sent = serialize();
    showSaving("กำลังบันทึกกีฬาสี...");
    const res = await apiPost({ type:"saveSportsDay", term:sd.term, level:sd.level, teams:sd.teams, rows });
    hideSaving();
    if(res && res.success && res.sportsDay){ sd.snap = sent; paintSave(); toast("บันทึกกีฬาสีแล้ว ✓"); }
    else toast((res && res.message) || "บันทึกไม่สำเร็จ");
  }

  tile.addEventListener("click", open);
  qs("#sdSave").addEventListener("click", save);
  qs("#sdBack").addEventListener("click", async ()=>{
    if(dirty() && !(await confirmDialog({ title:"ยังไม่ได้บันทึก", message:"ถ้าออกตอนนี้ ข้อมูลที่แก้ไว้จะหายไป", okText:"ออกโดยไม่บันทึก", cancelText:"อยู่ต่อ", danger:true }))) return;
    sd.loaded = false; showView("view-homeroom");
  });
  view.addEventListener("input", e=>{
    if(e.target.id==="sdSearch"){ sd.q = e.target.value; paintList(); return; }
    const row = e.target.closest(".sd-team"); if(!row) return;
    const t = teamOf(row.dataset.id);
    t[e.target.type==="color" ? "hex" : "name"] = e.target.value; paintSave();
  });
  view.addEventListener("click", async e=>{
    const b = e.target.closest("button"); if(!b) return;
    const d = b.dataset;
    if(d.tab){ sd.tab = d.tab; render(); }
    else if(d.f){ sd.filter = d.f; paintList(); }
    else if(d.team || d.size){
      const k = b.closest("[data-k]").dataset.k, r = { ...(sd.rows[k] || { team:"", size:"" }) };
      const field = d.team ? "team" : "size", val = d.team || d.size;
      r[field] = r[field]===val ? "" : val;   // แตะซ้ำ = ยกเลิก
      if(r.team || r.size) sd.rows[k] = r; else delete sd.rows[k];
      paintList(); paintSave();
    }
    else if(d.preset){
      /* เปลี่ยนชื่อ/เฉดสีตามลำดับ โดยคงรหัสสีเดิมไว้ นักเรียนที่จัดแล้วจึงไม่หลุด */
      const p = PRESETS[d.preset];
      const extra = sd.teams.slice(p.length);
      sd.teams = [...p.map((x,i)=>({ id:sd.teams[i]?.id || newId(), ...x })), ...extra];
      render();
    }
    else if(b.hasAttribute("data-addteam")){ sd.teams.push({ id:newId(), name:"", hex:PALETTE[sd.teams.length % PALETTE.length] }); render(); }
    else if(b.hasAttribute("data-del")){
      const id = b.closest(".sd-team").dataset.id;
      const n = Object.values(sd.rows).filter(r=>r.team===id).length;
      if(n && !(await confirmDialog({ title:"ลบสีนี้?", message:`มีนักเรียน ${n} คนอยู่สีนี้ จะกลายเป็นยังไม่มีสี`, okText:"ลบ", danger:true }))) return;
      sd.teams = sd.teams.filter(t=>t.id!==id);
      Object.values(sd.rows).forEach(r=>{ if(r.team===id) r.team = ""; });
      if(sd.filter===id) sd.filter = "all";
      render();
    }
    else if(b.id==="sdCopy"){
      try{ await navigator.clipboard.writeText(summaryText()); toast("คัดลอกแล้ว ✓"); }
      catch(err){ toast("คัดลอกไม่ได้บนเบราว์เซอร์นี้"); }
    }
  });
})();

/* ================= แลกเงิน (งานวันวิชาการ) — เก็บในชีท Setup ชนิด hrMoney ================= */
(function(){
const COINS = [[20,"#2F80ED"],[10,"#F2801D"],[5,"#8E44C9"]];
const home = qs("#view-homeroom"), tiles = home && qs(".hr-tiles", home);
if(!tiles) return;
const coin = (v,c,s=30)=>`<i class="mx-coin" style="--c:${c};--s:${s}px">${v}</i>`;
document.head.insertAdjacentHTML("beforeend", `<style>
.mx-coin{display:inline-grid;place-items:center;width:var(--s);height:var(--s);flex:none;border-radius:50%;background:var(--c);color:#fff;font:700 calc(var(--s)*.42)/1 Sarabun,sans-serif;font-style:normal;box-shadow:inset 0 0 0 2px rgba(255,255,255,.65),0 2px 5px rgba(0,0,0,.2)}
.hr-tile.mxt{background:#FFF4D6;color:#7A5200}
.hr-tile.mxt .t-ico{background:#E8890C}
.hr-tile.mxt .t-ico svg{width:64%;height:64%;display:block;margin:auto}
#savingOverlay{z-index:1000}
.mx-box{background:#fff;color:#1F2A44;border-radius:14px;padding:12px;margin-bottom:10px}
.mx-amt{width:100%;font:inherit;padding:10px;border:1px solid #C9D2E6;border-radius:10px;box-sizing:border-box;background:#fff;color:#1F2A44}
.mx-row{display:flex;align-items:center;gap:8px;width:100%;text-align:left;font:inherit;border:0;cursor:pointer}
.mx-row .n{flex:1;min-width:0}.mx-row small{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:4px;align-items:center}
.mx-row b.a{white-space:nowrap;color:#1B8A43}.mx-row b.a.zero{color:#9AA3B8}
.mx-ov{position:fixed;inset:0;z-index:900;background:rgba(10,16,35,.55);display:none;align-items:center;justify-content:center;padding:16px}
.mx-ov.on{display:flex}.mx-ov .mx-box{width:100%;max-width:380px;max-height:92vh;overflow:auto;margin:0}
.mx-step{display:flex;align-items:center;gap:10px;margin-top:10px}.mx-step span{flex:1}
.mx-step button{width:40px;height:40px;border-radius:10px;border:1px solid #C9D2E6;background:#F3F6FD;color:#1F2A44;font-size:20px;cursor:pointer}
.mx-step output{min-width:30px;text-align:center;font-weight:700}
</style>`);
tiles.insertAdjacentHTML("beforeend", `<button type="button" class="hr-tile mxt" id="hrGoMoney"><span class="t-ico"><svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M27 8c7 1 12 6 13 13m-5-3 5 4 4-5M21 40c-7-1-12-6-13-13m5 3-5-4-4 5"/></g><g fill="#FFE08A" stroke="#fff" stroke-width="2.5"><circle cx="15" cy="14" r="10"/><circle cx="33" cy="34" r="10"/></g><g fill="#8A5200" font-family="sans-serif" font-size="13" font-weight="700" text-anchor="middle"><text x="15" y="18.5">฿</text><text x="33" y="38.5">฿</text></g></svg></span><b>แลกเงิน</b><small>งานวันวิชาการ</small></button>`);
home.insertAdjacentHTML("afterend", `<section id="view-hr-money" class="view">
<div class="mx-box mx-row" style="cursor:default"><button type="button" class="btn btn-outline btn-sm" id="mxBack">‹ กลับ</button><b class="n" id="mxTitle"></b></div>
<div class="mx-box" id="mxSum"></div><div id="mxList"></div></section>`);
document.body.insertAdjacentHTML("beforeend", `<div class="mx-ov" id="mxOv"><div class="mx-box">
<b id="mxName"></b>
<div id="mxOld" style="margin-top:10px;padding:10px;border-radius:10px;background:#F3F6FD"></div>
<p style="margin:10px 0 4px" id="mxAmtLbl"></p><input class="mx-amt" id="mxAmt" type="number" inputmode="numeric" min="0" step="1">
<p style="margin:12px 0 0" id="mxCoinLbl"></p>
${COINS.map(([v,c])=>`<div class="mx-step">${coin(v,c,38)}<span>${v} บาท</span><button type="button" data-v="${v}" data-d="-1">−</button><output id="mxC${v}">0</output><button type="button" data-v="${v}" data-d="1">+</button></div>`).join("")}
<p id="mxNote" style="margin:10px 0;color:#A65F00;min-height:1.2em"></p>
<div class="mx-row"><button type="button" class="btn btn-outline n" id="mxCancel">ยกเลิก</button><button type="button" class="btn btn-primary n" id="mxSave">บันทึก</button></div></div></div>`);

let recs = [], list = [], cur = null, coins = {};
let base = { amt:0, coins:{} }, fixing = false;   // ยอดเดิม / กำลังแก้ยอดเดิมอยู่ไหม
const ov = qs("#mxOv"), amt = qs("#mxAmt");
const t = v => String(v ?? "").trim();
const who = s => ({ no:t(s.no), name:s.name, sid:s.code });
const find = w => recs.find(r=> t(r["ภาคเรียนที่"])===t(period.term) && sameLv(r["ระดับชั้น"], hr.room) && (w.sid ? t(r["รหัส"])===w.sid : t(r["ชื่อ-สกุล"])===w.name));
const coinsHtml = o => COINS.filter(([v])=>o && +o[v]).map(([v,c])=>`<span>${coin(v,c,22)} ×${+o[v]}</span>`).join("");

function render(){
  list = hrStudents().map(who);
  qs("#mxTitle").textContent = `แลกเงิน · ${hr.room}`;
  let total = 0, n = 0; const sum = {20:0,10:0,5:0};
  qs("#mxList").innerHTML = list.map((w,i)=>{
    const r = find(w), a = r ? +r["จำนวนเงิน"]||0 : 0, o = r && r["เหรียญ"];
    total += a; if(a) n++; COINS.forEach(([v])=> sum[v] += o ? +o[v]||0 : 0);
    return `<button type="button" class="mx-box mx-row" data-i="${i}"><span>${esc(w.no)}</span><span class="n">${esc(w.name)}<small>${coinsHtml(o)}</small></span><b class="a${a?"":" zero"}">${a ? a.toLocaleString()+" ฿" : "ยังไม่แลก"}</b></button>`;
  }).join("") || `<div class="mx-box">ไม่พบรายชื่อนักเรียน</div>`;
  qs("#mxSum").innerHTML = `ภาคเรียนที่ ${esc(period.term)} · แลกแล้ว ${n}/${list.length} คน<br><b style="font-size:1.4em">รวม ${total.toLocaleString()} บาท</b><div class="mx-row" style="cursor:default;flex-wrap:wrap">${coinsHtml(sum)}</div>`;
}
async function open(){
  if(!hrEnsureRoom().length) return;
  if(!t(period.term)){ toast("เลือกภาคเรียนที่หน้าแรกก่อนครับ"); return; }
  showSaving("กำลังโหลดข้อมูลแลกเงิน");
  try{
    const data = await apiGet("hrMoney");
    if(!Array.isArray(data)){ toast("ต้อง Deploy Apps Script เป็นเวอร์ชันใหม่ก่อนครับ"); return; }
    recs = data;
    showView("view-hr-money"); render();
  }catch(e){ toast("โหลดข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง"); }
  finally{ hideSaving(); }
}
const coinTotal = ()=> COINS.reduce((s,[v])=> s + v*coins[v], 0);
function paint(){
  COINS.forEach(([v])=> qs("#mxC"+v).textContent = coins[v]);
  const c = coinTotal(), a = +amt.value||0;
  const notes = c && c!==a ? [`เหรียญรวม ${c} บาท ไม่ตรงกับจำนวนเงิน ${a} บาท`] : [];
  if(base.amt && !fixing && a) notes.push(`รวมหลังบันทึก ${(base.amt+a).toLocaleString()} บาท`);
  qs("#mxNote").textContent = notes.join(" · ");
}
// เปิดกล่อง: ปกติเริ่มชุดใหม่จาก 0, โหมดแก้ไขจะเอายอดเดิมมาใส่ให้แก้
function fill(edit){
  fixing = edit;
  const has = base.amt || COINS.some(([v])=>base.coins[v]), adding = has && !edit;
  COINS.forEach(([v])=> coins[v] = edit ? base.coins[v] : 0);
  amt.value = edit && base.amt ? base.amt : "";
  const old = qs("#mxOld");
  old.style.display = has ? "" : "none";
  old.innerHTML = !has ? "" : edit
    ? `กำลังแก้ยอดเดิม (ตัวเลขที่บันทึกจะแทนของเก่า) <button type="button" class="btn btn-outline btn-sm" data-fix="0">กลับไปแลกเพิ่ม</button>`
    : `แลกไว้แล้ว <b>${base.amt.toLocaleString()} บาท</b><div class="mx-row" style="cursor:default;flex-wrap:wrap;margin:6px 0">${coinsHtml(base.coins)}</div><button type="button" class="btn btn-outline btn-sm" data-fix="1">แก้ยอดเดิม</button>`;
  qs("#mxAmtLbl").textContent = adding ? "แลกเพิ่มครั้งนี้ (บาท)" : "จำนวนเงินที่แลก (บาท)";
  qs("#mxCoinLbl").textContent = adding ? "เหรียญที่เพิ่มครั้งนี้ (ไม่ใส่ก็ได้)" : "เหรียญที่แลก (ไม่ใส่ก็ได้)";
  paint();
}
qs("#hrGoMoney").addEventListener("click", open);
qs("#mxBack").addEventListener("click", ()=> showView("view-homeroom"));
amt.addEventListener("input", paint);
qs("#mxList").addEventListener("click", e=>{
  const b = e.target.closest("[data-i]"); if(!b) return;
  cur = list[+b.dataset.i]; const r = find(cur);
  base = { amt: r ? +r["จำนวนเงิน"]||0 : 0, coins:{} };
  COINS.forEach(([v])=> base.coins[v] = r && r["เหรียญ"] ? +r["เหรียญ"][v]||0 : 0);
  qs("#mxName").textContent = `เลขที่ ${cur.no} ${cur.name}`;
  fill(false); ov.classList.add("on");
});
ov.addEventListener("click", e=>{
  const f = e.target.closest("[data-fix]"); if(f){ fill(f.dataset.fix==="1"); return; }
  const b = e.target.closest("[data-v]"); if(!b) return;
  const v = +b.dataset.v, d = +b.dataset.d;
  if(coins[v] + d < 0) return;
  coins[v] += d; amt.value = Math.max(0, (+amt.value||0) + d*v) || ""; paint();
});
qs("#mxCancel").addEventListener("click", ()=> ov.classList.remove("on"));
qs("#mxSave").addEventListener("click", async ()=>{
  const a = +amt.value || 0;
  if(a < 0 || !Number.isInteger(a)){ toast("จำนวนเงินต้องเป็นจำนวนเต็ม ไม่ติดลบ"); return; }
  const adding = !fixing;
  if(adding && !a && !coinTotal()){ toast("ยังไม่ได้ใส่จำนวนที่แลกเพิ่ม"); return; }
  const total = adding ? base.amt + a : a, sum = {};
  COINS.forEach(([v])=> sum[v] = coins[v] + (adding ? base.coins[v] : 0));
  showSaving("กำลังบันทึกการแลกเงิน");
  ov.classList.remove("on");   // ปิดกล่องกรอกก่อน ให้เห็นหน้าโหลดชัด
  let res;
  try{ res = await apiPost({ type:"saveMoney", term:period.term, level:hr.room, ...cur, amount:total, coins:sum }); }
  catch(e){ res = null; }
  finally{ hideSaving(); }
  if(!res || !res.success){ ov.classList.add("on"); toast((res && res.message) || "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง"); return; }
  const old = find(cur); if(old) recs.splice(recs.indexOf(old),1);
  recs.push(res.record); render(); toast("บันทึกแล้ว");
});
})();
