import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@material-tailwind/react/components/Button";
import { Dialog } from "./Dialog";
import { Input } from "@material-tailwind/react/components/Input";
import { Option, Select } from "@material-tailwind/react/components/Select";
import { Spinner } from "@material-tailwind/react/components/Spinner";
import { Typography } from "@material-tailwind/react/components/Typography";
import axios from "axios";
import RoleAllocationDialog from "./RoleAllocationDialog";
import RoleTemplates from "./RoleTemplates";
import StaffingTable from "./StaffingTable";
import ScheduleAssistant from "./ScheduleAssistant";
import { QQ } from "./QQ";
import PreviewAssistant from "./PreviewAssistant";
import { applyPreview } from "../utils/previewAssistant";
import {
  DAYS_OF_WEEK, emptyPlan, incrementDemand, monthDemand, recurringConfig, setValue,
} from "../utils/shiftPlan";
import {
  describeAllocations, getMandatoryGaps, registrationWarnings, shortDate,
} from "../utils/roleAllocation";
import DraftSchedulesModal from "./DraftSchedulesModal";
import { API_URL } from "../services/api";
import {
  employeeOptionsForCell,
  isRegisteredForShift,
} from "../utils/shiftEmployees";

const blankSetup = { plan: emptyPlan, staffing: emptyPlan };
const VIEW_MODES = [
  { value: "general", label: "Theo tuần" },
  { value: "detailed", label: "Theo ngày" },
];

function authHeaders() {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatDate(value) {
  if (!value) return "-";
  return new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString(
    "vi-VN",
  );
}

function formatTime(value) {
  return value ? String(value).slice(0, 5) : "--:--";
}

function shiftMinutes(shift) {
  const [startHour = 0, startMinute = 0] = String(shift?.start_time || "00:00")
    .split(":")
    .map(Number);
  const [endHour = 0, endMinute = 0] = String(shift?.end_time || "00:00")
    .split(":")
    .map(Number);
  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end <= start) end += 24 * 60;
  return { start, end };
}

function shiftsOverlap(first, second) {
  const firstTime = shiftMinutes(first);
  const secondTime = shiftMinutes(second);
  return firstTime.start < secondTime.end && secondTime.start < firstTime.end;
}

