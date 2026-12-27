import { pushNotifications } from "../services/push.service.js";
import { checkAssignments, invalidAssignment } from "../services/assignment.service.js";
import database from "../config/db.js";
import { sendUserEmail } from "../services/emailNotification.service.js";

const ACTIVE_STATUS = "PENDING_TARGET";
const APPROVED_STATUS = "APPROVED";
const TARGET_REJECTED_STATUS = "REJECTED_BY_TARGET";
const ADMIN_CANCELLED_STATUS = "CANCELLED_BY_ADMIN";
const ADMIN_REVERTED_STATUS = "REVERTED_BY_ADMIN";

function getAuthUserId(req) {
  return req.user?.user_id || req.user?.id;
}

async function getRequestRole(req) {
  return (await getUserRole(getAuthUserId(req))) || req.user?.role || null;
}

async function getUserRole(userId) {
  const { rows } = await database.query(
    "SELECT role FROM users WHERE user_id = $1",
    [userId],
  );
  return rows[0]?.role || null;
}

async function getEmployeeByUserId(userId, connection = database) {
  const { rows } = await connection.query(
    `SELECT employee_id, user_id, name FROM employees WHERE user_id = $1`,
    [userId],
  );
  return rows[0] || null;
}

async function getAdmins(connection) {
  const { rows } = await connection.query(
    "SELECT user_id FROM users WHERE role = 'ADMIN'",
  );
  return rows;
}

async function notifyUser(userId, type, message, refId, connection = database) {
  if (!userId) return [];
  const { rows } = await connection.query(
    `INSERT INTO notifications (user_id, message, type, ref_id)
     VALUES ($1, $2, $3, $4) RETURNING notification_id`,
    [userId, message, type, refId],
  );
  if (connection === database) await pushNotifications(rows);
  try {
    await sendUserEmail(userId, "shift_swap", {
      subject: "Thông báo đổi ca Qshift",
      text: message,
    }, connection);
  } catch (error) {
    console.warn("[email] shift swap notification skipped:", error.message);
  }
  return rows;
}

async function notifyAdmins(type, message, refId, connection = database) {
  const admins = await getAdmins(connection);
  for (const admin of admins) {
    await notifyUser(admin.user_id, type, message, refId, connection);
  }
}

function formatShift(row, prefix) {
  return `${row[`${prefix}_employee_name`]} - ${row[`${prefix}_shift_name`]} (${String(row[`${prefix}_start_time`]).slice(0, 5)} - ${String(row[`${prefix}_end_time`]).slice(0, 5)}) ngày ${row[`${prefix}_work_date`]}`;
}

async function getSwapRequestById(id, connection = database) {
  const { rows } = await connection.query(
    `
      SELECT
        sr.*,
        req.user_id AS requester_user_id,
        req.name AS requester_employee_name,
        tgt.user_id AS target_user_id,
        tgt.name AS target_employee_name,
        rs.shift_id AS requester_shift_id,
        TO_CHAR(rs.work_date, 'YYYY-MM-DD') AS requester_work_date,
        rsh.shift_name AS requester_shift_name,
        TO_CHAR(rsh.start_time, 'HH24:MI:SS') AS requester_start_time,
        TO_CHAR(rsh.end_time, 'HH24:MI:SS') AS requester_end_time,
        ts.shift_id AS target_shift_id,
        TO_CHAR(ts.work_date, 'YYYY-MM-DD') AS target_work_date,
        tsh.shift_name AS target_shift_name,
        TO_CHAR(tsh.start_time, 'HH24:MI:SS') AS target_start_time,
        TO_CHAR(tsh.end_time, 'HH24:MI:SS') AS target_end_time
      FROM shift_swap_requests sr
      LEFT JOIN employees req ON sr.requester_employee_id = req.employee_id
      LEFT JOIN employees tgt ON sr.target_employee_id = tgt.employee_id
      LEFT JOIN schedules rs ON sr.requester_schedule_id = rs.schedule_id
      LEFT JOIN shifts rsh ON rs.shift_id = rsh.shift_id
      LEFT JOIN schedules ts ON sr.target_schedule_id = ts.schedule_id
      LEFT JOIN shifts tsh ON ts.shift_id = tsh.shift_id
      WHERE sr.swap_request_id = $1
      ${connection === database ? "" : "FOR UPDATE OF sr"}
    `,
    [id],
  );
  return rows[0] || null;
}

