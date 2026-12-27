import { scanMissingAttendanceNotificationsIfStale } from "./attendance.controller.js";
import { checkDueReminders } from "../services/push.service.js";
import db from "../config/db.js";
import { sendFillRequestToEmployees } from "../services/availability.service.js";

function requiresManualAction(notification) {
  const type = String(notification.type || "").toUpperCase();
  const availabilityStatus = String(notification.availability_status || "").toUpperCase();
  const swapStatus = String(notification.swap_status || "").toUpperCase();
  const lateStatus = String(notification.late_request_status || "").toUpperCase();
  const payrollStatus = String(notification.payroll_status || "").toUpperCase();

  if (["AVAILABILITY_FILL_REQUEST", "AVAILABILITY_FILL_REMINDER"].includes(type)) {
    return availabilityStatus === "PENDING";
  }

  if (type === "AVAILABILITY_REQUEST") return availabilityStatus === "PENDING";
  if (type === "AVAILABILITY_EDIT_REQUEST") return availabilityStatus === "EDIT_PENDING";
  if (["SHIFT_SWAP_TARGET_REQUEST", "SHIFT_SWAP_ADMIN_REQUEST"].includes(type)) {
    return swapStatus === "PENDING_TARGET";
  }
  if (type === "SHIFT_SWAP_APPROVED_ADMIN") return swapStatus === "APPROVED";
  if (type === "ATTENDANCE_LATE_REQUEST") return lateStatus === "PENDING";
  if (type === "PAYROLL_FEEDBACK") return payrollStatus === "PENDING";

  return false;
}

async function getNotificationActionStates(userId, notificationIds = null) {

  const ids = Array.isArray(notificationIds)
    ? [...new Set(notificationIds.map(Number).filter(Boolean))]
    : [];
  const idClause = ids.length
    ? ` AND n.notification_id = ANY($2::int[])`
    : "";
  const { rows } = await db.query(
    `SELECT n.notification_id,
            n.type,
            n.is_read,
            ar.status AS availability_status,
            sr.status AS swap_status,
            lr.status AS late_request_status,
            pf.status AS payroll_status
       FROM notifications n
       LEFT JOIN availability_requests ar ON n.ref_id = ar.id
       LEFT JOIN shift_swap_requests sr ON n.ref_id = sr.swap_request_id
       LEFT JOIN attendance_late_requests lr ON n.ref_id = lr.late_request_id
       LEFT JOIN payroll_feedback pf ON n.ref_id = pf.feedback_id
       WHERE n.user_id=$1${idClause}`,
    ids.length ? [userId, ids] : [userId],
  );

  return rows.map((row) => ({
    ...row,
    requires_manual_action: requiresManualAction(row),
  }));
}

export const sendAvailabilityRequest = async (req, res) => {
  try {
    const { month, year, employee_id } = req.body;

    if (!month || !year) {
      return res.status(400).json({ message: "month and year are required" });
    }

    const result = await sendFillRequestToEmployees(
      Number(month),
      Number(year),
      employee_id ? Number(employee_id) : null,
    );

    res.json({ message: "Sent request", ...result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: err.message });
  }
};

