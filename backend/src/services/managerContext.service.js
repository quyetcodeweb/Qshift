import { vietnamDateTimeParts, addDays, isScheduleActiveNow, queryOrEmpty } from "./chatUtils.js";

export async function getManagerTasks() {
  const [swapRows, availabilityRows, payrollRows, lateRows] = await Promise.all([
    queryOrEmpty("SELECT COUNT(*) AS count FROM shift_swap_requests WHERE status = 'PENDING_TARGET'"),
    queryOrEmpty(
      "SELECT COUNT(*) AS count FROM availability_requests WHERE COALESCE(status, 'PENDING') IN ('PENDING', 'EDIT_PENDING')",
    ),
    queryOrEmpty("SELECT COUNT(*) AS count FROM payroll_feedback WHERE status = 'PENDING'"),
    queryOrEmpty("SELECT COUNT(*) AS count FROM attendance_late_requests WHERE status = 'PENDING'"),
  ]);

  return [
    {
      key: "shift_swaps",
      label: "yêu cầu đổi ca",
      count: Number(swapRows[0]?.count || 0),
      path: "/shiftSwaps",
      action_label: "Xử lý đổi ca",
      description: `${Number(swapRows[0]?.count || 0)} yêu cầu đổi ca đang chờ xử lý.`,
    },
    {
      key: "availability",
      label: "yêu cầu lịch rảnh",
      count: Number(availabilityRows[0]?.count || 0),
      path: "/shiftSwaps",
      action_label: "Xử lý lịch rảnh",
      description: `${Number(availabilityRows[0]?.count || 0)} yêu cầu lịch rảnh/chỉnh sửa đang chờ.`,
    },
    {
      key: "payroll",
      label: "phản hồi lương",
      count: Number(payrollRows[0]?.count || 0),
      path: "/shiftSwaps",
      action_label: "Xử lý phản hồi",
      description: `${Number(payrollRows[0]?.count || 0)} phản hồi lương đang chờ admin trả lời.`,
    },
    {
      key: "late",
      label: "yêu cầu xin trễ",
      count: Number(lateRows[0]?.count || 0),
      path: "/attendance",
      action_label: "Xử lý xin trễ",
      description: `${Number(lateRows[0]?.count || 0)} yêu cầu xin trễ đang chờ duyệt.`,
    },
  ];
}

export async function getRequesterContext(authUser = {}) {
  const userId = authUser?.user_id || authUser?.id || null;
  if (!userId) {
    return {
      user_id: null,
      role: authUser?.role || null,
      username: null,
      employee: null,
    };
  }

  const [userRows, employeeRows] = await Promise.all([
    queryOrEmpty(
      `SELECT user_id, username, role
       FROM users
       WHERE user_id = $1
       LIMIT 1`,
      [userId],
    ),
    queryOrEmpty(
      `SELECT employee_id, name, email, phone, status
       FROM employees
       WHERE user_id = $1
       LIMIT 1`,
      [userId],
    ),
  ]);

  const user = userRows[0] || {};
  return {
    user_id: user.user_id || userId,
    role: user.role || authUser?.role || null,
    username: user.username || null,
    employee: employeeRows[0] || null,
  };
}

function countRowsBy(rows, key) {
  return rows.reduce((result, row) => {
    const value = row?.[key] || "UNKNOWN";
    result[value] = (result[value] || 0) + 1;
    return result;
  }, {});
}

export function buildContextSummary({ context, tasks, operational, requester }) {
  const todayAttendance = context.today_attendance || [];
  const attendanceStatus = countRowsBy(todayAttendance, "progress_status");
  const checkedInCount = todayAttendance.filter(
    (record) => record.check_in && !record.check_out,
  ).length;
  const completedCount = todayAttendance.filter((record) => record.check_out).length;
  const pendingTasks = (tasks || []).filter((task) => Number(task.count || 0) > 0);

  return {
    timezone: "Asia/Ho_Chi_Minh",
    now: context.now,
    requester: {
      role: requester?.role || "UNKNOWN",
      username: requester?.username || null,
      employee_name: requester?.employee?.name || null,
      employee_id: requester?.employee?.employee_id || null,
    },
    scope: context.scope,
    counts: {
      employees_in_context: (context.employees || []).length,
      shifts_available: (operational.shift_catalog || []).length,
      schedules_in_scope: (context.schedules || []).length,
      today_schedules: (context.today_schedules || []).length,
      active_now: (context.active_schedules || []).length,
      today_attendance_records: todayAttendance.length,
      today_late_records: (context.today_late_attendance || []).length,
      pending_task_total: pendingTasks.reduce((sum, task) => sum + Number(task.count || 0), 0),
    },
    attendance_today: {
      checked_in: checkedInCount,
      completed: completedCount,
      on_time: attendanceStatus.ON_TIME || 0,
      late: attendanceStatus.LATE || 0,
      not_checked_in: attendanceStatus.NOT_CHECKED_IN || 0,
      upcoming: attendanceStatus.UPCOMING || 0,
    },
    pending_tasks: pendingTasks.map((task) => ({
      key: task.key,
      label: task.label,
      count: Number(task.count || 0),
      path: task.path,
    })),
    notes: [
      "Use now.date for any question about today.",
      "Use today_attendance for attendance, late, missing check-in and checked-in questions.",
      "Use pending_request_samples when admin asks what needs handling.",
      "Never perform or suggest delete actions from chat.",
    ],
  };
}

