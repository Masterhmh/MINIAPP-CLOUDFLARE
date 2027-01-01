// functions/api/remind.js — nhắc ghi chi tiêu qua Telegram bot khi app đóng.
// Cron ngoài gọi POST /api/remind lúc 21:00 Asia/Ho_Chi_Minh.
// Chỉ chạy trong khung 20:55–21:30 giờ VN (trừ ?test=1 chỉ kiểm cấu hình,
// không gửi), mỗi ngày gửi tối đa 1 lần (đánh dấu /reminders/<ngày> Firebase).
// Cần env: BOT_TOKEN, FIREBASE_URL, FIREBASE_SECRET, OWNER_ID (chat id nhận).

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const test = url.searchParams.get("test") === "1";
  if (!env.BOT_TOKEN || !env.FIREBASE_URL || !env.FIREBASE_SECRET) {
    return json({ ok: false, error: "Server not configured" }, 500);
  }
  const ownerId = String(env.OWNER_ID || "").split(",")[0].trim();
  if (!ownerId) return json({ ok: false, error: "OWNER_ID not set" }, 500);
  if (test) return json({ ok: true, configured: true });

  const nowVN = new Date(Date.now() + 7 * 3600 * 1000);
  const hh = nowVN.getUTCHours(), mm = nowVN.getUTCMinutes();
  const mins = hh * 60 + mm;
  if (mins < 20 * 60 + 55 || mins > 21 * 60 + 30) {
    return json({ ok: true, skipped: "outside-window" });
  }
  const d = nowVN.getUTCDate(), mo = nowVN.getUTCMonth() + 1, y = nowVN.getUTCFullYear();
  const today = `${String(d).padStart(2, "0")}/${String(mo).padStart(2, "0")}/${y}`;
  const base = String(env.FIREBASE_URL).replace(/\/$/, "");
  const auth = `?auth=${env.FIREBASE_SECRET}`;

  const monthRes = await fetch(`${base}/transactions/${y}/month_${mo}.json${auth}`);
  const monthData = await monthRes.json().catch(() => null);
  const txs = monthData ? Object.values(monthData).filter(Boolean) : [];
  const hasToday = txs.some((t) => {
    if (!t || !t.date) return false;
    const p = String(t.date).split("/");
    return p.length === 3 && parseInt(p[0], 10) === d && parseInt(p[1], 10) === mo && parseInt(p[2], 10) === y;
  });
  if (hasToday) return json({ ok: true, skipped: "has-transactions", date: today });

  const markKey = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const markRes = await fetch(`${base}/reminders/${markKey}.json${auth}`);
  if ((await markRes.json().catch(() => null))) return json({ ok: true, skipped: "already-sent", date: today });

  const text = `🔔 Anh Hùng ơi, hôm nay (${today}) chưa ghi giao dịch nào. Mở miniapp ghi chi tiêu cuối ngày nhé!`;
  const tgRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: ownerId, text }),
  });
  const tg = await tgRes.json().catch(() => null);
  if (!tg || !tg.ok) return json({ ok: false, error: "Telegram send failed" }, 502);
  await fetch(`${base}/reminders/${markKey}.json${auth}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sentAt: new Date().toISOString() }),
  });
  return json({ ok: true, sent: true, date: today });
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}