async function listSwapRequests({ userId, role }) {

  const params = [];
  let where = "";

  if (role !== "ADMIN") {
    const employee = await getEmployeeByUserId(userId);
    if (!employee) return [];
    where = "WHERE sr.requester_employee_id = $1 OR sr.target_employee_id = $2";
    params.push(employee.employee_id, employee.employee_id);
  }

  const { rows } = await database.query(
    `
      SELECT
        sr.*,
        req.name AS requester_employee_name,
        tgt.name AS target_employee_name,
        TO_CHAR(rs.work_date, 'YYYY-MM-DD') AS requester_work_date,
        rsh.shift_name AS requester_shift_name,
        TO_CHAR(rsh.start_time, 'HH24:MI:SS') AS requester_start_time,
        TO_CHAR(rsh.end_time, 'HH24:MI:SS') AS requester_end_time,
        TO_CHAR(ts.work_date, 'YYYY-MM-DD') AS target_work_date,
        tsh.shift_name AS target_shift_name,
        TO_CHAR(tsh.start_time, 'HH24:MI:SS') AS target_start_time,
        TO_CHAR(tsh.end_time, 'HH24:MI:SS') AS target_end_time
      FROM shift_swap_requests sr
      LEFT JOIN employees req ON sr.requester_employee_id = req.employee_id
      LEFT JOIN employees tgt ON sr.target_employee_id = tgt.employee_id
      LEFT JOIN schedules rs ON sr.requester_schedule_id = rs.schedule_id
      LEFT JOIN shifts rsh ON rs.shift_id = rsh.shift_id
      LEFT JOIN schedules ts ON sr.target_schedule_id = ts.schedule_id
      LEFT JOIN shifts tsh ON ts.shift_id = tsh.shift_id
      ${where}
      ORDER BY sr.created_at DESC
    `,
    params,
  );

  return rows;
}

async function checkSwap(request, connection, revert = false) {
  const ids = [request.requester_schedule_id, request.target_schedule_id];
  const { rows } = await connection.query(
    "SELECT schedule_id, employee_id, work_date, shift_id, role_id, status FROM schedules " +
    "WHERE schedule_id = ANY($1::int[]) ORDER BY schedule_id FOR UPDATE", [ids]);
  const owners = [request.requester_employee_id, request.target_employee_id];
  if (revert) owners.reverse();
  const next = ids.map((id, i) => {
    const row = rows.find(r => r.schedule_id === id);
    if (!row || row.employee_id !== owners[i] || row.status !== "PUBLISHED") {
      throw invalidAssignment("Lịch đã thay đổi. Vui lòng kiểm tra lại hai ca.");
    }
    return { ...row, employee_id: owners[1 - i] };
  });
  await checkAssignments(connection, next, { exclude: ids });
}

