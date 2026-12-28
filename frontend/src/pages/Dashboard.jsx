import { AnimatePresence } from "motion/react";
import { PopupOverlay, PopupPanel } from "../components/Popup";
import { isActiveEmployee } from "../utils/operations";
import OperationalPageHeader from "../components/OperationalPageHeader";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import {
  AdjustmentsHorizontalIcon,
  ArrowPathIcon,
  BriefcaseIcon,
  CakeIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  CheckCircleIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  TrophyIcon,
  UserGroupIcon,
  UserMinusIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { Button } from "@material-tailwind/react/components/Button";
import { Card } from "@material-tailwind/react/components/Card";
import { Checkbox } from "@material-tailwind/react/components/Checkbox";
import { Option, Select } from "@material-tailwind/react/components/Select";
import { Spinner } from "@material-tailwind/react/components/Spinner";
import { Typography } from "@material-tailwind/react/components/Typography";
import { API_URL } from "../services/api";

const today = new Date();
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
const dashboardDateLabel = new Intl.DateTimeFormat("vi-VN", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
}).format(today);
const defaultCards = [
  "totalEmployees",
  "activeEmployees",
  "totalShifts",
  "totalHours",
];
const rolePalette = [
  "#2563eb",
  "#16a34a",
  "#f97316",
  "#7c3aed",
  "#0891b2",
  "#db2777",
];
const toneClasses = {
  blue: "bg-blue-50 text-blue-700",
  green: "bg-green-50 text-green-700",
  indigo: "bg-indigo-50 text-indigo-700",
  cyan: "bg-cyan-50 text-cyan-700",
  orange: "bg-orange-50 text-orange-700",
  rose: "bg-rose-50 text-rose-700",
  slate: "bg-slate-100 text-slate-700",
  emerald: "bg-emerald-50 text-emerald-700",
};

const dashboardRequests = [
  { key: "stats", label: "thống kê lịch" },
  { key: "employees", label: "nhân viên" },
  { key: "today", label: "chấm công hôm nay" },
  { key: "attendance", label: "lịch sử chấm công" },
  { key: "roles", label: "vai trò nhân viên" },
];

function authHeaders() {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function toDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function monthRange(value) {
  const [year, month] = value.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startDate: `${year}-${String(month).padStart(2, "0")}-01`,
    endDate: `${year}-${String(month).padStart(2, "0")}-${lastDay}`,
  };
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}


function hasAttendanceTime(value) {
  const text = String(value || "").trim();
  return Boolean(text) && !text.startsWith("0000-00-00");
}

function isWorkingAttendance(record) {
  if (hasAttendanceTime(record.check_out)) return false;
  if (record.progress_status === "CHECKED_IN") return true;
  if (record.attendance_status === "LATE") return true;
  if (record.attendance_bucket === "LATE") return true;

  return (
    hasAttendanceTime(record.check_in) && record.progress_status !== "COMPLETED"
  );
}

function numberValue(value) {
  return Number(value || 0);
}

function formatNumber(value, maximumFractionDigits = 0) {
  return Number(value || 0).toLocaleString("vi-VN", { maximumFractionDigits });
}

function isUpcomingAttendance(record) {
  return (
    !record.check_in &&
    (record.attendance_bucket === "UPCOMING" ||
      record.progress_status === "UPCOMING")
  );
}

function isMissingAttendance(record) {
  return !record.check_in && !isUpcomingAttendance(record);
}

function formatBirthday(value) {
  if (!value) return "-";
  const birthdayParts = parseBirthdayParts(value);
  if (!birthdayParts) return "-";
  return `${String(birthdayParts.day).padStart(2, "0")}/${String(
    birthdayParts.month,
  ).padStart(2, "0")}`;
}

function getEmployeeBirthday(employee) {
  return (
    employee.birth_date ||
    employee.date_of_birth ||
    employee.birthday ||
    employee.dob
  );
}

function parseBirthdayParts(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      month: value.getMonth() + 1,
      day: value.getDate(),
      normalized: toDateInput(value),
    };
  }

  const text = String(value).trim();
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const localMatch = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const match = isoMatch || localMatch;
  if (match) {
    const year = Number(isoMatch ? match[1] : match[3]);
    const month = Number(match[2]);
    const day = Number(isoMatch ? match[3] : match[1]);
    const candidate = new Date(year, month - 1, day);
    const isValid =
      candidate.getFullYear() === year &&
      candidate.getMonth() === month - 1 &&
      candidate.getDate() === day;
    if (isValid) {
      return {
        month,
        day,
        normalized: `${year}-${String(month).padStart(2, "0")}-${String(
          day,
        ).padStart(2, "0")}`,
      };
    }
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    month: parsed.getMonth() + 1,
    day: parsed.getDate(),
    normalized: toDateInput(parsed),
  };
}

