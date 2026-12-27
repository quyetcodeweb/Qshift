import { notify } from "../services/push.service.js";
import database from "../config/db.js";
import { sendUserEmail } from "../services/emailNotification.service.js";

const LOCAL_NOW_SQL = "(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')";
const TODAY_SQL = `DATE(${LOCAL_NOW_SQL})`;
const VIETNAM_TIMEZONE_OFFSET = "+07:00";
const OVERNIGHT_VISIBILITY_GRACE_HOURS = 2;
const DEFAULT_ATTENDANCE_SETTINGS = {
  require_gps: false,
  workplace_latitude: null,
  workplace_longitude: null,
  allowed_radius_meters: 300,
};

function toVietnamDateTime(date, time) {
  if (!date || !time) return null;
  return new Date(`${date}T${time}${VIETNAM_TIMEZONE_OFFSET}`);
}

function getShiftBounds(schedule) {
  const start = toVietnamDateTime(schedule.work_date, schedule.start_time);
  let end = toVietnamDateTime(schedule.work_date, schedule.end_time);

  if (start && end && end <= start) {
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  }

  return { start, end };
}

function getAttendanceProgressStatus(record, attendance) {
  if (attendance.check_in) {
    return attendance.check_out ? "COMPLETED" : "CHECKED_IN";
  }

  const { start } = getShiftBounds(record);

  if (start && start > new Date()) {
    return "UPCOMING";
  }

  return "NOT_CHECKED_IN";
}

function getAttendanceBucket(record) {
  if (!record.check_in && record.progress_status === "UPCOMING") {
    return "UPCOMING";
  }

  if (!record.check_in) {
    return "MISSING";
  }

  if (record.attendance_status === "LATE") {
    return "LATE";
  }

  return "ON_TIME";
}

const TODAY_OR_RECENT_OVERNIGHT_WHERE = `
  AND (
    s.work_date = ${TODAY_SQL}
    OR (
      s.work_date = (${TODAY_SQL} - 1)
      AND sh.end_time <= sh.start_time
      AND (s.work_date + sh.end_time + INTERVAL '1 day' + ${OVERNIGHT_VISIBILITY_GRACE_HOURS} * INTERVAL '1 hour') >= ${LOCAL_NOW_SQL}
    )
  )`;

async function getTodaySchedulesForEmployee(employeeId) {
  const { rows: schedules } = await database.query(
    `SELECT
      CAST(s.schedule_id AS TEXT) AS schedule_id,
      CAST(s.employee_id AS TEXT) AS employee_id,
      e.name AS employee_name,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
      sh.shift_name,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time
     FROM schedules s
     JOIN employees e ON s.employee_id = e.employee_id
     JOIN shifts sh ON s.shift_id = sh.shift_id
     WHERE s.employee_id = $1
       AND s.status = 'PUBLISHED'
       ${TODAY_OR_RECENT_OVERNIGHT_WHERE}`,
    [employeeId]
  );

  return schedules
    .map((schedule) => {
      const { start, end } = getShiftBounds(schedule);
      return { ...schedule, shiftStart: start, shiftEnd: end };
    })
    .sort((a, b) => a.shiftStart - b.shiftStart || a.schedule_id - b.schedule_id);
}

async function getUpcomingSchedulesForEmployee(employeeId, daysAhead = 90) {
  const { rows: schedules } = await database.query(
    `SELECT
      CAST(s.schedule_id AS TEXT) AS schedule_id,
      CAST(s.employee_id AS TEXT) AS employee_id,
      e.name AS employee_name,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
      sh.shift_name,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time
     FROM schedules s
     JOIN employees e ON s.employee_id = e.employee_id
     JOIN shifts sh ON s.shift_id = sh.shift_id
     WHERE s.employee_id = $1
       AND s.status = 'PUBLISHED'
       AND s.work_date >= ${TODAY_SQL}
       AND s.work_date <= (${TODAY_SQL} + $2::int)`,
    [employeeId, daysAhead]
  );

  return schedules
    .map((schedule) => {
      const { start, end } = getShiftBounds(schedule);
      return { ...schedule, shiftStart: start, shiftEnd: end };
    })
    .filter((schedule) => schedule.shiftStart && schedule.shiftEnd)
    .sort((a, b) => a.shiftStart - b.shiftStart || a.schedule_id - b.schedule_id);
}

