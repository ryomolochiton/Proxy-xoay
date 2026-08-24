const API_BASE = "https://proxy.androidmodvip.io.vn/api/v3/users/rotatev2";

/* ---------- Tiện ích lưu trữ ---------- */
const getState = () => chrome.storage.local.get({
  key: "", proxy: "", scheme: "http",
  autoRotate: false, intervalMin: 5,
  connected: false, info: null
});
const setState = (o) => chrome.storage.local.set(o);

/* ---------- Phân tích chuỗi proxy "ip:port:user:pass" ---------- */
function parseProxy(raw) {
  const p = String(raw || "").trim().split(":");
  if (p.length < 2) return null;
  return {
    host: p[0],
    port: parseInt(p[1], 10),
    username: p[2] || "",
    password: p[3] || ""
  };
}

/* ---------- Áp dụng proxy cho trình duyệt ---------- */
async function applyProxy(raw, scheme = "http") {
  const p = parseProxy(raw);
  if (!p) throw new Error("Chuỗi proxy không hợp lệ");

  await chrome.proxy.settings.set({
    scope: "regular",
    value: {
      mode: "fixed_servers",
      rules: {
        singleProxy: { scheme, host: p.host, port: p.port },
        bypassList: ["localhost", "127.0.0.1", "<local>"]
      }
    }
  });

  await setState({ proxy: raw, scheme, connected: true, cred: {
    username: p.username, password: p.password
  }});
  badge("ON", "#16a34a");
  return p;
}

async function clearProxy() {
  await chrome.proxy.settings.clear({ scope: "regular" });
  await setState({ connected: false });
  badge("OFF", "#dc2626");
}

/* ---------- Tự động xác thực proxy ---------- */
chrome.webRequest.onAuthRequired.addListener(
  (details, callback) => {
    if (details.isProxy !== true) return callback({});
    chrome.storage.local.get({ cred: null }, ({ cred }) => {
      if (cred && cred.username) {
        callback({ authCredentials: {
          username: cred.username, password: cred.password
        }});
      } else callback({});
    });
  },
  { urls: ["<all_urls>"] },
  ["asyncBlocking"]
);

/* ---------- Gọi API Key Xoay ---------- */
async function callApi(key, checkOnly = false) {
  if (!key) throw new Error("Chưa nhập Key xoay");
  const url = `${API_BASE}?token=${encodeURIComponent(key)}`
            + (checkOnly ? "&checkOnly=true" : "");
  const res = await fetch(url, { method: "GET", cache: "no-store" });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const msg = {
      400: "Chưa xác thực hoặc token không hợp lệ",
      401: "Không có quyền truy cập",
      404: "Không tìm thấy resource",
      429: "Gọi quá nhanh, hãy chờ timeRemaining",
      500: "Lỗi server nội bộ"
    }[res.status] || `HTTP ${res.status}`;
    throw new Error(data.message || msg);
  }
  return data;   // { status, message, proxy, location, provider, lastRotate, timeRemaining }
}

/* ---------- Nghiệp vụ chính ---------- */
async function rotate(force = false) {
  const st = await getState();
  const info = await callApi(st.key, false);
  await setState({ info });
  if (info.proxy) await applyProxy(info.proxy, st.scheme);
  return info;
}

async function checkInfo() {
  const st = await getState();
  const info = await callApi(st.key, true);
  await setState({ info });
  return info;
}

/* ---------- Xoay tự động theo chu kỳ ---------- */
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== "auto-rotate") return;
  try { await rotate(); } catch (e) { console.warn("Auto rotate:", e.message); }
});

async function setAutoRotate(on, minutes) {
  await chrome.alarms.clear("auto-rotate");
  if (on) chrome.alarms.create("auto-rotate", {
    periodInMinutes: Math.max(1, Number(minutes) || 5)
  });
  await setState({ autoRotate: !!on, intervalMin: minutes });
}

function badge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

/* ---------- Cầu nối với popup ---------- */
chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case "STATE":      sendResponse({ ok: true, data: await getState() }); break;
        case "SAVE":       await setState(msg.payload); sendResponse({ ok: true }); break;
        case "CONNECT":    sendResponse({ ok: true, data: await applyProxy(msg.proxy, msg.scheme) }); break;
        case "DISCONNECT": await clearProxy(); sendResponse({ ok: true }); break;
        case "ROTATE":     sendResponse({ ok: true, data: await rotate() }); break;
        case "CHECK":      sendResponse({ ok: true, data: await checkInfo() }); break;
        case "AUTO":       await setAutoRotate(msg.on, msg.minutes); sendResponse({ ok: true }); break;
        default:           sendResponse({ ok: false, error: "Unknown message" });
      }
    } catch (e) { sendResponse({ ok: false, error: e.message }); }
  })();
  return true;               // giữ kênh mở cho phản hồi bất đồng bộ
});