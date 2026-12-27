import { notify } from "../services/push.service.js";
import database from "../config/db.js";
import { sendUserEmail } from "../services/emailNotification.service.js";

async function sendPayrollEmail(userId, message) {
  try {
    await sendUserEmail(userId, "payroll", {
      subject: "Thông báo lương Qshift",
      text: message,
    });
  } catch (error) {
    console.warn("[email] payroll notification skipped:", error.message);
  }
}

function normalizeDateRange({ startDate, endDate }) {
  return {
    startDate: startDate || null,
    endDate: endDate || null,
  };
}

async function getUser(userId) {
  const { rows: users } = await database.query(
    "SELECT user_id, role FROM users WHERE user_id = $1",
    [userId]
  );
  return users[0] || null;
}

async function getEmployeeByUserId(userId) {
  const { rows: employees } = await database.query(
    "SELECT employee_id FROM employees WHERE user_id = $1",
    [userId]
  );
  return employees[0] || null;
}

async function getPayrollSettingsValue() {

  const { rows } = await database.query(
    "SELECT setting_value FROM payroll_settings WHERE setting_key = 'calculation_mode'"
  );
  const calculationMode = rows[0]?.setting_value === "shift" ? "shift" : "attendance";

  return { calculation_mode: calculationMode };
}