function findContiguousScheduleGroup(schedules, scheduleId) {
  const selectedIndex = schedules.findIndex(
    (schedule) => Number(schedule.schedule_id) === Number(scheduleId)
  );

  if (selectedIndex === -1) return [];

  let firstIndex = selectedIndex;
  while (
    firstIndex > 0 &&
    schedules[firstIndex - 1].shiftEnd.getTime() === schedules[firstIndex].shiftStart.getTime()
  ) {
    firstIndex -= 1;
  }

  let lastIndex = selectedIndex;
  while (
    lastIndex < schedules.length - 1 &&
    schedules[lastIndex].shiftEnd.getTime() === schedules[lastIndex + 1].shiftStart.getTime()
  ) {
    lastIndex += 1;
  }

  return schedules.slice(firstIndex, lastIndex + 1);
}

function buildContiguousScheduleGroups(schedules) {
  const groups = [];

  schedules.forEach((schedule) => {
    const lastGroup = groups[groups.length - 1];
    const isLinked =
      lastGroup &&
      lastGroup.employee_id === schedule.employee_id &&
      lastGroup.work_date === schedule.work_date &&
      lastGroup.shiftEnd.getTime() === schedule.shiftStart.getTime();

    if (isLinked) {
      lastGroup.schedules.push(schedule);
      lastGroup.schedule_ids.push(schedule.schedule_id);
      lastGroup.shift_name = `${lastGroup.shift_name}-${schedule.shift_name}`;
      lastGroup.shiftEnd = schedule.shiftEnd;
      lastGroup.end_time = schedule.end_time;
      return;
    }

    groups.push({
      ...schedule,
      schedules: [schedule],
      schedule_ids: [schedule.schedule_id],
    });
  });

  return groups;
}

async function getCurrentUser(userId) {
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

async function getAdminUsers() {
  const { rows: admins } = await database.query(
    "SELECT user_id FROM users WHERE role = 'ADMIN'"
  );
  return admins;
}

async function getAttendanceSettingsValue() {
  const { rows } = await database.query(
    "SELECT setting_key, setting_value FROM attendance_settings"
  );
  const values = Object.fromEntries(rows.map((row) => [row.setting_key, row.setting_value]));
  const latitude =
    values.workplace_latitude === "" || values.workplace_latitude === undefined
      ? null
      : Number(values.workplace_latitude);
  const longitude =
    values.workplace_longitude === "" || values.workplace_longitude === undefined
      ? null
      : Number(values.workplace_longitude);
  const radius = Number(values.allowed_radius_meters);

  return {
    require_gps: values.require_gps === "true",
    workplace_latitude: latitude !== null && Number.isFinite(latitude) ? latitude : null,
    workplace_longitude: longitude !== null && Number.isFinite(longitude) ? longitude : null,
    allowed_radius_meters:
      Number.isFinite(radius) && radius > 0
        ? radius
        : DEFAULT_ATTENDANCE_SETTINGS.allowed_radius_meters,
  };
}

function parseCoordinate(value, min, max) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return undefined;
  return number;
}

function parseGpsPayload(body) {
  const latitude = parseCoordinate(body.latitude, -90, 90);
  const longitude = parseCoordinate(body.longitude, -180, 180);
  const accuracy = body.accuracy === "" || body.accuracy === null || body.accuracy === undefined
    ? null
    : Number(body.accuracy);

  if (
    latitude === undefined ||
    longitude === undefined ||
    (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0))
  ) {
    return { valid: false };
  }

  return {
    valid: true,
    latitude,
    longitude,
    accuracy,
  };
}

