import { notify, pushNotifications } from "../services/push.service.js";
import { activeEmployee, loadStaff, checkAssignments, inTransaction, writeAssignments } from "../services/assignment.service.js";
import { publishAssignments } from "../services/schedulePublication.service.js";
import database from "../config/db.js";
import { RoleAllocationError } from "../services/roleAllocation.js";
import {
  generateSchedule,
  validateReserveCount,
  saveDraftSchedule,
  getDraftSchedules,
  deleteDraftSchedule,
} from "../services/schedule.service.js";
import {
  buildScheduleExportPreview,
  createScheduleExportWorkbook,
} from "../services/scheduleExport.service.js";
import { sendUserEmail } from "../services/emailNotification.service.js";

function requireAdmin(user, res, message) {
  if (user?.role !== "ADMIN") {
    res.status(403).json({ message });
    return false;
  }
  return true;
}

function getEmailTypeForScheduleNotification(type) {
  if (String(type || "").includes("SUPPLEMENTAL")) return "availability";
  if (String(type || "").includes("NOTE")) return "admin_reminder";
  return "schedule";
}

async function sendScheduleNotificationEmail(userId, type, message) {
  try {
    await sendUserEmail(userId, getEmailTypeForScheduleNotification(type), {
      subject: "Thông báo Qshift",
      text: message,
    });
  } catch (error) {
    console.warn("[email] schedule notification skipped:", error.message);
  }
}

async function cancelExpiredSupplementalRequests() {

  const { rows: expiredRequests } = await database.query(
    `SELECT sr.request_id,
            TO_CHAR(sr.work_date, 'YYYY-MM-DD') AS work_date,
            sh.shift_name,
            TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
            TO_CHAR(sh.end_time, 'HH24:MI') AS end_time
     FROM supplemental_shift_requests sr
     JOIN shifts sh ON sr.shift_id = sh.shift_id
     WHERE sr.status = 'OPEN'
       AND (sr.work_date + sh.start_time) <= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')
     ORDER BY sr.work_date ASC, sh.start_time ASC`
  );

  if (!expiredRequests.length) {
    return 0;
  }

  const ids = expiredRequests.map((request) => request.request_id);
  await database.query(
    `UPDATE supplemental_shift_requests
     SET status = 'CANCELLED_EXPIRED'
     WHERE request_id = ANY($1::int[]) AND status = 'OPEN'`,
    [ids]
  );

  const preview = expiredRequests
    .slice(0, 5)
    .map(
      (request) =>
        `${request.shift_name} (${request.start_time} - ${request.end_time}) ngày ${request.work_date}`
    )
    .join("; ");
  const suffix =
    expiredRequests.length > 5 ? ` và ${expiredRequests.length - 5} yêu cầu khác` : "";

  await notifyAdmins(
    `Đã tự động hủy ${expiredRequests.length} yêu cầu đăng ký bổ sung vì đã qua thời gian ca làm: ${preview}${suffix}.`,
    "SUPPLEMENTAL_SHIFT_EXPIRED",
    ids[0] || null
  );

  return expiredRequests.length;
}

async function notifyAdmins(message, type, refId = null) {
  const { rows: admins } = await database.query("SELECT user_id FROM users WHERE role = 'ADMIN'");

  for (const admin of admins) {
    await database.query(
      `INSERT INTO notifications (user_id, message, type, ref_id)
       VALUES ($1, $2, $3, $4)`,
      [admin.user_id, message, type, refId]
    );
    await sendScheduleNotificationEmail(admin.user_id, type, message);
  }
}