function parseDateTime(value) {
  if (!value) return null;
  const normalized = String(value).replace(" ", "T");
  const date = new Date(`${normalized}+07:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function shiftDateTime(date, time) {
  return parseDateTime(`${date} ${String(time || "00:00:00").slice(0, 8)}`);
}

function roundHours(minutes) {
  return Number((Math.max(Number(minutes || 0), 0) / 60).toFixed(2));
}

function formatTime(value) {
  return value ? String(value).slice(0, 5) : "-";
}

function toSqlDateTime(value) {
  if (!value) return null;
  return String(value).replace("T", " ").slice(0, 19);
}

function buildDetailStatus(row, payableMinutes, lateMinutes, earlyLeaveMinutes, resolvedPay) {
  if (row.resolution_action === "NO_PAY") return "RESOLVED_NO_PAY";
  if (resolvedPay) return "RESOLVED_PAY";
  if (row.is_future && !row.effective_check_in) return "UPCOMING";
  if (!row.effective_check_in) return "MISSING_CHECK_IN";
  if (!row.is_issue_due && !row.effective_check_out) return "IN_PROGRESS";
  if (!row.effective_check_out) return "MISSING_CHECK_OUT";
  if (payableMinutes <= 0) return "NO_PAYABLE_TIME";
  if (row.attendance_status === "LATE" || lateMinutes > 0) return "LATE";
  if (earlyLeaveMinutes > 0) return "EARLY_LEAVE";
  return "VALID";
}

async function buildPayrollDetails({ employeeId, startDate, endDate, settings }) {

  const conditions = ["s.status = 'PUBLISHED'"];
  const params = [];

  if (employeeId) {
    conditions.push(`s.employee_id = $${params.length + 1}`);
    params.push(employeeId);
  }

  if (startDate && endDate) {
    conditions.push(`s.work_date BETWEEN $${params.length + 1} AND $${params.length + 2}`);
    params.push(startDate, endDate);
  } else if (startDate) {
    conditions.push(`s.work_date >= $${params.length + 1}`);
    params.push(startDate);
  } else if (endDate) {
    conditions.push(`s.work_date <= $${params.length + 1}`);
    params.push(endDate);
  }

  const { rows } = await database.query(
    `SELECT
      s.schedule_id,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
      e.employee_id,
      e.user_id,
      e.name AS employee_name,
      e.email,
      COALESCE(e.hourly_rate, 0) AS hourly_rate,
      sh.shift_name,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time,
      TO_CHAR(a.check_in, 'YYYY-MM-DD HH24:MI:SS') AS check_in,
      TO_CHAR(a.check_out, 'YYYY-MM-DD HH24:MI:SS') AS check_out,
      a.status AS attendance_status,
      pr.action AS resolution_action,
      TO_CHAR(pr.override_check_in, 'YYYY-MM-DD HH24:MI:SS') AS override_check_in,
      TO_CHAR(pr.override_check_out, 'YYYY-MM-DD HH24:MI:SS') AS override_check_out,
      pr.note AS resolution_note,
      TO_CHAR(pr.resolved_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS resolved_at,
      COALESCE(adj.adjustment_amount, 0) AS adjustment_amount,
      COALESCE(adj.bonus_amount, 0) AS bonus_amount,
      COALESCE(adj.penalty_amount, 0) AS penalty_amount,
      adj.adjustment_notes
     FROM schedules s
     JOIN employees e ON s.employee_id = e.employee_id
     JOIN shifts sh ON s.shift_id = sh.shift_id
     LEFT JOIN attendance a ON a.schedule_id = s.schedule_id
     LEFT JOIN payroll_resolutions pr ON pr.schedule_id = s.schedule_id
     LEFT JOIN (
       SELECT
        employee_id,
        work_date,
        SUM(CASE WHEN type = 'BONUS' THEN amount ELSE -amount END) AS adjustment_amount,
        SUM(CASE WHEN type = 'BONUS' THEN amount ELSE 0 END) AS bonus_amount,
        SUM(CASE WHEN type = 'PENALTY' THEN amount ELSE 0 END) AS penalty_amount,
        STRING_AGG(CONCAT(type, ':', ROUND(amount), ':', COALESCE(note, '')), '||') AS adjustment_notes
       FROM payroll_adjustments
       GROUP BY employee_id, work_date
     ) adj ON adj.employee_id = s.employee_id AND adj.work_date = s.work_date
     WHERE ${conditions.join(" AND ")}
     ORDER BY s.work_date DESC, sh.start_time DESC, e.name ASC`,
    params
  );

  return rows.map((row) => {
    const scheduledStart = shiftDateTime(row.work_date, row.start_time);
    let scheduledEnd = shiftDateTime(row.work_date, row.end_time);
    if (scheduledStart && scheduledEnd && scheduledEnd <= scheduledStart) {
      scheduledEnd = new Date(scheduledEnd.getTime() + 24 * 60 * 60 * 1000);
    }

    const effectiveCheckIn = row.override_check_in || row.check_in;
    const effectiveCheckOut = row.override_check_out || row.check_out;
    const checkIn = parseDateTime(effectiveCheckIn);
    const checkOut = parseDateTime(effectiveCheckOut);
    const scheduledMinutes =
      scheduledStart && scheduledEnd
        ? Math.max((scheduledEnd.getTime() - scheduledStart.getTime()) / 60000, 0)
        : 0;
    const actualMinutes =
      checkIn && checkOut
        ? Math.max((checkOut.getTime() - checkIn.getTime()) / 60000, 0)
        : 0;
    const overlapStart =
      checkIn && scheduledStart && checkIn > scheduledStart ? checkIn : scheduledStart;
    const overlapEnd =
      checkOut && scheduledEnd && checkOut < scheduledEnd ? checkOut : scheduledEnd;
    const invalidResolution = row.resolution_action === "PAY" && settings.calculation_mode === "attendance" &&
      (!checkIn || !checkOut || overlapEnd <= overlapStart);
    const resolvedPay = row.resolution_action === "PAY" && !invalidResolution;
    const hasValidTimes = Boolean(checkIn && checkOut);
    const basePayableMinutes =
      hasValidTimes && overlapStart && overlapEnd
        ? Math.max((overlapEnd.getTime() - overlapStart.getTime()) / 60000, 0)
        : 0;
    const lateMinutes =
      checkIn && scheduledStart
        ? Math.max((checkIn.getTime() - scheduledStart.getTime()) / 60000, 0)
        : 0;
    const earlyLeaveMinutes =
      checkOut && scheduledEnd
        ? Math.max((scheduledEnd.getTime() - checkOut.getTime()) / 60000, 0)
        : 0;
    const now = new Date();
    const isStarted = scheduledStart ? now >= scheduledStart : false;
    const isEnded = scheduledEnd ? now >= scheduledEnd : false;
    const isIssueDue = Boolean(
      (isStarted && (!effectiveCheckIn || row.attendance_status === "LATE" || lateMinutes > 0)) ||
        (isEnded && (!effectiveCheckOut || basePayableMinutes <= 0))
    );
    const hourlyRate = Number(row.hourly_rate || 0);
    const isValidByAttendance = hasValidTimes && basePayableMinutes > 0;
    const isPayable =
      resolvedPay || (row.resolution_action !== "NO_PAY" && isValidByAttendance);
    const payableMinutes =
      isPayable && settings.calculation_mode === "shift"
        ? scheduledMinutes
        : isPayable
          ? basePayableMinutes
          : 0;
    const payableHours = roundHours(payableMinutes);
    const status = buildDetailStatus(
      {
        ...row,
        effective_check_in: effectiveCheckIn,
        effective_check_out: effectiveCheckOut,
        is_future: !isStarted,
        is_issue_due: isIssueDue,
      },
      payableMinutes,
      resolvedPay ? 0 : lateMinutes,
      resolvedPay ? 0 : earlyLeaveMinutes,
      resolvedPay,
    );

    return {
      ...row,
      effective_check_in: effectiveCheckIn,
      effective_check_out: effectiveCheckOut,
      hourly_rate: hourlyRate,
      shift_time: `${formatTime(row.start_time)} - ${formatTime(row.end_time)}`,
      checked_time: effectiveCheckIn
        ? `${String(effectiveCheckIn).slice(11, 16)} - ${effectiveCheckOut ? String(effectiveCheckOut).slice(11, 16) : "--:--"}`
        : "-",
      scheduled_hours: roundHours(scheduledMinutes),
      actual_hours: roundHours(actualMinutes),
      payable_hours: payableHours,
      late_minutes: resolvedPay ? 0 : Math.round(lateMinutes),
      early_leave_minutes: resolvedPay ? 0 : Math.round(earlyLeaveMinutes),
      salary: Math.round(payableHours * hourlyRate),
      adjustment_amount: Number(row.adjustment_amount || 0),
      bonus_amount: Number(row.bonus_amount || 0),
      penalty_amount: Number(row.penalty_amount || 0),
      adjustment_notes: row.adjustment_notes || "",
      payroll_status: status,
      is_started: isStarted,
      is_ended: isEnded,
      is_payable: isPayable,
      is_resolved: Boolean(row.resolution_action) && !invalidResolution,
      needs_resolution: invalidResolution || (!row.resolution_action && isIssueDue && (!isValidByAttendance || row.attendance_status === "LATE" || lateMinutes > 0)),
      calculation_mode: settings.calculation_mode,
    };
  });
}

function buildPayrollRows(details) {
  const map = new Map();

  details.forEach((detail) => {
    const key = Number(detail.employee_id);
    if (!map.has(key)) {
      map.set(key, {
        employee_id: key,
        user_id: detail.user_id,
        employee_name: detail.employee_name,
        email: detail.email,
        hourly_rate: Number(detail.hourly_rate || 0),
        total_shifts: 0,
        attended_shifts: 0,
        late_shifts: 0,
        on_time_shifts: 0,
        missing_shifts: 0,
        issue_shifts: 0,
        scheduled_hours: 0,
        actual_hours: 0,
        worked_hours: 0,
        total_salary: 0,
        adjustment_salary: 0,
        bonus_salary: 0,
        penalty_salary: 0,
        adjustment_keys: new Set(),
      });
    }

    const row = map.get(key);
    row.total_shifts += 1;
    if (detail.effective_check_in) row.attended_shifts += 1;
    if (detail.payroll_status === "LATE") row.late_shifts += 1;
    if (detail.payroll_status === "VALID" || detail.payroll_status === "EARLY_LEAVE") {
      row.on_time_shifts += 1;
    }
    if (!detail.effective_check_in) row.missing_shifts += 1;
    if (detail.needs_resolution) {
      row.issue_shifts += 1;
    }
    const adjustmentKey = `${detail.employee_id}-${detail.work_date}`;
    if (!row.adjustment_keys.has(adjustmentKey)) {
      row.adjustment_salary += Number(detail.adjustment_amount || 0);
      row.bonus_salary += Number(detail.bonus_amount || 0);
      row.penalty_salary += Number(detail.penalty_amount || 0);
      row.adjustment_keys.add(adjustmentKey);
    }
    row.scheduled_hours += Number(detail.scheduled_hours || 0);
    row.actual_hours += Number(detail.actual_hours || 0);
    row.worked_hours += Number(detail.payable_hours || 0);
    row.total_salary += Number(detail.salary || 0);
  });

  return Array.from(map.values())
    .map((row) => ({
      ...row,
      scheduled_hours: Number(row.scheduled_hours.toFixed(2)),
      actual_hours: Number(row.actual_hours.toFixed(2)),
      worked_hours: Number(row.worked_hours.toFixed(2)),
      adjustment_salary: Math.round(row.adjustment_salary),
      bonus_salary: Math.round(row.bonus_salary),
      penalty_salary: Math.round(row.penalty_salary),
      adjustment_keys: undefined,
      total_salary: Math.round(row.total_salary + row.adjustment_salary),
      productivity: row.total_shifts ? Math.round((row.attended_shifts / row.total_shifts) * 100) : 0,
      efficiency: row.attended_shifts ? Math.round((row.on_time_shifts / row.attended_shifts) * 100) : 0,
    }))
    .sort((a, b) => a.employee_name.localeCompare(b.employee_name, "vi"));
}

export async function getPayrollSummary(req, res) {
  try {
    const user = await getUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const { employee_id } = req.query;
    const range = normalizeDateRange(req.query);
    let employeeId = employee_id && employee_id !== "all" ? Number(employee_id) : null;

    if (user.role !== "ADMIN") {
      const employee = await getEmployeeByUserId(user.user_id);
      if (!employee) return res.json({ rows: [], totals: {} });
      employeeId = employee.employee_id;
    }

    const settings = await getPayrollSettingsValue();
    const details = await buildPayrollDetails({ employeeId, ...range, settings });
    const rows = buildPayrollRows(details);
    const totals = rows.reduce(
      (acc, row) => {
        acc.total_shifts += row.total_shifts;
        acc.attended_shifts += row.attended_shifts;
        acc.late_shifts += row.late_shifts;
        acc.on_time_shifts += row.on_time_shifts;
        acc.missing_shifts += row.missing_shifts;
        acc.issue_shifts += row.issue_shifts;
        acc.scheduled_hours += row.scheduled_hours;
        acc.actual_hours += row.actual_hours;
        acc.worked_hours += row.worked_hours;
        acc.total_salary += row.total_salary;
        acc.adjustment_salary += row.adjustment_salary || 0;
        acc.bonus_salary += row.bonus_salary || 0;
        acc.penalty_salary += row.penalty_salary || 0;
        return acc;
      },
      {
        total_shifts: 0,
        attended_shifts: 0,
        late_shifts: 0,
        on_time_shifts: 0,
        missing_shifts: 0,
        issue_shifts: 0,
        scheduled_hours: 0,
        actual_hours: 0,
        worked_hours: 0,
        total_salary: 0,
        adjustment_salary: 0,
        bonus_salary: 0,
        penalty_salary: 0,
      }
    );

    totals.productivity = totals.total_shifts
      ? Math.round((totals.attended_shifts / totals.total_shifts) * 100)
      : 0;
    totals.efficiency = totals.attended_shifts
      ? Math.round((totals.on_time_shifts / totals.attended_shifts) * 100)
      : 0;
    totals.scheduled_hours = Number(totals.scheduled_hours.toFixed(2));
    totals.actual_hours = Number(totals.actual_hours.toFixed(2));
    totals.worked_hours = Number(totals.worked_hours.toFixed(2));

    res.json({ rows, details, totals, settings });
  } catch (error) {
    console.error("[getPayrollSummary] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getPayrollSettings(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    res.json(await getPayrollSettingsValue());
  } catch (error) {
    console.error("[getPayrollSettings] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function updatePayrollSettings(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const calculationMode = req.body.calculation_mode === "shift" ? "shift" : "attendance";

    await database.query(
      `INSERT INTO payroll_settings (setting_key, setting_value)
       VALUES ('calculation_mode', $1)
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
      [calculationMode]
    );

    res.json({ calculation_mode: calculationMode });
  } catch (error) {
    console.error("[updatePayrollSettings] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function resolvePayrollSchedule(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const scheduleId = Number(req.params.scheduleId);
    const action = req.body.action === "NO_PAY" ? "NO_PAY" : "PAY";
    const overrideCheckIn = toSqlDateTime(req.body.override_check_in);
    const overrideCheckOut = toSqlDateTime(req.body.override_check_out);
    const note = String(req.body.note || "").trim();
    const settings = await getPayrollSettingsValue();

    if (!scheduleId) {
      return res.status(400).json({ message: "schedule_id khong hop le" });
    }

    if (action === "PAY" && settings.calculation_mode === "attendance") {
      const start = parseDateTime(overrideCheckIn);
      const end = parseDateTime(overrideCheckOut);
      if (!start || !end || end <= start) {
        return res.status(400).json({ message: "Giờ ra phải sau giờ vào. Với ca qua đêm, hãy chọn ngày ra là ngày hôm sau." });
      }
      const { rows } = await database.query(
        `SELECT s.work_date, sh.start_time, sh.end_time FROM schedules s JOIN shifts sh USING (shift_id)
          WHERE s.schedule_id=$1 AND s.status='PUBLISHED'`, [scheduleId]);
      if (!rows.length) return res.status(404).json({ message: "Không tìm thấy ca đã công bố." });
      const shift = rows[0];
      const from = shiftDateTime(shift.work_date, shift.start_time);
      const to = shiftDateTime(shift.work_date, shift.end_time);
      if (to <= from) to.setTime(to.getTime() + 86400000);
      if (end <= from || start >= to) {
        return res.status(400).json({ message: "Thời gian chấm công phải nằm ít nhất một phần trong ca làm." });
      }
    }

    await database.query(
      `INSERT INTO payroll_resolutions
        (schedule_id, action, override_check_in, override_check_out, note, resolved_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (schedule_id) DO UPDATE SET
        action = EXCLUDED.action,
        override_check_in = EXCLUDED.override_check_in,
        override_check_out = EXCLUDED.override_check_out,
        note = EXCLUDED.note,
        resolved_by = EXCLUDED.resolved_by,
        resolved_at = CURRENT_TIMESTAMP`,
      [scheduleId, action, overrideCheckIn, overrideCheckOut, note || null, user.user_id]
    );

    res.json({ message: "Da xu ly ca tinh luong" });
  } catch (error) {
    console.error("[resolvePayrollSchedule] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function createPayrollAdjustment(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const employeeId = Number(req.body.employee_id);
    const workDate = String(req.body.work_date || "").slice(0, 10);
    const type = req.body.type === "PENALTY" ? "PENALTY" : "BONUS";
    const amount = Math.abs(Number(req.body.amount || 0));
    const note = String(req.body.note || "").trim();

    if (!employeeId || !workDate || !amount) {
      return res.status(400).json({ message: "employee_id, work_date va amount la bat buoc" });
    }

    const result = await database.query(
      `INSERT INTO payroll_adjustments (employee_id, work_date, type, amount, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING adjustment_id`,
      [employeeId, workDate, type, amount, note || null, user.user_id]
    );

    const { rows: employees } = await database.query(
      "SELECT user_id FROM employees WHERE employee_id = $1",
      [employeeId]
    );
    const employee = employees[0];
    if (employee?.user_id) {
      const label = type === "BONUS" ? "thưởng" : "phạt";
      await notify(
        `INSERT INTO notifications (user_id, message, type, ref_id)
         VALUES ($1, $2, 'PAYROLL_ADJUSTMENT', $3)`,
        [
          employee.user_id,
          `Bạn có khoản ${label} ${Math.round(amount).toLocaleString("vi-VN")}đ ngày ${workDate}${note ? `: ${note}` : ""}`,
          result.rows[0].adjustment_id,
        ]
      );
      await sendPayrollEmail(
        employee.user_id,
        `Ban co cap nhat luong ngay ${workDate}: ${label} ${Math.round(amount).toLocaleString("vi-VN")} VND${note ? ` - ${note}` : ""}`
      );
    }

    res.json({ message: "Đã lưu thưởng/phạt", adjustment_id: result.rows[0].adjustment_id });
  } catch (error) {
    console.error("[createPayrollAdjustment] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getPayrollAdjustments(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const conditions = [];
    const params = [];

    if (user.role !== "ADMIN") {
      const employee = await getEmployeeByUserId(user.user_id);
      if (!employee) return res.json([]);
      conditions.push(`pa.employee_id = $${params.length + 1}`);
      params.push(employee.employee_id);
    } else if (req.query.employee_id && req.query.employee_id !== "all") {
      conditions.push(`pa.employee_id = $${params.length + 1}`);
      params.push(Number(req.query.employee_id));
    }

    if (req.query.startDate) {
      conditions.push(`pa.work_date >= $${params.length + 1}`);
      params.push(req.query.startDate);
    }
    if (req.query.endDate) {
      conditions.push(`pa.work_date <= $${params.length + 1}`);
      params.push(req.query.endDate);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await database.query(
      `SELECT pa.adjustment_id,
              pa.employee_id,
              e.name AS employee_name,
              TO_CHAR(pa.work_date, 'YYYY-MM-DD') AS work_date,
              pa.type,
              pa.amount,
              pa.note,
              TO_CHAR(pa.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM payroll_adjustments pa
       JOIN employees e ON pa.employee_id = e.employee_id
       ${whereClause}
       ORDER BY pa.work_date DESC, pa.created_at DESC`,
      params
    );

    res.json(rows);
  } catch (error) {
    console.error("[getPayrollAdjustments] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function undoPayrollResolution(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const scheduleId = Number(req.params.scheduleId);
    if (!scheduleId) {
      return res.status(400).json({ message: "schedule_id khong hop le" });
    }

    await database.query("DELETE FROM payroll_resolutions WHERE schedule_id = $1", [
      scheduleId,
    ]);

    res.json({ message: "Da hoan tac xu ly ca tinh luong" });
  } catch (error) {
    console.error("[undoPayrollResolution] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function submitPayrollFeedback(req, res) {
  try {
    const user = await getUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const employee = await getEmployeeByUserId(user.user_id);
    if (!employee) {
      return res.status(403).json({ message: "Khong tim thay ho so nhan vien" });
    }

    const subject = String(req.body.subject || "").trim();
    const content = String(req.body.content || "").trim();

    if (!subject || !content) {
      return res.status(400).json({ message: "Chu de va noi dung la bat buoc" });
    }

    const result = await database.query(
      `INSERT INTO payroll_feedback (employee_id, subject, content)
       VALUES ($1, $2, $3) RETURNING feedback_id`,
      [employee.employee_id, subject, content]
    );

    const { rows: admins } = await database.query(
      "SELECT user_id FROM users WHERE role = 'ADMIN'"
    );
    const { rows: employeeRows } = await database.query(
      "SELECT name FROM employees WHERE employee_id = $1",
      [employee.employee_id]
    );
    const employeeName = employeeRows[0]?.name || "Nhan vien";

    for (const admin of admins) {
      await database.query(
        `INSERT INTO notifications (user_id, message, type, ref_id)
         VALUES ($1, $2, 'PAYROLL_FEEDBACK', $3)`,
        [
          admin.user_id,
          `${employeeName} phan hoi ve luong: ${subject}`,
          result.rows[0].feedback_id,
        ]
      );
      await sendPayrollEmail(admin.user_id, `${employeeName} phan hoi ve luong: ${subject}`);
    }

    res.json({ message: "Da gui phan hoi", feedback_id: result.rows[0].feedback_id });
  } catch (error) {
    console.error("[submitPayrollFeedback] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function listPayrollFeedback(req, res) {
  try {
    const user = await getUser(req.user?.user_id);

    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const { rows } = await database.query(
      `SELECT
         pf.feedback_id,
         pf.employee_id,
         e.name AS employee_name,
         COALESCE(e.email, u.username) AS email,
         pf.subject,
         pf.content,
         pf.status,
         pf.admin_reply,
         TO_CHAR(pf.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at,
         TO_CHAR(pf.responded_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS responded_at
       FROM payroll_feedback pf
       JOIN employees e ON pf.employee_id = e.employee_id
       LEFT JOIN users u ON e.user_id = u.user_id
       ORDER BY pf.created_at DESC, pf.feedback_id DESC`
    );

    res.json(rows);
  } catch (error) {
    console.error("[listPayrollFeedback] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function respondPayrollFeedback(req, res) {
  try {
    const user = await getUser(req.user?.user_id);

    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const feedbackId = Number(req.params.id);
    const action = req.body.action === "reject" ? "reject" : "reply";
    const reply = String(req.body.reply || "").trim();

    if (action === "reply" && !reply) {
      return res.status(400).json({ message: "Noi dung tra loi la bat buoc" });
    }

    const { rows: feedbackRows } = await database.query(
      `SELECT pf.*, e.user_id, e.name
       FROM payroll_feedback pf
       JOIN employees e ON pf.employee_id = e.employee_id
       WHERE pf.feedback_id = $1`,
      [feedbackId]
    );

    const feedback = feedbackRows[0];
    if (!feedback) {
      return res.status(404).json({ message: "Khong tim thay phan hoi" });
    }

    const status = action === "reject" ? "REJECTED" : "ANSWERED";
    const adminReply = action === "reject" ? reply || "Phan hoi luong da bi tu choi" : reply;

    await database.query(
      `UPDATE payroll_feedback
       SET status = $1, admin_reply = $2, responded_at = NOW()
       WHERE feedback_id = $3`,
      [status, adminReply, feedbackId]
    );

    await notify(
      `INSERT INTO notifications (user_id, message, type, ref_id)
       VALUES ($1, $2, 'PAYROLL_FEEDBACK_RESPONSE', $3)`,
      [
        feedback.user_id,
        action === "reject"
          ? `Phan hoi luong "${feedback.subject}" da bi tu choi: ${adminReply}`
          : `Admin da tra loi phan hoi luong "${feedback.subject}": ${adminReply}`,
        feedbackId,
      ]
    );
    await sendPayrollEmail(
      feedback.user_id,
      action === "reject"
        ? `Phan hoi luong "${feedback.subject}" da bi tu choi: ${adminReply}`
        : `Admin da tra loi phan hoi luong "${feedback.subject}": ${adminReply}`
    );

    res.json({ message: action === "reject" ? "Da tu choi phan hoi" : "Da tra loi phan hoi" });
  } catch (error) {
    console.error("[respondPayrollFeedback] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function deletePayrollFeedback(req, res) {
  try {
    const user = await getUser(req.user?.user_id);
    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Admin access required" });
    }

    const feedbackId = Number(req.params.id);
    if (!feedbackId) {
      return res.status(400).json({ message: "Ma phan hoi khong hop le" });
    }

    const result = await database.query(
      "DELETE FROM payroll_feedback WHERE feedback_id = $1",
      [feedbackId],
    );
    if (!result.rowCount) {
      return res.status(404).json({ message: "Khong tim thay phan hoi" });
    }

    res.json({ message: "Da xoa phan hoi luong" });
  } catch (error) {
    console.error("[deletePayrollFeedback] Error:", error);
    res.status(500).json({ message: error.message });
  }
}
