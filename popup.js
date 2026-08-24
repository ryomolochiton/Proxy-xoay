// --- Bổ sung fix lỗi trình duyệt Quetta ---
window._handleQuettaMessageFromNative = function() {};

// --- Khai báo biến ---
const $ = (id) => document.getElementById(id);
const send = (m) => chrome.runtime.sendMessage(m);
let scheme = "http", timer = null, waitMax = 60; 

/* ---------- Toast ---------- */
function toast(msg, type = "nor") {
  const t = $("toast");
  t.textContent = msg;
  t.className = `toast show ${type}`;
  setTimeout(() => (t.className = `toast ${type}`), 2200);
}

/* ---------- Đếm ngược CHUẨN TỪ LÚC XOAY ---------- */
// Hàm này sẽ nhận vào startTime (thời điểm xoay IP) và cooldown (số giây cần chờ)
function startCountdownFromTime(startTimeStr, cooldownSecs = 60) {
  clearInterval(timer);
  
  if (!startTimeStr) {
    $("pWait").textContent = "Sẵn sàng";
    $("barFill").style.width = "100%";
    $("btnRotate").disabled = false;
    return;
  }

  // Chuyển đổi chuỗi thời gian (lastRotate) thành Timestamp (Milliseconds)
  const startTime = new Date(startTimeStr).getTime();
  const endTime = startTime + (cooldownSecs * 1000);
  waitMax = cooldownSecs; // Lấy tổng thời gian chờ làm mốc %

  const tick = () => {
    const now = Date.now();
    const remaining = Math.ceil((endTime - now) / 1000);

    if (remaining <= 0) {
      $("pWait").textContent = "Sẵn sàng";
      $("barFill").style.width = "100%";
      $("btnRotate").disabled = false;
      clearInterval(timer);
    } else {
      $("pWait").textContent = remaining + "s";
      $("barFill").style.width = ((1 - remaining / waitMax) * 100) + "%";
      $("btnRotate").disabled = true;
    }
  };

  // Chạy ngay lập tức 1 lần để tránh delay 1s
  tick(); 
  timer = setInterval(tick, 1000);
}


/* ---------- Render ---------- */
function render(info, connected) {
  const p = $("status");
  p.className = "pill " + (connected ? "on" : "off");
  p.querySelector("span").textContent = connected ? "Đang chạy" : "Ngắt";
  
  if (!info) return;
  
  $("pProxy").textContent = info.proxy || "—";
  $("pLoc").textContent = info.location || "—";
  $("pIsp").textContent = info.provider || "—";
  
  if (info.lastRotate) {
      $("pLast").textContent = new Date(info.lastRotate).toLocaleTimeString("vi-VN");
      
      // Kích hoạt đếm ngược dựa trên thời gian xoay (lastRotate). 
      // Lấy timeRemaining từ info nếu có, nếu không mặc định chờ 60s
      const cooldown = (info.timeRemaining && Number(info.timeRemaining) > 0) 
                          ? Number(info.timeRemaining) 
                          : 60; 
                          
      startCountdownFromTime(info.lastRotate, cooldown);
  } else {
      $("pLast").textContent = "—";
      startCountdownFromTime(null);
  }
}

/* ---------- Tự động lưu (Auto-save) ---------- */
const autoSave = async () => {
  const key = $("key").value.trim();
  if (key) {
    await send({ type: "SAVE", payload: { key, scheme } });
  }
};

/* ---------- Init ---------- */
async function init() {
  const { data } = await send({ type: "STATE" });
  $("key").value = data.key || "";
  scheme = data.scheme || "http";
  [...$("scheme").children].forEach(b => b.classList.toggle("on", b.dataset.v === scheme));
  $("auto").checked = data.autoRotate;
  $("interval").value = data.intervalMin || 5;
  
  render(data.info, data.connected);
}

/* ---------- Chạy lệnh ---------- */
async function run(type, okMsg) {
  const btn = type === "ROTATE" ? $("btnRotate") : $("btnCheck");
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin">⟳</span> Đang xử lý';
  
  await autoSave(); 
  
  const r = await send({ type });
  btn.innerHTML = old; 
  btn.disabled = false;
  
  if (!r.ok) return toast(r.error, "err");
  
  const { data: st } = await send({ type: "STATE" });
  render(st.info, st.connected);
  toast(okMsg, "suc");
}

/* =======================================================
   GÁN SỰ KIỆN & KHỞI CHẠY 
   ======================================================= */
document.addEventListener("DOMContentLoaded", () => {
  
  $("eye").onclick = () =>
    ($("key").type = $("key").type === "password" ? "text" : "password");

  $("key").onchange = autoSave;

  $("scheme").onclick = (e) => {
    if (e.target.tagName !== "BUTTON") return;
    scheme = e.target.dataset.v;
    [...$("scheme").children].forEach(b => b.classList.toggle("on", b === e.target));
    autoSave(); 
  };

  $("copy").onclick = () => {
    const v = $("pProxy").textContent;
    if (v && v !== "—") navigator.clipboard.writeText(v).then(() => toast("Đã sao chép", "suc"));
  };

  $("btnRotate").onclick = () => run("ROTATE", "Xoay IP thành công");
  $("btnCheck").onclick  = () => run("CHECK", "Đã cập nhật thông tin");

  $("btnConnect").onclick = async () => {
    await autoSave(); 
    const { data: st } = await send({ type: "STATE" });
    const r = await send({ type: "CONNECT", proxy: st.info?.proxy || st.proxy, scheme });
    if (!r.ok) return toast(r.error, "err");
    render(st.info, true);
    toast("Đã kết nối proxy", "suc");
  };

  $("btnDisconnect").onclick = async () => {
    await send({ type: "DISCONNECT" });
    render(null, false);
    toast("Đã ngắt proxy", "nor");
  };

  $("auto").onchange = $("interval").onchange = async () => {
    await send({ type: "AUTO", on: $("auto").checked, minutes: +$("interval").value });
    toast($("auto").checked
      ? `Tự xoay mỗi ${$("interval").value} phút` : "Đã tắt tự xoay", "suc");
  };

  init();
});