export async function autoGenerate(req, res) {
  try {
    const {
      month,
      year,
      shifts,
      constraints,
      reserve_count,
      detailed_requirements,
      role_requirements,
      weekday_role_requirements,
      daily_role_requirements,
      scheduling_settings,
    } = req.body;
    if (req.user?.role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có thể tạo lịch" });
    }

    // Generate schedule
    const schedule = await generateSchedule({
      month,
      year,
      shifts,
      constraints,
      reserve_count,
      detailed_requirements,
      role_requirements,
      weekday_role_requirements,
      daily_role_requirements,
      scheduling_settings,
    });

    res.json(schedule);
  } catch (error) {
    if (error instanceof RoleAllocationError || error.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error("[autoGenerate] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function saveDraft(req, res) {
  try {
    res.json(await saveDraftSchedule({ shifts: req.body.shifts }));
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function publishSchedule(req, res) {
  try {
    const { month, year, shifts, supplemental_requests } = req.body;
    const result = await publishAssignments({
      month, year, shifts, requests: supplemental_requests, userId: req.user.user_id,
    });
    res.json({
      message: shifts?.length ? "Lịch đã được công bố" : "Đã tạo yêu cầu bổ sung",
      status: shifts?.length ? "PUBLISHED" : "REQUESTED",
      supplemental_requests_created: result.created,
    });
  } catch (error) {
    if (!error.statusCode) console.error("[publishSchedule]", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function getScheduleExportPreview(req, res) {
  try {
    const preview = await buildScheduleExportPreview(req.body || {});
    res.json(preview);
  } catch (error) {
    console.error("[getScheduleExportPreview] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function exportScheduleWorkbook(req, res) {
  try {
    const preview = await buildScheduleExportPreview(req.body || {});
    const workbook = await createScheduleExportWorkbook(preview);
    const startDate = preview.startDate || "schedule";
    const endDate = preview.endDate || startDate;
    const fileName = `bang-phan-cong_${startDate}_den_${endDate}.xlsx`;

    res
      .status(200)
      .set({
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Length": String(workbook.length),
        "Cache-Control": "no-store",
      })
      .send(workbook);
  } catch (error) {
    console.error("[exportScheduleWorkbook] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function getCurrentSchedules(req, res) {
  try {
    let { month, year, startDate, endDate } = req.query;
    startDate =
      typeof startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
        ? startDate
        : null;
    endDate =
      typeof endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
        ? endDate
        : null;
    const hasDateRange = Boolean(startDate || endDate);

    const allMonths = month === "all" || hasDateRange;
    const allYears = year === "all" || hasDateRange;
    month = allMonths ? null : parseInt(month);
    year = allYears ? null : parseInt(year);

    if ((!month && !allMonths) || (!year && !allYears)) {
      const now = new Date();
      month = month || now.getMonth() + 1;
      year = year || now.getFullYear();
    }

    const scheduleFilters = {
      calendarUser: req.query.calendar === "1" ? req.user : null,
      month: allMonths ? null : month,
      year: allYears ? null : year,
      startDate,
      endDate,
    };
    res.json(await getSchedulesByFilters(scheduleFilters));
  } catch (error) {
    console.error("[getCurrentSchedules] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function updateScheduleCardNote(req, res) {
  const id = Number(req.params.id);
  const note = req.body?.card_note;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 ||
      typeof note !== "string" || note.length > 2000 || note.includes("\0")) {
    return res.status(400).json({ message: "Ca hoặc ghi chú không hợp lệ. Ghi chú tối đa 2.000 ký tự." });
  }
  const { rows: [card] } = await database.query(
    `UPDATE schedules SET card_note = $2, updated_at = now()
     WHERE schedule_id = $1 AND status IN ('PUBLISHED', 'RESERVE')
     RETURNING schedule_id, card_note`, [id, note.trim() || null]);
  if (!card) return res.status(404).json({ message: "Ca này không còn trên lịch chung." });
  res.json(card);
}

export async function getScheduleNotes(req, res) {
  try {
    const userId = req.user?.user_id;
    if (!userId) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const conditions = [];
    const params = [];

    if (req.query.startDate) {
      conditions.push(`work_date >= $${params.length + 1}`);
      params.push(req.query.startDate);
    }
    if (req.query.endDate) {
      conditions.push(`work_date <= $${params.length + 1}`);
      params.push(req.query.endDate);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await database.query(
      `SELECT note_id,
              TO_CHAR(work_date, 'YYYY-MM-DD') AS work_date,
              title,
              color,
              TO_CHAR(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM schedule_notes
       ${whereClause}
       ORDER BY work_date ASC, created_at ASC`,
      params
    );

    res.json(rows);
  } catch (error) {
    console.error("[getScheduleNotes] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function createScheduleNote(req, res) {
  try {
    const userId = req.user.user_id;
    if (req.user?.role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có thể gửi thông báo lịch" });
    }

    const dates = Array.isArray(req.body.dates)
      ? [...new Set(req.body.dates.map((date) => String(date).slice(0, 10)).filter(Boolean))]
      : [];
    const title = String(req.body.title || "").trim();
    const color = /^#[0-9a-f]{6}$/i.test(String(req.body.color || ""))
      ? String(req.body.color)
      : "#2563eb";

    if (!dates.length || !title) {
      return res.status(400).json({ message: "Ngày và nội dung thông báo là bắt buộc" });
    }

    for (const workDate of dates) {
      await database.query(
        `INSERT INTO schedule_notes (work_date, title, color, created_by)
         VALUES ($1, $2, $3, $4)`,
        [workDate, title, color, userId]
      );
    }

    const { rows: employees } = await database.query("SELECT user_id FROM employees WHERE user_id IS NOT NULL");
    await notify(
      `INSERT INTO notifications (user_id, message, type, ref_id)
       SELECT unnest($1::int[]), $2, 'SCHEDULE_NOTE', NULL`,
      [employees.map(e => e.user_id), `Thông báo lịch: ${title} (${dates.join(", ")})`]
    );
    for (const employee of employees) {
      await sendScheduleNotificationEmail(
        employee.user_id,
        "SCHEDULE_NOTE",
        `Thông báo lịch: ${title} (${dates.join(", ")})`
      );
    }

    res.json({ message: "Đã gửi thông báo lịch", count: dates.length });
  } catch (error) {
    console.error("[createScheduleNote] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getSupplementalRequests(req, res) {
  try {
    await cancelExpiredSupplementalRequests();

    const conditions = ["sr.status = 'OPEN'"];
    const params = [];

    if (req.query.startDate) {
      conditions.push(`sr.work_date >= $${params.length + 1}`);
      params.push(req.query.startDate);
    }
    if (req.query.endDate) {
      conditions.push(`sr.work_date <= $${params.length + 1}`);
      params.push(req.query.endDate);
    }

    const { rows } = await database.query(
      `SELECT sr.request_id,
              sr.shift_id,
              sh.shift_name,
              sh.color,
              TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
              TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time,
              TO_CHAR(sr.work_date, 'YYYY-MM-DD') AS work_date,
              sr.role_id,
              r.role_name,
              sr.status
       FROM supplemental_shift_requests sr
       JOIN shifts sh ON sr.shift_id = sh.shift_id
       LEFT JOIN roles r ON sr.role_id = r.role_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY sr.work_date ASC, sh.start_time ASC, sr.request_id ASC`,
      params
    );

    res.json(rows);
  } catch (error) {
    console.error("[getSupplementalRequests] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function createSupplementalRequest(req, res) {
  try {
    await cancelExpiredSupplementalRequests();

    const userId = req.user?.user_id;
    const isAdmin = requireAdmin(
      req.user,
      res,
      "Chỉ admin có thể tạo yêu cầu đăng ký bổ sung"
    );
    if (!isAdmin) return;

    const requests = Array.isArray(req.body.requests)
      ? req.body.requests
      : [
          {
            shift_id: req.body.shift_id,
            work_date: req.body.work_date,
            role_id: req.body.role_id,
            count: req.body.count,
          },
        ];

    const result = await publishAssignments({ requests, userId });

    if (result.created === 0) {
      return res.status(400).json({ message: "Ngày và ca làm là bắt buộc" });
    }

    res.json({
      message: "Đã tạo yêu cầu đăng ký bổ sung",
      count: result.created,
    });
  } catch (error) {
    console.error("[createSupplementalRequest] Error:", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function acceptSupplementalRequest(req, res) {
  try {
    await cancelExpiredSupplementalRequests();

    const userId = req.user?.user_id;
    const role = req.user.role;

    if (role === "ADMIN") {
      return res.status(403).json({ message: "Admin không thể đăng ký bổ sung" });
    }

    const { rows: employees } = await database.query(
      "SELECT employee_id, name, user_id FROM employees WHERE user_id = $1",
      [userId]
    );
    if (!employees.length) {
      return res.status(404).json({ message: "Không tìm thấy nhân viên" });
    }

    const requestId = Number(req.params.id);
    let accepted;
    const connection = await database.connect();

    try {
      await connection.query("BEGIN");

      const { rows: requests } = await connection.query(
        `SELECT sr.request_id,
                sr.shift_id,
                sr.role_id,
                TO_CHAR(sr.work_date, 'YYYY-MM-DD') AS work_date,
                sr.status,
                sh.shift_name,
                TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
                TO_CHAR(sh.end_time, 'HH24:MI') AS end_time
         FROM supplemental_shift_requests sr
         JOIN shifts sh ON sr.shift_id = sh.shift_id
         WHERE sr.request_id = $1
         FOR UPDATE OF sr`,
        [requestId]
      );

      const request = requests[0];
      if (!request || request.status !== "OPEN") {
        await connection.query("ROLLBACK");
        return res.status(400).json({ message: "Yeu cau nay khong con mo" });
      }

      const employee = employees[0];
      await checkAssignments(connection, [{ ...request, employee_id: employee.employee_id }]);

      const inserted = await connection.query(
        `INSERT INTO schedules (employee_id, shift_id, work_date, role_id, status)
         VALUES ($1, $2, $3, $4, 'PUBLISHED') RETURNING schedule_id`,
        [
          employee.employee_id,
          request.shift_id,
          request.work_date,
          request.role_id || null,
        ]
      );

      await connection.query(
        `UPDATE supplemental_shift_requests
         SET status = 'FILLED',
             filled_by_employee_id = $1,
             schedule_id = $2,
             filled_at = NOW()
         WHERE request_id = $3`,
        [employee.employee_id, inserted.rows[0].schedule_id, requestId]
      );

      await connection.query("COMMIT");
      accepted = { request, employee, scheduleId: inserted.rows[0].schedule_id };
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }

    const { request, employee, scheduleId } = accepted;
    const shiftText = `${request.shift_name} (${request.start_time} - ${request.end_time})`;
    await notify(
      `INSERT INTO notifications (user_id, message, type, ref_id)
       VALUES ($1, $2, 'SUPPLEMENTAL_SHIFT_ACCEPTED', $3)`,
      [
        employee.user_id,
        `Bạn đã đăng ký bổ sung ${shiftText} ngày ${request.work_date}.`,
        requestId,
      ]
    );
    await notifyAdmins(
      `${employee.name} đã đăng ký bổ sung ${shiftText} ngày ${request.work_date}.`,
      "SUPPLEMENTAL_SHIFT_ACCEPTED",
      requestId
    );

    res.json({
      message: "Đã đăng ký bổ sung ca làm",
      schedule_id: scheduleId,
    });
  } catch (error) {
    if (!error.statusCode) console.error("[acceptSupplementalRequest]", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function deleteSupplementalRequest(req, res) {
  try {
    const isAdmin = requireAdmin(
      req.user,
      res,
      "Chỉ admin có thể xóa yêu cầu đăng ký bổ sung"
    );
    if (!isAdmin) return;

    const requestId = Number(req.params.id);

    const result = await database.query(
      `UPDATE supplemental_shift_requests
       SET status = 'CANCELLED'
       WHERE request_id = $1 AND status = 'OPEN'`,
      [requestId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "Không tìm thấy yêu cầu mở" });
    }

    res.json({ message: "Đã xóa yêu cầu đăng ký bổ sung" });
  } catch (error) {
    console.error("[deleteSupplementalRequest] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

async function getSchedulesByFilters({
  calendarUser,
  employeeId,
  month,
  year,
  startDate,
  endDate,
}) {
  const conditions = ["s.status IN ('PUBLISHED', 'RESERVE')"];
  const params = [];

  if (employeeId) {
    conditions.push(`s.employee_id = $${params.length + 1}`);
    params.push(employeeId);
  }

  if (month) {
    conditions.push(`EXTRACT(MONTH FROM s.work_date) = $${params.length + 1}`);
    params.push(month);
  }

  if (year) {
    conditions.push(`EXTRACT(YEAR FROM s.work_date) = $${params.length + 1}`);
    params.push(year);
  }

  if (startDate) {
    conditions.push(`s.work_date >= $${params.length + 1}`);
    params.push(startDate);
  }

  if (endDate) {
    conditions.push(`s.work_date <= $${params.length + 1}`);
    params.push(endDate);
  }

  const whereClause = conditions.length
    ? `WHERE ${conditions.join(" AND ")}`
    : "";

  // Only the calendar needs these indicators. Match the visibility of history and payroll.
  let indicators = "";
  if (calendarUser) {
    const visible = calendarUser.role === "ADMIN" ? "TRUE" : `e.user_id = $${params.push(calendarUser.user_id)}`;
    indicators = `,
      s.card_note,
      CASE WHEN s.status = 'PUBLISHED' AND ${visible}
        THEN EXISTS (SELECT 1 FROM attendance a WHERE a.schedule_id = s.schedule_id AND a.check_in IS NOT NULL)
      END AS checked_in,
      CASE WHEN s.status = 'PUBLISHED' AND ${visible}
        THEN (SELECT SUM(CASE WHEN pa.type = 'PENALTY' THEN -pa.amount ELSE pa.amount END)
              FROM payroll_adjustments pa WHERE pa.employee_id = s.employee_id AND pa.work_date = s.work_date)
      END AS adjustment`;
  }
  const { rows: schedules } = await database.query(
    `SELECT 
      s.schedule_id,
      s.employee_id,
      e.name as employee_name,
      s.shift_id,
      sh.shift_name,
      sh.color,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') as start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') as end_time,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
      s.status, s.status = 'RESERVE' AS is_reserve ${indicators}
    FROM schedules s
    LEFT JOIN employees e ON s.employee_id = e.employee_id
    LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
    ${whereClause}
    ORDER BY s.work_date ASC, sh.start_time ASC, s.status ASC`,
    params
  );

  return schedules;
}

export async function getAvailability(req, res) {
  try {
    const { month, year } = req.params;

    if (!month || !year) {
      return res.status(400).json({ message: "Month and year are required" });
    }

    const numMonth = parseInt(month);
    const numYear = parseInt(year);

    // Use the same eligible roster for the editor, registration warnings and QQ.
    if (!Number.isInteger(numYear) || numYear < 1 || numYear > 9999 || !(numMonth >= 1 && numMonth <= 12)) {
      return res.status(400).json({ message: "Tháng hoặc năm không hợp lệ." });
    }
    const compact = req.query.compact === "1";
    const [{ rows: staff }, { rows: registrations }] = await Promise.all([
      loadStaff(),
      database.query(
      `SELECT DISTINCT 
        ea.employee_id,
        ea.shift_id,
        ${compact ? "" : "e.name as employee_name, sh.shift_name,"}
        TO_CHAR(ea.work_date, 'YYYY-MM-DD') as work_date
      FROM employee_availability ea
      ${compact ? "" : "LEFT JOIN employees e ON ea.employee_id = e.employee_id LEFT JOIN shifts sh ON ea.shift_id = sh.shift_id"}
      WHERE ea.work_date >= make_date($2, $1, 1)
        AND ea.work_date < make_date($2, $1, 1) + INTERVAL '1 month'
      ORDER BY work_date, ea.employee_id, ea.shift_id`,
      [numMonth, numYear]),
    ]);
    const employees = staff.filter(activeEmployee);
    const eligible = new Set(employees.map(person => person.employee_id));

    // Format the availability data to match what generateSchedule expects
    const availability = registrations.filter(row => eligible.has(row.employee_id));
    const formatted = {};
    availability.forEach(record => {
      const { employee_id, shift_id, work_date } = record;

      if (!formatted[employee_id]) {
        formatted[employee_id] = {};
      }

      if (!formatted[employee_id][work_date]) {
        formatted[employee_id][work_date] = [];
      }

      formatted[employee_id][work_date].push(shift_id);
    });

    res.json({
      employees: employees.map(({ employee_id, name }) => ({ employee_id, name })),
      employee_roles: Object.fromEntries(employees.map(person =>
        [person.employee_id, person.roles.map(role_id => ({ role_id }))])),
      availability: formatted,
      ...(compact ? {} : { raw_records: availability }),
      count: availability.length
    });
  } catch (error) {
    console.error("[getAvailability] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getDrafts(req, res) {
  try {
    const drafts = await getDraftSchedules();

    res.json(drafts);
  } catch (error) {
    console.error("[getDrafts] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function deleteDraft(req, res) {
  try {
    const { id } = req.params;

    await deleteDraftSchedule(id);

    res.json({ message: "Đã xóa bản nháp" });
  } catch (error) {
    console.error("[deleteDraft] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getEmployeeStats(req, res) {
  try {
    const { startDate, endDate } = req.query;

    // Build query based on date range
    let joinCondition = "s.status = 'PUBLISHED'";
    const params = [];

    if (startDate && endDate) {
      joinCondition += " AND s.work_date BETWEEN $1 AND $2";
      params.push(startDate, endDate);
    }

    const query = `
      SELECT 
        e.employee_id,
        e.name,
        e.email,
        COUNT(CASE WHEN s.schedule_id IS NOT NULL THEN 1 END) as total_shifts,
        SUM(CASE WHEN sh.end_time IS NOT NULL THEN EXTRACT(EPOCH FROM (sh.end_time - sh.start_time + CASE WHEN sh.end_time < sh.start_time THEN INTERVAL '1 day' ELSE INTERVAL '0' END)) / 3600 ELSE 0 END) as total_hours,
        MIN(s.work_date) as first_shift_date,
        MAX(s.work_date) as last_shift_date
      FROM employees e
      LEFT JOIN schedules s ON e.employee_id = s.employee_id AND ${joinCondition}
      LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
      GROUP BY e.employee_id, e.name, e.email
      ORDER BY total_shifts DESC, total_hours DESC NULLS LAST
    `;

    const { rows: stats } = await database.query(query, params);

    res.json({
      stats: stats.map((stat) => ({
        employee_id: stat.employee_id,
        name: stat.name,
        email: stat.email,
        total_shifts: stat.total_shifts || 0,
        total_hours: Number(stat.total_hours || 0).toFixed(2),
        first_shift_date: stat.first_shift_date,
        last_shift_date: stat.last_shift_date,
      })),
      count: stats.length,
    });
  } catch (error) {
    console.error("[getEmployeeStats] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

async function scheduleChanges(client, before, after) {
  const previous = before?.status === "PUBLISHED" ? before : null;
  const current = after?.status === "PUBLISHED" ? after : null;
  const notices = [];
  if (previous && previous.employee_id !== current?.employee_id) {
    notices.push({ id: previous.employee_id, message: "Bạn không còn được xếp ca ngày " + previous.work_date + "." });
  }
  if (current && (!previous || current.employee_id !== previous.employee_id || current.shift_id !== previous.shift_id ||
      current.work_date !== previous.work_date)) {
    const action = previous?.employee_id === current.employee_id ? "Lịch làm của bạn đã thay đổi vào ngày " : "Bạn có ca làm mới ngày ";
    notices.push({ id: current.employee_id, message: action + current.work_date + "." });
  }
  if (!notices.length) return [];
  const { rows } = await client.query(
    `INSERT INTO notifications(user_id, message, type)
     SELECT e.user_id, n.message, 'SCHEDULE_CHANGED'
     FROM jsonb_to_recordset($1::jsonb) AS n(id int, message text) JOIN employees e ON e.employee_id=n.id
     WHERE e.user_id IS NOT NULL RETURNING notification_id`, [JSON.stringify(notices)]);
  return rows;
}

export async function createSingleSchedule(req, res) {
  try {
    const status = req.body.status === "DRAFT" ? "DRAFT" : "PUBLISHED";
    const { created, notices } = await inTransaction(async client => {
      const [created] = await writeAssignments(client, [{ ...req.body, is_reserve: false }], status, { allowUpdate: false });
      const notices = await scheduleChanges(client, null, { ...req.body, status });
      return { created, notices };
    });
    await pushNotifications(notices);
    res.json({ message: "Đã thêm ca làm thành công", schedule_id: created.schedule_id });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function updateSingleSchedule(req, res) {
  try {
    const id = Number(req.params.id);
    const updated = await inTransaction(async client => {
      const { rows: [old] } = await client.query(
        "SELECT role_id, status, employee_id, work_date, shift_id FROM schedules WHERE schedule_id=$1 FOR UPDATE", [id]);
      if (!old) return false;
      const isReserve = ["RESERVE", "DRAFT_RESERVE"].includes(old.status);
      const status = isReserve && req.body.status !== "PUBLISHED"
        ? old.status : req.body.status === "DRAFT" ? "DRAFT" : "PUBLISHED";
      const [row] = await checkAssignments(client, [{ ...req.body, role_id: old.role_id, is_reserve: isReserve }], { exclude: [id] });
      const { rows: [after] } = await client.query(
        "UPDATE schedules SET employee_id=$1, shift_id=$2, work_date=$3, status=$4 WHERE schedule_id=$5 RETURNING *",
        [row.employee_id, row.shift_id, row.work_date, status, id]);
      return scheduleChanges(client, old, after);
    });
    if (!updated) return res.status(404).json({ message: "Không tìm thấy ca làm" });
    await pushNotifications(updated);
    res.json({ message: "Đã cập nhật ca làm thành công" });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

export async function deleteSingleSchedule(req, res) {
  try {
    const { id } = req.params;
    if (req.user?.role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có thể xóa lịch" });
    }

    const notices = await inTransaction(async client => {
      const { rows: [old] } = await client.query("DELETE FROM schedules WHERE schedule_id = $1 RETURNING *", [id]);
      return old ? scheduleChanges(client, old, null) : null;
    });
    if (!notices) {
      return res.status(404).json({ message: "Không tìm thấy ca làm" });
    }

    await pushNotifications(notices);
    res.json({ message: "Đã xóa ca làm thành công" });
  } catch (error) {
    console.error("[deleteSingleSchedule] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getScheduleSettings(req, res) {
  try {
    if (req.user?.role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có thể xem cài đặt" });
    }

    const { rows: settings } = await database.query(
      `SELECT * FROM schedule_settings LIMIT 1`
    );

    if (settings.length === 0) {
      return res.json({
        balance_scheduling: false,
        prefer_consecutive_shifts: false,
        balance_by_workday: false,
        allow_role_fallback: false,
        productivity_attention: false,
        reserve_count: 0,
      });
    }

    res.json({
      balance_scheduling: settings[0].balance_scheduling || false,
      prefer_consecutive_shifts: settings[0].prefer_consecutive_shifts || false,
      balance_by_workday: settings[0].balance_by_workday || false,
      allow_role_fallback: settings[0].allow_role_fallback || false,
      productivity_attention: settings[0].productivity_attention || false,
      reserve_count: settings[0].reserve_count ?? 0,
    });
  } catch (error) {
    console.error("[getScheduleSettings] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function saveScheduleSettings(req, res) {
  try {
    const {
      balance_scheduling,
      prefer_consecutive_shifts,
      balance_by_workday,
      allow_role_fallback,
      productivity_attention,
    } = req.body;
    const balanceByWorkday = balance_by_workday ?? false;
    const allowRoleFallback = allow_role_fallback ?? false;
    const productivityAttention = productivity_attention ?? false;
    if (req.user?.role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin có thể lưu cài đặt" });
    }

    // Check if settings exist
    const { rows: existing } = await database.query(
      `SELECT * FROM schedule_settings LIMIT 1`
    );

    const reserveCount = validateReserveCount(req.body.reserve_count ?? existing[0]?.reserve_count ?? 0);
    if (existing.length === 0) {
      await database.query(
        `INSERT INTO schedule_settings (balance_scheduling, prefer_consecutive_shifts, balance_by_workday, allow_role_fallback, productivity_attention, reserve_count)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          balance_scheduling,
          prefer_consecutive_shifts,
          balanceByWorkday,
          allowRoleFallback,
          productivityAttention,
          reserveCount,
        ]
      );
    } else {
      await database.query(
        `UPDATE schedule_settings SET balance_scheduling = $1, prefer_consecutive_shifts = $2, balance_by_workday = $3, allow_role_fallback = $4, productivity_attention = $5, reserve_count = $6`,
        [
          balance_scheduling,
          prefer_consecutive_shifts,
          balanceByWorkday,
          allowRoleFallback,
          productivityAttention,
          reserveCount,
        ]
      );
    }

    res.json({ message: "Cài đặt đã được lưu thành công" });
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ message: error.message });
    console.error("[saveScheduleSettings] Error:", error);
    res.status(500).json({ message: error.message });
  }
}