function getUpcomingBirthdays(employees) {
  const now = new Date();
  const startDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  const birthdayInYear = (year, month, day) => {
    const candidate = new Date(year, month - 1, day);
    if (candidate.getMonth() === month - 1 && candidate.getDate() === day) {
      return candidate;
    }

    // Nhân viên sinh ngày 29/02 được tính vào 28/02 ở năm không nhuận.
    return new Date(year, 1, 28);
  };

  return employees
    .filter(isActiveEmployee)
    .map((employee) => {
      const birthday = getEmployeeBirthday(employee);
      const birthdayParts = parseBirthdayParts(birthday);
      if (!birthdayParts) return null;

      let nextBirthday = birthdayInYear(
        now.getFullYear(),
        birthdayParts.month,
        birthdayParts.day,
      );
      let birthdayDay = Date.UTC(
        nextBirthday.getFullYear(),
        nextBirthday.getMonth(),
        nextBirthday.getDate(),
      );
      if (birthdayDay < startDay) {
        nextBirthday = birthdayInYear(
          now.getFullYear() + 1,
          birthdayParts.month,
          birthdayParts.day,
        );
        birthdayDay = Date.UTC(
          nextBirthday.getFullYear(),
          nextBirthday.getMonth(),
          nextBirthday.getDate(),
        );
      }

      const daysLeft = Math.round((birthdayDay - startDay) / 86400000);
      return {
        ...employee,
        birthday: birthdayParts.normalized,
        nextBirthday,
        daysLeft,
      };
    })
    .filter(Boolean)
    .filter((employee) => employee.daysLeft >= 0 && employee.daysLeft <= 40)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

function getEmployeeName(record, employeesById) {
  return (
    record.employee_name ||
    employeesById.get(Number(record.employee_id))?.name ||
    "Không rõ"
  );
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function buildEmptyTrend(dateMode, dateParams) {
  if (dateMode === "month" || dateMode === "custom") {
    const start = new Date(`${dateParams.startDate}T00:00:00`);
    const end = new Date(`${dateParams.endDate}T00:00:00`);

    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      const days = Math.max(1, Math.round((end - start) / 86400000) + 1);
      const step = Math.max(1, Math.ceil(days / 8));
      const buckets = [];

      for (let index = 0; index < days && buckets.length < 8; index += step) {
        const date = addDays(start, index);
        buckets.push({
          label: toDateInput(date).slice(5),
          shifts: 0,
          completed: 0,
          late: 0,
          leave: 0,
          missing: 0,
        });
      }

      return buckets;
    }
  }

  return [
    {
      label: "Không có ca",
      shifts: 0,
      completed: 0,
      late: 0,
      leave: 0,
      missing: 0,
    },
  ];
}

function buildTrend(
  records,
  stats,
  selectedEmployee,
  employeesById,
  dateMode,
  dateParams,
) {
  if (records.length > 0 && (dateMode === "month" || dateMode === "custom")) {
    const grouped = new Map();

    records.forEach((record) => {
      const key = String(record.work_date || "").slice(0, 10) || "Chưa rõ";
      const current = grouped.get(key) || {
        label: key.slice(5),
        shifts: 0,
        completed: 0,
        late: 0,
        leave: 0,
        missing: 0,
      };
      current.shifts += 1;

      if (record.check_in) current.completed += 1;
      if (isMissingAttendance(record)) current.missing += 1;
      if (record.attendance_status === "LATE") current.late += 1;

      grouped.set(key, current);
    });

    return [...grouped.entries()]
      .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
      .map(([, value]) => value)
      .slice(-8);
  }

  if (records.length > 0) {
    const grouped = new Map();

    records.forEach((record) => {
      const key = String(record.work_date || "").slice(0, 7) || "Chưa rõ";
      const current = grouped.get(key) || {
        label: key,
        shifts: 0,
        completed: 0,
        late: 0,
        leave: 0,
        missing: 0,
      };
      current.shifts += 1;

      if (record.check_in) current.completed += 1;
      if (isMissingAttendance(record)) current.missing += 1;
      if (record.attendance_status === "LATE") current.late += 1;

      grouped.set(key, current);
    });

    return [...grouped.values()]
      .sort((a, b) => a.label.localeCompare(b.label))
      .slice(-8);
  }

  if (stats.length === 0 && (dateMode === "month" || dateMode === "custom")) {
    return buildEmptyTrend(dateMode, dateParams);
  }

  if (stats.length === 0) {
    return [
      {
        label: "Không có ca",
        shifts: 0,
        completed: 0,
        late: 0,
        leave: 0,
        missing: 0,
      },
    ];
  }

  if (selectedEmployee !== "all") {
    const employee = stats.find(
      (item) => String(item.employee_id) === selectedEmployee,
    );
    if (!employee) {
      return [
        {
          label: "Không có ca",
          shifts: 0,
          completed: 0,
          late: 0,
          leave: 0,
          missing: 0,
        },
      ];
    }
    return [
      {
        label: "Theo lọc",
        shifts: numberValue(employee.total_shifts),
        completed: numberValue(employee.total_shifts),
        late: 0,
        leave: 0,
        missing: 0,
      },
    ];
  }

  return stats.slice(0, 8).map((employee) => ({
    label: getEmployeeName(employee, employeesById),
    shifts: numberValue(employee.total_shifts),
    completed: numberValue(employee.total_shifts),
    late: 0,
    leave: 0,
    missing: 0,
  }));
}

function LineChart({ data, visibleSeries }) {
  const width = 720;
  const height = 260;
  const padding = { top: 24, right: 28, bottom: 46, left: 42 };
  const maxValue = Math.max(
    1,
    ...data.flatMap((item) =>
      [...visibleSeries].map((series) => item[series] || 0),
    ),
  );
  const xStep =
    data.length > 1
      ? (width - padding.left - padding.right) / (data.length - 1)
      : 0;
  const y = (value) =>
    height -
    padding.bottom -
    (value / maxValue) * (height - padding.top - padding.bottom);
  const x = (index) => padding.left + index * xStep;
  const path = (key) =>
    data
      .map(
        (item, index) =>
          `${index === 0 ? "M" : "L"} ${x(index)} ${y(item[key])}`,
      )
      .join(" ");

  if (data.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center rounded-md border border-dashed border-gray-200 bg-gray-50 px-2 text-center text-sm font-medium text-gray-500 sm:h-64 sm:text-sm">
        Chưa có dữ liệu để vẽ biểu đồ
      </div>
    );
  }

  return (
    <div className="qs-list">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[120px] min-w-[340px] w-full sm:h-[260px] sm:min-w-[620px]"
      >
        <defs>
          <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const value = maxValue * tick;
          const lineY = y(value);
          return (
            <g key={tick}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={lineY}
                y2={lineY}
                stroke="var(--qs-grid-line)"
              />
              <text
                x={padding.left - 12}
                y={lineY + 4}
                textAnchor="end"
                className="fill-gray-400 text-[11px]"
              >
                {Math.round(value)}
              </text>
            </g>
          );
        })}
        {visibleSeries.has("shifts") && (
          <>
            <path
              d={`${path("shifts")} L ${x(data.length - 1)} ${height - padding.bottom} L ${padding.left} ${height - padding.bottom} Z`}
              fill="url(#chartFill)"
            />
            <path d={path("shifts")} fill="none" stroke="#2563eb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {visibleSeries.has("completed") && (
          <path d={path("completed")} fill="none" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {visibleSeries.has("late") && (
          <path d={path("late")} fill="none" stroke="#f97316" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {visibleSeries.has("leave") && (
          <path d={path("leave")} fill="none" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {visibleSeries.has("missing") && (
          <path d={path("missing")} fill="none" stroke="var(--qs-chart-ink)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {data.map((item, index) => (
          <g key={`${item.label}-${index}`}>
            {visibleSeries.has("shifts") && <circle cx={x(index)} cy={y(item.shifts)} r="4" fill="#2563eb" />}
            {visibleSeries.has("completed") && <circle cx={x(index)} cy={y(item.completed)} r="3.5" fill="#16a34a" />}
            {visibleSeries.has("late") && <circle cx={x(index)} cy={y(item.late)} r="3.5" fill="#f97316" />}
            {visibleSeries.has("leave") && <circle cx={x(index)} cy={y(item.leave)} r="3.5" fill="#dc2626" />}
            {visibleSeries.has("missing") && <circle cx={x(index)} cy={y(item.missing)} r="3.5" fill="var(--qs-chart-ink)" />}
            <text
              x={x(index)}
              y={height - 18}
              textAnchor="middle"
              className="fill-gray-500 text-[11px]"
            >
              {item.label.length > 10
                ? `${item.label.slice(0, 10)}...`
                : item.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function DonutChart({ data }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);

  if (total === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-gray-200 bg-gray-50 text-sm font-medium text-gray-500">
        Chưa có dữ liệu vai trò
      </div>
    );
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[180px_1fr] sm:items-center">
      <svg viewBox="0 0 120 120" className="mx-auto h-44 w-44 -rotate-90">
        <circle
          cx="60"
          cy="60"
          r="42"
          fill="none"
          stroke="var(--qs-grid-line)"
          strokeWidth="18"
        />
        {data.map((item, index) => {
          const dash = (item.value / total) * 263.89;
          const segmentOffset =
            25 +
            data
              .slice(0, index)
              .reduce(
                (sum, previous) => sum + (previous.value / total) * 263.89,
                0,
              );

          return (
            <circle
              key={item.name}
              cx="60"
              cy="60"
              r="42"
              fill="none"
              stroke={item.color}
              strokeWidth="18"
              strokeDasharray={`${dash} ${263.89 - dash}`}
              strokeDashoffset={-segmentOffset}
              strokeLinecap="round"
            />
          );
        })}
        <text
          x="60"
          y="57"
          textAnchor="middle"
          className="rotate-90 origin-center fill-gray-900 text-[18px] font-bold"
        >
          {total}
        </text>
        <text
          x="60"
          y="75"
          textAnchor="middle"
          className="rotate-90 origin-center fill-gray-500 text-[8px]"
        >
          vai trò
        </text>
      </svg>
      <div className="space-y-3">
        {data.map((item) => (
          <div
            key={item.name}
            className="flex items-center justify-between gap-3"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              <span className="truncate text-sm font-medium text-gray-700">
                {item.name}
              </span>
            </div>
            <span className="text-sm font-bold text-gray-900">
              {item.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardErrorPopup({ message, onClose, onRetry }) {

  return (
    <AnimatePresence>
      {message && (
        <PopupOverlay className="qs-overlay fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/35 p-4 backdrop-blur-sm sm:items-center">
          <PopupPanel className="w-full max-w-md overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl shadow-slate-950/20">
            <div className="flex items-start gap-4 p-5">
              <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-indigo-50">
                <div className="absolute h-12 w-12 rounded-full border border-indigo-100" />
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
              </div>
              <div className="min-w-0 flex-1">
                <Typography className="text-base font-bold text-slate-950">
                  Đang gặp sự cố kết nối!!
                </Typography>
                <Typography className="mt-1 text-sm font-medium leading-6 text-slate-600">
                  {message}
                </Typography>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng thông báo"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 p-4 sm:flex-row sm:justify-end">
              <Button
                variant="outlined"
                size="sm"
                onClick={onClose}
                className="rounded-md border-slate-300 normal-case text-slate-700"
              >
                Đóng
              </Button>
              <Button
                size="sm"
                onClick={onRetry}
                className="flex items-center justify-center gap-2 rounded-md bg-slate-950 normal-case shadow-none hover:shadow-none"
              >
                <ArrowPathIcon className="h-4 w-4" />
                Thử lại
              </Button>
            </div>
          </PopupPanel>
        </PopupOverlay>
      )}
    </AnimatePresence>
  );
}

export default function Dashboard() {
  const [stats, setStats] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [todayAttendance, setTodayAttendance] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [roleAssignments, setRoleAssignments] = useState([]);
  const [selectedEmployee, setSelectedEmployee] = useState("all");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeePickerOpen, setEmployeePickerOpen] = useState(false);
  const [dateMode, setDateMode] = useState("month");
  const [month, setMonth] = useState(currentMonth);
  const [customRange, setCustomRange] = useState({
    startDate: toDateInput(new Date(today.getFullYear(), today.getMonth(), 1)),
    endDate: toDateInput(today),
  });
  const [selectedCards, setSelectedCards] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("dashboardCards")) || defaultCards;
    } catch {
      return defaultCards;
    }
  });
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [draftCards, setDraftCards] = useState(selectedCards);
  const [visibleSeries, setVisibleSeries] = useState(
    () => new Set(["shifts", "completed", "late", "leave", "missing"]),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const dateParams = useMemo(() => {
    if (dateMode === "month") return monthRange(month);
    if (dateMode === "custom") return customRange;
    return {};
  }, [customRange, dateMode, month]);

  const pendingAttendance = useRef(null);
  const loadToday = useCallback(() => {
    if (!pendingAttendance.current) {
      pendingAttendance.current = axios.get(`${API_URL}/attendance/today`, {
        headers: authHeaders(),
      }).finally(() => { pendingAttendance.current = null; });
    }
    return pendingAttendance.current;
  }, []);

  const pendingDashboard = useRef(null);
  const lastRefresh = useRef(null);
  const fetchDashboard = useCallback(async ({ filterChange = false } = {}) => {
    pendingDashboard.current?.abort();
    const controller = new AbortController();
    pendingDashboard.current = controller;
    const { signal } = controller;
    // Filter changes only affect history and date-based stats. Manual refresh always reloads all.
    const previous = lastRefresh.current;
    const reuse = filterChange && previous && Date.now() - previous.time < 30000;
    const reuseStats = reuse && previous.dateParams === dateParams;
    try {
      setLoading(true);
      setError("");

      const headers = authHeaders();
      const statsParams = { ...dateParams };
      const attendanceParams = { ...dateParams };

      if (selectedEmployee !== "all") {
        attendanceParams.employee_id = selectedEmployee;
      }

      const results = await Promise.allSettled([
        reuseStats ? null : axios.get(`${API_URL}/schedules/stats`, {
          params: statsParams,
          headers, signal,
        }),
        reuse ? null : axios.get(`${API_URL}/employees?compact=1`, { headers, signal }),
        reuse ? null : loadToday(),
        axios.get(`${API_URL}/attendance/history`, {
          params: attendanceParams,
          headers, signal,
        }),
        reuse ? null : axios.get(`${API_URL}/roles/employee-assignments`, { headers, signal }),
      ]);
      if (signal.aborted) return;

      const failedRequests = results
        .map((result, index) =>
          result.status === "rejected"
            ? {
                ...dashboardRequests[index],
                message:
                  result.reason?.response?.data?.message ||
                  result.reason?.response?.data?.error ||
                  result.reason?.message,
              }
            : null,
        )
        .filter(Boolean);

      if (failedRequests.length) {
        setError(
          `Không thể tải ${failedRequests
            .map((item) => item.label)
            .join(", ")}${
            failedRequests[0].message ? `: ${failedRequests[0].message}` : ""
          }`,
        );
      }

      const [statsRes, employeesRes, todayRes, attendanceRes, rolesRes] =
        results.map((result) =>
          result.status === "fulfilled" ? result.value : null,
        );

      lastRefresh.current = failedRequests.length ? null : {
        dateParams, time: reuse ? previous.time : Date.now(),
      };
      if (!reuseStats) setStats(statsRes?.data?.stats || []);
      if (!reuse) {
        setEmployees(employeesRes?.data || []);
        setTodayAttendance(todayRes?.data || []);
        setRoleAssignments(rolesRes?.data || []);
      }
      setAttendanceRecords(attendanceRes?.data?.records || []);
    } catch (err) {
      if (signal.aborted) return;
      lastRefresh.current = null;
      setError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Không thể tải dữ liệu tổng quan",
      );
      setStats([]);
      setAttendanceRecords([]);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [dateParams, selectedEmployee, loadToday]);

  const fetchTodayAttendance = useCallback(async () => {
    try {
      const res = await loadToday();
      setTodayAttendance(res.data || []);
    } catch (err) {
      console.error("[Dashboard] today attendance:", err);
    }
  }, [loadToday]);

  useEffect(() => {
    fetchDashboard({ filterChange: true });
    return () => pendingDashboard.current?.abort();
  }, [fetchDashboard]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (!document.hidden) fetchTodayAttendance();
    }, 30000);
    window.addEventListener("notification-count-changed", fetchTodayAttendance);
    window.addEventListener("attendance-changed", fetchTodayAttendance);
    window.addEventListener("focus", fetchTodayAttendance);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener(
        "notification-count-changed",
        fetchTodayAttendance,
      );
      window.removeEventListener("attendance-changed", fetchTodayAttendance);
      window.removeEventListener("focus", fetchTodayAttendance);
    };
  }, [fetchTodayAttendance]);

  const employeesById = useMemo(
    () =>
      new Map(
        employees.map((employee) => [Number(employee.employee_id), employee]),
      ),
    [employees],
  );

  const visibleStats = useMemo(() => {
    if (selectedEmployee === "all") return stats;
    return stats.filter(
      (employee) => String(employee.employee_id) === selectedEmployee,
    );
  }, [selectedEmployee, stats]);

  const totals = useMemo(() => {
    const totalShifts = visibleStats.reduce(
      (sum, item) => sum + numberValue(item.total_shifts),
      0,
    );
    const totalHours = visibleStats.reduce(
      (sum, item) => sum + numberValue(item.total_hours),
      0,
    );
    const lateCount = attendanceRecords.filter(
      (record) => record.attendance_status === "LATE",
    ).length;
    const missingCount = attendanceRecords.filter(isMissingAttendance).length;
    const upcomingCount = attendanceRecords.filter(isUpcomingAttendance).length;
    const completedCount = attendanceRecords.filter(
      (record) => record.check_in,
    ).length;
    const todayLate = todayAttendance.filter(
      (record) => record.attendance_status === "LATE",
    ).length;
    const todayMissing = todayAttendance.filter(isMissingAttendance).length;
    const todayUpcoming = todayAttendance.filter(isUpcomingAttendance).length;
    const activeEmployees = employees.filter(isActiveEmployee).length;
    const workingEmployeeIds = new Set(
      todayAttendance
        .filter(isWorkingAttendance)
        .map((record) => Number(record.employee_id))
        .filter(Boolean),
    );
    const workingShifts = todayAttendance.filter(isWorkingAttendance).length;

    return {
      totalEmployees: employees.length,
      activeEmployees,
      workingEmployees: workingEmployeeIds.size,
      workingShifts,
      totalShifts,
      totalHours,
      lateCount,
      missingCount,
      upcomingCount,
      completedCount,
      todayLate,
      todayMissing,
      todayUpcoming,
      leaveToday: 0,
      avgShifts: visibleStats.length ? totalShifts / visibleStats.length : 0,
      onTimeRate: attendanceRecords.length
        ? ((attendanceRecords.length -
            lateCount -
            missingCount -
            upcomingCount) /
            attendanceRecords.length) *
          100
        : 0,
    };
  }, [attendanceRecords, employees, todayAttendance, visibleStats]);

  const metricCards = useMemo(
    () => ({
      totalEmployees: {
        label: "Tổng nhân viên",
        value: formatNumber(totals.totalEmployees),
        detail: `${formatNumber(totals.workingEmployees)} đang trong ca`,
        icon: UserGroupIcon,
        tone: "blue",
      },
      activeEmployees: {
        label: "Nhân viên đang làm việc",
        value: formatNumber(totals.workingEmployees),
        detail: `${formatNumber(totals.workingShifts)} ca đang mở`,
        icon: CheckCircleIcon,
        tone: "green",
      },
      totalShifts: {
        label: "Tổng ca làm",
        value: formatNumber(totals.totalShifts),
        detail: dateMode === "all" ? "Tất cả thời gian" : "Theo bộ lọc",
        icon: CalendarDaysIcon,
        tone: "indigo",
      },
      totalHours: {
        label: "Tổng giờ làm",
        value: `${formatNumber(totals.totalHours, 1)}h`,
        detail: `${formatNumber(totals.avgShifts, 1)} ca/người`,
        icon: ClockIcon,
        tone: "cyan",
      },
      todayLate: {
        label: "Nhân viên đi trễ hôm nay",
        value: formatNumber(totals.todayLate),
        detail: `${formatNumber(todayAttendance.length)} ca hôm nay`,
        icon: ChartBarIcon,
        tone: "orange",
      },
      leaveToday: {
        label: "Nhân viên xin nghỉ hôm nay",
        value: formatNumber(totals.leaveToday),
        detail: "Chờ dữ liệu nghỉ phép",
        icon: UserMinusIcon,
        tone: "rose",
      },
      todayMissing: {
        label: "Nhân viên chưa chấm công",
        value: formatNumber(totals.todayMissing),
        detail: `${formatNumber(totals.todayUpcoming)} ca chưa làm`,
        icon: BriefcaseIcon,
        tone: "slate",
      },
      onTimeRate: {
        label: "Tỷ lệ đúng giờ",
        value: `${formatNumber(totals.onTimeRate, 1)}%`,
        detail: "Theo bộ lọc năng suất",
        icon: TrophyIcon,
        tone: "emerald",
      },
    }),
    [dateMode, todayAttendance.length, totals],
  );

  const trendData = useMemo(
    () =>
      buildTrend(
        attendanceRecords,
        visibleStats,
        selectedEmployee,
        employeesById,
        dateMode,
        dateParams,
      ),
    [
      attendanceRecords,
      dateMode,
      dateParams,
      employeesById,
      selectedEmployee,
      visibleStats,
    ],
  );

  const ranking = useMemo(() => {
    const attendanceByEmployee = attendanceRecords.reduce((map, record) => {
      const key = Number(record.employee_id);
      const current = map.get(key) || { late: 0, missing: 0 };
      if (record.attendance_status === "LATE") current.late += 1;
      if (isMissingAttendance(record)) current.missing += 1;
      map.set(key, current);
      return map;
    }, new Map());

    return stats
      .map((employee) => {
        const attendance = attendanceByEmployee.get(
          Number(employee.employee_id),
        ) || { late: 0, missing: 0 };
        const score =
          numberValue(employee.total_shifts) * 4 +
          numberValue(employee.total_hours) -
          attendance.late * 8 -
          attendance.missing * 5;
        return {
          ...employee,
          late: attendance.late,
          missing: attendance.missing,
          score,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }, [attendanceRecords, stats]);

  const roleData = useMemo(() => {
    const map = new Map();

    roleAssignments.forEach((role) => {
      const current = map.get(role.role_name) || {
        name: role.role_name,
        value: 0,
        color: role.color || rolePalette[map.size % rolePalette.length],
      };
      current.value += 1;
      map.set(role.role_name, current);
    });

    return [...map.values()].sort((a, b) => b.value - a.value);
  }, [roleAssignments]);

  const birthdays = useMemo(() => getUpcomingBirthdays(employees), [employees]);
  const selectedEmployeeLabel =
    selectedEmployee === "all"
      ? "Toàn bộ nhân viên"
      : employeesById.get(Number(selectedEmployee))?.name || "Nhân viên";

  const filteredEmployees = useMemo(() => {
    const keyword = normalizeText(employeeSearch);
    if (!keyword) return employees;
    return employees.filter((employee) =>
      [
        employee.name,
        employee.email,
        employee.phone,
        `NV-${employee.employee_id}`,
      ].some((value) => normalizeText(value).includes(keyword)),
    );
  }, [employeeSearch, employees]);

  const saveCards = () => {
    const nextCards = draftCards.slice(0, 4);
    setSelectedCards(nextCards);
    localStorage.setItem("dashboardCards", JSON.stringify(nextCards));
    setCardModalOpen(false);
  };

  const toggleDraftCard = (key) => {
    setDraftCards((current) => {
      if (current.includes(key)) return current.filter((item) => item !== key);
      if (current.length >= 4) return current;
      return [...current, key];
    });
  };

  const toggleSeries = (series) => {
    setVisibleSeries((current) => {
      const next = new Set(current);
      if (next.has(series)) {
        if (next.size > 1) next.delete(series);
      } else {
        next.add(series);
      }
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 pb-8">
      <OperationalPageHeader title="Tổng quan" actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setDraftCards(selectedCards);
                setCardModalOpen(true);
              }}
              className="flex h-11 items-center gap-2 rounded-lg border-slate-300 bg-white normal-case text-slate-700 shadow-none transition hover:border-indigo-300 hover:bg-indigo-50"
            >
              <AdjustmentsHorizontalIcon className="h-4 w-4" />
              Chọn chỉ số
            </Button>
            <Button
              size="sm"
              onClick={fetchDashboard}
              disabled={loading}
              aria-label="Làm mới dữ liệu"
              title="Làm mới dữ liệu"
              className="flex h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 normal-case text-white shadow-none transition hover:bg-indigo-700 hover:shadow-none disabled:opacity-60"
            >
              <ArrowPathIcon
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? "Đang cập nhật" : "Làm mới"}</span>
            </Button>
        </div>
      } />
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-sm font-medium text-slate-500">{dashboardDateLabel}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium text-slate-600" aria-live="polite">
            {loading ? (
              <span className="inline-flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" />Đang đồng bộ dữ liệu</span>
            ) : totals.todayMissing > 0 ? (
              <span className="inline-flex items-center gap-2 text-amber-800"><span className="h-2 w-2 rounded-full bg-amber-500" />{formatNumber(totals.todayMissing)} ca chưa chấm công</span>
            ) : (
              <span className="inline-flex items-center gap-2 text-emerald-800"><span className="h-2 w-2 rounded-full bg-emerald-500" />Chấm công hôm nay đang ổn định</span>
            )}
            <span>{formatNumber(totals.workingEmployees)} nhân viên đang trong ca</span>
          </div>
      </section>

      <DashboardErrorPopup
        message={error}
        onClose={() => setError("")}
        onRetry={fetchDashboard}
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Các chỉ số chính">
        {selectedCards.slice(0, 4).map((key) => {
          const card = metricCards[key];
          const Icon = card.icon;
          return (
            <Card
              key={key}
              className="group overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-900/5 transition duration-200 hover:border-indigo-200 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Typography className="truncate text-sm font-semibold text-slate-500">
                    {card.label}
                  </Typography>
                  <div className="mt-3 font-mono text-3xl font-bold tracking-tight text-slate-950">
                    {card.value}
                  </div>
                  <Typography className="mt-2 text-xs font-medium text-slate-500">
                    {card.detail}
                  </Typography>
                </div>
                <div
                  className={`rounded-xl p-3 transition duration-200 group-hover:scale-105 ${toneClasses[card.tone]}`}
                >
                  <Icon className="h-6 w-6" />
                </div>
              </div>
            </Card>
          );
        })}
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
          <div>
            <Typography
              variant="h6"
              className="text-sm font-bold text-gray-950 sm:text-lg"
            >
              Năng suất nhân viên
            </Typography>
            <Typography className="mt-0.5 text-xs text-gray-500 sm:text-xs">
              Chạm vào từng chỉ số để bật hoặc tắt đường trên biểu đồ.
            </Typography>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setEmployeePickerOpen((open) => !open)}
                className="flex h-11 w-full items-center justify-between rounded-md border border-gray-300 bg-white px-2 text-left text-sm font-medium text-gray-900 outline-none transition hover:border-blue-500 focus:border-blue-600 sm:h-10 sm:px-3 sm:text-sm"
              >
                <span className="min-w-0 flex-1 truncate">
                  {selectedEmployeeLabel}
                </span>
                <UserGroupIcon className="h-3.5 w-3.5 shrink-0 text-gray-400 sm:h-5 sm:w-5" />
              </button>
              {employeePickerOpen && (
                <div className="absolute left-0 top-12 z-40 w-full rounded-md border border-gray-200 bg-white p-2 shadow-xl">
                  <div className="relative mb-2">
                    <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                      value={employeeSearch}
                      onChange={(event) =>
                        setEmployeeSearch(event.target.value)
                      }
                      placeholder="Tìm nhân viên..."
                      className="h-9 w-full rounded-md border border-gray-200 bg-white pl-9 pr-3 text-sm font-medium text-gray-900 outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEmployee("all");
                        setEmployeePickerOpen(false);
                        setEmployeeSearch("");
                      }}
                      className={`w-full rounded-md px-3 py-2 text-left text-sm font-bold transition ${
                        selectedEmployee === "all"
                          ? "bg-blue-50 text-blue-700"
                          : "text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      Tất cả nhân viên
                    </button>
                    {filteredEmployees.map((employee) => (
                      <button
                        key={employee.employee_id}
                        type="button"
                        onClick={() => {
                          setSelectedEmployee(String(employee.employee_id));
                          setEmployeePickerOpen(false);
                          setEmployeeSearch("");
                        }}
                        className={`w-full rounded-md px-3 py-2 text-left transition ${
                          String(employee.employee_id) === selectedEmployee
                            ? "bg-blue-50 text-blue-700"
                            : "text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        <div className="truncate text-sm font-bold">
                          {employee.name}
                        </div>
                        <div className="truncate text-xs font-medium text-gray-500">
                          {employee.email ||
                            employee.phone ||
                            `NV-${employee.employee_id}`}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Select
              label="Thời gian"
              value={dateMode}
              onChange={(value) => setDateMode(value || "all")}
            >
              <Option value="all">Tất cả</Option>
              <Option value="month">Theo tháng</Option>
              <Option value="custom">Tùy chỉnh</Option>
            </Select>
            {dateMode === "month" && (
              <input
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                className="h-11 min-w-0 rounded-lg border border-gray-300 px-2 text-sm font-medium text-gray-800 outline-none focus:border-blue-600 sm:h-10 sm:px-3 sm:text-sm"
              />
            )}
            {dateMode === "custom" && (
              <>
                <input
                  type="date"
                  value={customRange.startDate}
                  onChange={(event) =>
                    setCustomRange((prev) => ({
                      ...prev,
                      startDate: event.target.value,
                    }))
                  }
                  className="h-11 min-w-0 rounded-lg border border-gray-300 px-2 text-sm font-medium text-gray-800 outline-none focus:border-blue-600 sm:h-10 sm:px-3 sm:text-sm"
                />
                <input
                  type="date"
                  value={customRange.endDate}
                  onChange={(event) =>
                    setCustomRange((prev) => ({
                      ...prev,
                      endDate: event.target.value,
                    }))
                  }
                  className="h-11 min-w-0 rounded-lg border border-gray-300 px-2 text-sm font-medium text-gray-800 outline-none focus:border-blue-600 sm:h-10 sm:px-3 sm:text-sm"
                />
              </>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-semibold text-gray-600 sm:mt-4 sm:gap-2 sm:text-xs">
            <span className="rounded-md bg-gray-100 px-1 py-0.5 sm:px-3 sm:py-2">
              {selectedEmployeeLabel}
            </span>
            <button
              type="button"
              aria-pressed={visibleSeries.has("shifts")}
              onClick={() => toggleSeries("shifts")}
              className={`rounded-md bg-blue-50 px-1 py-0.5 text-blue-700 transition sm:px-3 sm:py-2 ${visibleSeries.has("shifts") ? "ring-1 ring-blue-200" : "opacity-40 grayscale"}`}
            >
              Tổng số ca: {formatNumber(totals.totalShifts)}
            </button>
            <button
              type="button"
              aria-pressed={visibleSeries.has("late")}
              onClick={() => toggleSeries("late")}
              className={`rounded-md bg-orange-50 px-1 py-0.5 text-orange-700 transition sm:px-3 sm:py-2 ${visibleSeries.has("late") ? "ring-1 ring-orange-200" : "opacity-40 grayscale"}`}
            >
              Số lần trễ: {formatNumber(totals.lateCount)}
            </button>
            <button
              type="button"
              aria-pressed={visibleSeries.has("leave")}
              onClick={() => toggleSeries("leave")}
              className={`rounded-md bg-red-50 px-1 py-0.5 text-red-700 transition sm:px-3 sm:py-2 ${visibleSeries.has("leave") ? "ring-1 ring-red-200" : "opacity-40 grayscale"}`}
            >
              Nghỉ phép: {formatNumber(totals.leaveToday)}
            </button>
            <button
              type="button"
              aria-pressed={visibleSeries.has("completed")}
              onClick={() => toggleSeries("completed")}
              className={`rounded-md bg-green-50 px-1 py-0.5 text-green-700 transition sm:px-3 sm:py-2 ${visibleSeries.has("completed") ? "ring-1 ring-green-200" : "opacity-40 grayscale"}`}
            >
              Ca đã làm: {formatNumber(totals.completedCount)}
            </button>
            <button
              type="button"
              aria-pressed={visibleSeries.has("missing")}
              onClick={() => toggleSeries("missing")}
              className={`rounded-md bg-[var(--qs-missing-background)] px-1 py-0.5 text-white transition sm:px-3 sm:py-2 ${visibleSeries.has("missing") ? "ring-1 ring-slate-400" : "opacity-35"}`}
            >
              Chưa chấm công: {formatNumber(totals.missingCount)}
            </button>
            <span className="rounded-md bg-blue-50 px-1 py-0.5 text-blue-700 sm:px-3 sm:py-2">
              Chưa làm: {formatNumber(totals.upcomingCount)}
            </span>
          </div>

          <div className="mt-1.5 sm:mt-5">
            {loading ? (
              <div className="flex h-28 items-center justify-center sm:h-64">
                <Spinner className="h-6 w-6 text-blue-600 sm:h-8 sm:w-8" />
              </div>
            ) : (
              <LineChart data={trendData} visibleSeries={visibleSeries} />
            )}
          </div>

          <div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 text-xs font-semibold text-gray-500 sm:mt-3 sm:gap-4 sm:text-xs">
            <span className={`flex items-center gap-2 ${visibleSeries.has("shifts") ? "" : "opacity-35"}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
              Tổng ca
            </span>
            <span className={`flex items-center gap-2 ${visibleSeries.has("completed") ? "" : "opacity-35"}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-green-600" />
              Ca đã làm
            </span>
            <span className={`flex items-center gap-2 ${visibleSeries.has("late") ? "" : "opacity-35"}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
              Đi trễ
            </span>
            <span className={`flex items-center gap-2 ${visibleSeries.has("leave") ? "" : "opacity-35"}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
              Nghỉ phép
            </span>
            <span className={`flex items-center gap-2 ${visibleSeries.has("missing") ? "" : "opacity-35"}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--qs-missing-background)]" />
              Chưa chấm công
            </span>
          </div>
        </Card>

        <Card className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <div>
              <Typography
                variant="h6"
                className="text-xs font-bold text-gray-950 sm:text-lg"
              >
                Ranking siêng năng
              </Typography>
              <Typography className="text-xs text-gray-500 sm:text-sm">
                Nhiều ca, nhiều giờ, ít trễ.
              </Typography>
            </div>
            <TrophyIcon className="h-3.5 w-3.5 text-amber-500 sm:h-6 sm:w-6" />
          </div>
          <div className="qs-list mt-1.5 space-y-1 sm:mt-5 sm:space-y-3">
            {ranking.length === 0 ? (
              <div className="rounded-md border border-dashed border-gray-200 bg-gray-50 p-6 text-center text-sm font-medium text-gray-500">
                Chưa có dữ liệu xếp hạng
              </div>
            ) : (
              ranking.map((employee, index) => (
                <div
                  key={employee.employee_id}
                  className="flex items-center gap-1 rounded-md border border-gray-100 bg-gray-50 px-1.5 py-1 sm:gap-3 sm:px-3 sm:py-3"
                >
                  <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white text-xs font-bold text-gray-900 shadow-sm sm:h-9 sm:w-9 sm:text-sm">
                    {index + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-gray-950 sm:text-sm">
                      {employee.name}
                    </div>
                    <div className="truncate text-xs font-medium text-gray-500 sm:mt-1 sm:text-xs">
                      {formatNumber(employee.total_shifts)} ca ·{" "}
                      {formatNumber(employee.total_hours, 1)}h ·{" "}
                      {formatNumber(employee.late)} trễ ·{" "}
                      {formatNumber(employee.missing)} chưa chấm
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Card className="overflow-hidden rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-900/5 sm:p-5">
          <div className="flex items-center justify-between">
            <div>
              <Typography variant="h6" className="font-bold text-gray-950">
                Sinh nhật sắp tới
              </Typography>
              <Typography className="text-sm text-gray-500">
                Nhân viên có sinh nhật trong 40 ngày tới.
              </Typography>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <CakeIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="qs-list mt-5 space-y-3">
            {birthdays.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-[0px] font-medium text-slate-500">
                <CakeIcon className="mx-auto mb-3 h-8 w-8 text-slate-300" />
                <span className="block text-sm">
                  {"Không có sinh nhật trong 40 ngày tới"}
                </span>
              </div>
            ) : (
              birthdays.map((employee) => (
                <div
                  key={employee.employee_id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-3 transition hover:border-blue-100 hover:bg-blue-50/60"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-gray-950">
                      {employee.name}
                    </div>
                    <div className="mt-1 text-xs font-medium text-gray-500">
                      {formatBirthday(employee.birthday)}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold ${
                      employee.daysLeft === 0
                        ? "bg-rose-100 text-rose-700"
                        : "bg-blue-100 text-blue-700"
                    }`}
                  >
                    {employee.daysLeft === 0
                      ? "Hôm nay"
                      : `${employee.daysLeft} ngày`}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-900/5 sm:p-5">
          <div className="mb-5">
            <Typography variant="h6" className="font-bold text-gray-950">
              Phân bổ vai trò nhân viên
            </Typography>
            <Typography className="text-sm text-gray-500">
              Tổng số vai trò đang được gán cho tất cả nhân viên.
            </Typography>
          </div>
          <DonutChart data={roleData} />
        </Card>
      </div>

      <AnimatePresence>
        {cardModalOpen && (
          <PopupOverlay className="qs-overlay fixed inset-0 z-50 flex items-end justify-center bg-gray-950/40 p-0 backdrop-blur-sm sm:items-center sm:p-4">
            <PopupPanel className="max-h-[90vh] w-full overflow-y-auto rounded-t-md border border-gray-200 bg-white p-5 shadow-xl sm:max-w-2xl sm:rounded-md">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Typography variant="h5" className="font-bold text-gray-950">
                    Chọn 4 thẻ thông tin
                  </Typography>
                  <Typography className="mt-1 text-sm text-gray-500">
                    Đã chọn {draftCards.length}/4 thẻ hiển thị trên dashboard.
                  </Typography>
                </div>
                <button
                  type="button"
                  onClick={() => setCardModalOpen(false)}
                  className="rounded-md p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                  aria-label="Đóng"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {Object.entries(metricCards).map(([key, card]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleDraftCard(key)}
                    className={`rounded-md border p-3 text-left transition ${
                      draftCards.includes(key)
                        ? "border-blue-500 bg-blue-50"
                        : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={draftCards.includes(key)}
                        readOnly
                        className="h-4 w-4 rounded border-gray-300"
                        containerProps={{ className: "p-0" }}
                      />
                      <span className="text-sm font-bold text-gray-900">
                        {card.label}
                      </span>
                    </div>
                    <div className="mt-2 text-xs font-medium text-gray-500">
                      {card.detail}
                    </div>
                  </button>
                ))}
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button
                  variant="text"
                  onClick={() => setCardModalOpen(false)}
                  className="rounded-md normal-case text-gray-700"
                >
                  Hủy
                </Button>
                <Button
                  onClick={saveCards}
                  disabled={draftCards.length !== 4}
                  className="rounded-lg bg-indigo-600 normal-case text-white hover:bg-indigo-700"
                >
                  Lưu thay đổi
                </Button>
              </div>
            </PopupPanel>
          </PopupOverlay>
        )}
      </AnimatePresence>
    </div>
  );
}
