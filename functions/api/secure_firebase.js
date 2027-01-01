// functions/api/secure_firebase.js
// Cloudflare Pages Function — trạm kiểm soát truy cập Firebase cho bản cá nhân.
// Đặt cạnh proxy.js: functions/api/secure_firebase.js  ->  endpoint: /api/secure_firebase

export async function onRequest(context) {
  const { request, env } = context;

  const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  // Client chỉ dùng GET/PUT/DELETE; method khác chặn ngay tại cổng.
  if (!["GET", "PUT", "DELETE"].includes(request.method)) {
    return json({ error: "Method not allowed" }, 405, CORS);
  }
  // Thiếu cấu hình server thì báo lỗi chung, không lộ chi tiết env.
  if (!env.BOT_TOKEN || !env.FIREBASE_URL || !env.FIREBASE_SECRET) {
    return json({ error: "Server not configured" }, 500, CORS);
  }

  try {
    // 1) Lấy initData Telegram từ header Authorization
    const initData = request.headers.get("Authorization") || "";
    if (!initData) return json({ error: "Missing initData" }, 401, CORS);

    // 2) Xác thực chữ ký Telegram
    const user = await verifyTelegramWebAppData(initData, env.BOT_TOKEN);
    if (!user || !user.id) return json({ error: "Invalid Telegram signature" }, 403, CORS);

    // 3) Khóa chủ sở hữu theo OWNER_ID (env trên Cloudflare Pages).
    //    - ĐÃ đặt OWNER_ID: chỉ đúng Telegram user id đó mới qua được
    //      (cho phép liệt kê nhiều id cách nhau dấu phẩy, vd "111,222").
    //    - CHƯA đặt OWNER_ID: KHÔNG làm gãy app — mọi người dùng Telegram
    //      có initData hợp lệ của bot đều qua được cổng này. Đây là trạng
    //      thái yếu hơn: nên đặt OWNER_ID = id Telegram của chủ app trên
    //      Cloudflare để khóa hẳn, việc này cần làm thủ công trên dashboard
    //      (code không tự biết id chủ).
    const ownerIds = String(env.OWNER_ID || "")
      .split(",").map((x) => x.trim()).filter(Boolean);
    if (ownerIds.length && !ownerIds.includes(String(user.id))) {
      return json({ error: "Forbidden" }, 403, CORS);
    }

    // 4) Lấy & kiểm tra path Firebase từ query ?path=
    const url = new URL(request.url);
    let path = url.searchParams.get("path") || "";
    // Chỉ cho phép đúng 1 dạng shallow: liệt kê năm có dữ liệu
    // (GET /transactions.json?shallow=true -> {2026:true,...}).
    let shallow = false;
    if (path === "/transactions.json?shallow=true" && request.method === "GET") {
      shallow = true;
      path = "/transactions.json";
    }
    // Path phải là node Firebase kết thúc .json. Tên danh mục tiếng Việt
    // (có dấu, khoảng trắng) là hợp lệ nên không khóa charset; chỉ chặn
    // ký tự có thể chèn query/fragment/leo thư mục: "?", "#", "\\",
    // "..", "//", ký tự điều khiển. Từng segment được encode lại khi
    // ghép URL ở bước sau nên khoảng trắng/dấu không phá cấu trúc URL.
    if (
      !path.startsWith("/") || !path.endsWith(".json") ||
      path.includes("..") || path.includes("//") ||
      /[?#\\\u0000-\u001f\u007f]/.test(path)
    ) {
      return json({ error: "Invalid path" }, 400, CORS);
    }

    // 5) Ghép URL Firebase kèm secret (không bao giờ lộ ra client)
    const base = String(env.FIREBASE_URL).replace(/\/$/, "");
    const safePath = path.split("/").map(encodeURIComponent).join("/");
    const target = `${base}${safePath}?auth=${env.FIREBASE_SECRET}` + (shallow ? "&shallow=true" : "");

    // 6) Chuyển tiếp tới Firebase
    const method = request.method;
    const init = { method, headers: { "Content-Type": "application/json" } };
    if (method === "PUT") {
      init.body = await request.text();
    }
    const fbRes = await fetch(target, init);
    const body = await fbRes.text();

    return new Response(body, {
      status: fbRes.status,
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  } catch (err) {
    // Không trả chi tiết lỗi ra client (có thể chứa URL/secret).
    return json({ error: "Server error" }, 500, CORS);
  }
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

// ---- Xác thực Telegram WebApp initData (HMAC-SHA256) ----
async function verifyTelegramWebAppData(initData, botToken) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");

  const enc = new TextEncoder();
  // secret_key = HMAC_SHA256(key="WebAppData", msg=bot_token)
  const secretKey = await hmacRaw(enc.encode("WebAppData"), enc.encode(botToken));
  // computed = HMAC_SHA256(key=secret_key, msg=data_check_string) -> hex
  const computedHex = await hmacHex(secretKey, enc.encode(dataCheckString));
  if (!timingSafeEqualHex(computedHex, hash)) return null;

  // Chống replay: auth_date bắt buộc, không quá 24h tuổi và không ở
  // tương lai quá 5 phút (lệch đồng hồ).
  const authDate = Number(params.get("auth_date") || 0);
  const nowSec = Date.now() / 1000;
  if (!authDate || nowSec - authDate > 86400 || authDate - nowSec > 300) return null;

  const userRaw = params.get("user");
  if (!userRaw) return null;
  try { return JSON.parse(userRaw); } catch { return null; }
}

async function hmacRaw(keyBytes, msgBytes) {
  const key = await crypto.subtle.importKey(
    "raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, msgBytes);
  return new Uint8Array(sig);
}

async function hmacHex(keyBytes, msgBytes) {
  const sig = await hmacRaw(keyBytes, msgBytes);
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// So sánh hex hằng-thời-gian, tránh rò chữ ký qua thời gian phản hồi.
function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
