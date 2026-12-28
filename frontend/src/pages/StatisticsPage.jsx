import { Link } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { staffing, attendanceSummary, reviewReason } from "../utils/operations";
import axios from "axios";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  BanknotesIcon,
  CalendarDaysIcon,
  ChartBarIcon,

  ClockIcon,
  ExclamationTriangleIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";
import { API_URL } from "../services/api";
import OperationalPageHeader from "../components/OperationalPageHeader";

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const weekdays = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const palette = ["#2563eb", "#059669", "#f97316", "#dc2626", "#7c3aed", "#0891b2"];

const views = [
  { key: "overview", label: "Tổng quan", icon: ChartBarIcon },
  { key: "employees", label: "Nhân sự", icon: UserGroupIcon },
  { key: "payroll", label: "Lương", icon: BanknotesIcon },
  { key: "schedules", label: "Lịch làm", icon: CalendarDaysIcon },
  { key: "attendance", label: "Ra vào", icon: ClockIcon },
];

const toneClasses = {
  blue: {
    soft: "bg-blue-50 text-blue-700 ring-blue-100",
    icon: "bg-blue-50 text-blue-700",
  },
  green: {
    soft: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    icon: "bg-emerald-50 text-emerald-700",
  },
  orange: {
    soft: "bg-orange-50 text-orange-700 ring-orange-100",
    icon: "bg-orange-50 text-orange-700",
  },
  red: {
    soft: "bg-red-50 text-red-700 ring-red-100",
    icon: "bg-red-50 text-red-700",
  },
  violet: {
    soft: "bg-violet-50 text-violet-700 ring-violet-100",
    icon: "bg-violet-50 text-violet-700",
  },
  gray: {
    soft: "bg-gray-100 text-gray-700 ring-gray-200",
    icon: "bg-gray-100 text-gray-700",
  },
};

function authHeaders() {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function monthRange(value) {
  const [year, month] = value.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    month,
    year,
    startDate: `${year}-${String(month).padStart(2, "0")}-01`,
    endDate: `${year}-${String(month).padStart(2, "0")}-${lastDay}`,
  };
}

function n(value) {
  return Number(value || 0);
}

function fmt(value, digits = 0) {
  return n(value).toLocaleString("vi-VN", { maximumFractionDigits: digits });
}

function money(value) {
  return n(value).toLocaleString("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  });
}

function dateLabel(value) {
  if (!value) return "-";
  return new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  });
}

function timeLabel(value) {
  if (!value) return "--:--";
  const raw = String(value);
  return raw.includes(" ") ? raw.slice(11, 16) : raw.slice(0, 5);
}

function countBy(items, getKey) {
  return items.reduce((map, item) => {
    const key = getKey(item);
    map.set(key, (map.get(key) || 0) + 1);
    return map;
  }, new Map());
}

function downloadCsv(filename, headers, rows) {
  const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const content = [headers, ...rows].map((row) => row.map(quote).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function Status({ children, tone = "gray" }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${toneClasses[tone].soft}`}>
      {children}
    </span>
  );
}

function Metric({ icon, label, value, helper, tone = "blue" }) {
  const MetricIcon = icon;
  const classes = toneClasses[tone] || toneClasses.blue;

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-gray-500">{label}</div>
          <div className="mt-2 break-words text-xl font-bold tracking-tight text-gray-950 sm:text-2xl">
            {value}
          </div>
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${classes.icon}`}>
          <MetricIcon className="h-5 w-5" />
        </div>
      </div>
      <div className="mt-3 text-sm font-medium leading-5 text-gray-600">{helper}</div>
    </section>
  );
}

function SolidButton({ children, onClick, disabled, active = true }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        backgroundColor: active ? "var(--qs-primary)" : "var(--qs-surface)",
        color: active ? "#ffffff" : "var(--qs-text)",
        borderColor: active ? "var(--qs-primary)" : "var(--qs-border-strong)",
      }}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-black transition hover:-translate-y-0.5 hover:opacity-90 disabled:opacity-60"
    >
      {children}
    </button>
  );
}

