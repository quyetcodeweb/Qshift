import { useEffect, useState } from "react";
import { CalendarDaysIcon, ClockIcon } from "@heroicons/react/24/outline";
import api from "../../services/api";
import { SectionSkeleton, SettingsSection } from "./SettingsSection";
import { getErrorMessage, notify, primaryButtonClassName } from "./settingsUtils";

const MODES = [
  {
    value: "attendance",
    label: "Theo giờ chấm công",
    description: "Lương tính trên thời gian check-in/check-out thực tế của nhân viên.",
    icon: ClockIcon,
  },
  {
    value: "shift",
    label: "Theo ca được xếp",
    description: "Lương tính trên thời lượng ca đã xếp, không phụ thuộc giờ chấm công.",
    icon: CalendarDaysIcon,
  },
];

export default function PayrollSettings() {
  const [mode, setMode] = useState(null);
  const [savedMode, setSavedMode] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/payroll/settings")
      .then(({ data }) => {
        if (cancelled) return;
        const value = data?.calculation_mode === "shift" ? "shift" : "attendance";
        setMode(value);
        setSavedMode(value);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(getErrorMessage(error, "Không thể tải thiết lập lương."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    try {
      setSaving(true);
      const { data } = await api.put("/payroll/settings", { calculation_mode: mode });
      setMode(data?.calculation_mode || mode);
      setSavedMode(data?.calculation_mode || mode);
      notify("success", "Đã lưu thiết lập", "Phương thức tính lương đã được cập nhật.");
    } catch (error) {
      notify("error", "Không thể lưu thiết lập", getErrorMessage(error, "Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title="Tính lương"
      description="Chọn cách hệ thống tính số giờ làm để tạo bảng lương."
      footer={
        mode && (
          <button type="button" onClick={save} disabled={saving || mode === savedMode} className={primaryButtonClassName}>
            {saving ? "Đang lưu" : "Lưu thiết lập"}
          </button>
        )
      }
    >
      {loadError ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</p>
      ) : !mode ? (
        <SectionSkeleton />
      ) : (
        <fieldset>
          <legend className="sr-only">Phương thức tính lương</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {MODES.map((option) => {
              const Icon = option.icon;
              const selected = mode === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-indigo-100 ${
                    selected ? "border-indigo-500 bg-indigo-50" : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="payroll-mode"
                    value={option.value}
                    checked={selected}
                    onChange={() => setMode(option.value)}
                    className="sr-only"
                  />
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      selected ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-950">{option.label}</span>
                    <span className="mt-0.5 block text-sm leading-6 text-slate-600">{option.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
    </SettingsSection>
  );
}