export async function getShiftSwapOptions(req, res) {
  try {
    const userId = getAuthUserId(req);
    const employee = await getEmployeeByUserId(userId);

    if (!employee) {
      return res.status(404).json({ message: "Không tìm thấy hồ sơ nhân viên" });
    }

    const { rows: employees } = await database.query(
      `SELECT employee_id, name FROM employees WHERE employee_id <> $1 ORDER BY name ASC`,
      [employee.employee_id],
    );

    const { rows: schedules } = await database.query(
      `
        SELECT
          s.schedule_id,
          s.employee_id,
          e.name AS employee_name,
          s.shift_id,
          sh.shift_name,
          TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
          TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
          TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time
        FROM schedules s
        JOIN employees e ON s.employee_id = e.employee_id
        JOIN shifts sh ON s.shift_id = sh.shift_id
        WHERE s.status = 'PUBLISHED'
        ORDER BY s.work_date DESC, sh.start_time ASC
      `,
    );

    res.json({ current_employee_id: employee.employee_id, employees, schedules });
  } catch (error) {
    console.error("[getShiftSwapOptions] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function deleteShiftSwapRequest(req, res) {
  try {
    const role = await getRequestRole(req);
    if (role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có thể xóa yêu cầu đổi ca" });
    }

    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ message: "Mã yêu cầu không hợp lệ" });

    const result = await database.query(
      "DELETE FROM shift_swap_requests WHERE swap_request_id = $1",
      [id],
    );
    if (!result.rowCount) {
      return res.status(404).json({ message: "Không tìm thấy yêu cầu đổi ca" });
    }

    res.json({ message: "Đã xóa yêu cầu đổi ca" });
  } catch (error) {
    console.error("[deleteShiftSwapRequest] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function createShiftSwapRequest(req, res) {
  try {

    const requester = await getEmployeeByUserId(getAuthUserId(req));
    const {
      requester_schedule_id,
      target_schedule_id,
      target_employee_id,
      requester_note = "",
    } = req.body;

    if (!requester) {
      return res.status(404).json({ message: "Không tìm thấy hồ sơ nhân viên" });
    }

    if (!requester_schedule_id || !target_schedule_id || !target_employee_id) {
      return res.status(400).json({ message: "Vui lòng chọn đủ ca của bạn, nhân viên và ca muốn đổi" });
    }

    if (Number(target_employee_id) === Number(requester.employee_id)) {
      return res.status(400).json({ message: "Không thể gửi yêu cầu đổi ca cho chính bạn" });
    }

    const { rows: schedules } = await database.query(
      `
        SELECT schedule_id, employee_id, shift_id, role_id, TO_CHAR(work_date, 'YYYY-MM-DD') AS work_date, status
        FROM schedules
        WHERE schedule_id IN ($1, $2)
      `,
      [requester_schedule_id, target_schedule_id],
    );

    const requesterSchedule = schedules.find(
      (schedule) => Number(schedule.schedule_id) === Number(requester_schedule_id),
    );
    const targetSchedule = schedules.find(
      (schedule) => Number(schedule.schedule_id) === Number(target_schedule_id),
    );

    if (!requesterSchedule || !targetSchedule) {
      return res.status(404).json({ message: "Không tìm thấy ca làm đã chọn" });
    }

    if (Number(requesterSchedule.employee_id) !== Number(requester.employee_id)) {
      return res.status(403).json({ message: "Bạn chỉ có thể gửi yêu cầu đổi ca của mình" });
    }

    if (Number(targetSchedule.employee_id) !== Number(target_employee_id)) {
      return res.status(400).json({ message: "Ca được chọn không thuộc nhân viên cần đổi" });
    }

    if (requesterSchedule.status !== "PUBLISHED" || targetSchedule.status !== "PUBLISHED") {
      return res.status(400).json({ message: "Chỉ có thể đổi ca đã công bố" });
    }

    if (
      requesterSchedule.work_date === targetSchedule.work_date &&
      Number(requesterSchedule.shift_id) === Number(targetSchedule.shift_id)
    ) {
      return res.status(400).json({ message: "Hai ca đổi phải khác nhau" });
    }

    const { rows: active } = await database.query(
      `
        SELECT swap_request_id
        FROM shift_swap_requests
        WHERE status = $1
          AND (
            requester_schedule_id IN ($2, $3)
            OR target_schedule_id IN ($4, $5)
          )
        LIMIT 1
      `,
      [
        ACTIVE_STATUS,
        requester_schedule_id,
        target_schedule_id,
        requester_schedule_id,
        target_schedule_id,
      ],
    );

    if (active.length) {
      return res.status(400).json({ message: "Một trong hai ca đang có yêu cầu đổi đang chờ xử lý" });
    }

    const { rows: targetRows } = await database.query(
      `SELECT user_id, name FROM employees WHERE employee_id = $1`,
      [target_employee_id],
    );

    if (!targetRows.length) {
      return res.status(404).json({ message: "Không tìm thấy nhân viên cần đổi" });
    }

    await checkAssignments(database, [
      { ...requesterSchedule, employee_id: targetSchedule.employee_id },
      { ...targetSchedule, employee_id: requesterSchedule.employee_id },
    ], { exclude: [requester_schedule_id, target_schedule_id], lock: false });

    const result = await database.query(
      `
        INSERT INTO shift_swap_requests
          (requester_employee_id, target_employee_id, requester_schedule_id, target_schedule_id, requester_note)
        VALUES ($1, $2, $3, $4, $5) RETURNING swap_request_id`,
      [
        requester.employee_id,
        target_employee_id,
        requester_schedule_id,
        target_schedule_id,
        requester_note,
      ],
    );

    const request = await getSwapRequestById(result.rows[0].swap_request_id);
    const requestSummary = `${request.requester_employee_name} muốn đổi ${formatShift(request, "requester")} với ${formatShift(request, "target")}`;

    await notifyUser(
      request.target_user_id,
      "SHIFT_SWAP_TARGET_REQUEST",
      requestSummary,
      request.swap_request_id,
    );
    await notifyAdmins(
      "SHIFT_SWAP_ADMIN_REQUEST",
      requestSummary,
      request.swap_request_id,
    );

    res.json({ message: "Đã gửi yêu cầu đổi ca", request });
  } catch (error) {
    if (!error.statusCode) console.error("[createShiftSwapRequest] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function getShiftSwapRequests(req, res) {
  try {
    const role = await getRequestRole(req);
    const requests = await listSwapRequests({ userId: getAuthUserId(req), role });
    res.json(requests);
  } catch (error) {
    console.error("[getShiftSwapRequests] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function respondToShiftSwapRequest(req, res) {
  const connection = await database.connect();

  try {
    await connection.query("BEGIN");

    const { id } = req.params;
    const action = req.body.action === "reject" ? "reject" : "accept";
    const target = await getEmployeeByUserId(getAuthUserId(req), connection);
    const request = await getSwapRequestById(id, connection);

    if (!target || !request) {
      await connection.query("ROLLBACK");
      return res.status(404).json({ message: "Không tìm thấy yêu cầu đổi ca" });
    }

    if (Number(request.target_employee_id) !== Number(target.employee_id)) {
      await connection.query("ROLLBACK");
      return res.status(403).json({ message: "Bạn không có quyền xử lý yêu cầu này" });
    }

    if (request.status !== ACTIVE_STATUS) {
      await connection.query("ROLLBACK");
      return res.status(400).json({ message: "Yêu cầu này không còn chờ xử lý" });
    }

    if (action === "reject") {
      await connection.query(
        `UPDATE shift_swap_requests SET status = $1, target_response_at = NOW() WHERE swap_request_id = $2`,
        [TARGET_REJECTED_STATUS, id],
      );

      const notices = await notifyUser(
        request.requester_user_id,
        "SHIFT_SWAP_TARGET_REJECTED",
        `${request.target_employee_name} đã từ chối yêu cầu đổi ca của bạn.`,
        id,
        connection,
      );
      await notifyAdmins(
        "SHIFT_SWAP_TARGET_REJECTED",
        `${request.target_employee_name} đã từ chối yêu cầu đổi ca với ${request.requester_employee_name}.`,
        id,
        connection,
      );

      await connection.query("COMMIT");
      await pushNotifications(notices, connection);
      return res.json({ message: "Đã từ chối yêu cầu đổi ca" });
    }

    await checkSwap(request, connection);

    await connection.query(
      `
        UPDATE schedules
        SET employee_id = CASE schedule_id
          WHEN $1 THEN $2
          WHEN $3 THEN $4
          ELSE employee_id
        END
        WHERE schedule_id IN ($5, $6)
      `,
      [
        request.requester_schedule_id,
        request.target_employee_id,
        request.target_schedule_id,
        request.requester_employee_id,
        request.requester_schedule_id,
        request.target_schedule_id,
      ],
    );

    await connection.query(
      `UPDATE shift_swap_requests SET status = $1, target_response_at = NOW() WHERE swap_request_id = $2`,
      [APPROVED_STATUS, id],
    );

    const approvedMessage = `${request.target_employee_name} đã chấp nhận đổi ca với ${request.requester_employee_name}.`;
    const notices = await notifyUser(request.requester_user_id, "SHIFT_SWAP_APPROVED", approvedMessage, id, connection);
    await notifyAdmins("SHIFT_SWAP_APPROVED_ADMIN", approvedMessage, id, connection);

    await connection.query("COMMIT");
    await pushNotifications(notices, connection);
    res.json({ message: "Đã chấp nhận và cập nhật ca làm" });
  } catch (error) {
    await connection.query("ROLLBACK");
    if (!error.statusCode) console.error("[respondToShiftSwapRequest] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  } finally {
    connection.release();
  }
}

export async function cancelShiftSwapByAdmin(req, res) {
  try {

    const role = await getRequestRole(req);
    if (role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có quyền hủy yêu cầu" });
    }

    const { id } = req.params;
    const reason = req.body.reason || "";
    const request = await getSwapRequestById(id);

    if (!request) {
      return res.status(404).json({ message: "Không tìm thấy yêu cầu đổi ca" });
    }

    if (request.status !== ACTIVE_STATUS) {
      return res.status(400).json({ message: "Chỉ có thể hủy yêu cầu đang chờ người nhận xác nhận" });
    }

    await database.query(
      `
        UPDATE shift_swap_requests
        SET status = $1, admin_cancel_reason = $2, admin_cancelled_at = NOW()
        WHERE swap_request_id = $3
      `,
      [ADMIN_CANCELLED_STATUS, reason, id],
    );

    const message = `Admin đã hủy yêu cầu đổi ca giữa ${request.requester_employee_name} và ${request.target_employee_name}${reason ? `: ${reason}` : "."}`;
    await notifyUser(request.requester_user_id, "SHIFT_SWAP_ADMIN_CANCELLED", message, id);
    await notifyUser(request.target_user_id, "SHIFT_SWAP_ADMIN_CANCELLED", message, id);

    res.json({ message: "Đã hủy yêu cầu đổi ca" });
  } catch (error) {
    console.error("[cancelShiftSwapByAdmin] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function revertShiftSwapByAdmin(req, res) {
  const connection = await database.connect();

  try {
    await connection.query("BEGIN");

    const role = req.user.role;
    if (role !== "ADMIN") {
      await connection.query("ROLLBACK");
      return res.status(403).json({ message: "Chỉ admin có quyền hoàn tác đổi ca" });
    }

    const { id } = req.params;
    const reason = req.body.reason || "";
    const request = await getSwapRequestById(id, connection);

    if (!request) {
      await connection.query("ROLLBACK");
      return res.status(404).json({ message: "Không tìm thấy yêu cầu đổi ca" });
    }

    if (request.status !== APPROVED_STATUS) {
      await connection.query("ROLLBACK");
      return res.status(400).json({ message: "Chỉ có thể hoàn tác yêu cầu đã được chấp nhận" });
    }

    if (!reason.trim()) {
      await connection.query("ROLLBACK");
      return res.status(400).json({ message: "Vui lòng nhập lý do hoàn tác" });
    }

    await checkSwap(request, connection, true);

    await connection.query(
      `
        UPDATE schedules
        SET employee_id = CASE schedule_id
          WHEN $1 THEN $2
          WHEN $3 THEN $4
          ELSE employee_id
        END
        WHERE schedule_id IN ($5, $6)
      `,
      [
        request.requester_schedule_id,
        request.requester_employee_id,
        request.target_schedule_id,
        request.target_employee_id,
        request.requester_schedule_id,
        request.target_schedule_id,
      ],
    );

    await connection.query(
      `
        UPDATE shift_swap_requests
        SET status = $1, admin_revert_reason = $2, admin_reverted_at = NOW()
        WHERE swap_request_id = $3
      `,
      [ADMIN_REVERTED_STATUS, reason, id],
    );

    const message = `Admin không cho phép đổi ca giữa ${request.requester_employee_name} và ${request.target_employee_name}. Lý do: ${reason}`;
    const first = await notifyUser(request.requester_user_id, "SHIFT_SWAP_ADMIN_REVERTED", message, id, connection);
    const second = await notifyUser(request.target_user_id, "SHIFT_SWAP_ADMIN_REVERTED", message, id, connection);

    await connection.query("COMMIT");
    await pushNotifications([...first, ...second], connection);
    res.json({ message: "Đã hoàn tác đổi ca" });
  } catch (error) {
    await connection.query("ROLLBACK");
    if (!error.statusCode) console.error("[revertShiftSwapByAdmin] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  } finally {
    connection.release();
  }
}