export async function getOperationalContext({ now }) {
  const [
    employeeStatusRows,
    shiftRows,
    upcomingSchedules,
    swapRows,
    availabilityRows,
    payrollRows,
    lateRequestRows,
    employeeDirectory,
    attendanceHistory,
    payrollRecords,
    allAvailabilityRequests,
    allSwapRequests,
    leaveRequests,
  ] = await Promise.all([
    queryOrEmpty(
      `SELECT COALESCE(status, 'UNKNOWN') AS status, COUNT(*) AS count
       FROM employees
       GROUP BY COALESCE(status, 'UNKNOWN')
       ORDER BY count DESC`,
    ),
    queryOrEmpty(
      `SELECT
         shift_id,
         shift_name,
         TO_CHAR(start_time, 'HH24:MI') AS start_time,
         TO_CHAR(end_time, 'HH24:MI') AS end_time,
         color
       FROM shifts
       ORDER BY start_time ASC, shift_name ASC
       LIMIT 40`,
    ),
    queryOrEmpty(
      `SELECT
         s.schedule_id,
         s.employee_id,
         e.name AS employee_name,
         s.shift_id,
         sh.shift_name,
         TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
         TO_CHAR(sh.end_time, 'HH24:MI') AS end_time,
         TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
         s.status
       FROM schedules s
       LEFT JOIN employees e ON s.employee_id = e.employee_id
       LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
       WHERE s.status = 'PUBLISHED'
         AND s.work_date BETWEEN $1 AND $2
       ORDER BY s.work_date ASC, sh.start_time ASC, e.name ASC
       LIMIT 100`,
      [now.date, addDays(now.date, 7)],
    ),
    queryOrEmpty(
      `SELECT
         sr.swap_request_id,
         sr.status,
         req.name AS requester_employee_name,
         tgt.name AS target_employee_name,
         TO_CHAR(rs.work_date, 'YYYY-MM-DD') AS requester_work_date,
         rsh.shift_name AS requester_shift_name,
         TO_CHAR(ts.work_date, 'YYYY-MM-DD') AS target_work_date,
         tsh.shift_name AS target_shift_name,
         TO_CHAR(sr.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM shift_swap_requests sr
       LEFT JOIN employees req ON sr.requester_employee_id = req.employee_id
       LEFT JOIN employees tgt ON sr.target_employee_id = tgt.employee_id
       LEFT JOIN schedules rs ON sr.requester_schedule_id = rs.schedule_id
       LEFT JOIN shifts rsh ON rs.shift_id = rsh.shift_id
       LEFT JOIN schedules ts ON sr.target_schedule_id = ts.schedule_id
       LEFT JOIN shifts tsh ON ts.shift_id = tsh.shift_id
       WHERE sr.status = 'PENDING_TARGET'
       ORDER BY sr.created_at DESC
       LIMIT 8`,
    ),
    queryOrEmpty(
      `SELECT
         ar.id,
         ar.employee_id,
         e.name AS employee_name,
         ar.month,
         ar.year,
         COALESCE(ar.status, 'PENDING') AS status,
         TO_CHAR(ar.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM availability_requests ar
       LEFT JOIN employees e ON ar.employee_id = e.employee_id OR ar.user_id = e.user_id
       WHERE COALESCE(ar.status, 'PENDING') IN ('PENDING', 'EDIT_PENDING')
       ORDER BY ar.created_at DESC, ar.id DESC
       LIMIT 8`,
    ),
    queryOrEmpty(
      `SELECT
         pf.feedback_id,
         pf.employee_id,
         e.name AS employee_name,
         pf.subject,
         pf.status,
         TO_CHAR(pf.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM payroll_feedback pf
       LEFT JOIN employees e ON pf.employee_id = e.employee_id
       WHERE pf.status = 'PENDING'
       ORDER BY pf.created_at DESC, pf.feedback_id DESC
       LIMIT 8`,
    ),
    queryOrEmpty(
      `SELECT
         lr.late_request_id,
         lr.employee_id,
         e.name AS employee_name,
         lr.requested_minutes,
         lr.status,
         TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
         sh.shift_name,
         TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
         TO_CHAR(lr.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM attendance_late_requests lr
       LEFT JOIN employees e ON lr.employee_id = e.employee_id
       LEFT JOIN schedules s ON lr.schedule_id = s.schedule_id
       LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
       WHERE lr.status = 'PENDING'
       ORDER BY lr.created_at DESC
       LIMIT 8`,
    ),
    queryOrEmpty(
      `SELECT
         e.employee_id,
         e.name,
         e.email,
         e.phone,
         e.status AS employee_status,
         e.hourly_rate,
         TO_CHAR(e.hire_date, 'YYYY-MM-DD') AS hire_date,
         u.user_id,
         u.username,
         u.role AS account_role,
         u.status AS account_status
       FROM employees e
       LEFT JOIN users u ON e.user_id = u.user_id
       ORDER BY e.name ASC
       LIMIT 500`,
    ),
    queryOrEmpty(
      `SELECT
         a.attendance_id,
         e.name AS employee_name,
         TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
         sh.shift_name,
         TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
         TO_CHAR(sh.end_time, 'HH24:MI') AS end_time,
         TO_CHAR(a.check_in, 'YYYY-MM-DD HH24:MI:SS') AS check_in,
         TO_CHAR(a.check_out, 'YYYY-MM-DD HH24:MI:SS') AS check_out,
         a.status
       FROM attendance a
       LEFT JOIN employees e ON a.employee_id = e.employee_id
       LEFT JOIN schedules s ON a.schedule_id = s.schedule_id
       LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
       ORDER BY s.work_date DESC, a.attendance_id DESC
       LIMIT 1000`,
    ),
    queryOrEmpty(
      `SELECT
         p.payroll_id,
         e.name AS employee_name,
         p.month,
         p.year,
         p.total_hours,
         p.total_salary,
         TO_CHAR(p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM payroll p
       LEFT JOIN employees e ON p.employee_id = e.employee_id
       ORDER BY p.year DESC, p.month DESC, e.name ASC
       LIMIT 1000`,
    ),
    queryOrEmpty(
      `SELECT
         ar.id,
         e.name AS employee_name,
         ar.month,
         ar.year,
         COALESCE(ar.status, 'PENDING') AS status,
         ar.data,
         TO_CHAR(ar.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM availability_requests ar
       LEFT JOIN employees e ON ar.employee_id = e.employee_id OR ar.user_id = e.user_id
       ORDER BY ar.created_at DESC, ar.id DESC
       LIMIT 500`,
    ),
    queryOrEmpty(
      `SELECT
         sr.swap_request_id,
         sr.status,
         req.name AS requester_employee_name,
         tgt.name AS target_employee_name,
         TO_CHAR(rs.work_date, 'YYYY-MM-DD') AS requester_work_date,
         rsh.shift_name AS requester_shift_name,
         TO_CHAR(ts.work_date, 'YYYY-MM-DD') AS target_work_date,
         tsh.shift_name AS target_shift_name,
         sr.requester_note,
         sr.admin_cancel_reason,
         TO_CHAR(sr.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM shift_swap_requests sr
       LEFT JOIN employees req ON sr.requester_employee_id = req.employee_id
       LEFT JOIN employees tgt ON sr.target_employee_id = tgt.employee_id
       LEFT JOIN schedules rs ON sr.requester_schedule_id = rs.schedule_id
       LEFT JOIN shifts rsh ON rs.shift_id = rsh.shift_id
       LEFT JOIN schedules ts ON sr.target_schedule_id = ts.schedule_id
       LEFT JOIN shifts tsh ON ts.shift_id = tsh.shift_id
       ORDER BY sr.created_at DESC, sr.swap_request_id DESC
       LIMIT 500`,
    ),
    queryOrEmpty(
      `SELECT
         r.request_id,
         e.name AS employee_name,
         r.request_type,
         TO_CHAR(r.start_date, 'YYYY-MM-DD') AS start_date,
         TO_CHAR(r.end_date, 'YYYY-MM-DD') AS end_date,
         r.reason,
         r.status,
         TO_CHAR(r.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') AS created_at
       FROM requests r
       LEFT JOIN employees e ON r.employee_id = e.employee_id
       ORDER BY r.created_at DESC, r.request_id DESC
       LIMIT 500`,
    ),
  ]);

  return {
    employee_status_counts: employeeStatusRows,
    shift_catalog: shiftRows,
    employee_directory: employeeDirectory,
    attendance_history: attendanceHistory,
    payroll_records: payrollRecords,
    upcoming_schedules_7d: upcomingSchedules,
    pending_request_samples: {
      shift_swaps: swapRows,
      availability: availabilityRows,
      payroll_feedback: payrollRows,
      late_requests: lateRequestRows,
    },
    admin_requests: {
      availability: allAvailabilityRequests,
      shift_swaps: allSwapRequests,
      leave_requests: leaveRequests,
      payroll_feedback: payrollRows,
      late_requests: lateRequestRows,
    },
  };
}

