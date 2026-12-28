import { pushKey, runPush, sendPush, validateDevice } from "../services/push.service.js";
import { isReminderJob } from "../services/reminderAuth.js";
import { readPolicy } from "../services/pushPolicy.js";
import express from "express";
import { createHash, randomBytes } from "node:crypto";
import db from "../config/db.js";
import { verifyToken, verifyEmployee } from "../middlewares/auth.middleware.js";
import { calendarFile, personalShifts } from "../services/personalSchedule.service.js";
import { readRange, removeSubscription, resolveSubscription, saveSubscription, subscriptions } from "../services/calendarSubscription.js";
import { getMyActiveFillRequest } from "../services/availability.service.js";

const router = express.Router();
const digest = value => createHash("sha256").update(value).digest("hex");
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

async function sendCalendar(res, userId, range = { daysBack: 30, daysAhead: 365 }) {
  const rows = await personalShifts(userId, { ...range, includeReserves: true });
  res.set("Referrer-Policy", "no-referrer");
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.type("text/calendar").send(calendarFile(rows, userId));
}

router.get("/feed/:token", async (req, res) => {
  if (req.params.token.endsWith(".ics")) {
    const subscription = await resolveSubscription(req.params.token);
    if (!subscription) return res.sendStatus(404);
    return sendCalendar(res, subscription.userId, subscription);
  }
  // Keep pre-existing rolling subscriptions working until their owner revokes them.
  const { rows } = await db.query(
    "SELECT user_id FROM personal_calendars JOIN users USING(user_id) WHERE digest=$1 AND status AND role='EMPLOYEE'",
    [digest(req.params.token)]);
  if (!rows.length) return res.sendStatus(404);
  return sendCalendar(res, rows[0].user_id);
});

router.get("/dispatch", async (req, res) => {
  if (!process.env.CRON_SECRET || req.headers.authorization !== "Bearer " + process.env.CRON_SECRET) {
    return res.sendStatus(403);
  }
  res.json(await runPush());
});

router.post("/dispatch", async (req, res) => {
  if (!await isReminderJob(req.headers.authorization)) return res.sendStatus(403);
  const result = await runPush();
  if (result.configured === false || result.failed) return res.sendStatus(503);
  res.sendStatus(204);
});

router.use(verifyToken, verifyEmployee);
router.post("/push", async (req, res) => {
  if (!pushKey()) return res.status(503).json({ message: "Máy chủ chưa bật Web Push." });
  const { subscription, minutes } = req.body;
  const device = validateDevice(subscription, minutes);
  await db.query(`INSERT INTO push_devices(user_id,endpoint,keys,minutes) VALUES($1,$2,$3,$4)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,keys=EXCLUDED.keys,minutes=EXCLUDED.minutes,
    subscribed_at=CASE WHEN push_devices.user_id=EXCLUDED.user_id THEN push_devices.subscribed_at ELSE now() END`,
    [req.user.user_id,device.endpoint,device.keys,minutes]);
  res.sendStatus(204);
});
router.post("/push/status", async (req, res) => {
  const { rows } = await db.query("SELECT minutes FROM push_devices WHERE user_id=$1 AND endpoint=$2",
    [req.user.user_id,req.body.endpoint]);
  res.json({ key: pushKey(), minutes: rows[0]?.minutes, policy: await readPolicy() });
});
router.post("/push/test", async (req, res) => {
  const { rows } = await db.query("SELECT user_id,endpoint,keys FROM push_devices WHERE user_id=$1 AND endpoint=$2",
    [req.user.user_id,req.body.endpoint]);
  if (!rows.length) return res.status(404).json({ message: "Thiết bị chưa đăng ký. Hãy bật lại thông báo." });
  if (!pushKey()) return res.status(503).json({ message: "Máy chủ chưa cấu hình Web Push." });
  try {
    const tag = /^\d{13}$/.test(String(req.body.probe)) ? "test:" + req.body.probe : "test";
    await sendPush(rows[0], "Thiết bị đã nhận được thông báo thử từ Qshift.", "/", tag, 60);
    res.sendStatus(204);
  } catch (err) {
    if ([404, 410].includes(err.statusCode)) {
      await db.query("DELETE FROM push_devices WHERE user_id=$1 AND endpoint=$2", [req.user.user_id, req.body.endpoint]);
      return res.status(410).json({ message: "Đăng ký đã hết hạn. Hãy bật lại thông báo." });
    }
    res.status(502).json({ message: "Dịch vụ thông báo chưa nhận được tin thử. Vui lòng thử lại." });
  }
});
router.delete("/push", async (req, res) => {
  await db.query("DELETE FROM push_devices WHERE user_id=$1 AND endpoint=$2", [req.user.user_id,req.body.endpoint]);
  res.sendStatus(204);
});
router.get("/calendar.ics", (req, res) => {
  const range = Object.keys(req.query).length ? readRange(req.query) : undefined;
  res.attachment("Qshift.ics");
  return sendCalendar(res, req.user.user_id, range);
});
router.get("/calendar/links", async (req, res) => {
  res.json(await subscriptions(req.user.user_id));
});
router.put("/calendar/links/:purpose", async (req, res) => {
  res.json(await saveSubscription(req.user.user_id, req.params.purpose, req.body));
});
router.delete("/calendar/links/:purpose", async (req, res) => {
  await removeSubscription(req.user.user_id, req.params.purpose);
  res.sendStatus(204);
});
router.post("/calendar", async (req, res) => {
  const token = randomBytes(32).toString("base64url");
  await db.query("INSERT INTO personal_calendars(user_id,digest) VALUES ($1,$2) " +
    "ON CONFLICT(user_id) DO UPDATE SET digest=EXCLUDED.digest, created_at=now()", [req.user.user_id, digest(token)]);
  res.json({ path: "/personal/feed/" + token });
});
router.delete("/calendar", async (req, res) => {
  await db.query("DELETE FROM personal_calendars WHERE user_id=$1", [req.user.user_id]);
  res.sendStatus(204);
});
router.get("/today", async (req, res) => {
  const id = req.user.user_id;
  const [shifts, request, { rows: [profile] }] = await Promise.all([
    personalShifts(id), getMyActiveFillRequest(id),
    db.query(`SELECT name, TO_CHAR(birth_date,'MM-DD')=TO_CHAR(now() AT TIME ZONE 'Asia/Ho_Chi_Minh','MM-DD') AS birthday, EXISTS(SELECT 1 FROM personal_calendars WHERE user_id=$1) AS linked,
      (SELECT count(*) FROM shift_swap_requests sr WHERE sr.target_employee_id=e.employee_id
      AND sr.status='PENDING_TARGET') AS swaps FROM employees e WHERE user_id=$1`, [id]),
  ]);
  res.json({ ...profile, shifts, request: request && { month: request.month, year: request.year } });
});

router.use((err, _req, res, _next) => {
  if (!err.statusCode) console.error("[personal]", err.message);
  res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : "Không thể cập nhật. Vui lòng thử lại." });
});
export default router;