export const getNotifications = async (req, res) => {
  const user_id = Number(req.user?.user_id);

  if (req.user.role === "ADMIN") await scanMissingAttendanceNotificationsIfStale();

  if (String(req.query.summary || "") === "1") {
    await checkDueReminders();
    const { rows: summaryRows } = await db.query(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN is_read = FALSE THEN 1 ELSE 0 END) AS unread_count
       FROM notifications
       WHERE user_id=$1`,
      [user_id]
    );

    return res.json({
      total: Number(summaryRows[0]?.total || 0),
      unread_count: Number(summaryRows[0]?.unread_count || 0),
    });
  }

  const requestedLimit = Number(req.query.limit);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 500)
    : null;
  const limitClause = limit ? " LIMIT $2" : "";
  const params = limit ? [user_id, limit] : [user_id];

  const { rows } = await db.query(
    `SELECT n.notification_id,
            n.user_id,
            n.message,
            n.type,
            n.is_read,
            n.ref_id,
            TO_CHAR(n.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') as created_at,
            e.name as employee_name,
            ar.month, ar.year, ar.data as availability_data, ar.status as request_status, ar.status as availability_status,
            pf.feedback_id as payroll_feedback_id,
            pf.subject as payroll_subject,
            pf.content as payroll_content,
            pf.status as payroll_status,
            pf.admin_reply as payroll_reply,
            pfe.name as payroll_employee_name,
            sr.swap_request_id,
            sr.status as swap_status,
            sr.requester_note as swap_requester_note,
            sr.admin_cancel_reason as swap_admin_cancel_reason,
            sr.admin_revert_reason as swap_admin_revert_reason,
            sre.name as swap_requester_name,
            ste.name as swap_target_name,
            TO_CHAR(srs.work_date, 'YYYY-MM-DD') as swap_requester_work_date,
            srsh.shift_name as swap_requester_shift_name,
            TO_CHAR(srsh.start_time, 'HH24:MI:SS') as swap_requester_start_time,
            TO_CHAR(srsh.end_time, 'HH24:MI:SS') as swap_requester_end_time,
            TO_CHAR(sts.work_date, 'YYYY-MM-DD') as swap_target_work_date,
            stsh.shift_name as swap_target_shift_name,
            TO_CHAR(stsh.start_time, 'HH24:MI:SS') as swap_target_start_time,
            TO_CHAR(stsh.end_time, 'HH24:MI:SS') as swap_target_end_time,
            lr.late_request_id,
            lr.status as late_request_status,
            lr.requested_minutes as late_requested_minutes,
            lr.reason as late_request_reason,
            lre.name as late_employee_name,
            TO_CHAR(lrs.work_date, 'YYYY-MM-DD') as late_work_date,
            lrsh.shift_name as late_shift_name,
            TO_CHAR(lrsh.start_time, 'HH24:MI:SS') as late_start_time,
            TO_CHAR(lrsh.end_time, 'HH24:MI:SS') as late_end_time
     FROM notifications n
     LEFT JOIN availability_requests ar ON n.ref_id = ar.id
     LEFT JOIN employees e ON ar.employee_id = e.employee_id
     LEFT JOIN payroll_feedback pf ON n.ref_id = pf.feedback_id
       AND n.type IN ('PAYROLL_FEEDBACK', 'PAYROLL_FEEDBACK_RESPONSE')
     LEFT JOIN employees pfe ON pf.employee_id = pfe.employee_id
     LEFT JOIN shift_swap_requests sr ON n.ref_id = sr.swap_request_id
       AND n.type LIKE 'SHIFT_SWAP%'
     LEFT JOIN employees sre ON sr.requester_employee_id = sre.employee_id
     LEFT JOIN employees ste ON sr.target_employee_id = ste.employee_id
     LEFT JOIN schedules srs ON sr.requester_schedule_id = srs.schedule_id
     LEFT JOIN shifts srsh ON srs.shift_id = srsh.shift_id
     LEFT JOIN schedules sts ON sr.target_schedule_id = sts.schedule_id
     LEFT JOIN shifts stsh ON sts.shift_id = stsh.shift_id
     LEFT JOIN attendance_late_requests lr ON n.ref_id = lr.late_request_id
       AND n.type LIKE 'ATTENDANCE_LATE%'
     LEFT JOIN employees lre ON lr.employee_id = lre.employee_id
     LEFT JOIN schedules lrs ON lr.schedule_id = lrs.schedule_id
     LEFT JOIN shifts lrsh ON lrs.shift_id = lrsh.shift_id
     WHERE n.user_id=$1
      ORDER BY n.created_at DESC${limitClause}`,
    params
  );

  res.json(
    rows.map((row) => ({
      ...row,
      requires_manual_action: requiresManualAction(row),
      can_delete: !requiresManualAction(row),
    })),
  );
};

export const markRead = async (req, res) => {
  const userId = Number(req.user?.user_id);

  const [notification] = await getNotificationActionStates(userId, [req.params.id]);
  if (!notification) {
    return res.status(404).json({ message: "Notification not found" });
  }
  if (notification.requires_manual_action) {
    return res.status(409).json({
      message: "Thông báo này cần được xử lý bằng nút hành động trước.",
    });
  }

  await db.query("UPDATE notifications SET is_read=TRUE WHERE user_id=$1 AND notification_id=$2", [
    userId,
    req.params.id,
  ]);

  res.json({ message: "ok" });
};

export const markAllRead = async (req, res) => {
  const user_id = Number(req.user?.user_id);

  const notifications = await getNotificationActionStates(user_id);
  const protectedIds = notifications
    .filter((notification) => notification.requires_manual_action)
    .map((notification) => notification.notification_id);

  let result;
  if (protectedIds.length) {
    result = await db.query(
      `UPDATE notifications
       SET is_read=TRUE
       WHERE user_id=$1 AND notification_id <> ALL($2::int[])`,
      [user_id, protectedIds],
    );
  } else {
    result = await db.query("UPDATE notifications SET is_read=TRUE WHERE user_id=$1", [user_id]);
  }

  res.json({
    message: "ok",
    marked: result.rowCount || 0,
    skipped_manual_action: protectedIds.length,
  });
};

export const deleteNotifications = async (req, res) => {
  try {
    const user_id = Number(req.user?.user_id);
    const ids = Array.isArray(req.body?.ids)
      ? [...new Set(req.body.ids.map(Number).filter(Boolean))]
      : [];

    if (!ids.length) {
      return res.status(400).json({ message: "Missing notification ids" });
    }

    const notificationStates = await getNotificationActionStates(user_id, ids);
    const blockedIds = notificationStates
      .filter((notification) => notification.requires_manual_action)
      .map((notification) => notification.notification_id);
    const deletableIds = notificationStates
      .filter((notification) => !notification.requires_manual_action)
      .map((notification) => notification.notification_id);

    if (!deletableIds.length) {
      return res.status(409).json({
        message: "Chỉ có thể xóa thông báo sau khi yêu cầu liên quan đã được xử lý.",
        blocked_ids: blockedIds,
      });
    }

    let deleted = 0;
    const batchSize = 500;

    for (let index = 0; index < deletableIds.length; index += batchSize) {
      const batch = deletableIds.slice(index, index + batchSize);
      const result = await db.query(
        `DELETE FROM notifications WHERE user_id=$1 AND notification_id = ANY($2::int[])`,
        [user_id, batch],
      );
      deleted += result.rowCount || 0;
    }

    res.json({ message: "ok", deleted, blocked_ids: blockedIds });
  } catch (err) {
    console.error("DELETE NOTIFICATIONS ERROR:", err);
    res.status(500).json({
      message: "Không thể xóa thông báo",
      detail: err.message,
    });
  }
};
