import { pushNotifications } from "../services/push.service.js";
import express from "express";
import db from "../config/db.js";
import { verifyAdmin, verifyEmployee, verifyToken } from "../middlewares/auth.middleware.js";
import { activeEmployee, checkAssignments, inTransaction, invalidAssignment } from "../services/assignment.service.js";

const router = express.Router();
router.use(verifyToken);
const available = `s.status='PUBLISHED' AND s.work_date + sh.start_time > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')
 AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.schedule_id=s.schedule_id)
 AND NOT EXISTS (SELECT 1 FROM attendance_late_requests l WHERE l.schedule_id=s.schedule_id AND l.status IN ('PENDING','APPROVED'))
 AND NOT EXISTS (SELECT 1 FROM shift_swap_requests sw WHERE sw.status='PENDING_TARGET'
   AND s.schedule_id IN (sw.requester_schedule_id,sw.target_schedule_id))`;

async function employee(client, userId) {
  const { rows: [person] } = await client.query("SELECT employee_id, status FROM employees WHERE user_id=$1", [userId]);
  if (!person || !activeEmployee(person)) throw invalidAssignment("Bạn chưa thể tham gia nhận hoặc nhường ca.");
  return person.employee_id;
}

router.get("/", async (req, res) => {
  const { rows: [policy] } = await db.query("SELECT require_review FROM market_policy");
  if (req.user.role === "ADMIN") {
    const { rows } = await db.query(`SELECT o.offer_id, s.work_date, sh.shift_name, sh.start_time, sh.end_time,
      e.name AS owner, c.name AS claimant, r.role_name FROM shift_offers o JOIN schedules s USING(schedule_id)
      JOIN employees e ON e.employee_id=o.owner_id JOIN employees c ON c.employee_id=o.claimant_id
      JOIN shifts sh ON sh.shift_id=s.shift_id LEFT JOIN roles r ON r.role_id=s.role_id
      WHERE s.work_date + sh.start_time > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh') ORDER BY s.work_date, sh.start_time`);
    return res.json({ ...policy, rows });
  }
  const id = await employee(db, req.user.user_id);
  const { rows: mine } = await db.query(`SELECT s.schedule_id, s.work_date, sh.shift_name, sh.start_time, sh.end_time,
    r.role_name, o.offer_id, o.claimant_id IS NOT NULL AS pending
    FROM schedules s JOIN shifts sh USING(shift_id) LEFT JOIN roles r USING(role_id)
    LEFT JOIN shift_offers o USING(schedule_id) WHERE s.employee_id=$1 AND (${available}
    OR (o.offer_id IS NOT NULL AND s.work_date + sh.start_time > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')))
    ORDER BY s.work_date, sh.start_time`, [id]);
  const { rows } = await db.query(`WITH opportunities AS (
    SELECT o.offer_id AS id, 'offer' AS kind, s.shift_id,s.work_date,s.role_id, o.claimant_id IS NOT NULL AS pending
    FROM shift_offers o JOIN schedules s USING(schedule_id) JOIN shifts sh ON sh.shift_id=s.shift_id
    WHERE o.owner_id<>$1 AND (o.claimant_id IS NULL OR o.claimant_id=$1) AND ${available}
    UNION ALL SELECT request_id,'extra',shift_id,work_date,role_id,false FROM supplemental_shift_requests WHERE status='OPEN'
    )
    SELECT p.id,p.kind,p.pending,p.work_date,sh.shift_name,sh.start_time,sh.end_time,r.role_name,
      EXISTS(SELECT 1 FROM employee_availability a WHERE a.employee_id=$1 AND a.shift_id=p.shift_id
        AND a.work_date=p.work_date) AS registered
    FROM opportunities p JOIN shifts sh USING(shift_id) LEFT JOIN roles r USING(role_id)
    WHERE p.work_date+sh.start_time > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND (p.role_id IS NULL OR EXISTS(SELECT 1 FROM employee_role_assignments x WHERE x.employee_id=$1 AND x.role_id=p.role_id))
      AND NOT EXISTS(SELECT 1 FROM schedules b JOIN shifts bs USING(shift_id) WHERE b.employee_id=$1
        AND b.work_date BETWEEN p.work_date-1 AND p.work_date+1
        AND b.work_date+bs.start_time < p.work_date+sh.end_time+(sh.end_time<=sh.start_time)::int*interval '1 day'
        AND p.work_date+sh.start_time < b.work_date+bs.end_time+(bs.end_time<=bs.start_time)::int*interval '1 day')
    ORDER BY registered DESC, p.work_date, sh.start_time`, [id]);
  res.json({ ...policy, mine, rows });
});