function Section({ title, subtitle, action, children }) {
  return (
    <section className="min-w-0 rounded-2xl border border-gray-200 bg-white shadow-[0_12px_32px_rgba(15,23,42,0.05)]">
      <div className="flex flex-col gap-2 border-b border-gray-100 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div>
          <h2 className="text-base font-black text-gray-950 sm:text-lg">{title}</h2>
          {subtitle && <p className="mt-1 text-sm font-medium leading-6 text-gray-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function EmptyState({ text = "Chưa có dữ liệu" }) {
  return (
    <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm font-bold text-gray-500">
      {text}
    </div>
  );
}

function BarList({ data, suffix = "", empty = "Chưa có dữ liệu" }) {
  const max = Math.max(1, ...data.map((item) => n(item.value)));

  if (!data.length) return <EmptyState text={empty} />;

  return (
    <div className="max-h-80 space-y-3 overflow-y-auto pr-2 overscroll-contain">
      {data.map((item, index) => (
        <div key={`${item.label}-${index}`} className="min-w-0">
          <div className="mb-1 flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-bold text-slate-700">{item.label}</span>
            <span className="shrink-0 font-black text-slate-950">
              {item.display || `${fmt(item.value, 1)}${suffix}`}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(4, (n(item.value) / max) * 100)}%`,
                backgroundColor: item.color || palette[index % palette.length],
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function MiniTrend({ data }) {
  const max = Math.max(1, ...data.map((item) => n(item.value)));
  if (!data.length) return <EmptyState text="Chưa có lượt chấm vào" />;
  const rows = data;

  return (
    <div className="flex h-52 items-end gap-2 overflow-x-auto rounded-md bg-slate-50 px-3 py-4">
      {rows.map((item, index) => (
        <div key={`${item.label}-${index}`} className="flex min-w-10 flex-1 flex-col items-center justify-end gap-2">
          <div className="text-xs font-black text-slate-700">{fmt(item.value)}</div>
          <div
            className="w-full max-w-8 rounded-t-md bg-blue-600"
            style={{ height: `${Math.max(8, (n(item.value) / max) * 132)}px` }}
          />
          <div className="text-[11px] font-bold text-slate-500">{item.label}</div>
        </div>
      ))}
    </div>
  );
}

function ReviewStatus({ row }) {
  return row.issue_shifts ? <Status tone="orange">Chờ đối soát</Status> : <Status>Không có lỗi chờ</Status>;
}

function EmployeeTable({ rows }) {
  if (!rows.length) return <EmptyState text="Chưa có dữ liệu nhân viên" />;

  return (
    <>
      <div className="hidden qs-list lg:block">
        <table className="w-full min-w-[920px] text-left">
          <thead>
            <tr className="sticky top-0 z-10 border-b border-gray-200 bg-white text-xs font-black uppercase tracking-wide text-gray-500">
              <th className="py-3 pr-4">Nhân viên</th>
              <th className="px-4 py-3 text-right">Ca</th>
              <th className="px-4 py-3 text-right">Giờ trả lương</th>
              <th className="px-4 py-3 text-right">Lương</th>
              <th className="px-4 py-3 text-right">Giờ thực tế</th>
              <th className="px-4 py-3 text-right">Trễ</th>
              <th className="px-4 py-3 text-right">Lỗi công</th>
              <th className="py-3 pl-4">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.employee_id} className="text-sm">
                <td className="py-3 pr-4">
                  <div className="font-black text-slate-950">{row.employee_name}</div>
                  <div className="mt-1 text-xs font-medium text-slate-500">{row.email || `ID ${row.employee_id}`}</div>
                </td>
                <td className="px-4 py-3 text-right font-bold text-slate-700">{fmt(row.total_shifts)}</td>
                <td className="px-4 py-3 text-right font-bold text-slate-700">{fmt(row.worked_hours, 1)}h</td>
                <td className="px-4 py-3 text-right font-black text-slate-950">{money(row.total_salary)}</td>
                <td className="px-4 py-3 text-right font-bold text-emerald-700">{fmt(row.actual_hours, 1)}h</td>
                <td className="px-4 py-3 text-right font-bold text-orange-700">{fmt(row.late_shifts)}</td>
                <td className="px-4 py-3 text-right font-bold text-red-700">{fmt(row.issue_shifts)}</td>
                <td className="py-3 pl-4">
                  <ReviewStatus row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="qs-list grid gap-3 pr-1 lg:hidden">
        {rows.map((row) => (
          <article key={row.employee_id} className="rounded-md border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-slate-950">{row.employee_name}</div>
                <div className="mt-1 text-xs font-medium text-slate-500">{row.email || `ID ${row.employee_id}`}</div>
              </div>
              <ReviewStatus row={row} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-md bg-slate-50 p-2">
                <div className="text-xs font-bold text-slate-500">Ca</div>
                <div className="font-black text-slate-950">{fmt(row.total_shifts)}</div>
              </div>
              <div className="rounded-md bg-slate-50 p-2">
                <div className="text-xs font-bold text-slate-500">Giờ thực tế / trả lương</div>
                <div className="font-black text-slate-950">{fmt(row.actual_hours, 1)} / {fmt(row.worked_hours, 1)}h</div>
              </div>
              <div className="rounded-md bg-slate-50 p-2">
                <div className="text-xs font-bold text-slate-500">Lương</div>
                <div className="font-black text-slate-950">{money(row.total_salary)}</div>
              </div>
              <div className="rounded-md bg-slate-50 p-2">
                <div className="text-xs font-bold text-slate-500">Trễ / lỗi</div>
                <div className="font-black text-slate-950">
                  {fmt(row.late_shifts)} / {fmt(row.issue_shifts)}
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function AttentionList({ rows }) {
  if (!rows.length) return <EmptyState text="Không có cảnh báo" />;

  return (
    <div className="qs-list space-y-3 pr-2">
      {rows.map((row) => (
        <div key={row.employee_id} className="rounded-md border border-slate-200 p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-black text-slate-950">{row.employee_name}</div>
              <div className="mt-1 text-xs font-medium text-slate-500">
                {fmt(row.total_shifts)} ca, {fmt(row.worked_hours, 1)}h công
              </div>
            </div>
            <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-orange-500" />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Status tone="orange">{fmt(row.late_shifts)} trễ</Status>
            <Status tone="red">{fmt(row.issue_shifts)} lỗi công</Status>
          </div>
        </div>
      ))}
    </div>
  );
}

function EventList({ events }) {
  if (!events.length) return <EmptyState text="Chưa có lượt ra vào" />;

  return (
    <div className="qs-list grid gap-3 pr-2 lg:grid-cols-2">
      {events.map((event) => (
        <div
          key={`${event.schedule_id}-${event.effective_check_in || event.check_in || event.work_date}`}
          className="grid gap-2 rounded-md border border-slate-200 p-3 sm:grid-cols-[1fr_auto] sm:items-center"
        >
          <div className="min-w-0">
            <div className="truncate text-sm font-black text-slate-950">{event.employee_name}</div>
            <div className="mt-1 text-xs font-medium text-slate-500">
              {dateLabel(event.work_date)} - {event.shift_name} - {event.shift_time}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="rounded-md bg-blue-50 px-2 py-1 text-blue-700">
              Vào {timeLabel(event.effective_check_in || event.check_in)}
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">
              Ra {timeLabel(event.effective_check_out || event.check_out)}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function StatisticsPage() {
  const [activeView, setActiveView] = useState("overview");
  const [month, setMonth] = useState(currentMonth);
  const [employeeId, setEmployeeId] = useState("all");
  const [employees, setEmployees] = useState([]);
  const request = useRef(null);
  const [summaryRows, setPayrollRows] = useState([]);
  const [payrollDetails, setPayrollDetails] = useState([]);
  const [payrollTotals, setPayrollTotals] = useState({});
  const [payrollSettings, setPayrollSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const range = useMemo(() => monthRange(month), [month]);

  const fetchData = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    try {
      setLoading(true);
      setError("");
      const headers = authHeaders();
      const employeeParam = employeeId !== "all" ? { employee_id: employeeId } : {};
      const [employeeRes, payrollRes] = await Promise.all([
        axios.get(`${API_URL}/employees?compact=1`, { headers, signal }),
        axios.get(`${API_URL}/payroll/summary`, {
          headers, signal,
          params: { startDate: range.startDate, endDate: range.endDate, ...employeeParam },
        }),
      ]);

      if (signal.aborted) return;
      setEmployees(employeeRes.data || []);
      setPayrollRows(payrollRes.data?.rows || []);
      setPayrollDetails(payrollRes.data?.details || []);
      setPayrollTotals(payrollRes.data?.totals || {});
      setPayrollSettings(payrollRes.data?.settings || {});
    } catch (err) {
      if (signal.aborted) return;
      setError(err.response?.data?.message || err.message || "Không thể tải thống kê");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [employeeId, range.endDate, range.startDate]);

  useEffect(() => {
    fetchData();
    return () => request.current?.abort();
  }, [fetchData]);

  const selectedEmployeeName = useMemo(() => {
    if (employeeId === "all") return "Tất cả nhân viên";
    return employees.find((employee) => String(employee.employee_id) === String(employeeId))?.name || "Nhân viên";
  }, [employeeId, employees]);

  const filteredEmployees = useMemo(() => {
    if (employeeId === "all") return employees;
    return employees.filter((employee) => String(employee.employee_id) === String(employeeId));
  }, [employeeId, employees]);

  const schedules = payrollDetails;
  const attendanceStats = useMemo(() => attendanceSummary(payrollDetails), [payrollDetails]);
  const payrollRows = useMemo(() => summaryRows.map(row => ({
    ...row,
    late_shifts: attendanceStats.lateByEmployee.get(row.employee_id) || 0,
  })), [summaryRows, attendanceStats]);
  const employeeStats = useMemo(() => {
    const staff = staffing(filteredEmployees, schedules);
    const topWorkers = [...payrollRows]
      .sort((a, b) => n(b.worked_hours) - n(a.worked_hours))
      .slice(0, 6)
      .map((row) => ({
        label: row.employee_name,
        value: row.worked_hours,
        display: `${fmt(row.worked_hours, 1)}h - ${money(row.total_salary)}`,
      }));
    const attention = payrollRows.filter(row => row.late_shifts || row.issue_shifts)
      .sort((a, b) => n(b.late_shifts) + n(b.issue_shifts) - n(a.late_shifts) - n(a.issue_shifts));
    return { ...staff, topWorkers, attention };
  }, [filteredEmployees, payrollRows, schedules]);

  const scheduleStats = useMemo(() => {
    const byShift = [...countBy(schedules, (item) => item.shift_name || "Chưa rõ").entries()]
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    const byWeekday = weekdays.map((label, index) => ({
      label,
      value: schedules.filter((item) => new Date(`${item.work_date}T00:00:00`).getDay() === index).length,
    }));
    const peakDays = [...countBy(schedules, (item) => String(item.work_date).slice(0, 10)).entries()]
      .map(([label, value]) => ({ label: dateLabel(label), value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    return { byShift, byWeekday, peakDays };
  }, [schedules]);



  const salaryStats = useMemo(() => {
    const avgSalary = payrollRows.length
      ? payrollRows.reduce((sum, row) => sum + n(row.total_salary), 0) / payrollRows.length
      : 0;
    const avgHourly = payrollRows.length
      ? payrollRows.reduce((sum, row) => sum + n(row.hourly_rate), 0) / payrollRows.length
      : 0;
    const highest = [...payrollRows].sort((a, b) => n(b.total_salary) - n(a.total_salary))[0];
    return { avgSalary, avgHourly, highest };
  }, [payrollRows]);

  const latestEvents = useMemo(
    () =>
      [...payrollDetails]
        .filter((item) => item.effective_check_in || item.check_in)
        .sort((a, b) => String(b.effective_check_in || b.check_in).localeCompare(String(a.effective_check_in || a.check_in)))
        .slice(0, 8),
    [payrollDetails],
  );

  const paid = n(payrollTotals.worked_hours);
  const { issues, completed, scheduled, actual, early, ended } = attendanceStats;
  const operationalSignals = [
    { label: "Chấm đủ vào và ra", value: attendanceStats.completionRate,
      detail: `${completed} / ${ended} ca đã kết thúc · ${early} ca về sớm`, tone: "blue", view: "attendance" },
    { label: "Giờ thực tế so với lịch", value: completed ? `${fmt(actual, 1)} / ${fmt(scheduled, 1)} giờ` : "—",
      detail: "Chỉ tính ca đã kết thúc và đủ hai lần chấm", tone: "green", view: "schedules" },
    { label: "Chi phí mỗi giờ trả lương", value: paid ? money(payrollTotals.total_salary / paid) : "—",
      detail: `${fmt(paid, 1)} giờ trả lương · gồm thưởng và phạt`, tone: "orange", view: "payroll" },
    { label: "Chưa được xếp ca", value: employeeStats.unassigned.length + " người",
      detail: "Đang làm việc hoặc thử việc trong danh sách hiện tại", tone: "blue", view: "employees" },
  ];

  const exportReport = () => {
    downloadCsv(
      `thong-ke-van-hanh-${month}.csv`,
      ["Nhân viên", "Số ca", "Giờ lịch", "Giờ thực tế", "Giờ trả lương", "Thưởng", "Phạt", "Đi trễ", "Ca lỗi", "Lương tạm tính"],
      payrollRows.map((row) => [
        row.employee_name,
        row.total_shifts,
        row.scheduled_hours,
        row.actual_hours,
        row.worked_hours,
        row.bonus_salary,
        row.penalty_salary,
        row.late_shifts,
        row.issue_shifts,
        row.total_salary,
      ]),
    );
  };

  const show = (...keys) => keys.includes(activeView);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 pb-6">
      <OperationalPageHeader
        title="Phân tích"
        actions={
          <div className="flex flex-wrap gap-2">
            <SolidButton onClick={exportReport} disabled={loading || Boolean(error) || !payrollRows.length} active={false}>
              <ArrowDownTrayIcon className="h-5 w-5" />
              Xuất CSV
            </SolidButton>
            <SolidButton onClick={fetchData} disabled={loading}>
              <ArrowPathIcon className={`h-5 w-5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </SolidButton>
          </div>
        }
      />

      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[0_12px_32px_rgba(15,23,42,0.05)] sm:p-5">
        <div className="mb-3 flex flex-wrap gap-2 text-xs font-bold text-gray-600">
          <span className="max-w-full truncate rounded-full border border-gray-200 bg-gray-50 px-3 py-1.5">{selectedEmployeeName}</span>
          <span className="rounded-full border border-gray-200 bg-gray-50 px-3 py-1.5">{range.startDate} — {range.endDate}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] [&_input]:min-w-0 [&_select]:min-w-0">
          <label className="grid gap-1 text-sm font-bold text-gray-700">
            Tháng báo cáo
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value || currentMonth)}
              className="h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-bold text-gray-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
            />
          </label>
          <label className="grid gap-1 text-sm font-bold text-gray-700">
            Phạm vi nhân sự
            <select
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              className="h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-bold text-gray-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
            >
              <option value="all">Tất cả nhân viên</option>
              {employees.map((employee) => (
                <option key={employee.employee_id} value={employee.employee_id}>
                  {employee.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => { setMonth(currentMonth); setEmployeeId("all"); }} className="self-end rounded-xl px-3 py-3 text-sm font-bold text-gray-500 transition hover:bg-gray-100 hover:text-gray-900">
            Đặt lại bộ lọc
          </button>
        </div>
      </section>

      <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-gray-200 bg-gray-50 p-1.5">
        {views.map((view) => {
          const ViewIcon = view.icon;
          return (
            <button
              key={view.key}
              type="button"
              onClick={() => setActiveView(view.key)}
              style={{
                backgroundColor: activeView === view.key ? "var(--qs-primary)" : "transparent",
                color: activeView === view.key ? "#ffffff" : "var(--qs-text-muted)",
                borderColor: activeView === view.key ? "var(--qs-primary)" : "transparent",
              }}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-black transition hover:opacity-90"
            >
              <ViewIcon className="h-4 w-4" />
              {view.label}
            </button>
          );
        })}
      </nav>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid min-h-[420px] place-items-center rounded-2xl border border-gray-200 bg-white shadow-[0_12px_32px_rgba(15,23,42,0.05)]">
          <div className="flex flex-col items-center gap-3">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-gray-200 border-t-blue-600" />
            <div className="text-sm font-bold text-gray-600">Đang tổng hợp thống kê...</div>
          </div>
        </div>
      ) : error ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              icon={UserGroupIcon}
              label="Nhân viên hoạt động"
              value={fmt(employeeStats.active)}
              helper={`${fmt(employeeStats.inactive)} ngoài nhóm, ${fmt(employeeStats.unassigned.length)} chưa có lịch`}
              tone="blue"
            />
            <Metric
              icon={CalendarDaysIcon}
              label="Ca đã công bố"
              value={fmt(schedules.length)}
              helper={`${fmt(payrollTotals.scheduled_hours, 1)} giờ lịch · ${attendanceStats.upcoming} ca sắp tới`}
              tone="green"
            />
            <Metric
              icon={BanknotesIcon}
              label="Lương tạm tính"
              value={money(payrollTotals.total_salary)}
              helper={`Thưởng ${money(payrollTotals.bonus_salary)}, phạt ${money(payrollTotals.penalty_salary)}`}
              tone="orange"
            />
            <Metric
              icon={ExclamationTriangleIcon}
              label="Ca trễ ghi nhận"
              value={fmt(attendanceStats.late)}
              helper={`${fmt(attendanceStats.lateMinutes)} phút trễ được ghi nhận`}
              tone="red"
            />
          </div>

          {show("overview") && (
            <Section
              title="Tín hiệu vận hành"
            >
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {operationalSignals.map((signal) => (
                  <button type="button" key={signal.label} onClick={() => setActiveView(signal.view)} className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50">
                    <Status tone={signal.tone}>{signal.label}</Status>
                    <div className="mt-3 text-lg font-black tracking-tight text-gray-950">{signal.value}</div>
                    <p className="mt-2 text-sm leading-5 text-gray-600">{signal.detail}</p>
                  </button>
                ))}
              </div>
            </Section>
          )}

          {show("overview","attendance") && (
            <Section title={`Cần đối soát công (${issues.length})`} subtitle="Chọn một ca để mở Bảng lương của nhân viên trong ngày đó.">
              {!issues.length ? <EmptyState text="Không có ca chờ đối soát" /> : (
                <div className="qs-list divide-y divide-slate-100">
                  {issues.map(item => (
                    <Link key={item.schedule_id} to="/payroll?tab=resolve"
                      state={{ review: { employeeId: String(item.employee_id), date: item.work_date } }}
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-left text-sm hover:bg-indigo-50">
                      <span className="min-w-0">
                        <strong className="block text-slate-900">{item.employee_name}</strong>
                        {dateLabel(item.work_date)} · {item.shift_name} · {item.shift_time}
                      </span>
                      <Status tone="orange">{reviewReason(item)}</Status>
                    </Link>
                  ))}
                </div>
              )}
            </Section>
          )}

          {show("overview","employees","schedules") && employeeStats.unassigned.length > 0 && (
            <Section title="Nhân viên chưa có ca công bố">
              <div className="qs-list flex flex-wrap gap-2">
                {employeeStats.unassigned.map(person => (
                  <Link key={person.employee_id} to="/createSchedule" state={{ assignEmployee: String(person.employee_id) }}
                    className="rounded-lg bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100">
                    Xếp ca cho {person.name}
                  </Link>
                ))}
              </div>
            </Section>
          )}

          {show("employees") && (
            <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
              <Section title="Nhân viên cần chú ý" subtitle="Dựa trên số lượt trễ và ca thiếu dữ liệu.">
                <AttentionList rows={employeeStats.attention} />
              </Section>
              <Section title="Công và lương từng người" subtitle="Đối chiếu giờ thực tế với giờ trả lương.">
                <EmployeeTable rows={payrollRows} />
              </Section>
            </div>
          )}

          {show("payroll") && (
            <div className="grid gap-5 xl:grid-cols-[0.85fr_1.35fr]">
              <Section title="Cách tính lương" subtitle="Tóm tắt logic tính lương đang áp dụng cho kỳ này.">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <div className="rounded-md border border-slate-200 p-4">
                    <div className="text-sm font-bold text-slate-500">Chế độ tính</div>
                    <div className="mt-1 text-xl font-black text-slate-950">
                      {payrollSettings.calculation_mode === "shift"
                        ? "Theo giờ ca đã xếp"
                        : "Theo giờ chấm công hợp lệ"}
                    </div>
                  </div>
                  <div className="rounded-md bg-emerald-50 p-4">
                    <div className="text-sm font-bold text-emerald-700">Giờ được trả</div>
                    <div className="mt-1 text-2xl font-black text-emerald-950">
                      {fmt(payrollTotals.worked_hours, 1)}h
                    </div>
                  </div>
                  <div className="rounded-md bg-orange-50 p-4">
                    <div className="text-sm font-bold text-orange-700">Ca cần xử lý</div>
                    <div className="mt-1 text-2xl font-black text-orange-950">
                      {fmt(payrollTotals.issue_shifts)}
                    </div>
                  </div>
                  <div className="rounded-md bg-emerald-50 p-4">
                    <div className="text-sm font-bold text-emerald-700">Tổng thưởng</div>
                    <div className="mt-1 text-2xl font-black text-emerald-950">
                      {money(payrollTotals.bonus_salary)}
                    </div>
                  </div>
                  <div className="rounded-md bg-red-50 p-4">
                    <div className="text-sm font-bold text-red-700">Tổng phạt</div>
                    <div className="mt-1 text-2xl font-black text-red-950">
                      {money(payrollTotals.penalty_salary)}
                    </div>
                  </div>
                </div>
              </Section>
              <Section title="Phân bổ lương" subtitle="Nhân viên có lương cao, trung bình lương và mức giờ.">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-md bg-slate-50 p-4">
                    <div className="text-sm font-bold text-slate-500">Cao nhất</div>
                    <div className="mt-1 text-xl font-black text-slate-950">
                      {money(salaryStats.highest?.total_salary)}
                    </div>
                    <div className="mt-1 truncate text-xs font-bold text-slate-500">
                      {salaryStats.highest?.employee_name || "-"}
                    </div>
                  </div>
                  <div className="rounded-md bg-slate-50 p-4">
                    <div className="text-sm font-bold text-slate-500">Trung bình/người</div>
                    <div className="mt-1 text-xl font-black text-slate-950">{money(salaryStats.avgSalary)}</div>
                  </div>
                  <div className="rounded-md bg-slate-50 p-4">
                    <div className="text-sm font-bold text-slate-500">TB lương/giờ</div>
                    <div className="mt-1 text-xl font-black text-slate-950">{money(salaryStats.avgHourly)}</div>
                  </div>
                </div>
                <div className="mt-5">
                  <BarList data={employeeStats.topWorkers} empty="Chưa có giờ công" />
                </div>
              </Section>
            </div>
          )}

          {show("schedules") && (
            <div className="grid gap-5 xl:grid-cols-3">
              <Section title="Lịch làm theo ca" subtitle="Tỷ trọng ca trong tháng.">
                <BarList data={scheduleStats.byShift} suffix=" ca" />
              </Section>
              <Section title="Lịch làm theo thứ" subtitle="Ngày nào đang được xếp nhiều nhất.">
                <BarList data={scheduleStats.byWeekday} suffix=" ca" />
              </Section>
              <Section title="Ngày cao điểm" subtitle="Các ngày có nhiều ca làm nhất.">
                <BarList data={scheduleStats.peakDays} suffix=" ca" />
              </Section>
            </div>
          )}

          {show("attendance") && (
            <>
              <div className="grid gap-5 xl:grid-cols-[1.25fr_0.9fr]">
                <Section title="Tần suất ra vào theo ngày" subtitle="Số lượt chấm vào trong tháng.">
                  <MiniTrend data={attendanceStats.byDay} />
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-md bg-slate-50 p-3">
                      <div className="text-xs font-black uppercase text-slate-500">Đã vào ca ({attendanceStats.attendanceRate})</div>
                      <div className="mt-1 text-xl font-black text-slate-950">{fmt(attendanceStats.checkedIn)}</div>
                    </div>
                    <div className="rounded-md bg-slate-50 p-3">
                      <div className="text-xs font-black uppercase text-slate-500">Hoàn tất vào/ra</div>
                      <div className="mt-1 text-xl font-black text-slate-950">{fmt(attendanceStats.completed)}</div>
                    </div>
                    <div className="rounded-md bg-slate-50 p-3">
                      <div className="text-xs font-black uppercase text-slate-500">Tỷ lệ hoàn tất</div>
                      <div className="mt-1 text-xl font-black text-slate-950">{attendanceStats.completionRate}</div>
                    </div>
                  </div>
                </Section>
                <Section title="Khung giờ chấm vào" subtitle="Tần suất bắt đầu ca theo từng giờ.">
                  <BarList data={attendanceStats.byHour} suffix=" lượt" empty="Chưa có lượt chấm vào" />
                </Section>
              </div>
              <Section title="Lượt ra vào gần đây" subtitle="Các mốc chấm công mới nhất trong tháng.">
                <EventList events={latestEvents} />
              </Section>
            </>
          )}

        </>
      )}
    </div>
  );
}
