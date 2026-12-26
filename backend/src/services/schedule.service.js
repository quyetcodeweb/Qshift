import { isCalendarDate, shiftBounds, intersects } from "../../../shared/shiftTime.mjs";
import { activeEmployee, loadStaff, inTransaction, writeAssignments } from "./assignment.service.js";
import database from "../config/db.js";
import { isRoleMap, planRoles, RoleAllocationError } from "./roleAllocation.js";
import { matchRoles } from "../../../shared/roleMatching.mjs";
import { shiftOverride } from "../../../shared/shiftPlan.mjs";
import {
  getShiftsByIds,
  getEmployeeAvailability,
  getShiftRoleRequirements,
  getScheduleSettings,
} from "../models/schedule.model.js";

export async function generateSchedule({
  month,
  year,
  shifts,
  constraints,
  detailed_requirements,
  role_requirements: roleRequirementsOverride,
  weekday_role_requirements: weekdayRoles = {},
  daily_role_requirements: dailyRoles = {},
  scheduling_settings: schedulingSettingsOverride
}) {

  try {
    const validationErrors = [];

    if (!shifts || shifts.length === 0) {
      throw new Error("❌ Không có ca làm việc nào được cung cấp");
    }

    const targetMonth = Number(month);
    const targetYear = Number(year);
    if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12 ||
        !Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
      throw new Error("❌ Tháng và năm được yêu cầu");
    }

    if (!detailed_requirements || Object.keys(detailed_requirements).length === 0) {
      throw new Error("❌ Vui lòng cấu hình ít nhất một ngày có ca làm việc");
    }

    for (const dateStr of Object.keys(detailed_requirements)) {
      const date = new Date(`${dateStr}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ||
          !isCalendarDate(dateStr) ||
          date.getUTCFullYear() !== targetYear ||
          date.getUTCMonth() + 1 !== targetMonth) {
        validationErrors.push(`❌ Định dạng ngày không hợp lệ: ${dateStr}`);
      }
    }

    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join("; "));
    }

    const normalizedShifts = (shifts || []).map(s => ({
      shift_id: Number(s.shift_id),
      required_employees: Math.max(1, Number(s.required_employees) || 1)
    }));

    const shiftDetails = await getShiftsByIds(
      normalizedShifts.map((s) => s.shift_id)
    );

    if (shiftDetails.length === 0) {
      throw new Error(
        `❌ Không tìm thấy ca nào. IDs: ${normalizedShifts
          .map((s) => s.shift_id)
          .join(", ")}`
      );
    }

    const knownShiftIds = new Set(shiftDetails.map((shift) => Number(shift.shift_id)));
    const missingShiftIds = normalizedShifts
      .map((shift) => shift.shift_id)
      .filter((shiftId) => !knownShiftIds.has(shiftId));
    if (missingShiftIds.length) {
      throw new Error(`Unknown shift IDs: ${[...new Set(missingShiftIds)].join(", ")}`);
    }

    const { rows: staff } = await loadStaff();
    const employees = staff.filter(activeEmployee).map(emp => ({
      ...emp, employee_id: Number(emp.employee_id),
    }));
    const people = new Map(employees.map(emp => [emp.employee_id, emp]));
    const qualifications = new Map(employees.map(emp => [emp.employee_id, new Set(emp.roles.map(Number))]));
    const schedulingSettings = normalizeScheduleSettings(
      schedulingSettingsOverride || await getScheduleSettings()
    );
    const hasRoleRequirementOverride =
      roleRequirementsOverride &&
      typeof roleRequirementsOverride === "object";
    const savedRoles = hasRoleRequirementOverride ? [] : await getShiftRoleRequirements([...knownShiftIds]);
    const shiftRoleRequirements = {};
    for (const shift of shiftDetails) {
      const override = hasRoleRequirementOverride
        ? roleRequirementsOverride[shift.shift_id] || {}
        : undefined;
      shiftRoleRequirements[shift.shift_id] = normalizeRoleRequirements(
        override,
        savedRoles.filter(role => Number(role.shift_id) === Number(shift.shift_id)),
        schedulingSettings.allow_role_fallback,
      );
    }

    const employeeAvailability = await prepareAvailability(month, year);
    const calendar = new Map(employees.map(emp => [emp.employee_id, []]));
    const employeeAssignmentCount = {};
    // Include adjacent weeks for weekly limits, but count only this month's shifts for balancing.
    for (const row of await getExistingAssignments(targetMonth, targetYear)) {
      const id = row.employee_id;
      calendar.get(id)?.push({ date: row.work_date, bounds: shiftBounds(row) });
      if (Number(row.work_date.slice(5, 7)) === targetMonth) {
        employeeAssignmentCount[id] = (employeeAssignmentCount[id] || 0) + 1;
      }
    }

    const requirementsByDateShift = {};
    Object.entries(detailed_requirements).forEach(([dateStr, dayConfig]) => {
      if (!dayConfig || typeof dayConfig !== "object") {
        console.warn(`[generateSchedule] ⚠️ Cấu hình ngày không hợp lệ: ${dateStr}`);
        return;
      }

      // The validated key is a calendar date, independent of the server time zone.
      const normalizedDate = dateStr;

      Object.entries(dayConfig).forEach(([shiftIdStr, count]) => {
        const shiftId = Number(shiftIdStr);
        const numCount = Number(count) || 0;

        if (numCount > 0) {
          if (!knownShiftIds.has(shiftId)) {
            validationErrors.push(`Unknown shift ID in detailed requirements: ${shiftId}`);
            return;
          }
          if (!requirementsByDateShift[normalizedDate]) {
            requirementsByDateShift[normalizedDate] = {};
          }
          requirementsByDateShift[normalizedDate][shiftId] = numCount;
        }
      });
    });

    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join("; "));
    }

    const generatedSchedule = [];
    const assignmentDetails = {};
    const employeeGeneratedCount = employees.reduce((counts, employee) => {
      counts[employee.employee_id] = 0;
      return counts;
    }, {});
    const employeeGeneratedWorkdays = {};
    const employeeGeneratedWorkdayCount = employees.reduce((counts, employee) => {
      employeeGeneratedWorkdays[employee.employee_id] = new Set();
      counts[employee.employee_id] = 0;
      return counts;
    }, {});

    // Get constraints
    const {
      max_shifts_per_week,
      max_shifts_per_month
    } = constraints || {};

    const cells = [];
    for (const [date, demands] of getSortedRequirementEntries(requirementsByDateShift)) {
      for (const [id, required] of getSortedShiftRequirementEntries(demands, shiftDetails)) {
        const shiftId = Number(id);
        const shift = shiftDetails.find((s) => Number(s.shift_id) === shiftId);
        const override = shiftOverride(weekdayRoles, dailyRoles, shiftId, date);
        if (override !== undefined && !isRoleMap(override)) {
          throw new RoleAllocationError("Phân bổ vai trò theo thứ hoặc ngày không hợp lệ.");
        }
        const roles = planRoles(
          override !== undefined
            ? normalizeRoleRequirements(override, [], false)
            : getRoleRequirementsForDate(shiftRoleRequirements[shiftId] || [], date),
          required, shift.shift_name, date,
        );
        cells.push({ date, shiftId, required, roles, bounds: shiftBounds(shift, date), matches: new Map() });
      }
    }

    function availableEmployees({ date, shiftId, bounds }, candidates) {
      const eligible = candidates.filter(({ employee_id: id }) => {
        if (!employeeAvailability[id]?.[date]?.has(shiftId)) return false;
        if (max_shifts_per_month > 0 && (employeeAssignmentCount[id] || 0) >= max_shifts_per_month) return false;
        const booked = calendar.get(id);
        if (booked.some(item => intersects(bounds, item.bounds))) return false;
        if (max_shifts_per_week > 0) {
          const count = booked.filter(item => isInSameWeek(item.date, date)).length;
          if (count + 1 > max_shifts_per_week) return false;
        }
        return true;
      });
      return sortCandidatesForSettings({
        candidates: eligible, dateStr: date, shiftId, generatedSchedule,
        employeeAssignmentCount, employeeGeneratedCount,
        employeeGeneratedWorkdayCount, shiftDetails, settings: schedulingSettings,
      }).map((emp) => emp.employee_id);
    }

    function assign(cell, employeeId, roleId) {
      calendar.get(employeeId).push(cell);
      addAssignment(
        generatedSchedule, employeeId, cell.shiftId, cell.date, roleId,
        employeeAssignmentCount, employeeGeneratedCount, employeeGeneratedWorkdays,
        employeeGeneratedWorkdayCount,
      );
    }

    // Reserve mandatory positions across all shifts before considering preferences.
    for (const mode of ["required", "preferred"]) {
      for (const cell of cells) {
        const roles = cell.roles.filter((role) => mode === "preferred" || role.mode === mode);
        if (!roles.some((role) => role.mode === mode)) continue;
        const candidates = employees.filter(({ employee_id }) =>
          roles.some((role) => qualifications.get(employee_id).has(role.role_id)),
        );
        const ids = availableEmployees(cell, candidates);
        const previous = new Map(cell.matches);
        matchRoles(roles, [...ids, ...previous.keys()], qualifications, cell.matches, mode);
        for (const [employeeId, roleId] of cell.matches) {
          if (!previous.has(employeeId)) {
            assign(cell, employeeId, roleId);
          } else if (previous.get(employeeId) !== roleId) {
            const row = generatedSchedule.find((item) =>
              item.employee_id === employeeId && item.work_date === cell.date &&
              item.shift_id === cell.shiftId,
            );
            row.role_id = roleId;
          }
        }
      }
    }

    for (const cell of cells) {
      const { roles, required, matches } = cell;
      const roleShortfall = roles.reduce((sum, role) =>
        sum + (role.mode === "required" ? role.shortfall : 0), 0);
      // Unmatched preferences may use general staff. Never fill a mandatory gap this way.
      const open = required - matches.size - roleShortfall;
      const general = open > 0 ? availableEmployees(cell, employees).slice(0, open) : [];
      for (const id of general) assign(cell, id, null);
      const assigned = matches.size + general.length;
      assignmentDetails[`${cell.date}_${cell.shiftId}`] = {
        required, assigned, shortfall: required - assigned,
        role_requirements: roles, role_shortfall: roleShortfall,
      };
    }

    // ===== STEP 6: ENRICH AND RETURN =====
    const enrichedShifts = generatedSchedule.map((shift) => {
      const employee = people.get(shift.employee_id);
      const shiftDetail = shiftDetails.find((s) => s.shift_id === shift.shift_id);
      const detail = assignmentDetails[`${shift.work_date}_${shift.shift_id}`];
      const roleDetail = detail.role_requirements.find(
        (role) => role.role_id === shift.role_id
      );
      return {
        ...shift,
        employee_name: employee?.name || "Unknown",
        role_name: roleDetail?.role_name || null,
        shift_name: shiftDetail?.shift_name || "Unknown",
        start_time: shiftDetail?.start_time || "00:00:00",
        end_time: shiftDetail?.end_time || "00:00:00"
      };
    });

    // Calculate statistics
    const stats = {
      total_shifts: generatedSchedule.length,
      unique_employees: new Set(generatedSchedule.map((s) => s.employee_id))
        .size,
      work_dates: Object.keys(requirementsByDateShift).length,
      unfulfilled: Object.values(assignmentDetails).reduce(
        (sum, d) => sum + (d.shortfall || 0),
        0
      ),
      role_unfulfilled: Object.values(assignmentDetails).reduce(
        (sum, d) => sum + (d.role_shortfall || 0),
        0
      ),
      fulfillment_rate: enrichedShifts.length > 0
        ? ((enrichedShifts.length /
            Object.values(assignmentDetails).reduce(
              (sum, d) => sum + d.required,
              0
            )) *
            100)
            .toFixed(1)
        : 0
    };

    return {
      month,
      year,
      generated_shifts: enrichedShifts,
      stats,
      assignment_details: assignmentDetails,
      scheduling_settings: schedulingSettings,
      employee_generated_counts: employeeGeneratedCount,
      employee_generated_workday_counts: employeeGeneratedWorkdayCount
    };
  } catch (error) {
    if (!(error instanceof RoleAllocationError)) console.error("[generateSchedule] ❌ Lỗi:", error.message);
    throw error;
  }
}

async function getExistingAssignments(month, year) {
  const { rows } = await database.query(
    `SELECT s.employee_id,
            s.shift_id,
            s.role_id,
            s.status,
            TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date,
            sh.start_time,
            sh.end_time
       FROM schedules s
       JOIN shifts sh ON sh.shift_id = s.shift_id
      WHERE s.status IN ('DRAFT', 'PUBLISHED')
        AND s.work_date BETWEEN make_date($2::int, $1::int, 1) - 6
                            AND make_date($2::int, $1::int, 1) + interval '1 month 5 days'`,
    [month, year]
  );

  return rows.map((row) => ({
    ...row,
    employee_id: Number(row.employee_id),
    shift_id: Number(row.shift_id),
    role_id: row.role_id ? Number(row.role_id) : null,
  }));
}

function normalizeDbBoolean(value) {
  if (Buffer.isBuffer(value)) {
    return value.length > 0 && value[0] === 1;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    return value === 1;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "1" || normalized === "true";
  }

  return false;
}

function normalizeScheduleSettings(settings = {}) {
  return {
    balance_scheduling: normalizeDbBoolean(settings.balance_scheduling),
    prefer_consecutive_shifts: normalizeDbBoolean(
      settings.prefer_consecutive_shifts
    ),
    balance_by_workday: normalizeDbBoolean(settings.balance_by_workday),
    allow_role_fallback: normalizeDbBoolean(settings.allow_role_fallback),
    productivity_attention: normalizeDbBoolean(settings.productivity_attention)
  };
}

function getSortedRequirementEntries(requirementsByDateShift) {
  return Object.entries(requirementsByDateShift).sort(([dateA], [dateB]) =>
    dateA.localeCompare(dateB)
  );
}

function getSortedShiftRequirementEntries(shiftRequirements, shiftDetails) {
  return Object.entries(shiftRequirements).sort(([shiftA], [shiftB]) => {
    const shiftDetailA = shiftDetails.find(
      (shift) => shift.shift_id === Number(shiftA)
    );
    const shiftDetailB = shiftDetails.find(
      (shift) => shift.shift_id === Number(shiftB)
    );

    return (
      getShiftStartMinutes(shiftDetailA) - getShiftStartMinutes(shiftDetailB) ||
      Number(shiftA) - Number(shiftB)
    );
  });
}

function getShiftStartMinutes(shift) {
  if (!shift?.start_time) return Number.MAX_SAFE_INTEGER;
  const [hours = 0, minutes = 0] = String(shift.start_time)
    .split(":")
    .map(Number);
  return hours * 60 + minutes;
}

function getShiftOrderIndex(shiftId, shiftDetails) {
  const sortedShiftIds = [...shiftDetails]
    .sort(
      (a, b) =>
        getShiftStartMinutes(a) - getShiftStartMinutes(b) ||
        Number(a.shift_id) - Number(b.shift_id)
    )
    .map((shift) => Number(shift.shift_id));

  return sortedShiftIds.indexOf(Number(shiftId));
}

function getShiftBoundsForAssignment(assignment, shiftDetails) {
  const shift = shiftDetails.find(item => Number(item.shift_id) === Number(assignment.shift_id));
  return shift ? shiftBounds(shift, assignment.work_date) : null;
}

function getConsecutiveShiftCountIfAssigned({
  empId,
  dateStr,
  shiftId,
  generatedSchedule,
  shiftDetails
}) {
  const candidate = {
    employee_id: Number(empId),
    shift_id: Number(shiftId),
    work_date: dateStr,
    isCandidate: true
  };
  const assignments = [
    ...generatedSchedule.filter((item) => Number(item.employee_id) === Number(empId)),
    candidate
  ]
    .map((item) => ({
      ...item,
      bounds: getShiftBoundsForAssignment(item, shiftDetails)
    }))
    .filter((item) => item.bounds)
    .sort((a, b) => a.bounds.start - b.bounds.start);

  const toleranceMs = 15 * 60 * 1000;
  const candidateIndex = assignments.findIndex((item) => item.isCandidate);
  if (candidateIndex < 0) return 1;

  let consecutiveCount = 1;

  for (let index = candidateIndex - 1; index >= 0; index -= 1) {
    const previous = assignments[index];
    const current = assignments[index + 1];
    const gap = current.bounds.start - previous.bounds.end;
    if (gap < 0 || gap > toleranceMs) break;
    consecutiveCount += 1;
  }

  for (let index = candidateIndex + 1; index < assignments.length; index += 1) {
    const previous = assignments[index - 1];
    const current = assignments[index];
    const gap = current.bounds.start - previous.bounds.end;
    if (gap < 0 || gap > toleranceMs) break;
    consecutiveCount += 1;
  }

  return consecutiveCount;
}

function getProductivityFatigueRank({
  empId,
  dateStr,
  shiftId,
  generatedSchedule,
  shiftDetails
}) {
  const consecutiveCount = getConsecutiveShiftCountIfAssigned({
    empId,
    dateStr,
    shiftId,
    generatedSchedule,
    shiftDetails
  });

  return consecutiveCount >= 3 ? 1 : 0;
}

function getConsecutivePreferenceRank({
  empId,
  dateStr,
  shiftId,
  generatedSchedule,
  shiftDetails
}) {
  const sameDayAssignments = generatedSchedule.filter(
    (item) => item.employee_id === empId && item.work_date === dateStr
  );

  if (sameDayAssignments.length === 0) {
    return 1;
  }

  const newShiftIndex = getShiftOrderIndex(shiftId, shiftDetails);
  const hasAdjacentShift = sameDayAssignments.some((item) => {
    const assignedShiftIndex = getShiftOrderIndex(item.shift_id, shiftDetails);
    return (
      newShiftIndex >= 0 &&
      assignedShiftIndex >= 0 &&
      Math.abs(newShiftIndex - assignedShiftIndex) === 1
    );
  });

  return hasAdjacentShift ? 0 : 2;
}

function sortCandidatesForSettings({
  candidates,
  dateStr,
  shiftId,
  generatedSchedule,
  employeeAssignmentCount,
  employeeGeneratedCount,
  employeeGeneratedWorkdayCount,
  shiftDetails,
  settings
}) {
  return [...candidates].sort((a, b) => {
    if (settings.productivity_attention) {
      const productivityDiff =
        getProductivityFatigueRank({
          empId: a.employee_id,
          dateStr,
          shiftId,
          generatedSchedule,
          shiftDetails
        }) -
        getProductivityFatigueRank({
          empId: b.employee_id,
          dateStr,
          shiftId,
          generatedSchedule,
          shiftDetails
        });

      if (productivityDiff !== 0) return productivityDiff;
    }

    if (settings.balance_by_workday) {
      const workdayDiff =
        (employeeGeneratedWorkdayCount[a.employee_id] || 0) -
        (employeeGeneratedWorkdayCount[b.employee_id] || 0);

      if (workdayDiff !== 0) return workdayDiff;
    }

    if (
      settings.balance_scheduling ||
      settings.balance_by_workday ||
      settings.prefer_consecutive_shifts
    ) {
      const balanceDiff =
        (employeeGeneratedCount[a.employee_id] || 0) -
        (employeeGeneratedCount[b.employee_id] || 0);

      if (balanceDiff !== 0) return balanceDiff;
    }

    if (settings.prefer_consecutive_shifts) {
      const consecutiveDiff =
        getConsecutivePreferenceRank({
          empId: a.employee_id,
          dateStr,
          shiftId,
          generatedSchedule,
          shiftDetails
        }) -
        getConsecutivePreferenceRank({
          empId: b.employee_id,
          dateStr,
          shiftId,
          generatedSchedule,
          shiftDetails
        });

      if (consecutiveDiff !== 0) return consecutiveDiff;
    }

    if (settings.balance_scheduling) {
      const existingLoadDiff =
        (employeeAssignmentCount[a.employee_id] || 0) -
        (employeeAssignmentCount[b.employee_id] || 0);

      if (existingLoadDiff !== 0) return existingLoadDiff;
    }

    return Number(a.employee_id) - Number(b.employee_id);
  });
}

function normalizeRoleRequirements(override, savedRequirements, legacyFallback) {
  const rows = override
    ? Object.entries(override).map(([roleId, value]) => ({
        role_id: Number(roleId),
        role_name: value?.role_name,
        mode: value?.mode,
        priority: value?.priority,
        day_of_week: value?.day_of_week,
        required_count: Number(value?.required_count ?? value),
      }))
    : savedRequirements;

  return rows.map((row) => {
    const mode = row.mode ?? (legacyFallback ? "preferred" : "required");
    const roleId = Number(row.role_id);
    const count = Number(row.required_count);
    if (!["required", "preferred"].includes(mode) ||
        !Number.isSafeInteger(roleId) || roleId <= 0 ||
        !Number.isSafeInteger(count) || count < 0) {
      throw new RoleAllocationError("Vai trò, số lượng hoặc loại yêu cầu không hợp lệ.");
    }
    return { ...row, role_id: roleId, required_count: count, mode };
  }).filter((role) => role.required_count > 0)
    .sort((a, b) => Number(a.priority || 1) - Number(b.priority || 1));
}

function getRoleRequirementsForDate(requirements, dateStr) {
  // 0/null means every day; 1..7 follows Sunday..Saturday.
  const weekday = new Date(`${dateStr}T00:00:00Z`).getUTCDay() + 1;
  // Saved settings can include a default and a weekday override for the same role.
  const byRole = new Map();
  for (const requirement of requirements) {
    const configuredDay = Number(requirement.day_of_week || 0);
    if (configuredDay === weekday || (!configuredDay && !byRole.has(requirement.role_id))) {
      byRole.set(requirement.role_id, requirement);
    }
  }
  return [...byRole.values()];
}

async function prepareAvailability(month, year) {
  const employeeAvailability = {};
  const registrations = await getEmployeeAvailability(month, year);
  for (const row of registrations) {
    const id = Number(row.employee_id);
    const days = employeeAvailability[id] ??= {};
    (days[row.work_date] ??= new Set()).add(Number(row.shift_id));
  }
  return employeeAvailability;
}

function addAssignment(
  generatedSchedule,
  employeeId,
  shiftId,
  workDate,
  roleId,
  employeeAssignmentCount,
  employeeGeneratedCount,
  employeeGeneratedWorkdays,
  employeeGeneratedWorkdayCount
) {
  generatedSchedule.push({
    employee_id: employeeId,
    shift_id: shiftId,
    work_date: workDate,
    role_id: roleId || null,
    status: "DRAFT"
  });

  employeeAssignmentCount[employeeId] = (employeeAssignmentCount[employeeId] || 0) + 1;
  if (employeeGeneratedCount) {
    employeeGeneratedCount[employeeId] = (employeeGeneratedCount[employeeId] || 0) + 1;
  }
  if (employeeGeneratedWorkdays && employeeGeneratedWorkdayCount) {
    if (!employeeGeneratedWorkdays[employeeId]) {
      employeeGeneratedWorkdays[employeeId] = new Set();
    }
    employeeGeneratedWorkdays[employeeId].add(workDate);
    employeeGeneratedWorkdayCount[employeeId] =
      employeeGeneratedWorkdays[employeeId].size;
  }
}

/**
 * Helper: Check if two dates are in the same week
 */
function isInSameWeek(date1, date2) {
  const mondayKey = (date) => {
    const value = new Date(date);
    value.setUTCHours(0, 0, 0, 0);
    const offset = (value.getUTCDay() + 6) % 7;
    value.setUTCDate(value.getUTCDate() - offset);
    return value.toISOString().slice(0, 10);
  };

  return mondayKey(date1) === mondayKey(date2);
}

export async function saveDraftSchedule({ shifts }) {
  await inTransaction(client => writeAssignments(client, shifts, "DRAFT"));
  return { message: "Bản nháp đã được lưu", count: shifts.length, status: "DRAFT" };
}

export async function getSchedulesForEmployee(employeeId, month, year) {
  const query = `
    SELECT 
      s.schedule_id,
      s.employee_id,
      e.name as employee_name,
      s.shift_id,
      sh.shift_name,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') as start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') as end_time,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
      s.status
    FROM schedules s
    LEFT JOIN employees e ON s.employee_id = e.employee_id
    LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
    WHERE s.employee_id = $1
      AND EXTRACT(MONTH FROM s.work_date) = $2
      AND EXTRACT(YEAR FROM s.work_date) = $3
    ORDER BY s.work_date ASC
  `;

  const { rows: schedules } = await database.query(query, [employeeId, month, year]);
  return schedules;
}

export async function getSchedulesForMonth(month, year) {
  const query = `
    SELECT 
      s.schedule_id,
      s.employee_id,
      e.name as employee_name,
      s.shift_id,
      sh.shift_name,
      TO_CHAR(sh.start_time, 'HH24:MI:SS') as start_time,
      TO_CHAR(sh.end_time, 'HH24:MI:SS') as end_time,
      TO_CHAR(s.work_date, 'YYYY-MM-DD') as work_date,
      s.status
    FROM schedules s
    LEFT JOIN employees e ON s.employee_id = e.employee_id
    LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
    WHERE EXTRACT(YEAR FROM s.work_date) = $1
      AND EXTRACT(MONTH FROM s.work_date) = $2
    ORDER BY s.work_date ASC, sh.start_time ASC
  `;

  const { rows: schedules } = await database.query(query, [year, month]);
  return schedules;
}

export async function getDraftSchedules() {
  const query = `
    SELECT 
      s.schedule_id,
      s.employee_id,
      e.name as employee_name,
      s.shift_id,
      sh.shift_name,
      s.work_date,
      s.status
    FROM schedules s
    JOIN employees e ON s.employee_id = e.employee_id
    JOIN shifts sh ON s.shift_id = sh.shift_id
    WHERE s.status = 'DRAFT'
    ORDER BY s.work_date DESC
    LIMIT 100
  `;

  const { rows: drafts } = await database.query(query);
  return drafts;
}

export async function deleteDraftSchedule(scheduleId) {
  const query = `
    DELETE FROM schedules 
    WHERE schedule_id = $1 AND status = 'DRAFT'
  `;

  await database.query(query, [scheduleId]);
}
