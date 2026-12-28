import ScheduleExportModal from "./ScheduleExportModal";
import { modeSummary } from "../utils/scheduleModes";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@material-tailwind/react/components/Button";
import { Input } from "@material-tailwind/react/components/Input";
import { Spinner } from "@material-tailwind/react/components/Spinner";
import { Typography } from "@material-tailwind/react/components/Typography";
import { intersects, shiftBounds } from "../../../shared/shiftTime.mjs";
import { applyPreview } from "../utils/previewAssistant";
import { DAYS_OF_WEEK, normalizeCount } from "../utils/shiftPlan";
import { getMandatoryGaps } from "../utils/roleAllocation";
import { employeeOptionsForCell, isRegisteredForShift } from "../utils/shiftEmployees";
import { Dialog } from "./Dialog";
import { QQ } from "./QQ";
import PreviewAssistant from "./PreviewAssistant";

function formatDate(value) {
  if (!value) return "-";
  return new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString(
    "vi-VN",
  );
}

function formatTime(value) {
  return value ? String(value).slice(0, 5) : "--:--";
}

function StatBox({ label, value, tone = "slate" }) {
  const tones = {
    blue: "bg-blue-50 text-blue-900",
    green: "bg-emerald-50 text-emerald-900",
    orange: "bg-orange-50 text-orange-900",
    slate: "bg-slate-100 text-slate-900",
  };

  return (
    <div className={`rounded-md p-3 ${tones[tone]}`}>
      <div className="text-xs font-bold uppercase tracking-wide opacity-70">
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
    </div>
  );
}

