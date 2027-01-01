// functions/api/proxy.js
// Cloudflare Pages Function — proxy tới Google Apps Script cho miniapp.
// BẢO MẬT (v38): trước đây proxy chuyển tiếp tới BẤT KỲ URL nào trong
// ?url= (open proxy: ai cũng mượn được để gọi nội bộ/bên thứ ba, tốn
// quota, che nguồn). Nay chỉ cho phép đúng host Apps Script qua HTTPS:
//   - script.google.com            (URL /macros/s/.../exec của GAS)
//   - script.googleusercontent.com (host GAS chuyển hướng nội bộ)
// Host khác, http thường, hoặc URL chứa userinfo đều bị chặn 403.
// Lưu ý: proxy không xác thực người gọi (GAS tự kiểm sheetId/action);
// việc khóa host chỉ ngăn lạm dụng làm open proxy, không thay xác thực.

const ALLOWED_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

export async function onRequest(context) {
  const { request } = context;
  const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: CORS });
  }

  const url = new URL(request.url);
  const targetUrl = url.searchParams.get("url");
  if (!targetUrl) {
    return new Response("Thiếu URL đích", { status: 400, headers: CORS });
  }

  let target;
  try {
    target = new URL(targetUrl);
  } catch {
    return new Response("URL đích không hợp lệ", { status: 400, headers: CORS });
  }
  if (
    target.protocol !== "https:" ||
    !ALLOWED_HOSTS.has(target.hostname.toLowerCase()) ||
    target.username ||
    target.password
  ) {
    return new Response("URL đích không được phép", { status: 403, headers: CORS });
  }

  // Chỉ chuyển tiếp header cần thiết; bỏ Origin/Referer/Cookie/
  // Authorization để không rò thông tin phiên của người gọi sang GAS.
  const headers = new Headers();
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);

  const init = { method: request.method, headers, redirect: "follow" };
  if (request.method === "POST") {
    init.body = await request.text();
  }

  try {
    const response = await fetch(target.toString(), init);
    const newResponse = new Response(response.body, response);
    newResponse.headers.set("Access-Control-Allow-Origin", "*");
    newResponse.headers.delete("Set-Cookie");
    return newResponse;
  } catch (error) {
    return new Response("Proxy error", { status: 502, headers: CORS });
  }
}
