import ReserveCountField from "./ReserveCountField";
import PreviewDialog from "./SchedulePreviewDialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@material-tailwind/react/components/Button";
import { Option, Select } from "@material-tailwind/react/components/Select";
import { Spinner } from "@material-tailwind/react/components/Spinner";
import { Typography } from "@material-tailwind/react/components/Typography";
import axios from "axios";
import RoleAllocationDialog from "./RoleAllocationDialog";
import RoleTemplates from "./RoleTemplates";
import StaffingTable from "./StaffingTable";
import ScheduleAssistant from "./ScheduleAssistant";
import { QQ } from "./QQ";
import {
  normalizeCount, emptyPlan, incrementDemand, monthDemand, recurringConfig, setValue,
} from "../utils/shiftPlan";
import {
  describeAllocations, registrationWarnings, shortDate,
} from "../utils/roleAllocation";
import DraftSchedulesModal from "./DraftSchedulesModal";
import { API_URL } from "../services/api";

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

export default function AutoScheduleContent({
  onClose: closeModal,
  onGenerate,
  startAssistant,
  onAssistantExit,
  setup,
  setSetup,
}) {
  const now = new Date();
  const period = setup.period || `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const [year, month] = period.split("-").map(Number);
  const current = setup.months[period] || blankSetup;
  const { plan, staffing } = current;
  const [defaultReserves, setDefaultReserves] = useState(0);
  const [showTemplates, setShowTemplates] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  function exitAssistant() {
    setAssistantOpen(false);
    onAssistantExit();
  }

  async function acceptAssistant(target, nextConfig, generate) {
    const config = { ...nextConfig, reserveCount: setup.months[target]?.reserveCount };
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
      const [shiftRes, roleRes, settingsRes] = await Promise.all([
        axios.get(`${API_URL}/shifts`, { headers: authHeaders() }),
        axios.get(`${API_URL}/roles`, { headers: authHeaders() }),
        axios.get(`${API_URL}/schedules/settings`, { headers: authHeaders() }),
      ]);

      const shiftList = shiftRes.data || [];
      setDefaultReserves(settingsRes.data.reserve_count ?? 0);
      setShifts(shiftList);
      setRoles(roleRes.data || []);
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
      setEmployees([]);
      try {
        const { data } = await axios.get(`${API_URL}/schedules/availability/${month}/${year}`, config);
        if (controller.signal.aborted) return;
        if (!Array.isArray(data.employees) || !data.employee_roles || !data.availability) {
          setDataStatus("error");
          return;
        }
        setEmployees(data.employees);
        setEmployeeRoles(data.employee_roles);
        setAvailability(data.availability);
        setDataStatus("ready");
      } catch {
        if (!controller.signal.aborted) setDataStatus("error");
      }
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

    updateSetup({ ...blankSetup, reserveCount: undefined });
    setNotice("");
  };

  const setCount = (scope, id, value) => {
    const next = value === null ? null : normalizeCount(value);
    updateSetup({ staffing: setValue(staffing, id, scope, next) });
  };

  const generatePreview = async (year, month, { staffing, plan, reserveCount }) => {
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
          reserve_count: reserveCount ?? defaultReserves,
          detailed_requirements: normalizedDetailed,
          role_requirements: plan.base,
          weekday_role_requirements: plan.weekdays,
          daily_role_requirements: plan.days,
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
      is_reserve: Boolean(shift.is_reserve),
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
    const shifts = generatedPayload("PUBLISHED");
    const confirmed = await window.appConfirm?.({
      title: shifts.length ? "Công bố lịch làm" : "Tạo yêu cầu bổ sung",
      message: shifts.length
        ? `Công bố lịch tháng ${month}/${year} cho nhân viên?`
        : `Gửi yêu cầu đăng ký bổ sung cho tháng ${month}/${year}?`,
      confirmText: shifts.length ? "Công bố" : "Gửi yêu cầu",
      cancelText: "Kiểm tra lại",
      type: "warning",
    });
    if (!confirmed) return;

    try {
      setNotice("");
      setLoading(true);
      setPublishing(true);
      const { data } = await axios.post(
        `${API_URL}/schedules/publish`,
        {
          month,
          year,
          shifts,
          supplemental_requests: supplementalRequests,
        },
        { headers: authHeaders() },
      );
      onGenerate?.({ month, year });
      window.dispatchEvent(new Event("notification-count-changed"));
      window.appPopup?.({
        type: "success",
        title: data.message,
        message: data.status === "REQUESTED"
          ? `Đã tạo ${data.supplemental_requests_created} yêu cầu bổ sung.`
          : `Lịch tháng ${month}/${year} đã được gửi đến nhân viên.`,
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

                  <ReserveCountField monthly value={current.reserveCount ?? defaultReserves}
                    disabled={loadingBaseData || loading}
                    onChange={reserveCount => updateSetup({ reserveCount: reserveCount === defaultReserves ? undefined : reserveCount })} />
                  {current.reserveCount != null && current.reserveCount !== defaultReserves && (
                    <button type="button" className="justify-self-end text-xs font-semibold text-indigo-700 hover:underline"
                      onClick={() => updateSetup({ reserveCount: undefined })}>
                      Dùng mặc định ({defaultReserves} người dự phòng mỗi ca)
                    </button>
                  )}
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
        notice={notice}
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