function ScrollSelect({
  value,
  options,
  onChange,
  placeholder = "Chọn",
  disabled = false,
  className = "",
  buttonClassName = "",
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find(
    (option) => String(option.value) === String(value),
  );

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className={`flex h-10 w-full items-center justify-between rounded-md border bg-white px-2 text-left text-sm font-medium outline-none transition focus:border-blue-600 disabled:cursor-not-allowed disabled:bg-slate-50 ${buttonClassName}`}
      >
        <span className="min-w-0 flex-1 truncate">
          {selected?.label || placeholder}
        </span>
        <span className="ml-2 shrink-0 text-xs text-slate-400">▾</span>
      </button>
      {open && !disabled && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-56 min-w-full overflow-y-auto overscroll-contain rounded-md border border-slate-200 bg-white py-1 shadow-xl">
          {options.map((option) => (
            <button
              key={option.value || "__empty"}
              type="button"
              disabled={option.disabled}
              title={option.disabled ? "Nhân viên không có vai trò bắt buộc đang thiếu" : undefined}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className={`block w-full px-3 py-2 text-left text-sm font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 ${
                String(option.value) === String(value)
                  ? "bg-blue-50 text-blue-700"
                  : "text-slate-700"
              }`}
            >
              <span className="block whitespace-normal break-words">
                {option.label}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SchedulePreviewDialog({
  open,
  onClose,
  schedule,
  employees,
  shifts,
  roles,
  availability,
  employeeRoles,
  draftName,
  setDraftName,
  updateShift,
  removeShift,
  addShift,
  setSchedule,
  onSaveDraft,
  onPublish,
  notice,
  loading,
  publishing,
}) {
  const [previewMode, setPreviewMode] = useState("list");
  const [missingOnly, setMissingOnly] = useState(false);
  const [proposeSupplemental, setProposeSupplemental] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [undo, setUndo] = useState(null);

  const rows = useMemo(() => {
    const generated = schedule?.generated_shifts || [];
    return [...generated].sort((a, b) => {
      const dateCompare = String(a.work_date).localeCompare(
        String(b.work_date),
      );
      if (dateCompare !== 0) return dateCompare;
      return String(a.start_time || "").localeCompare(
        String(b.start_time || ""),
      );
    });
  }, [schedule]);
  const mainRows = useMemo(() => rows.filter(row => !row.is_reserve), [rows]);
  const reserves = useMemo(() => {
    const missing = new Map();
    for (const [key, detail] of Object.entries(schedule?.assignment_details || {})) {
      if (detail.reserve_required) missing.set(key, detail.reserve_required);
    }
    for (const row of rows) {
      if (!row.is_reserve) continue;
      const key = String(row.work_date).slice(0, 10) + "_" + row.shift_id;
      if (missing.has(key)) missing.set(key, Math.max(0, missing.get(key) - 1));
    }
    return {
      total: rows.length - mainRows.length, missing,
      shortfall: [...missing.values()].reduce((sum, count) => sum + count, 0),
    };
  }, [rows, mainRows, schedule]);
  const shiftsById = useMemo(
    () => new Map(shifts.map((shift) => [Number(shift.shift_id), shift])),
    [shifts],
  );
  const isAvailable = useCallback(
    (employeeId, dateStr, shiftId) =>
      isRegisteredForShift(availability, employeeId, dateStr, shiftId),
    [availability],
  );
  const isAssignedToCell = useCallback(
    (employeeId, dateStr, shiftId) =>
      rows.some(
        (row) =>
          Number(row.employee_id) === Number(employeeId) &&
          String(row.work_date).slice(0, 10) === String(dateStr).slice(0, 10) &&
          Number(row.shift_id) === Number(shiftId),
      ),
    [rows],
  );
  const employeeHasRole = useCallback(
    (employeeId, roleId) =>
      (
        employeeRoles[employeeId] ||
        employeeRoles[String(employeeId)] ||
        []
      ).some((role) => Number(role.role_id) === Number(roleId)),
    [employeeRoles],
  );

  const missingItems = useMemo(() => {
    if (!schedule?.assignment_details) return [];

    return Object.entries(schedule.assignment_details)
      .map(([key, detail]) => {
        const [dateStr, shiftId] = key.split("_");
        const shift = shiftsById.get(Number(shiftId));
        const assignedRows = mainRows.filter(
          (row) =>
            String(row.work_date).slice(0, 10) === dateStr &&
            Number(row.shift_id) === Number(shiftId),
        );
        const missingCount = Math.max(
          0,
          normalizeCount(detail.required) - assignedRows.length,
        );
        const missingRoles = getMandatoryGaps(detail.role_requirements || [], assignedRows);
        const roleMissingCount = missingRoles.reduce(
          (sum, role) => sum + normalizeCount(role.shortfall),
          0,
        );

        if (missingCount <= 0 && roleMissingCount <= 0) return null;

        const roleIds = missingRoles.map((role) => Number(role.role_id));
        const availableOtherRoleEmployees = employees.filter((employee) => {
          if (!isAvailable(employee.employee_id, dateStr, shiftId))
            return false;
          if (isAssignedToCell(employee.employee_id, dateStr, shiftId))
            return false;
          if (roleIds.length === 0) return false;
          return !roleIds.some((roleId) =>
            employeeHasRole(employee.employee_id, roleId),
          );
        });

        return {
          key,
          dateStr,
          shift_id: Number(shiftId),
          shift_name: shift?.shift_name || `Ca ${shiftId}`,
          start_time: shift?.start_time,
          end_time: shift?.end_time,
          missingCount,
          onlyMandatory: roleMissingCount > 0 && roleMissingCount >= missingCount,
          displayMissingCount: Math.max(missingCount, roleMissingCount),
          missingRoles,
          availableOtherRoleEmployees,
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        const dateCompare = a.dateStr.localeCompare(b.dateStr);
        if (dateCompare !== 0) return dateCompare;
        return String(a.start_time || "").localeCompare(
          String(b.start_time || ""),
        );
      });
  }, [
    employees,
    employeeHasRole,
    isAssignedToCell,
    isAvailable,
    mainRows,
    schedule,
    shiftsById,
  ]);

  const missingByCell = useMemo(
    () =>
      new Map(
        missingItems.map((item) => [`${item.dateStr}_${item.shift_id}`, item]),
      ),
    [missingItems],
  );

  const conflicts = useMemo(() => {
    const messagesByIndex = new Map();

    const calendars = new Map();
    rows.forEach((row, index) => {
      const employeeId = Number(row.employee_id);
      const shift = shiftsById.get(Number(row.shift_id)) || row;
      if (!shift.start_time || !shift.end_time) {
        messagesByIndex.set(index, ["Không tìm thấy giờ của ca làm"]);
        return;
      }
      const bounds = shiftBounds(shift, row.work_date);
      const booked = calendars.get(employeeId) || [];
      for (const { row: other, index: otherIndex, bounds: otherBounds } of booked) {
        if (!intersects(bounds, otherBounds)) continue;
        const isDuplicate = Number(row.shift_id) === Number(other.shift_id) && row.work_date === other.work_date;
        const message = isDuplicate
          ? "Trùng nhân viên trong cùng ca"
          : "Nhân viên bị trùng giờ ca";
        messagesByIndex.set(index, [
          ...(messagesByIndex.get(index) || []),
          message,
        ]);
        messagesByIndex.set(otherIndex, [
          ...(messagesByIndex.get(otherIndex) || []),
          message,
        ]);
      }
      booked.push({ row, index, bounds });
      calendars.set(employeeId, booked);
    });

    return messagesByIndex;
  }, [rows, shiftsById]);

  const dates = useMemo(
    () =>
      [
        ...new Set([
          ...rows.map((row) => String(row.work_date).slice(0, 10)),
          ...missingItems.map((item) => item.dateStr),
        ]),
      ].sort(),
    [missingItems, rows],
  );

  const tableDates = useMemo(
    () =>
      missingOnly
        ? dates.filter((dateStr) =>
            shifts.some((shift) =>
              missingByCell.has(`${dateStr}_${shift.shift_id}`),
            ),
          )
        : dates,
    [dates, missingByCell, missingOnly, shifts],
  );

  const cellTitle = (missingItem) => {
    if (!missingItem) return "";
    const roleText = missingItem.missingRoles.length
      ? missingItem.missingRoles
          .map(
            (role) => `${role.role_name || "Vai trò"}: thiếu ${role.shortfall}`,
          )
          .join(", ")
      : "Không thiếu vai trò cụ thể";
    const fallbackText = missingItem.availableOtherRoleEmployees.length
      ? missingItem.availableOtherRoleEmployees
          .map((employee) => employee.name)
          .join(", ")
      : "Không có";
    return `Thiếu ${missingItem.displayMissingCount} người/vị trí. Vai trò thiếu: ${roleText}. Rảnh nhưng khác vai trò: ${fallbackText}.`;
  };

  const missingSlots = useMemo(
    () =>
      missingItems.flatMap((item) => {
        const roleSlots = item.missingRoles.flatMap((role) =>
          Array.from(
            { length: normalizeCount(role.shortfall) },
            (_, index) => ({
              ...item,
              key: `${item.key}_role_${role.role_id}_${index}`,
              role_id: role.role_id,
              role_name: role.role_name,
            }),
          ),
        );
        const generalCount = Math.max(0, item.missingCount - roleSlots.length);
        const generalSlots = Array.from(
          { length: generalCount },
          (_, index) => ({
            ...item,
            key: `${item.key}_general_${index}`,
            role_id: null,
            role_name: null,
          }),
        );
        return [...roleSlots, ...generalSlots];
      }),
    [missingItems],
  );

  const listRows = useMemo(() => {
    const assignedRows = rows.map((row) => ({ type: "assigned", row }));
    const slotRows = missingSlots.map((slot) => ({ type: "missing", slot }));
    const allRows = missingOnly ? slotRows : [...assignedRows, ...slotRows];

    return allRows.sort((a, b) => {
      const aDate =
        a.type === "assigned"
          ? String(a.row.work_date).slice(0, 10)
          : a.slot.dateStr;
      const bDate =
        b.type === "assigned"
          ? String(b.row.work_date).slice(0, 10)
          : b.slot.dateStr;
      const dateCompare = aDate.localeCompare(bDate);
      if (dateCompare !== 0) return dateCompare;
      const aShift =
        a.type === "assigned"
          ? shiftsById.get(Number(a.row.shift_id)) || a.row
          : a.slot;
      const bShift =
        b.type === "assigned"
          ? shiftsById.get(Number(b.row.shift_id)) || b.row
          : b.slot;
      const timeCompare = String(aShift.start_time || "").localeCompare(
        String(bShift.start_time || ""),
      );
      if (timeCompare !== 0) return timeCompare;
      if (a.type !== b.type) return a.type === "missing" ? 1 : -1;
      return 0;
    });
  }, [missingOnly, missingSlots, rows, shiftsById]);

  const addAssignment = (
    dateStr,
    shift,
    employeeId,
    roleId = null,
    roleName = null,
  ) => {
    if (!employeeId) return;
    const employee = employees.find(
      (item) => Number(item.employee_id) === Number(employeeId),
    );
    if (!employee || isAssignedToCell(employeeId, dateStr, shift.shift_id)) return;
    if (roleId && !employeeHasRole(employeeId, roleId)) return;

    addShift({
      employee_id: Number(employee.employee_id),
      employee_name: employee.name,
      shift_id: Number(shift.shift_id),
      shift_name: shift.shift_name,
      work_date: dateStr,
      role_id: roleId ? Number(roleId) : null,
      role_name: roleName || null,
      start_time: shift.start_time,
      end_time: shift.end_time,
      status: "DRAFT",
    });
  };

  const suggestedRoleForEmployee = (missingItem, employeeId) => {
    const role = missingItem?.missingRoles?.find((item) =>
      employeeHasRole(employeeId, item.role_id),
    );
    return role || null;
  };

  const shiftOptions = shifts.map((shift) => ({
    value: shift.shift_id,
    label: shift.shift_name,
  }));
  const roleOptions = [
    { value: "", label: "Không chọn" },
    ...roles.map((role) => ({ value: role.role_id, label: role.role_name })),
  ];
  const employeeOptionsFor = (dateStr, shiftId, roleId, currentId) =>
    employees
      .filter(({ employee_id: id }) =>
        Number(id) === Number(currentId) ||
        (!isAssignedToCell(id, dateStr, shiftId) && (!roleId || employeeHasRole(id, roleId))),
      )
      .map(({ employee_id: id, name }) => ({
        value: id,
        label: isAvailable(id, dateStr, shiftId) ? `${name} (đăng ký)` : name,
      }));

  const MissingBadge = ({ item }) => {
    if (!item) return null;
    const roleText = item.missingRoles.length
      ? item.missingRoles
          .map(
            (role) => `${role.role_name || "Vai trò"}: thiếu ${role.shortfall}`,
          )
          .join(", ")
      : "Không thiếu vai trò cụ thể";
    const fallbackText = item.availableOtherRoleEmployees.length
      ? item.availableOtherRoleEmployees
          .map((employee) => employee.name)
          .join(", ")
      : "Không có";

    return (
      <span className="group absolute right-1 top-1">
        <span className="block rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-black text-white">
          -{item.displayMissingCount}
        </span>
        <span className="pointer-events-none absolute right-0 top-6 z-20 hidden w-72 rounded-md border border-red-200 bg-white p-3 text-left text-xs font-semibold text-slate-700 shadow-xl group-hover:block">
          <span className="block font-black text-red-700">
            Thiếu {item.displayMissingCount} người/vị trí
          </span>
          <span className="mt-1 block">Vai trò thiếu: {roleText}</span>
          <span className="mt-1 block">
            Nhân viên đăng ký rảnh: {fallbackText}
            {fallbackText !== "Không có"
              ? " (nhân viên không phải vai trò này nên không được xếp)"
              : ""}
          </span>
        </span>
      </span>
    );
  };

  const stats = useMemo(() => {
    const uniqueEmployees = new Set(mainRows.map((row) => row.employee_id)).size;
    const uniqueDates = new Set(mainRows.map((row) => row.work_date)).size;
    const demand = Object.values(schedule?.assignment_details || {})
      .reduce((sum, detail) => sum + Number(detail.required), 0);
    const unfilled = missingItems.reduce((sum, item) => sum + item.missingCount, 0);
    const mandatory = missingItems.reduce((sum, item) =>
      sum + item.missingRoles.reduce((n, role) => n + role.shortfall, 0), 0);
    return {
      total: mainRows.length,
      employees: uniqueEmployees,
      dates: uniqueDates,
      unfilled,
      mandatory,
      fulfillment: demand ? (100 * (demand - unfilled) / demand).toFixed(1) : "100",
    };
  }, [mainRows, schedule, missingItems]);

  const employeeShiftStats = useMemo(() => {
    const counts = mainRows.reduce((map, row) => {
      const employeeId = Number(row.employee_id);
      if (!employeeId) return map;

      const current = map.get(employeeId) || {
        employee_id: employeeId,
        employee_name: row.employee_name || "Chưa rõ nhân viên",
        shift_count: 0,
      };

      current.employee_name =
        row.employee_name || current.employee_name || "Chưa rõ nhân viên";
      current.shift_count += 1;
      map.set(employeeId, current);
      return map;
    }, new Map());

    return [...counts.values()].sort((a, b) => {
      if (b.shift_count !== a.shift_count) {
        return b.shift_count - a.shift_count;
      }
      return String(a.employee_name).localeCompare(String(b.employee_name));
    });
  }, [mainRows]);

  const supplementalRequests = useMemo(
    () =>
      missingSlots.map((slot) => ({
        work_date: slot.dateStr,
        shift_id: slot.shift_id,
        role_id: slot.role_id || null,
        count: 1,
      })),
    [missingSlots],
  );

  const exportDraft = useMemo(() => {
    if (!exporting || !schedule) return null;
    const prefix = schedule.year + "-" + String(schedule.month).padStart(2, "0") + "-";
    return {
      startDate: prefix + "01",
      endDate: prefix + new Date(Date.UTC(schedule.year, schedule.month, 0)).getUTCDate(),
      rows: rows.map(({ work_date, shift_id, employee_name, is_reserve }) => ({
        work_date: work_date.slice(0, 10), shift_id: Number(shift_id), employee_name, is_reserve,
      })),
      gaps: missingItems.map(item => ({
        work_date: item.dateStr, shift_id: Number(item.shift_id), count: item.displayMissingCount,
      })),
    };
  }, [exporting, schedule, rows, missingItems]);

  if (!schedule) return null;

  function applySuggestions(snapshot, changes, remove) {
    const next = applyPreview(schedule, snapshot, changes, remove);
    if (next === schedule) return;
    setSchedule(current => current === snapshot ? next : current);
    setUndo({ before: snapshot, after: next, count: changes.length, remove });
    setMissingOnly(false);
    setShowAssistant(false);
  }

  return (
    <Dialog data-qs-dialog="panel"
      open={open}
      handler={exporting ? () => setExporting(false) : onClose}
      size="xl"
      dismiss={{ outsidePress: false, escapeKey: false }}
      className="w-[min(96vw,1080px)] overflow-hidden rounded-md"
    >
      {exportDraft && open ? (
        <ScheduleExportModal open initialRange={exportDraft} draft={exportDraft} onClose={() => setExporting(false)} />
      ) : showAssistant && open ? (
        <PreviewAssistant schedule={schedule} onClose={() => setShowAssistant(false)} onApply={applySuggestions} />
      ) : (
      <div className="relative flex max-h-[92dvh] min-h-0 flex-col overflow-hidden bg-white font-sans">
        {publishing && (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center bg-white/95 p-6"
            role="status"
            aria-live="assertive"
          >
            <div className="max-w-sm text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                <Spinner className="h-7 w-7" />
              </div>
              <Typography variant="h6" className="mt-4 font-semibold text-slate-950">
                Đang công bố lịch
              </Typography>
              <Typography className="mt-2 text-sm font-medium leading-6 text-slate-600">
                Hệ thống đang cập nhật lịch làm và gửi thông báo đến nhân viên. Vui lòng không đóng cửa sổ này.
              </Typography>
            </div>
          </div>
        )}
        <div className="border-b border-slate-200 px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <Typography variant="h6" className="font-semibold text-slate-950">
                Xem trước lịch tháng {schedule.month}/{schedule.year}
              </Typography>
              <Typography className="mt-1 text-sm font-medium text-slate-500">
                {modeSummary(schedule.scheduling_settings)}
              </Typography>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" disabled={loading} onClick={() => setExporting(true)}
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm font-bold text-emerald-800 hover:bg-emerald-100">
                Xuất Excel
              </button>
              <button type="button" disabled={loading} onClick={() => setShowAssistant(true)}
                className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 py-1 pl-1 pr-3 text-sm font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50">
                <QQ size={42} /> Chỉnh lịch với AI
              </button>
              <button type="button" onClick={onClose} disabled={loading}
                className="rounded-md px-3 py-2 text-sm font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-50">
                Đóng
              </button>
            </div>
          </div>
          {undo?.after === schedule && (
            <div role="status" className="mt-2 flex items-center gap-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              QQ đã {undo.remove ? "xóa" : "thêm"} {undo.count} lượt trong bản xem trước.
              <button type="button" className="font-bold underline" disabled={loading} onClick={() => {
                setSchedule(current => current === undo.after ? undo.before : current);
                setUndo(null);
              }}>Hoàn tác</button>
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3 sm:p-5">
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatBox label={reserves.missing.size ? "Tổng ca chính" : "Tổng ca"} value={stats.total} tone="blue" />
            <StatBox label="Nhân viên" value={stats.employees} tone="green" />
            <StatBox label="Ngày có lịch" value={stats.dates} tone="slate" />
            <StatBox
              label="Đáp ứng"
              value={`${stats.fulfillment}%`}
              tone={Number(stats.fulfillment) >= 90 ? "green" : "orange"}
            />
          </div>
          {(reserves.total > 0 || reserves.shortfall > 0) && (
            <div role="status" className="mb-4 flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-800">
              <strong>{reserves.total} lượt dự phòng</strong>
              {reserves.shortfall > 0 && <span className="font-semibold text-amber-800">Thiếu {reserves.shortfall} lượt dự phòng</span>}
              <span>Không tính vào số ca, giờ làm và tỷ lệ đáp ứng.</span>
            </div>
          )}

          <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 p-2.5">
            {employeeShiftStats.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 bg-white p-3 text-center text-sm font-semibold text-slate-500">
                Chưa có nhân viên được xếp ca.
              </div>
            ) : (
              <div className="max-h-32 overflow-y-auto overscroll-contain pr-1 sm:max-h-28">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {employeeShiftStats.map((item) => (
                    <div
                      key={item.employee_id}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2"
                    >
                      <span className="min-w-0 truncate text-sm font-bold text-slate-800">
                        {item.employee_name}
                      </span>
                      <span className="shrink-0 rounded bg-blue-50 px-2 py-0.5 text-xs font-black text-blue-700">
                        {item.shift_count} ca
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {(stats.unfilled > 0 || stats.mandatory > 0) && (
            <div className="mb-4 rounded-md border border-orange-200 bg-orange-50 p-3 text-sm font-semibold text-orange-800">
              Còn thiếu {stats.unfilled} người. Có {stats.mandatory} vị trí bắt buộc chưa đúng vai trò.
            </div>
          )}

          {conflicts.size > 0 && (
            <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
              Có {conflicts.size} dòng bị trùng hoặc thiếu giờ ca. Kiểm tra lại trước khi công bố.
              Hãy sửa các dòng tô đỏ trước khi công bố. Bạn vẫn có thể lưu nháp.
            </div>
          )}

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-md border border-slate-200 bg-white p-1">
              {[
                ["list", "Từng dòng"],
                ["table", "Bảng"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setPreviewMode(value)}
                  className={`rounded px-3 py-1.5 text-sm font-bold ${
                    previewMode === value
                      ? "bg-green-500 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setMissingOnly((current) => !current)}
              className={`rounded-md border px-3 py-2 text-sm font-bold ${
                missingOnly
                  ? "border-red-600 bg-red-50 text-red-700"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {reserves.missing.size ? "Chỉ xem ca thiếu nhân viên chính" : "Chỉ hiển thị ca bị thiếu"}
            </button>
          </div>

          {previewMode === "list" ? (
            <div className="min-h-[320px] flex-1 overflow-auto overscroll-contain rounded-md border border-slate-200 sm:min-h-[380px]">
              <table className="min-w-[820px] w-full text-left text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-3">Ngày</th>
                    <th className="px-3 py-3">Ca</th>
                    <th className="px-3 py-3">Nhân viên</th>
                    <th className="px-3 py-3">Vai trò</th>
                    <th className="px-3 py-3">Giờ</th>
                    <th className="px-3 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listRows.map((item) => {
                    if (item.type === "missing") {
                      const slot = item.slot;
                      const shift =
                        shiftsById.get(Number(slot.shift_id)) || slot;
                      const candidates = employeeOptionsFor(
                        slot.dateStr, slot.shift_id, slot.role_id,
                      );

                      return (
                        <tr
                          key={`missing-${slot.key}`}
                          className="bg-red-50 align-top text-red-900"
                          title={cellTitle(slot)}
                        >
                          <td className="px-3 py-3">
                            <input
                              type="date"
                              value={slot.dateStr}
                              readOnly
                              className="h-10 rounded-md border border-red-200 bg-red-50 px-2 text-sm font-bold text-red-900 outline-none"
                            />
                          </td>
                          <td className="px-3 py-3">
                            <ScrollSelect
                              value={slot.shift_id}
                              options={[
                                {
                                  value: slot.shift_id,
                                  label: slot.shift_name,
                                },
                              ]}
                              disabled
                              className="w-36"
                              buttonClassName="border-red-200 bg-red-50 font-bold text-red-900"
                            />
                          </td>
                          <td className="px-3 py-3">
                            <ScrollSelect
                              value=""
                              onChange={(value) => {
                                const selectedRole = slot.role_id
                                  ? slot
                                  : suggestedRoleForEmployee(slot, value);
                                addAssignment(
                                  slot.dateStr,
                                  shift,
                                  value,
                                  selectedRole?.role_id,
                                  selectedRole?.role_name,
                                );
                              }}
                              options={candidates}
                              disabled={!candidates.length}
                              placeholder={candidates.length ? "Chọn nhân viên bù" : "Không có người phù hợp"}
                              className="w-44"
                              buttonClassName="border-red-300 font-semibold text-red-900 focus:border-red-600"
                            />
                            <div className="mt-1 text-xs font-bold text-red-700">
                              Thiếu 1{" "}
                              {slot.role_name
                                ? `vai trò ${slot.role_name}`
                                : "người"}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <ScrollSelect
                              value={slot.role_id || ""}
                              disabled
                              options={[
                                {
                                  value: slot.role_id || "",
                                  label: slot.role_name || "Không chọn",
                                },
                              ]}
                              className="w-36"
                              buttonClassName="border-red-200 bg-red-50 font-semibold text-red-900"
                            />
                          </td>
                          <td className="px-3 py-3 font-medium">
                            {formatTime(slot.start_time)} -{" "}
                            {formatTime(slot.end_time)}
                          </td>
                          <td className="px-3 py-3 text-right text-xs font-bold">
                            Đang thiếu
                          </td>
                        </tr>
                      );
                    }

                    const row = item.row;
                    const originalIndex = schedule.generated_shifts.findIndex(
                      (item) => item === row,
                    );
                    const rowIndex = rows.findIndex((item) => item === row);
                    const rowConflicts = conflicts.get(rowIndex) || [];
                    const rowMissingItem = missingByCell.get(
                      `${String(row.work_date).slice(0, 10)}_${row.shift_id}`,
                    );
                    return (
                      <tr
                        key={`${row.work_date}-${row.shift_id}-${row.employee_id}-${originalIndex}`}
                        className="align-top"
                        title={
                          rowConflicts.length
                            ? rowConflicts.join(", ")
                            : cellTitle(rowMissingItem)
                        }
                      >
                        <td className="px-3 py-3">
                          <input
                            type="date"
                            value={String(row.work_date).slice(0, 10)}
                            onChange={(event) =>
                              updateShift(originalIndex, {
                                work_date: event.target.value,
                              })
                            }
                            className="h-10 rounded-md border border-slate-300 px-2 text-sm font-medium outline-none focus:border-blue-600"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <ScrollSelect
                            value={row.shift_id}
                            onChange={(value) => {
                              const selected = shifts.find(
                                (shift) =>
                                  String(shift.shift_id) === String(value),
                              );
                              updateShift(originalIndex, {
                                shift_id: Number(value),
                                shift_name:
                                  selected?.shift_name || row.shift_name,
                                start_time:
                                  selected?.start_time || row.start_time,
                                end_time: selected?.end_time || row.end_time,
                              });
                            }}
                            options={shiftOptions}
                            className="w-36"
                            buttonClassName="border-slate-300"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <ScrollSelect
                            value={row.employee_id}
                            onChange={(value) => {
                              const selected = employees.find(
                                (employee) =>
                                  String(employee.employee_id) ===
                                  String(value),
                              );
                              updateShift(originalIndex, {
                                employee_id: Number(value),
                                employee_name:
                                  selected?.name || row.employee_name,
                              });
                            }}
                            options={employeeOptionsFor(
                              row.work_date,
                              row.shift_id,
                              row.role_id,
                              row.employee_id,
                            )}
                            className="w-44"
                            buttonClassName="border-slate-300"
                          />
                          {rowConflicts.length > 0 && (
                            <div className="mt-1 text-xs font-bold text-red-700">
                              {rowConflicts[0]}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          {row.is_reserve ? (
                            <span className="inline-block rounded bg-indigo-50 px-2 py-1 text-sm font-bold text-indigo-700">Dự phòng</span>
                          ) : (
                            <ScrollSelect
                              value={row.role_id || ""}
                              onChange={(value) => {
                                const selected = roles.find(
                                  (role) =>
                                    String(role.role_id) === String(value),
                                );
                                updateShift(originalIndex, {
                                  role_id: value ? Number(value) : null,
                                  role_name: selected?.role_name || null,
                                });
                              }}
                              options={roleOptions.filter(({ value }) =>
                                !value || Number(value) === Number(row.role_id) ||
                                employeeHasRole(row.employee_id, value),
                              )}
                              className="w-36"
                              buttonClassName="border-slate-300"
                            />
                          )}
                        </td>
                        <td className="px-3 py-3 font-medium text-slate-600">
                          {formatTime(row.start_time)} -{" "}
                          {formatTime(row.end_time)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => removeShift(originalIndex)}
                            className="rounded-md px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50"
                          >
                            Xóa
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="min-h-[320px] flex-1 overflow-auto overscroll-contain rounded-md border border-slate-200 bg-white sm:min-h-[380px]">
              <table className="min-w-[920px] w-full table-fixed text-left text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="w-36 px-3 py-3">Ngày</th>
                    {shifts.map((shift) => (
                      <th
                        key={shift.shift_id}
                        className="px-3 py-3 text-center"
                      >
                        {shift.shift_name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tableDates.map((dateStr) => (
                    <tr key={dateStr}>
                      <td className="px-3 py-3 font-bold text-slate-800">
                        <div>{formatDate(dateStr)}</div>
                        <div className="text-xs font-medium text-slate-500">
                          {
                            DAYS_OF_WEEK[
                              (new Date(`${dateStr}T00:00:00`).getDay() + 6) % 7
                            ]
                          }
                        </div>
                      </td>
                      {shifts.map((shift) => {
                        const assigned = rows.filter(
                          (row) =>
                            String(row.work_date).slice(0, 10) === dateStr &&
                            Number(row.shift_id) === Number(shift.shift_id),
                        );
                        const reserveGap = reserves.missing.get(dateStr + "_" + shift.shift_id) || 0;
                        const addOptions = employeeOptionsForCell(
                          employees,
                          assigned,
                          availability,
                          dateStr,
                          shift.shift_id,
                        );
                        const missingItem = missingByCell.get(
                          `${dateStr}_${shift.shift_id}`,
                        );
                        if (missingItem?.onlyMandatory) {
                          for (const option of addOptions) {
                            option.disabled = !suggestedRoleForEmployee(missingItem, option.value);
                          }
                        }
                        const canAdd = addOptions.some((option) => !option.disabled);
                        return (
                          <td
                            key={shift.shift_id}
                            className="px-2 py-2 align-top"
                          >
                            <div
                              className={`relative min-h-24 rounded-md border p-2 ${
                                missingItem
                                  ? "border-red-500 bg-red-50"
                                  : "border-slate-200 bg-slate-50"
                              }`}
                            >
                              <MissingBadge item={missingItem} />
                              <div className="space-y-1 pr-8">
                                {assigned.length === 0 && (
                                  <div className="text-xs font-semibold text-slate-400">
                                    Chưa có nhân viên
                                  </div>
                                )}
                                {assigned.map((row) => {
                                  const originalIndex =
                                    schedule.generated_shifts.findIndex(
                                      (item) => item === row,
                                    );
                                  return (
                                    <div
                                      key={`${row.employee_id}-${row.role_id || "none"}-${originalIndex}`}
                                      className="flex items-start justify-between gap-2 rounded bg-white px-2 py-1 text-xs font-bold text-slate-800 shadow-sm"
                                    >
                                      <span className="min-w-0">
                                        <span className="block truncate">
                                          {row.employee_name}
                                        </span>
                                        {row.is_reserve && <span className="block text-indigo-700">Dự phòng</span>}
                                        {row.role_name ? (
                                          <span className="font-medium text-slate-500">
                                            ({row.role_name})
                                          </span>
                                        ) : null}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          removeShift(originalIndex)
                                        }
                                        className="shrink-0 rounded px-1 text-[11px] font-black text-red-600 hover:bg-red-50"
                                        title="Xóa nhân viên khỏi ca"
                                      >
                                        X
                                      </button>
                                    </div>
                                  );
                                })}
                                {reserveGap > 0 && <div className="text-xs font-semibold text-amber-800">Thiếu {reserveGap} dự phòng</div>}
                                <ScrollSelect
                                  value=""
                                  onChange={(value) => {
                                    const selectedRole = missingItem
                                      ? suggestedRoleForEmployee(
                                          missingItem,
                                          value,
                                        )
                                      : null;
                                    addAssignment(
                                      dateStr,
                                      shift,
                                      value,
                                      selectedRole?.role_id,
                                      selectedRole?.role_name,
                                    );
                                  }}
                                  options={addOptions}
                                  disabled={!canAdd}
                                  placeholder={
                                    canAdd
                                      ? "+ Thêm nhân viên"
                                      : "Không có người phù hợp"
                                  }
                                  className="mt-1 w-full"
                                  buttonClassName="h-8 border-slate-200 px-2 text-xs font-bold text-blue-700 shadow-sm"
                                />
                              </div>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 bg-slate-50 p-4 sm:px-5">
          {notice && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{notice}</p>}
          <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto] lg:items-center">
            <label className="flex items-center gap-2 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-bold text-orange-800 lg:col-span-3">
              <input
                type="checkbox"
                checked={proposeSupplemental}
                disabled={supplementalRequests.length === 0}
                onChange={(event) => setProposeSupplemental(event.target.checked)}
                className="h-4 w-4 rounded border-orange-300"
              />
              <span>
                Bạn có muốn đề xuất đăng ký lịch bổ sung?
                {supplementalRequests.length > 0
                  ? ` (${supplementalRequests.length} ca thiếu)`
                  : " (không có ca thiếu)"}
              </span>
            </label>
            <Input
              label="Tên bản nháp"
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              className="bg-white"
            />
            <Button
              variant="outlined"
              onClick={onSaveDraft}
              disabled={loading || !draftName.trim()}
              className="rounded-md normal-case"
            >
              {loading ? "Đang lưu..." : "Lưu nháp"}
            </Button>
            <Button
              onClick={() =>
                onPublish({
                  supplementalRequests: proposeSupplemental
                    ? supplementalRequests
                    : [],
                })
              }
              disabled={
                loading || conflicts.size > 0 ||
                (rows.length === 0 &&
                  (!proposeSupplemental || supplementalRequests.length === 0))
              }
              className="rounded-md bg-blue-700 normal-case"
            >
              {loading ? "Đang xử lý..." : rows.length ? "Công bố lịch" : "Gửi yêu cầu bổ sung"}
            </Button>
          </div>
        </div>
      </div>
      )}
    </Dialog>
  );
}
