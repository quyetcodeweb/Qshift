import webpush from "web-push";
import db from "../config/db.js";
import { invalidAssignment } from "./assignment.service.js";

export function pushKey() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  return VAPID_PRIVATE_KEY && VAPID_SUBJECT && VAPID_PUBLIC_KEY || null;
}

export function validateDevice(subscription, minutes) {
  const { endpoint, keys } = subscription || {};
  const hosts = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com",
    "web.push.apple.com", "notify.windows.com", "push.apple.com"];
  let url;
  try { url = new URL(endpoint); } catch { throw invalidAssignment("Thiết bị không hợp lệ."); }
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !hosts.some(host => url.hostname === host || url.hostname.endsWith("." + host)) ||
      typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string" ||
      Buffer.from(keys.p256dh, "base64url").length !== 65 ||
      Buffer.from(keys.auth, "base64url").length !== 16 || ![10,15,30,60].includes(minutes)) {
    throw invalidAssignment("Không hỗ trợ thiết bị hoặc thời gian nhắc này.");
  }
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export function sendPush(device, body, path, tag, ttl = 300) {
  return webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys },
    JSON.stringify({ body, path, tag }), {
      vapidDetails: { subject: process.env.VAPID_SUBJECT, publicKey: pushKey(), privateKey: process.env.VAPID_PRIVATE_KEY },
      timeout: 8000, TTL: ttl,
    });
}

// A delivery claim is unique per device and event even when two jobs overlap.
export async function runPush(deliver = sendPush) {
  if (!pushKey() && deliver === sendPush) return { configured: false };
  const { rows } = await db.query(`
    WITH devices AS (
      SELECT d.*, e.employee_id FROM push_devices d JOIN users u USING(user_id)
      JOIN employees e USING(user_id) WHERE u.status AND u.role='EMPLOYEE'
    ), periods AS (
      SELECT s.employee_id,s.schedule_id, a.check_in,a.check_out,
        (s.work_date+sh.start_time) AT TIME ZONE 'Asia/Ho_Chi_Minh' AS begins,
        (s.work_date+sh.end_time+(sh.end_time<=sh.start_time)::int*interval '1 day')
          AT TIME ZONE 'Asia/Ho_Chi_Minh' AS ends
      FROM schedules s JOIN shifts sh USING(shift_id) LEFT JOIN attendance a USING(schedule_id)
      WHERE s.status='PUBLISHED' AND s.work_date BETWEEN (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1
        AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1
    ), events AS (
      SELECT d.device_id, p.schedule_id::text || ':' || extract(epoch from p.begins)::bigint AS id,
        CASE WHEN now() < p.begins THEN 'soon' WHEN now() < p.ends THEN 'in' ELSE 'out' END AS kind,
        p.begins, p.ends
      FROM devices d JOIN periods p USING(employee_id)
      WHERE (p.check_in IS NULL AND now() >= p.begins-d.minutes*interval '1 minute' AND now() < p.ends
             AND NOT EXISTS (SELECT 1 FROM periods x WHERE x.employee_id=p.employee_id AND x.ends=p.begins))
         OR (p.check_in IS NOT NULL AND p.check_out IS NULL AND now() BETWEEN p.ends AND p.ends+interval '1 hour'
             AND NOT EXISTS (SELECT 1 FROM periods x WHERE x.employee_id=p.employee_id AND x.begins=p.ends))
      UNION ALL
      SELECT d.device_id, max(n.notification_id)::text, 'updates', NULL, NULL FROM devices d
      JOIN notifications n ON n.user_id=d.user_id AND n.created_at>=d.subscribed_at
        AND n.created_at>now()-interval '12 hours' AND NOT n.is_read GROUP BY d.device_id
    ), due AS (
      SELECT device_id, kind || ':' || id AS event_key, kind, begins, ends FROM events
    ), claims AS (
      INSERT INTO push_deliveries(device_id,event_key)
      SELECT device_id,event_key FROM due a WHERE NOT EXISTS
        (SELECT 1 FROM push_deliveries b WHERE b.device_id=a.device_id AND b.event_key=a.event_key)
      ORDER BY device_id,event_key LIMIT 100 ON CONFLICT DO NOTHING RETURNING *
    )
    SELECT device_id, d.endpoint,d.keys,c.event_key,q.kind,q.begins,q.ends FROM claims c
    JOIN devices d USING(device_id) JOIN due q USING(device_id,event_key)`);
  const result = { sent: 0, failed: 0, removed: 0 };
  const time = date => new Date(+date + 7 * 3600000).toISOString().slice(11,16);
  async function worker() {
    while (rows.length) {
      const device = rows.pop();
      const { kind, begins, ends } = device;
      const body = kind === "updates" ? "Có cập nhật mới. Mở Qshift để xem."
        : kind === "soon" ? "Ca sắp tới bắt đầu lúc " + time(begins) + "."
        : kind === "in" ? "Ca đã bắt đầu. Bạn chưa chấm vào."
        : "Ca đã kết thúc. Bạn chưa chấm ra.";
      const deadline = kind === "soon" ? begins : kind === "in" ? ends : null;
      const ttl = deadline ? Math.max(1, Math.min(300, Math.floor((deadline - Date.now()) / 1000))) : 300;
      try {
        await deliver(device, body, kind === "updates" ? "/notifications" : "/", device.event_key, ttl);
        result.sent++;
      } catch (err) {
        if ([404,410].includes(err.statusCode)) {
          await db.query("DELETE FROM push_devices WHERE device_id=$1", [device.device_id]);
          result.removed++;
        } else {
          await db.query("DELETE FROM push_deliveries WHERE device_id=$1 AND event_key=$2", [device.device_id, device.event_key]);
          result.failed++;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker));
  await db.query("DELETE FROM push_deliveries WHERE claimed_at<now()-interval '3 days'");
  return result;
}