function distanceMeters(pointA, pointB) {
  const earthRadius = 6371000;
  const toRad = (degree) => (degree * Math.PI) / 180;
  const dLat = toRad(pointB.latitude - pointA.latitude);
  const dLng = toRad(pointB.longitude - pointA.longitude);
  const lat1 = toRad(pointA.latitude);
  const lat2 = toRad(pointB.latitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validateGpsForAttendance(settings, gps) {
  if (!settings.require_gps) return { ok: true };

  if (!gps.valid || gps.latitude === null || gps.longitude === null) {
    return {
      ok: false,
      message: "Cần lấy vị trí GPS trước khi chấm công",
    };
  }

  const hasWorkplace =
    settings.workplace_latitude !== null && settings.workplace_longitude !== null;

  if (!hasWorkplace) return { ok: true };

  const distance = distanceMeters(
    {
      latitude: settings.workplace_latitude,
      longitude: settings.workplace_longitude,
    },
    {
      latitude: gps.latitude,
      longitude: gps.longitude,
    }
  );
  const effectiveDistance = distance - Number(gps.accuracy || 0);

  if (effectiveDistance > settings.allowed_radius_meters) {
    return {
      ok: false,
      message: `Bạn đang ở ngoài phạm vi chấm công: cách nơi làm việc khoảng ${Math.round(distance)}m, bán kính cho phép ${Math.round(settings.allowed_radius_meters)}m.`,
    };
  }

  return { ok: true };
}

async function notifyAdmins({ type, message, refId = null, dedupe = false }) {
  const admins = await getAdminUsers();

  for (const admin of admins) {
    if (dedupe) {
      const { rows: existing } = await database.query(
        `SELECT notification_id
         FROM notifications
         WHERE user_id = $1 AND type = $2 AND ref_id IS NOT DISTINCT FROM $3
           AND message = $4
         LIMIT 1`,
        [admin.user_id, type, refId, message]
      );

      if (existing.length) {
        continue;
      }
    }

    await database.query(
      `INSERT INTO notifications (user_id, message, type, ref_id)
       VALUES ($1, $2, $3, $4)`,
      [admin.user_id, message, type, refId]
    );
    try {
      await sendUserEmail(admin.user_id, "attendance", {
        subject: "Thông báo chấm công Qshift",
        text: message,
      });
    } catch (error) {
      console.warn("[email] attendance admin notification skipped:", error.message);
    }
  }
}

async function notifyUser(userId, type, message, refId = null) {
  if (!userId) return;
  await notify(
    `INSERT INTO notifications (user_id, message, type, ref_id)
     VALUES ($1, $2, $3, $4)`,
    [userId, message, type, refId]
  );
  try {
    await sendUserEmail(userId, "attendance", {
      subject: "Thông báo chấm công Qshift",
      text: message,
    });
  } catch (error) {
    console.warn("[email] attendance notification skipped:", error.message);
  }
}

async function notifyAttendanceCheckIn(schedule, attendanceStatus) {
  const isLate = attendanceStatus === "LATE";
  const message = isLate
    ? `${schedule.employee_name} đã chấm công trễ ca ${schedule.shift_name} (${schedule.start_time.slice(0, 5)} - ${schedule.end_time.slice(0, 5)}) ngày ${schedule.work_date}.`
    : `${schedule.employee_name} đã chấm công đúng giờ ca ${schedule.shift_name} (${schedule.start_time.slice(0, 5)} - ${schedule.end_time.slice(0, 5)}) ngày ${schedule.work_date}.`;

  await notifyAdmins({
    type: isLate ? "ATTENDANCE_LATE" : "ATTENDANCE_ON_TIME",
    message,
    refId: schedule.schedule_id,
    dedupe: true,
  });
}

let lastMissingAttendanceScanAt = 0;
let missingAttendanceScanPromise = null;

export async function scanMissingAttendanceNotificationsIfStale() {
  const now = Date.now();

  if (missingAttendanceScanPromise) {
    return missingAttendanceScanPromise;
  }

  if (now - lastMissingAttendanceScanAt < 60 * 1000) {
    return undefined;
  }

  missingAttendanceScanPromise = scanMissingAttendanceNotifications().finally(() => {
    lastMissingAttendanceScanAt = Date.now();
    missingAttendanceScanPromise = null;
  });

  return missingAttendanceScanPromise;
}

export async function scanMissingAttendanceNotifications() {
  try {
    const { rows: groups } = await database.query(
      `SELECT
        TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
        s.shift_id,
        sh.shift_name,
        TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
        TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time,
        COUNT(*) AS missing_count,
        STRING_AGG(e.name, ', ' ORDER BY e.name) AS employee_names
       FROM schedules s
       JOIN employees e ON s.employee_id = e.employee_id
       JOIN shifts sh ON s.shift_id = sh.shift_id
       LEFT JOIN attendance a ON a.schedule_id = s.schedule_id
       WHERE s.status = 'PUBLISHED'
         AND a.check_in IS NULL
         AND (
           CASE
             WHEN sh.end_time > sh.start_time
               THEN (s.work_date + sh.end_time)
             ELSE (s.work_date + sh.end_time + INTERVAL '1 day')
           END
         ) <= ${LOCAL_NOW_SQL}
         AND DATE(
           CASE
             WHEN sh.end_time > sh.start_time
               THEN (s.work_date + sh.end_time)
             ELSE (s.work_date + sh.end_time + INTERVAL '1 day')
           END
         ) = ${TODAY_SQL}
       GROUP BY s.work_date, s.shift_id, sh.shift_name, sh.start_time, sh.end_time`
    );

    for (const group of groups) {
      const message = `Ca ${group.shift_name} (${group.start_time.slice(0, 5)} - ${group.end_time.slice(0, 5)}) ngày ${group.work_date} có ${group.missing_count} nhân viên chưa chấm công: ${group.employee_names}.`;

      await notifyAdmins({
        type: "ATTENDANCE_MISSING",
        message,
        refId: group.shift_id,
        dedupe: true,
      });
    }
  } catch (error) {
    console.error("[scanMissingAttendanceNotifications] Error:", error);
  }
}

async function getAttendanceRecords(extraWhere = "", params = [], orderBy = "") {
  const { rows } = await database.query(
    `SELECT
      CAST(s.schedule_id AS TEXT) AS schedule_id,
      CAST(s.employee_id AS TEXT) AS employee_id,
      e.name AS employee_name,
      e.email,
      CAST(s.shift_id AS TEXT) AS shift_id,
      sh.shift_name,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
      s.status AS schedule_status,
      CAST(a.attendance_id AS TEXT) AS attendance_id,
      TO_CHAR(a.check_in, 'YYYY-MM-DD HH24:MI:SS') AS check_in,
      TO_CHAR(a.check_out, 'YYYY-MM-DD HH24:MI:SS') AS check_out,
      a.status AS attendance_status
     FROM schedules s
     JOIN employees e ON s.employee_id = e.employee_id
     JOIN shifts sh ON s.shift_id = sh.shift_id
     LEFT JOIN attendance a ON a.schedule_id = s.schedule_id
     WHERE s.status = 'PUBLISHED'
       ${extraWhere}
     ${orderBy}`,
    params
  );

  return rows.map((row) => {
    const scheduleRecord = { ...row };
    const attendance = {
      attendance_id: row.attendance_id || null,
      check_in: row.check_in || null,
      check_out: row.check_out || null,
      attendance_status: row.attendance_status || null,
    };
    const progressStatus = getAttendanceProgressStatus(scheduleRecord, attendance);
    const record = {
      ...scheduleRecord,
      ...attendance,
      progress_status: progressStatus,
    };

    return {
      ...record,
      attendance_bucket: getAttendanceBucket(record),
    };
  });
}

export async function getTodayAttendance(req, res) {
  try {
    await scanMissingAttendanceNotificationsIfStale();

    const user = await getCurrentUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const params = [];
    let where = TODAY_OR_RECENT_OVERNIGHT_WHERE;

    if (user.role !== "ADMIN") {
      const employee = await getEmployeeByUserId(user.user_id);

      if (!employee) {
        return res.json([]);
      }

      where += ` AND s.employee_id = $${params.length + 1}`;
      params.push(employee.employee_id);
    }

    const rows = await getAttendanceRecords(
      where,
      params,
      "ORDER BY sh.start_time ASC, e.name ASC"
    );

    res.json(rows);
  } catch (error) {
    console.error("[getTodayAttendance] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getAttendanceHistory(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const { employee_id, startDate, endDate } = req.query;
    const params = [];
    let where = "";

    if (startDate && endDate) {
      where += ` AND s.work_date BETWEEN $${params.length + 1} AND $${params.length + 2}`;
      params.push(startDate, endDate);
    }

    if (user.role === "ADMIN") {
      if (employee_id) {
        where += ` AND s.employee_id = $${params.length + 1}`;
        params.push(employee_id);
      }
    } else {
      const employee = await getEmployeeByUserId(user.user_id);

      if (!employee) {
        return res.json({
          records: [],
          stats: { total: 0, on_time: 0, late: 0, missing: 0, upcoming: 0 },
        });
      }

      where += ` AND s.employee_id = $${params.length + 1}`;
      params.push(employee.employee_id);
    }

    const records = await getAttendanceRecords(
      where,
      params,
      "ORDER BY s.work_date DESC, sh.start_time DESC"
    );

    const stats = records.reduce(
      (acc, record) => {
        acc.total += 1;

        if (record.attendance_bucket === "UPCOMING") {
          acc.upcoming += 1;
        } else if (!record.check_in) {
          acc.missing += 1;
        } else if (record.attendance_status === "LATE") {
          acc.late += 1;
        } else {
          acc.on_time += 1;
        }

        return acc;
      },
      { total: 0, on_time: 0, late: 0, missing: 0, upcoming: 0 }
    );

    res.json({ records, stats });
  } catch (error) {
    console.error("[getAttendanceHistory] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getAttendanceSettings(req, res) {
  try {
    const settings = await getAttendanceSettingsValue();
    res.json({ settings });
  } catch (error) {
    console.error("[getAttendanceSettings] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function updateAttendanceSettings(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Chỉ admin mới có thể thiết lập chấm công" });
    }

    const requireGps = Boolean(req.body.require_gps);
    const latitude = parseCoordinate(req.body.workplace_latitude, -90, 90);
    const longitude = parseCoordinate(req.body.workplace_longitude, -180, 180);
    const radius = Number(req.body.allowed_radius_meters);

    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ message: "Tọa độ GPS không hợp lệ" });
    }

    if (!Number.isFinite(radius) || radius < 20 || radius > 5000) {
      return res.status(400).json({ message: "Bán kính hợp lệ từ 20m đến 5000m" });
    }

    if ((latitude === null) !== (longitude === null)) {
      return res.status(400).json({ message: "Cả vĩ độ và kinh độ đều phải được cung cấp hoặc bỏ trống" });
    }

    const entries = {
      require_gps: requireGps ? "true" : "false",
      workplace_latitude: latitude === null ? "" : String(latitude),
      workplace_longitude: longitude === null ? "" : String(longitude),
      allowed_radius_meters: String(Math.round(radius)),
    };

    for (const [key, value] of Object.entries(entries)) {
      await database.query(
        `INSERT INTO attendance_settings (setting_key, setting_value)
         VALUES ($1, $2)
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
        [key, value]
      );
    }

    const settings = await getAttendanceSettingsValue();
    res.json({ message: "Đã lưu thiết lập chấm công", settings });
  } catch (error) {
    console.error("[updateAttendanceSettings] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getLateRequestOptions(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const employee = await getEmployeeByUserId(user.user_id);

    if (!employee) {
      return res.status(403).json({ message: "Không tìm thấy hồ sơ nhân viên" });
    }

    const now = new Date();
    const upcomingSchedules = await getUpcomingSchedulesForEmployee(employee.employee_id);
    const groups = buildContiguousScheduleGroups(
      upcomingSchedules.filter((schedule) => schedule.shiftStart > now)
    );
    const scheduleIds = groups.flatMap((group) => group.schedule_ids);
    const pendingByScheduleId = new Map();

    if (scheduleIds.length) {
      const { rows: pendingRequests } = await database.query(
        `SELECT late_request_id, schedule_id
         FROM attendance_late_requests
         WHERE employee_id = $1
           AND schedule_id = ANY($2::int[])
           AND status = 'PENDING'`,
        [employee.employee_id, scheduleIds]
      );

      pendingRequests.forEach((request) => {
        pendingByScheduleId.set(Number(request.schedule_id), request.late_request_id);
      });
    }

    const options = groups.map((group) => ({
      schedule_id: group.schedule_ids[0],
      schedule_ids: group.schedule_ids,
      work_date: group.work_date,
      shift_name: group.shift_name,
      start_time: group.start_time,
      end_time: group.end_time,
      pending_late_request_id:
        group.schedule_ids
          .map((scheduleId) => pendingByScheduleId.get(Number(scheduleId)))
          .find(Boolean) || null,
    }));

    res.json({ options });
  } catch (error) {
    console.error("[getLateRequestOptions] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function markAttendance(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const employee = await getEmployeeByUserId(user.user_id);
    const { schedule_id, action } = req.body;
    const gps = parseGpsPayload(req.body || {});
    const settings = await getAttendanceSettingsValue();
    const gpsValidation = validateGpsForAttendance(settings, gps);

    if (!employee) {
      return res.status(403).json({ message: "Khong tim thay ho so nhan vien" });
    }

    if (!schedule_id || !["check_in", "check_out"].includes(action)) {
      return res.status(400).json({ message: "schedule_id va action khong hop le" });
    }

    if (!gpsValidation.ok) {
      return res.status(400).json({ message: gpsValidation.message });
    }

    const todaySchedules = await getTodaySchedulesForEmployee(employee.employee_id);
    const groupSchedules = findContiguousScheduleGroup(todaySchedules, schedule_id);

    if (!groupSchedules.length) {
      return res.status(404).json({ message: "Khong tim thay ca lam hom nay" });
    }

    const schedule = groupSchedules[0];
    const groupStart = groupSchedules[0].shiftStart;
    const groupEnd = groupSchedules[groupSchedules.length - 1].shiftEnd;
    const checkInOpenAt = new Date(groupStart.getTime() - 15 * 60 * 1000);
    const now = new Date();
    const scheduleIds = groupSchedules.map((item) => item.schedule_id);
    const { rows: existingRows } = await database.query(
      `SELECT * FROM attendance WHERE schedule_id = ANY($1::int[])`,
      [scheduleIds]
    );
    const existingByScheduleId = new Map(
      existingRows.map((row) => [Number(row.schedule_id), row])
    );

    if (action === "check_in") {
      if (existingRows.some((row) => row.check_in)) {
        return res.status(400).json({ message: "Cum ca nay da duoc cham cong vao" });
      }

      if (now < checkInOpenAt || now >= groupEnd) {
        return res.status(400).json({
          message: "Chi co the cham cong vao trong vong 15 phut truoc khi cum ca bat dau",
        });
      }

      const { rows: approvedLateRequests } = await database.query(
        `SELECT late_until
         FROM attendance_late_requests
         WHERE employee_id = $1
           AND schedule_id = ANY($2::int[])
           AND status = 'APPROVED'
         ORDER BY late_until DESC
         LIMIT 1`,
        [employee.employee_id, scheduleIds]
      );
      const approvedLateUntil = approvedLateRequests[0]?.late_until
        ? new Date(approvedLateRequests[0].late_until)
        : null;
      const lateLimit = approvedLateUntil && approvedLateUntil > groupStart
        ? approvedLateUntil
        : groupStart;
      const attendanceStatus = now > lateLimit ? "LATE" : "ON_TIME";

      for (const groupSchedule of groupSchedules) {
        const existing = existingByScheduleId.get(Number(groupSchedule.schedule_id));

        if (existing) {
          await database.query(
            `UPDATE attendance
             SET check_in = ${LOCAL_NOW_SQL},
                 status = $1,
                 check_in_latitude = $2,
                 check_in_longitude = $3,
                 check_in_accuracy = $4
             WHERE attendance_id = $5`,
            [
              attendanceStatus,
              gps.latitude,
              gps.longitude,
              gps.accuracy,
              existing.attendance_id,
            ]
          );
        } else {
          await database.query(
            `INSERT INTO attendance (
              employee_id,
              schedule_id,
              check_in,
              status,
              check_in_latitude,
              check_in_longitude,
              check_in_accuracy
            )
             VALUES ($1, $2, ${LOCAL_NOW_SQL}, $3, $4, $5, $6)`,
            [
              employee.employee_id,
              groupSchedule.schedule_id,
              attendanceStatus,
              gps.latitude,
              gps.longitude,
              gps.accuracy,
            ]
          );
        }
      }

      await notifyAttendanceCheckIn(schedule, attendanceStatus);

      return res.json({ message: "Đã ghi nhận chấm công vào", status: attendanceStatus });
    }

    if (!existingRows.length || existingRows.some((row) => !row.check_in)) {
      return res.status(400).json({ message: "Ban can cham cong vao truoc" });
    }

    if (existingRows.every((row) => row.check_out)) {
      return res.status(400).json({ message: "Cum ca nay da duoc cham cong ra" });
    }

    if (now < groupEnd) {
      return res.status(400).json({ message: "Chi co the cham cong ra khi cum ca vua ket thuc" });
    }

    await database.query(
      `UPDATE attendance
       SET check_out = ${LOCAL_NOW_SQL},
           check_out_latitude = $1,
           check_out_longitude = $2,
           check_out_accuracy = $3
       WHERE schedule_id = ANY($4::int[])`,
      [gps.latitude, gps.longitude, gps.accuracy, scheduleIds]
    );

    res.json({ message: "Đã ghi nhận chấm công ra" });
  } catch (error) {
    console.error("[markAttendance] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function requestLateAttendance(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const employee = await getEmployeeByUserId(user.user_id);
    const { schedule_id, requested_minutes, reason = "" } = req.body;

    if (!employee) {
      return res.status(403).json({ message: "Không tìm thấy hồ sơ nhân viên" });
    }

    const minutes = Number(requested_minutes);
    if (!schedule_id || !Number.isFinite(minutes) || minutes <= 0 || minutes > 240) {
      return res.status(400).json({ message: "Ca làm và số phút xin trễ không hợp lệ" });
    }

    const upcomingSchedules = await getUpcomingSchedulesForEmployee(employee.employee_id);
    const groupSchedules = findContiguousScheduleGroup(upcomingSchedules, schedule_id);

    if (!groupSchedules.length) {
      return res.status(404).json({ message: "Không tìm thấy ca làm tương lai" });
    }

    const groupStart = groupSchedules[0].shiftStart;
    const now = new Date();

    if (now >= groupStart) {
      return res.status(400).json({ message: "Chỉ có thể xin trễ trước khi ca bắt đầu" });
    }

    const scheduleIds = groupSchedules.map((item) => item.schedule_id);
    const { rows: existing } = await database.query(
      `SELECT late_request_id
       FROM attendance_late_requests
       WHERE employee_id = $1
         AND schedule_id = ANY($2::int[])
         AND status = 'PENDING'
       LIMIT 1`,
      [employee.employee_id, scheduleIds]
    );

    if (existing.length) {
      return res.status(400).json({ message: "Bạn đã có yêu cầu xin trễ đang chờ duyệt cho cụm ca này" });
    }

    const lateUntil = new Date(groupStart.getTime() + minutes * 60 * 1000);
    const groupName = groupSchedules.map((item) => item.shift_name).join("-");
    const groupTime = `${groupSchedules[0].start_time.slice(0, 5)}-${groupSchedules[groupSchedules.length - 1].end_time.slice(0, 5)}`;
    const result = await database.query(
      `INSERT INTO attendance_late_requests
        (employee_id, schedule_id, requested_minutes, late_until, reason)
       VALUES ($1, $2, $3, $4, $5) RETURNING late_request_id`,
      [
        employee.employee_id,
        groupSchedules[0].schedule_id,
        minutes,
        lateUntil,
        reason,
      ]
    );

    await notifyAdmins({
      type: "ATTENDANCE_LATE_REQUEST",
      message: `${groupSchedules[0].employee_name} xin trễ ${minutes} phút cho ${groupName} (${groupTime}) ngày ${groupSchedules[0].work_date}.`,
      refId: result.rows[0].late_request_id,
    });

    res.json({ message: "Đã gửi yêu cầu xin trễ", request_id: result.rows[0].late_request_id });
  } catch (error) {
    console.error("[requestLateAttendance] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function respondLateAttendance(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user || user.role !== "ADMIN") {
      return res.status(403).json({ message: "Bạn không có quyền xử lý yêu cầu này" });
    }

    const { id } = req.params;
    const { action } = req.body;
    const nextStatus = action === "approve" ? "APPROVED" : action === "reject" ? "REJECTED" : "";

    if (!nextStatus) {
      return res.status(400).json({ message: "Hành động không hợp lệ" });
    }

    const { rows: requests } = await database.query(
      `SELECT lr.*, e.name AS employee_name, e.user_id, sh.shift_name,
              TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
              TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
              TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time
       FROM attendance_late_requests lr
       JOIN employees e ON lr.employee_id = e.employee_id
       JOIN schedules s ON lr.schedule_id = s.schedule_id
       JOIN shifts sh ON s.shift_id = sh.shift_id
       WHERE lr.late_request_id = $1`,
      [id]
    );
    const request = requests[0];

    if (!request) {
      return res.status(404).json({ message: "Không tìm thấy yêu cầu xin trễ" });
    }

    if (request.status !== "PENDING") {
      return res.status(400).json({ message: "Yêu cầu này đã được xử lý" });
    }

    await database.query(
      `UPDATE attendance_late_requests
       SET status = $1, decided_at = NOW()
       WHERE late_request_id = $2`,
      [nextStatus, id]
    );

    await notifyUser(
      request.user_id,
      nextStatus === "APPROVED" ? "ATTENDANCE_LATE_APPROVED" : "ATTENDANCE_LATE_REJECTED",
      nextStatus === "APPROVED"
        ? `Admin đã duyệt xin trễ ${request.requested_minutes} phút cho ca ${request.shift_name} ngày ${request.work_date}.`
        : `Admin đã từ chối xin trễ ca ${request.shift_name} ngày ${request.work_date}.`,
      id
    );

    res.json({ message: nextStatus === "APPROVED" ? "Đã duyệt xin trễ" : "Đã từ chối xin trễ" });
  } catch (error) {
    console.error("[respondLateAttendance] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

async function markAttendanceLegacy(req, res) {
  try {
    const user = await getCurrentUser(req.user?.user_id);

    if (!user) {
      return res.status(401).json({ message: "Invalid user" });
    }

    const employee = await getEmployeeByUserId(user.user_id);
    const { schedule_id, action } = req.body;

    if (!employee) {
      return res.status(403).json({ message: "Không tìm thấy hồ sơ nhân viên" });
    }

    if (!schedule_id || !["check_in", "check_out"].includes(action)) {
      return res.status(400).json({ message: "schedule_id và action không hợp lệ" });
    }

    const { rows: schedules } = await database.query(
      `SELECT
        s.schedule_id,
        s.employee_id,
        e.name AS employee_name,
        TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
        sh.shift_name,
        TO_CHAR(sh.start_time, 'HH24:MI:SS') AS start_time,
        TO_CHAR(sh.end_time, 'HH24:MI:SS') AS end_time
       FROM schedules s
       JOIN employees e ON s.employee_id = e.employee_id
       JOIN shifts sh ON s.shift_id = sh.shift_id
       WHERE s.schedule_id = $1
         AND s.employee_id = $2
         AND s.status = 'PUBLISHED'
         AND s.work_date = ${TODAY_SQL}`,
      [schedule_id, employee.employee_id]
    );

    if (!schedules.length) {
      return res.status(404).json({ message: "Không tìm thấy ca làm hôm nay" });
    }

    const schedule = schedules[0];
    const shiftStart = toVietnamDateTime(schedule.work_date, schedule.start_time);
    let shiftEnd = toVietnamDateTime(schedule.work_date, schedule.end_time);

    if (shiftEnd <= shiftStart) {
      shiftEnd = new Date(shiftEnd.getTime() + 24 * 60 * 60 * 1000);
    }

    const checkInOpenAt = new Date(shiftStart.getTime() - 15 * 60 * 1000);
    const now = new Date();
    const { rows: existingRows } = await database.query(
      "SELECT * FROM attendance WHERE schedule_id = $1",
      [schedule_id]
    );
    const existing = existingRows[0];

    if (action === "check_in") {
      if (existing?.check_in) {
        return res.status(400).json({ message: "Ca này đã được chấm công vào" });
      }

      if (now < checkInOpenAt || now >= shiftEnd) {
        return res.status(400).json({
          message: "Chỉ có thể chấm công vào trong vòng 15 phút trước khi ca bắt đầu",
        });
      }

      const attendanceStatus = now > shiftStart ? "LATE" : "ON_TIME";

      await database.query(
        `INSERT INTO attendance (employee_id, schedule_id, check_in, status)
         VALUES ($1, $2, ${LOCAL_NOW_SQL}, $3)`,
        [employee.employee_id, schedule_id, attendanceStatus]
      );

      await notifyAttendanceCheckIn(schedule, attendanceStatus);

      return res.json({ message: "Đã ghi nhận chấm công vào", status: attendanceStatus });
    }

    if (!existing?.check_in) {
      return res.status(400).json({ message: "Bạn cần chấm công vào trước" });
    }

    if (existing.check_out) {
      return res.status(400).json({ message: "Ca này đã được chấm công ra" });
    }

    if (now < shiftEnd) {
      return res.status(400).json({ message: "Chỉ có thể chấm công ra khi ca vừa kết thúc" });
    }

    await database.query(
      `UPDATE attendance
       SET check_out = ${LOCAL_NOW_SQL}
       WHERE schedule_id = $1`,
      [schedule_id]
    );

    res.json({ message: "Đã ghi nhận chấm công ra" });
  } catch (error) {
    console.error("[markAttendance] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

void markAttendanceLegacy;