function normalizeCount(value) {
  return Math.max(0, Number.parseInt(value, 10) || 0);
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

function PreviewDialog({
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
  loading,
  publishing,
}) {
  const [previewMode, setPreviewMode] = useState("list");
  const [missingOnly, setMissingOnly] = useState(false);
  const [proposeSupplemental, setProposeSupplemental] = useState(false);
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
        const assignedRows = rows.filter(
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
    rows,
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

    rows.forEach((row, index) => {
      rows.forEach((other, otherIndex) => {
        if (index >= otherIndex) return;
        if (Number(row.employee_id) !== Number(other.employee_id)) return;
        if (
          String(row.work_date).slice(0, 10) !==
          String(other.work_date).slice(0, 10)
        )
          return;

        const rowShift = shiftsById.get(Number(row.shift_id)) || row;
        const otherShift = shiftsById.get(Number(other.shift_id)) || other;
        const isDuplicate = Number(row.shift_id) === Number(other.shift_id);
        if (!isDuplicate && !shiftsOverlap(rowShift, otherShift)) return;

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
      });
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
    const uniqueEmployees = new Set(rows.map((row) => row.employee_id)).size;
    const uniqueDates = new Set(rows.map((row) => row.work_date)).size;
    const demand = Object.values(schedule?.assignment_details || {})
      .reduce((sum, detail) => sum + Number(detail.required), 0);
    const unfilled = missingItems.reduce((sum, item) => sum + item.missingCount, 0);
    const mandatory = missingItems.reduce((sum, item) =>
      sum + item.missingRoles.reduce((n, role) => n + role.shortfall, 0), 0);
    return {
      total: rows.length,
      employees: uniqueEmployees,
      dates: uniqueDates,
      unfilled,
      mandatory,
      fulfillment: demand ? (100 * (demand - unfilled) / demand).toFixed(1) : "100",
    };
  }, [rows, schedule, missingItems]);

  const employeeShiftStats = useMemo(() => {
    const counts = rows.reduce((map, row) => {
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
  }, [rows]);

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

  if (!schedule) return null;

  function applySuggestions(snapshot, additions) {
    const next = applyPreview(schedule, snapshot, additions);
    if (next === schedule) return;
    setSchedule(current => current === snapshot ? next : current);
    setUndo({ before: snapshot, after: next, count: additions.length });
    setMissingOnly(false);
    setShowAssistant(false);
  }

  return (
    <Dialog data-qs-dialog="panel"
      open={open}
      handler={onClose}
      size="xl"
      dismiss={{ outsidePress: false, escapeKey: false }}
      className="w-[min(96vw,1080px)] overflow-hidden rounded-md"
    >
      {showAssistant && open ? (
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
                Có thể chỉnh trực tiếp trước khi lưu hoặc công bố.
              </Typography>
            </div>
            <div className="flex items-center justify-between gap-3">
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
              QQ đã thêm {undo.count} lượt vào bản xem trước.
              <button type="button" className="font-bold underline" disabled={loading} onClick={() => {
                setSchedule(current => current === undo.after ? undo.before : current);
                setUndo(null);
              }}>Hoàn tác</button>
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3 sm:p-5">
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatBox label="Tổng ca" value={stats.total} tone="blue" />
            <StatBox label="Nhân viên" value={stats.employees} tone="green" />
            <StatBox label="Ngày có lịch" value={stats.dates} tone="slate" />
            <StatBox
              label="Đáp ứng"
              value={`${stats.fulfillment}%`}
              tone={Number(stats.fulfillment) >= 90 ? "green" : "orange"}
            />
          </div>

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
              Có {conflicts.size} dòng đang trùng nhân viên hoặc trùng giờ ca.
              Hãy kiểm tra các dòng được tô đỏ trước khi lưu/công bố.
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
              Chỉ hiển thị ca bị thiếu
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
                loading ||
                (rows.length === 0 &&
                  (!proposeSupplemental || supplementalRequests.length === 0))
              }
              className="rounded-md bg-blue-700 normal-case"
            >
              {loading ? "Đang công bố..." : "Công bố lịch"}
            </Button>
          </div>
        </div>
      </div>
      )}
    </Dialog>
  );
}

export default function AutoScheduleContent({
  onClose: closeModal,
  onGenerate,
  startAssistant,
  onAssistantExit,
  scheduleSettings,
  setup,
  setSetup,
}) {
  const now = new Date();
  const period = setup.period || `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const [year, month] = period.split("-").map(Number);
  const current = setup.months[period] || blankSetup;
  const { plan, staffing } = current;
  const [showTemplates, setShowTemplates] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  function exitAssistant() {
    setAssistantOpen(false);
    onAssistantExit();
  }

  async function acceptAssistant(target, config, generate) {
    const [targetYear, targetMonth] = target.split("-").map(Number);
    if (generate) {
      const error = await generatePreview(targetYear, targetMonth, config);
      if (error) return error;
    }
    setSetup((prev) => ({
      period: target,
      months: { ...prev.months, [period]: current, [target]: config },
    }));
    setNotice("");
    exitAssistant();
  }

  function updateSetup(changes) {
    setSetup((prev) => ({
      period,
      months: {
        ...prev.months,
        [period]: { ...(prev.months[period] || blankSetup), ...changes },
      },
    }));
  }

  function changePeriod(nextYear, nextMonth) {
    const key = `${nextYear}-${pad(nextMonth)}`;
    if (key === period) return;
    setSetup({
      period: key,
      months: {
        ...setup.months,
        [period]: current,
        [key]: setup.months[key] || recurringConfig(current),
      },
    });
    setNotice("");
  }

  const [shifts, setShifts] = useState([]);
  const [roles, setRoles] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [employeeRoles, setEmployeeRoles] = useState({});
  const [availability, setAvailability] = useState({});
  const [dataStatus, setDataStatus] = useState("loading");
  const [refreshCount, setRefreshCount] = useState(0);
  const [configMode, setConfigMode] = useState("general");
  const [generatedSchedule, setGeneratedSchedule] = useState(null);
  const [draftName, setDraftName] = useState("");
  const [roleDialog, setRoleDialog] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showDraftModal, setShowDraftModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [loadingBaseData, setLoadingBaseData] = useState(false);
  const [notice, setNotice] = useState("");

  const demand = useMemo(() => monthDemand(staffing, shifts, year, month),
    [staffing, shifts, year, month]);
  const allocations = useMemo(() => describeAllocations(shifts, demand, plan.base, plan.days, plan.weekdays),
    [shifts, demand, plan]);
  const roleConstraintCount = allocations.filter((item) => item.total > 0 || item.customCount).length;
  const allocationProblem = allocations.find((item) => item.warning);
  const coverageStatus = loadingBaseData ? "loading" : dataStatus;
  const warnings = useMemo(() => coverageStatus === "ready"
    ? registrationWarnings(allocations, plan, availability, employeeRoles) : [],
    [coverageStatus, allocations, plan, availability, employeeRoles]);

  const fetchBaseData = useCallback(async () => {
    try {
      setLoadingBaseData(true);
      const [shiftRes, roleRes, employeeRes] = await Promise.all([
        axios.get(`${API_URL}/shifts`, { headers: authHeaders() }),
        axios.get(`${API_URL}/roles`, { headers: authHeaders() }),
        axios.get(`${API_URL}/employees`, { headers: authHeaders() }),
      ]);

      const shiftList = shiftRes.data || [];
      const employeeList = employeeRes.data || [];
      setShifts(shiftList);
      setRoles(roleRes.data || []);
      setEmployees(employeeList);

    } catch (err) {
      setNotice(
        err.response?.data?.message || "Không thể tải dữ liệu cấu hình",
      );
    } finally {
      setLoadingBaseData(false);
    }
  }, []);

  useEffect(() => {
    fetchBaseData();
  }, [fetchBaseData]);

  useEffect(() => {
    const controller = new AbortController();
    const config = { headers: authHeaders(), signal: controller.signal };
    async function loadRegistrations() {
      setDataStatus("loading");
      setAvailability({});
      setEmployeeRoles({});
      const [registrations, assignments] = await Promise.allSettled([
        axios.get(`${API_URL}/schedules/availability/${month}/${year}`, config),
        axios.get(`${API_URL}/roles/employee-assignments`, config),
      ]);
      if (controller.signal.aborted) return;
      const byEmployee = {};
      for (const role of assignments.value?.data || []) {
        (byEmployee[role.employee_id] ??= []).push(role);
      }
      setEmployeeRoles(byEmployee);
      setAvailability(registrations.value?.data?.availability || {});
      setDataStatus(registrations.status === "fulfilled" && assignments.status === "fulfilled"
        ? "ready" : "error");
    }
    loadRegistrations();
    return () => controller.abort();
  }, [month, year, refreshCount]);

  const resetConfig = async () => {
    const hasConfiguredDemand = Object.values(demand)
      .some((day) => Object.values(day).some((count) => count > 0));
    if (hasConfiguredDemand || roleConstraintCount) {
      const resetOptions = {
        title: "Đặt lại cấu hình",
        message: "Xóa toàn bộ số lượng nhân sự và phân bổ vai trò hiện tại?",
        confirmText: "Đặt lại",
        cancelText: "Giữ lại",
        type: "warning",
      };
      const confirmed = window.appConfirm
        ? await window.appConfirm(resetOptions)
        : window.confirm(resetOptions.message);
      if (!confirmed) return;
    }

    updateSetup(blankSetup);
    setNotice("");
  };

  const setCount = (scope, id, value) => {
    const next = value === null ? null : normalizeCount(value);
    updateSetup({ staffing: setValue(staffing, id, scope, next) });
  };

  const generatePreview = async (year, month, { staffing, plan }) => {
    const detailed = monthDemand(staffing, shifts, year, month);
    const issue = describeAllocations(shifts, detailed, plan.base, plan.days, plan.weekdays)
      .find((item) => item.warning);
    if (issue) return issue.warning;
    const hasRequirement = Object.values(detailed).some((dayConfig) =>
      Object.values(dayConfig || {}).some((count) => Number(count) > 0),
    );

    if (!hasRequirement) {
      return "Hãy nhập số người cần xếp cho ít nhất một ca.";
    }

    const normalizedDetailed = Object.entries(detailed).reduce(
      (payload, [dateStr, dayConfig]) => {
        payload[dateStr] = {};
        Object.entries(dayConfig || {}).forEach(([shiftId, count]) => {
          payload[dateStr][Number(shiftId)] = normalizeCount(count);
        });
        return payload;
      },
      {},
    );

    const shiftsWithRequirements = shifts
      .map((shift) => {
        const counts = Object.values(normalizedDetailed)
          .map((dayConfig) => normalizeCount(dayConfig[shift.shift_id]))
          .filter((count) => count > 0);
        if (counts.length === 0) return null;
        return {
          shift_id: shift.shift_id,
          required_employees: Math.max(...counts),
        };
      })
      .filter(Boolean);

    try {
      setLoading(true);
      setNotice("");
      const response = await axios.post(
        `${API_URL}/schedules/auto-generate`,
        {
          month,
          year,
          shifts: shiftsWithRequirements,
          detailed_requirements: normalizedDetailed,
          role_requirements: plan.base,
          weekday_role_requirements: plan.weekdays,
          daily_role_requirements: plan.days,
          scheduling_settings: scheduleSettings,
        },
        { headers: authHeaders() },
      );

      const schedule = {
        ...response.data,
        month,
        year,
        generated_shifts: response.data.generated_shifts || [],
      };
      setGeneratedSchedule(schedule);
      setDraftName(`Lịch tháng ${month}/${year}`);
      setPreviewOpen(true);
    } catch (err) {
      return err.response?.data?.message || err.message || "Không thể tạo lịch";
    } finally {
      setLoading(false);
    }
  };

  const updateGeneratedShift = (index, patch) => {
    setGeneratedSchedule((current) => {
      if (!current) return current;
      const nextShifts = [...current.generated_shifts];
      nextShifts[index] = { ...nextShifts[index], ...patch };
      return { ...current, generated_shifts: nextShifts };
    });
  };

  const addGeneratedShift = (shift) => {
    setGeneratedSchedule((current) => {
      if (!current) return current;
      return {
        ...current,
        generated_shifts: [...current.generated_shifts, shift],
      };
    });
  };

  const removeGeneratedShift = (index) => {
    setGeneratedSchedule((current) => {
      if (!current) return current;
      return {
        ...current,
        generated_shifts: current.generated_shifts.filter(
          (_, itemIndex) => itemIndex !== index,
        ),
      };
    });
  };

  const generatedPayload = (status) =>
    (generatedSchedule?.generated_shifts || []).map((shift) => ({
      employee_id: shift.employee_id,
      shift_id: shift.shift_id,
      work_date: String(shift.work_date).slice(0, 10),
      role_id: shift.role_id || null,
      status,
    }));

  const handleSaveDraft = async () => {
    if (!draftName.trim()) return;

    try {
      setLoading(true);
      const response = await axios.post(
        `${API_URL}/schedules/drafts`,
        {
          name: draftName.trim(),
          month,
          year,
          shifts: generatedPayload("DRAFT"),
        },
        { headers: authHeaders() },
      );
      onGenerate?.(response.data);
      window.appPopup?.({
        type: "success",
        title: "Đã lưu bản nháp",
        message: `${draftName.trim()} đã được lưu.`,
      });
      closeModal();
    } catch (err) {
      setNotice(
        err.response?.data?.message || err.message || "Không thể lưu nháp",
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async ({ supplementalRequests = [] } = {}) => {
    const confirmed = await window.appConfirm?.({
      title: "Công bố lịch làm",
      message: `Công bố lịch tháng ${month}/${year} cho nhân viên?`,
      confirmText: "Công bố",
      cancelText: "Kiểm tra lại",
      type: "warning",
    });
    if (!confirmed) return;

    try {
      setLoading(true);
      setPublishing(true);
      await axios.post(
        `${API_URL}/schedules/publish`,
        {
          month,
          year,
          shifts: generatedPayload("PUBLISHED"),
          supplemental_requests: supplementalRequests,
        },
        { headers: authHeaders() },
      );
      onGenerate?.({ month, year });
      window.dispatchEvent(new Event("notification-count-changed"));
      window.appPopup?.({
        type: "success",
        title: "Đã công bố lịch",
        message: `Lịch tháng ${month}/${year} đã được gửi đến nhân viên.`,
      });
      closeModal();
    } catch (err) {
      setNotice(
        err.response?.data?.message || err.message || "Không thể công bố lịch",
      );
    } finally {
      setPublishing(false);
      setLoading(false);
    }
  };

  const configurationSummary = useMemo(() => {
    const entries = Object.values(demand);
    const requiredSlots = entries.reduce(
      (total, dayConfig) => total + Object.values(dayConfig || {}).reduce(
        (dayTotal, value) => dayTotal + normalizeCount(value),
        0,
      ),
      0,
    );
    const activeDays = entries.filter((dayConfig) =>
      Object.values(dayConfig || {}).some((value) => normalizeCount(value) > 0),
    ).length;

    return { activeDays, requiredSlots };
  }, [demand]);

  if ((assistantOpen || startAssistant) && shifts.length > 0 && !loadingBaseData) {
    return (
      <ScheduleAssistant period={period} setup={setup} shifts={shifts} roles={roles}
        loading={loading} onExit={exitAssistant} onAccept={acceptAssistant} />
    );
  }

  return (
    <>
      <div className="flex max-h-[88vh] flex-col overflow-hidden bg-white font-sans">
        <div className="border-b border-blue-100 bg-gradient-to-br from-blue-50 via-white to-white px-4 py-4 sm:px-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <Typography variant="h6" className="font-semibold text-slate-950">
                Tự động xếp lịch
              </Typography>
              <Typography className="mt-1 text-sm font-medium text-slate-500">
                Chọn số người cần cho từng ca, tạo lịch rồi kiểm tra trước khi
                lưu.
              </Typography>
            </div>
            <div className="flex items-center justify-between gap-3">
              <button type="button" disabled={loadingBaseData || !shifts.length || loading}
                onClick={() => setAssistantOpen(true)}
                className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-white py-1 pl-1 pr-3 text-sm font-semibold text-indigo-800 shadow-sm transition hover:border-indigo-400 hover:shadow-md disabled:opacity-50">
                <QQ size={42} /> Xếp lịch với AI
              </button>
              <button type="button" onClick={closeModal}
                className="rounded-md px-3 py-2 text-sm font-bold text-gray-800 hover:bg-red-50">
                Đóng
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-50/80 p-4 sm:p-6">
          <div className="mx-auto max-w-6xl space-y-5">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
                <div className="grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Tháng"
                      value={String(month)}
                      onChange={(value) => changePeriod(year, Number(value))}
                    >
                      {Array.from({ length: 12 }, (_, index) => (
                        <Option key={index + 1} value={String(index + 1)}>
                          Tháng {index + 1}
                        </Option>
                      ))}
                    </Select>
                    <Select
                      label="Năm"
                      value={String(year)}
                      onChange={(value) => changePeriod(Number(value), month)}
                    >
                      {Array.from({ length: 101 }, (_, i) => 2000 + i).map((item) => (
                        <Option key={item} value={String(item)}>
                          {item}
                        </Option>
                      ))}
                    </Select>
                  </div>

                  <div className="relative flex h-11 rounded-xl bg-slate-100 p-1" role="group" aria-label="Cách nhập nhu cầu">
                    <span
                      className={`absolute top-1 h-9 w-[calc(50%-4px)] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        configMode === "detailed"
                          ? "translate-x-full"
                          : "translate-x-0"
                      }`}
                    />
                    {VIEW_MODES.map((mode) => (
                      <button
                        key={mode.value}
                        type="button"
                        onClick={() => setConfigMode(mode.value)}
                        aria-pressed={configMode === mode.value}
                        className={`relative z-10 flex-1 rounded-full text-sm font-semibold transition ${
                          configMode === mode.value
                            ? "text-blue-700"
                            : "text-slate-500"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <Button
                      size="sm"
                      variant="outlined"
                      className="rounded-lg border-blue-200 px-2.5 py-1.5 text-xs normal-case text-blue-700"
                      onClick={() => updateSetup({ staffing: incrementDemand(staffing, shifts) })}
                      disabled={loadingBaseData || shifts.length === 0}
                    >
                      +1 toàn bộ
                    </Button>
                    <Button
                      size="sm"
                      variant="outlined"
                      className="rounded-lg border-slate-200 px-2.5 py-1.5 text-xs normal-case text-slate-700"
                      onClick={() => setRoleDialog({})}
                      disabled={loadingBaseData || shifts.length === 0}
                    >
                      Phân bổ vai trò{roleConstraintCount > 0 ? ` (${roleConstraintCount})` : ""}
                    </Button>
                    <Button
                      size="sm"
                      variant="outlined"
                      aria-expanded={showTemplates}
                      className="rounded-lg border-blue-200 px-2.5 py-1.5 text-xs normal-case text-blue-700"
                      onClick={() => setShowTemplates((visible) => !visible)}
                      disabled={loadingBaseData || !shifts.length}
                    >
                      Mẫu xếp lịch
                    </Button>
                    <Button
                      size="sm"
                      variant="text"
                      className="rounded-lg px-2.5 py-1.5 text-xs normal-case text-slate-500"
                      onClick={resetConfig}
                      disabled={loadingBaseData}
                    >
                      Đặt lại
                    </Button>
                  </div>
                  {showTemplates && (
                    <RoleTemplates key={period} draft={plan} staffing={staffing} demand={demand}
                      roles={roles} shifts={shifts} invalid={Boolean(allocationProblem)}
                      onLoad={(nextPlan, counts) => {
                        updateSetup({ plan: nextPlan, staffing: counts });
                        setNotice("");
                      }} />
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
                <div className="text-sm font-semibold text-slate-950">
                  Dữ liệu sẵn sàng
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-lg font-semibold">{shifts.length}</div>
                    <div className="text-xs font-bold text-slate-500">Ca</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-lg font-semibold">
                      {employees.length}
                    </div>
                    <div className="text-xs font-bold text-slate-500">NV</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-lg font-semibold">
                      {Object.keys(availability).length}
                    </div>
                    <div className="text-xs font-bold text-slate-500">Rảnh</div>
                  </div>
                  <div className="rounded-xl bg-blue-50 p-2">
                    <div className="text-lg font-semibold text-blue-800">
                      {configurationSummary.activeDays}
                    </div>
                    <div className="text-xs font-bold text-blue-600">Ngày có nhu cầu</div>
                  </div>
                  <div className="rounded-xl bg-emerald-50 p-2">
                    <div className="text-lg font-semibold text-emerald-800">
                      {configurationSummary.requiredSlots}
                    </div>
                    <div className="text-xs font-bold text-emerald-600">Vị trí cần xếp</div>
                  </div>
                </div>
              </div>
            </div>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
              <div className="border-b border-slate-200 px-4 py-4 sm:px-5">
                <Typography className="font-semibold text-slate-950">
                  {configMode === "general"
                    ? "Số người cần theo tuần"
                    : `Số người cần trong tháng ${month}/${year}`}
                </Typography>
                <p className="mt-1 text-sm text-slate-500">
                  {configMode === "general"
                    ? "Nhập mức chung cho từng ca, rồi chỉnh các thứ cần số người hoặc vai trò khác. Bấm mũi tên để dùng lại mức chung."
                    : "Chỉnh riêng một ngày trong tháng. Các chỉnh sửa vẫn được áp dụng khi bạn quay lại bảng tuần."}
                </p>
              </div>

              <div className="p-4 sm:p-5">
                {allocationProblem && (
                  <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                    {allocationProblem.warning}{" "}
                    <button type="button" className="font-semibold underline" onClick={() => setRoleDialog({
                      shiftId: allocationProblem.shift.shift_id, date: allocationProblem.invalid[0].date,
                    })}>
                      Sửa phân bổ
                    </button>
                  </div>
                )}
                {configurationSummary.activeDays > 0 && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span role="status">
                      {coverageStatus === "loading" ? "Đang kiểm tra đăng ký…"
                        : coverageStatus === "error" ? "Không đủ dữ liệu đăng ký hoặc vai trò để kiểm tra."
                        : warnings.length ? "Đã kiểm tra đăng ký theo từng ca."
                        : "Đủ người đăng ký cho từng ca và vai trò theo nhu cầu."}
                    </span>
                    <button type="button" disabled={coverageStatus === "loading"}
                      onClick={() => setRefreshCount((count) => count + 1)}
                      className="font-semibold text-blue-700 hover:underline disabled:opacity-50">
                      Cập nhật đăng ký
                    </button>
                  </div>
                )}
                {warnings.length > 0 && (
                  <details className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                    <summary className="cursor-pointer font-semibold">
                      {warnings.length} ca có thể thiếu người hoặc thiếu vai trò
                    </summary>
                    <p className="my-2 text-xs">Ước tính theo đăng ký từng ca, chưa xét trùng giờ hay giới hạn số ca. Bạn vẫn có thể tạo lịch.</p>
                    <div className="max-h-40 overflow-y-auto">
                      {warnings.map(({ shift, date, message }) => (
                        <button type="button" key={`${date}_${shift.shift_id}`}
                          onClick={() => setRoleDialog({ shiftId: shift.shift_id, date })}
                          className="block w-full border-t border-amber-200 py-2 text-left hover:underline">
                          <strong>{shortDate(date)} · {shift.shift_name}</strong> · {message}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                {notice && (
                  <div className="mb-4 rounded-md border border-orange-200 bg-orange-50 p-3 text-sm font-semibold text-orange-800">
                    {notice}
                  </div>
                )}

                {loadingBaseData ? (
                  <div className="space-y-3" aria-label="Đang tải dữ liệu xếp lịch">
                    <div className="h-11 animate-pulse rounded-xl bg-slate-100" />
                    {[1, 2, 3, 4, 5].map((row) => (
                      <div key={row} className="grid grid-cols-4 gap-3">
                        <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                        <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                        <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                        <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                      </div>
                    ))}
                  </div>
                ) : shifts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center">
                    <div className="text-sm font-semibold text-slate-800">
                      Chưa có ca làm việc để xếp lịch
                    </div>
                    <div className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                      Hãy tạo ít nhất một ca làm việc trước khi nhập nhu cầu nhân sự.
                    </div>
                  </div>
                ) : (
                  <StaffingTable detailed={configMode === "detailed"} demand={demand}
                    shifts={shifts} staffing={staffing} plan={plan}
                    onCount={setCount} onRoles={setRoleDialog} />
                )}
              </div>
            </section>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            <span>
              <strong className="text-slate-950">{configurationSummary.activeDays}</strong> ngày có nhu cầu
            </span>
            <span>
              <strong className="text-slate-950">{configurationSummary.requiredSlots}</strong> vị trí cần xếp
            </span>
          </div>
          <Button
            variant="outlined"
            className="rounded-xl normal-case"
            onClick={() => setShowDraftModal(true)}
            disabled={loading || loadingBaseData}
          >
            Xem bản nháp
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outlined"
              className="rounded-xl normal-case"
              onClick={closeModal}
              disabled={loading || loadingBaseData}
            >
              Hủy
            </Button>
            <Button
              className="rounded-xl bg-blue-700 normal-case shadow-[0_8px_18px_rgba(29,78,216,0.24)]"
              onClick={async () => {
                const error = await generatePreview(year, month, current);
                if (error) setNotice(error);
              }}
              disabled={loading || loadingBaseData || shifts.length === 0 || Boolean(allocationProblem)}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" /> Đang tạo
                </span>
              ) : (
                "Tạo lịch để kiểm tra"
              )}
            </Button>
          </div>
        </div>
      </div>

      {roleDialog && shifts.length > 0 && (
        <RoleAllocationDialog
          onClose={() => setRoleDialog(null)}
          roles={roles}
          shifts={shifts}
          demand={demand}
          plan={plan}
          initial={roleDialog}
          dataStatus={coverageStatus}
          availability={availability}
          employeeRoles={employeeRoles}
          onApply={(next) => {
            updateSetup({ plan: next });
            setRoleDialog(null);
          }}
        />
      )}

      <PreviewDialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        schedule={generatedSchedule}
        setSchedule={setGeneratedSchedule}
        employees={employees}
        shifts={shifts}
        roles={roles}
        availability={availability}
        employeeRoles={employeeRoles}
        draftName={draftName}
        setDraftName={setDraftName}
        updateShift={updateGeneratedShift}
        removeShift={removeGeneratedShift}
        addShift={addGeneratedShift}
        onSaveDraft={handleSaveDraft}
        onPublish={handlePublish}
        loading={loading}
        publishing={publishing}
      />

      <DraftSchedulesModal
        open={showDraftModal}
        onClose={() => setShowDraftModal(false)}
      />
    </>
  );
}