router.put("/policy", verifyAdmin, async (req, res) => {
  if (typeof req.body.require_review !== "boolean") throw invalidAssignment("Thiếu chế độ duyệt ca.");
  await db.query("UPDATE market_policy SET require_review=$1", [req.body.require_review]);
  res.sendStatus(204);
});

router.post("/offer", verifyEmployee, async (req, res) => {
  await inTransaction(async client => {
    const owner = await employee(client, req.user.user_id);
    const result = await client.query(`INSERT INTO shift_offers(schedule_id,owner_id,shift_id,work_date,role_id)
      SELECT s.schedule_id,s.employee_id,s.shift_id,s.work_date,s.role_id FROM schedules s JOIN shifts sh USING(shift_id)
      WHERE s.employee_id=$1 AND s.schedule_id=$2 AND ${available} FOR UPDATE OF s
      ON CONFLICT DO NOTHING`, [owner, req.body.schedule_id]);
    if (!result.rowCount) throw invalidAssignment("Ca không còn phù hợp để nhường.");
  });
  res.sendStatus(204);
});

router.post("/:id/:action", async (req, res) => {
  const { id, action } = req.params;
  const admin = req.user.role === "ADMIN";
  if (!(admin ? ["approve","reject"] : ["claim","cancel","withdraw"]).includes(action)) return res.sendStatus(403);
  const notifications = [];
  const result = await inTransaction(async client => {
    async function notify(ids, row, text) {
      const { rows } = await client.query(`INSERT INTO notifications(user_id,type,message) SELECT user_id,'SHIFT_MARKET',$2
        FROM employees WHERE employee_id=ANY($1::int[]) RETURNING notification_id`,
      [ids, text + " · " + row.shift_name + " · " + row.work_date]);
      notifications.push(...rows);
    }
    const actor = admin ? null : await employee(client, req.user.user_id);
    const { rows: [row] } = await client.query(`SELECT o.*, sh.shift_name, (${available}) AS available
      FROM schedules s JOIN shift_offers o USING(schedule_id) JOIN shifts sh ON sh.shift_id=s.shift_id
      WHERE o.offer_id=$1 FOR UPDATE OF s,o`, [id]);
    if (!row) throw invalidAssignment("Tin nhường ca đã đóng.");
    if (action === "cancel" && actor === row.owner_id) {
      await client.query("DELETE FROM shift_offers WHERE offer_id=$1", [id]);
      if (row.claimant_id) await notify([row.claimant_id], row, "Đã hủy nhường ca");
      return "Đã hủy tin nhường ca.";
    }
    if ((action === "reject" || (action === "withdraw" && actor === row.claimant_id)) && row.claimant_id) {
      await client.query("UPDATE shift_offers SET claimant_id=NULL WHERE offer_id=$1", [id]);
      await notify([row.owner_id,row.claimant_id], row, action === "reject" ? "Quản lý từ chối chuyển ca" : "Đã rút đề nghị nhận ca");
      return "Đã cập nhật đề nghị.";
    }
    const receiver = action === "approve" ? row.claimant_id : action === "claim" && !row.claimant_id ? actor : null;
    if (!row.available || !receiver || receiver === row.owner_id) throw invalidAssignment("Ca đã thay đổi hoặc đang chờ duyệt.");
    await checkAssignments(client, [{ ...row, employee_id: receiver }]);
    const { rows: [policy] } = await client.query("SELECT require_review FROM market_policy");
    if (!admin && policy.require_review) {
      await client.query("UPDATE shift_offers SET claimant_id=$2 WHERE offer_id=$1", [id, receiver]);
      await client.query("INSERT INTO notifications(user_id,type,message) SELECT user_id,'SHIFT_MARKET','Có đề nghị nhận ca đang chờ duyệt.' FROM users WHERE role='ADMIN'");
      return "Đã gửi quản lý duyệt. Lịch hiện tại vẫn giữ nguyên.";
    }
    await client.query("UPDATE schedules SET employee_id=$1,updated_at=now() WHERE schedule_id=$2", [receiver,row.schedule_id]);
    await notify([row.owner_id], row, "Đã nhường ca");
    await notify([receiver], row, "Đã nhận ca");
    return "Đã chuyển ca và cập nhật lịch.";
  });
  await pushNotifications(notifications);
  res.json({ message: result });
});

router.use((err, _req, res, _next) => {
  if (!err.statusCode) console.error("[market]", err.message);
  res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : "Không thể cập nhật chợ ca." });
});
export default router;
