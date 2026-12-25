import { useEffect, useState } from "react";
import api from "../../services/api";
import { SectionSkeleton, SettingsSection, Toggle } from "./SettingsSection";
import { getErrorMessage, notify, primaryButtonClassName, secondaryButtonClassName } from "./settingsUtils";

const EMAIL_GROUPS = [
  {
    label: "Vận hành",
    items: [
      { key: "schedule", label: "Lịch làm việc", description: "Ca mới, cập nhật lịch và thay đổi ca được công bố." },
      { key: "attendance", label: "Chấm công", description: "Kết quả check-in, check-out và các thay đổi liên quan." },
      { key: "attendance_reminder", label: "Nhắc chấm công", description: "Nhắc vào/ra ca và các mốc chấm công cần lưu ý." },
      { key: "shift_swap", label: "Yêu cầu đổi ca", description: "Yêu cầu đổi ca, xác nhận và kết quả xử lý." },
      { key: "availability", label: "Đăng ký lịch rảnh", description: "Yêu cầu đăng ký hoặc nhắc hoàn tất lịch rảnh." },
    ],
  },
  {
    label: "Cá nhân",
    items: [
      { key: "payroll", label: "Lương và phản hồi", description: "Khoản thưởng/phạt, bảng lương và phản hồi lương." },
      { key: "admin_reminder", label: "Nhắc nhở từ quản lý", description: "Ghi chú hoặc nhắc việc do quản lý gửi riêng." },
      { key: "bell", label: "Thông báo chung", description: "Các thông báo hệ thống không thuộc nhóm chuyên biệt." },
    ],
  },
  {
    label: "Bảo mật",
    items: [
      { key: "security", label: "Bảo mật tài khoản", description: "Mã OTP, cảnh báo đăng nhập và hoạt động bảo mật." },
    ],
  },
];

const ALL_KEYS = EMAIL_GROUPS.flatMap((group) => group.items.map((item) => item.key));

export default function EmailNotificationSettings() {
  const [prefs, setPrefs] = useState(null);
  const [savedPrefs, setSavedPrefs] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/employees/me/email-preferences")
      .then(({ data }) => {
        if (cancelled) return;
        setPrefs(data || {});
        setSavedPrefs(data || {});
      })
      .catch((error) => {
        if (!cancelled) setLoadError(getErrorMessage(error, "Không thể tải thiết lập email."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = prefs && savedPrefs && ALL_KEYS.some((key) => Boolean(prefs[key]) !== Boolean(savedPrefs[key]));
  const enabledCount = prefs ? ALL_KEYS.filter((key) => prefs[key]).length : 0;

  const setAll = (enabled) =>
    setPrefs(ALL_KEYS.reduce((next, key) => ({ ...next, [key]: enabled }), {}));

  const save = async () => {
    try {
      setSaving(true);
      const { data } = await api.put("/employees/me/email-preferences", prefs);
      setPrefs(data || prefs);
      setSavedPrefs(data || prefs);
      notify("success", "Đã lưu thiết lập", "Tùy chọn email thông báo đã được cập nhật.");
    } catch (error) {
      notify("error", "Không thể lưu thiết lập", getErrorMessage(error, "Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title="Email thông báo"
      description="Chọn những loại thông báo bạn muốn nhận qua email. Thông báo trong ứng dụng vẫn luôn hiển thị."
      footer={
        prefs && (
          <>
            <button type="button" onClick={() => setPrefs(savedPrefs)} disabled={!dirty || saving} className={secondaryButtonClassName}>
              Hoàn tác
            </button>
            <button type="button" onClick={save} disabled={!dirty || saving} className={primaryButtonClassName}>
              {saving ? "Đang lưu" : "Lưu thay đổi"}
            </button>
          </>
        )
      }
    >
      {loadError ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</p>
      ) : !prefs ? (
        <SectionSkeleton />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Đang bật <span className="font-semibold tabular-nums text-slate-950">{enabledCount}</span>/{ALL_KEYS.length} loại email
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAll(true)} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
                Bật tất cả
              </button>
              <button type="button" onClick={() => setAll(false)} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                Tắt tất cả
              </button>
            </div>
          </div>
          {EMAIL_GROUPS.map((group) => (
            <fieldset key={group.label}>
              <legend className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                {group.label}
              </legend>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {group.items.map((item) => (
                  <div key={item.key} className="px-4 py-3">
                    <Toggle
                      id={`email-pref-${item.key}`}
                      label={item.label}
                      description={item.description}
                      checked={Boolean(prefs[item.key])}
                      onChange={(value) => setPrefs((current) => ({ ...current, [item.key]: value }))}
                    />
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