export async function getScheduleContext({ month, year }) {
  const hasMonth = month && month !== "all";
  const hasYear = year && year !== "all";
  const conditions = [];
  const params = [];

  if (hasMonth) {
    conditions.push(`EXTRACT(MONTH FROM s.work_date) = $${params.length + 1}`);
    params.push(Number(month));
  }
  if (hasYear) {
    conditions.push(`EXTRACT(YEAR FROM s.work_date) = $${params.length + 1}`);
    params.push(Number(year));
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const publishedWhereClause = `WHERE s.status = 'PUBLISHED'${
    conditions.length ? ` AND ${conditions.join(" AND ")}` : ""
  }`;
  const schedules = await queryOrEmpty(
    `SELECT
       s.schedule_id,
       s.employee_id,
       e.name as employee_name,
       s.shift_id,
       sh.shift_name,
       TO_CHAR(sh.start_time, 'HH24:MI') as start_time,
       TO_CHAR(sh.end_time, 'HH24:MI') as end_time,
       TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
       s.status
     FROM schedules s
     LEFT JOIN employees e ON s.employee_id = e.employee_id
     LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
     ${whereClause}
     ORDER BY s.work_date DESC, sh.start_time ASC
     LIMIT 1000`,
    params,
  );

  const [scheduleWorkload, shiftWorkload] = await Promise.all([
    queryOrEmpty(
      `SELECT
         s.employee_id,
         e.name AS employee_name,
         COUNT(*) AS shift_count,
         COUNT(DISTINCT s.work_date) AS work_day_count
       FROM schedules s
       LEFT JOIN employees e ON s.employee_id = e.employee_id
       ${publishedWhereClause}
       GROUP BY s.employee_id, e.name
       ORDER BY shift_count DESC, employee_name ASC
       LIMIT 200`,
      params,
    ),
    queryOrEmpty(
      `SELECT
         s.shift_id,
         sh.shift_name,
         TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
         TO_CHAR(sh.end_time, 'HH24:MI') AS end_time,
         COUNT(*) AS employee_count,
         COUNT(DISTINCT s.work_date) AS work_day_count
       FROM schedules s
       LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
       ${publishedWhereClause}
       GROUP BY s.shift_id, sh.shift_name, sh.start_time, sh.end_time
       ORDER BY employee_count DESC, sh.start_time ASC
       LIMIT 80`,
      params,
    ),
  ]);

  const employees = await queryOrEmpty(
    `SELECT employee_id, name, email
     FROM employees
     ORDER BY name ASC
     LIMIT 500`,
  );

  const settings = await queryOrEmpty("SELECT * FROM schedule_settings LIMIT 1");
  const now = vietnamDateTimeParts();
  const activeCandidates = await queryOrEmpty(
    `SELECT
       s.schedule_id,
       s.employee_id,
       e.name as employee_name,
       s.shift_id,
       sh.shift_name,
       TO_CHAR(sh.start_time, 'HH24:MI') as start_time,
       TO_CHAR(sh.end_time, 'HH24:MI') as end_time,
       TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
       s.status
     FROM schedules s
     LEFT JOIN employees e ON s.employee_id = e.employee_id
     LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
     WHERE s.status = 'PUBLISHED'
       AND s.work_date IN ($1, $2)
     ORDER BY sh.start_time ASC, e.name ASC`,
    [addDays(now.date, -1), now.date],
  );
  const activeSchedules = activeCandidates.filter((schedule) =>
    isScheduleActiveNow(schedule, now),
  );
  const todaySchedules = await queryOrEmpty(
    `SELECT
       s.schedule_id,
       s.employee_id,
       e.name as employee_name,
       s.shift_id,
       sh.shift_name,
       TO_CHAR(sh.start_time, 'HH24:MI') as start_time,
       TO_CHAR(sh.end_time, 'HH24:MI') as end_time,
       TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
       s.status
     FROM schedules s
     LEFT JOIN employees e ON s.employee_id = e.employee_id
     LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
     WHERE s.status = 'PUBLISHED'
       AND s.work_date = $1
    ORDER BY sh.start_time ASC, e.name ASC`,
    [now.date],
  );
  const todayAttendance = await queryOrEmpty(
    `SELECT
       s.schedule_id,
       s.employee_id,
       e.name as employee_name,
       s.shift_id,
       sh.shift_name,
       TO_CHAR(sh.start_time, 'HH24:MI') as start_time,
       TO_CHAR(sh.end_time, 'HH24:MI') as end_time,
       TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
       TO_CHAR(a.check_in, 'YYYY-MM-DD HH24:MI:SS') as check_in,
       TO_CHAR(a.check_out, 'YYYY-MM-DD HH24:MI:SS') as check_out,
       a.status as attendance_status,
       CASE
         WHEN a.check_in IS NULL AND (s.work_date + sh.start_time) > (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh') THEN 'UPCOMING'
         WHEN a.check_in IS NULL THEN 'NOT_CHECKED_IN'
         WHEN a.status = 'LATE' OR TRUNC(EXTRACT(EPOCH FROM (a.check_in - (s.work_date + sh.start_time))) / 60)::int > 0 THEN 'LATE'
         ELSE 'ON_TIME'
       END as progress_status,
       CASE
         WHEN a.check_in IS NULL THEN NULL
         ELSE GREATEST(0, TRUNC(EXTRACT(EPOCH FROM (a.check_in - (s.work_date + sh.start_time))) / 60)::int)
       END as late_minutes
     FROM schedules s
     LEFT JOIN employees e ON s.employee_id = e.employee_id
     LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
     LEFT JOIN attendance a ON a.schedule_id = s.schedule_id
     WHERE s.status = 'PUBLISHED'
       AND s.work_date = $1
     ORDER BY sh.start_time ASC, e.name ASC`,
    [now.date],
  );
  const todayLateAttendance = todayAttendance.filter(
    (record) =>
      record.progress_status === "LATE" ||
      record.attendance_status === "LATE" ||
      Number(record.late_minutes || 0) > 0,
  );
  const todayLateRequests = await queryOrEmpty(
    `SELECT
       lr.late_request_id,
       lr.employee_id,
       e.name as employee_name,
       lr.schedule_id,
       lr.requested_minutes,
       lr.status,
       TO_CHAR(lr.late_until AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS') as late_until,
       TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
       sh.shift_name,
       TO_CHAR(sh.start_time, 'HH24:MI') as start_time
     FROM attendance_late_requests lr
     LEFT JOIN employees e ON lr.employee_id = e.employee_id
     LEFT JOIN schedules s ON lr.schedule_id = s.schedule_id
     LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
     WHERE lr.status = 'PENDING'
       AND s.work_date = $1
     ORDER BY sh.start_time ASC, e.name ASC`,
    [now.date],
  );
  const availability = hasMonth && hasYear
    ? await queryOrEmpty(
        `SELECT
           ea.employee_id,
           e.name as employee_name,
           ea.shift_id,
           sh.shift_name,
           TO_CHAR(ea.work_date, 'YYYY-MM-DD') as work_date
         FROM employee_availability ea
         LEFT JOIN employees e ON ea.employee_id = e.employee_id
         LEFT JOIN shifts sh ON ea.shift_id = sh.shift_id
         WHERE EXTRACT(MONTH FROM ea.work_date) = $1 AND EXTRACT(YEAR FROM ea.work_date) = $2
         LIMIT 120`,
        [Number(month), Number(year)],
      )
    : [];

  return {
    scope: { month: month || "all", year: year || "all" },
    settings: settings[0] || {},
    employees,
    schedules,
    schedule_workload: scheduleWorkload,
    shift_workload: shiftWorkload,
    active_schedules: activeSchedules,
    today_schedules: todaySchedules,
    today_attendance: todayAttendance,
    today_late_attendance: todayLateAttendance,
    today_late_requests: todayLateRequests,
    now,
    availability,
  };
}
