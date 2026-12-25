import { AnimatePresence } from "motion/react";
import { PopupOverlay, PopupPanel } from "../components/Popup";
import OperationalPageHeader from "../components/OperationalPageHeader";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Spinner } from "@material-tailwind/react/components/Spinner";
import {
  ArrowPathIcon,
  BellAlertIcon,
  BriefcaseIcon,
  CalendarDaysIcon,
  CameraIcon,
  CheckCircleIcon,
  ClockIcon,
  EnvelopeIcon,
  IdentificationIcon,
  KeyIcon,
  LockClosedIcon,
  MapPinIcon,
  PencilSquareIcon,
  PhoneIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserCircleIcon,
  UserIcon,
  UsersIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { API_URL } from "../services/api";
import defaultEmployeeAvatar from "../assets/default-employee-avatar.svg";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem("user")) || {};
  } catch {
    return {};
  }
}

function toDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return "Chưa cập nhật";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa cập nhật";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function money(value) {
  return Number(value || 0).toLocaleString("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  });
}

function resizeImageFile(file, maxSize = 760, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(
          1,
          maxSize / Math.max(image.width, image.height),
        );
        const width = Math.round(image.width * scale);
        const height = Math.round(image.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      image.onerror = reject;
      image.src = reader.result;
    };

    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function Field({ icon, label, children }) {
  const IconComponent = icon;

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
        <IconComponent className="h-4 w-4" />
        {label}
      </div>
      <div className="min-h-[24px] break-words text-sm font-semibold text-slate-900">
        {children || "Chưa cập nhật"}
      </div>
    </div>
  );
}

function TextInput({ label, icon, className = "", ...props }) {
  const IconComponent = icon;

  return (
    <label className={`block ${className}`}>
      <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
        <IconComponent className="h-4 w-4" />
        {label}
      </span>
      <input
        {...props}
        className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100 disabled:bg-slate-100 disabled:text-slate-500"
      />
    </label>
  );
}

const emailNotificationOptions = [
  { key: "schedule", label: "Lịch làm việc", description: "Ca mới, cập nhật lịch và thay đổi ca được công bố.", icon: CalendarDaysIcon, group: "Vận hành" },
  { key: "attendance", label: "Chấm công", description: "Kết quả check-in, check-out và các thay đổi liên quan.", icon: CheckCircleIcon, group: "Vận hành" },
  { key: "attendance_reminder", label: "Nhắc chấm công", description: "Nhắc vào/ra ca và các mốc chấm công cần lưu ý.", icon: ClockIcon, group: "Vận hành" },
  { key: "shift_swap", label: "Yêu cầu đổi ca", description: "Yêu cầu đổi ca, xác nhận và kết quả xử lý.", icon: ArrowPathIcon, group: "Vận hành" },
  { key: "availability", label: "Đăng ký lịch rảnh", description: "Yêu cầu đăng ký hoặc nhắc hoàn tất lịch rảnh.", icon: CalendarDaysIcon, group: "Vận hành" },
  { key: "payroll", label: "Lương và phản hồi", description: "Khoản thưởng/phạt, bảng lương và phản hồi lương.", icon: BriefcaseIcon, group: "Cá nhân" },
  { key: "admin_reminder", label: "Nhắc nhở từ admin", description: "Ghi chú hoặc nhắc việc do quản lý gửi riêng.", icon: BellAlertIcon, group: "Cá nhân" },
  { key: "bell", label: "Thông báo chung", description: "Các thông báo hệ thống không thuộc nhóm chuyên biệt.", icon: BellAlertIcon, group: "Cá nhân" },
  { key: "security", label: "Bảo mật tài khoản", description: "Cảnh báo đăng nhập và hoạt động bảo mật của tài khoản.", icon: ShieldCheckIcon, group: "Bảo mật" },
];

function EmailPreferenceRow({ item, checked, disabled, onChange }) {
  const Icon = item.icon;
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${checked ? "border-blue-200 bg-blue-50/60" : "border-gray-200 bg-white hover:border-gray-300"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${checked ? "bg-indigo-600 text-white" : "bg-gray-100 text-gray-600"}`}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-gray-900">{item.label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-gray-500">{item.description}</span>
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} className="h-5 w-5 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
    </label>
  );
}

function SelectInput({ label, icon, className = "", children, ...props }) {
  const IconComponent = icon;

  return (
    <label className={`block ${className}`}>
      <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
        <IconComponent className="h-4 w-4" />
        {label}
      </span>
      <select
        {...props}
        className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
      >
        {children}
      </select>
    </label>
  );
}

function ProfileSkeleton() {
  return (
    <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-slate-200 bg-white">
      <Spinner className="h-10 w-10 text-cyan-600" />
    </div>
  );
}

export default function ProfilePage() {
  const fileInputRef = useRef(null);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({});
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    password: "",
    confirmPassword: "",
    otp: "",
  });
  const [emailOtp, setEmailOtp] = useState("");
  const [sendingEmailOtp, setSendingEmailOtp] = useState(false);
  const [sendingPasswordOtp, setSendingPasswordOtp] = useState(false);
  const [emailPrefs, setEmailPrefs] = useState({});
  const [savingEmailPrefs, setSavingEmailPrefs] = useState(false);
  const [emailPrefsDirty, setEmailPrefsDirty] = useState(false);
  const [showEmailPrefs, setShowEmailPrefs] = useState(false);
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const account = useMemo(() => getStoredUser(), []);

  const setProfileForm = useCallback((employee) => {
    setForm({
      name: employee?.name || "",
      email: employee?.email || "",
      phone: employee?.phone || "",
      avatar_url: employee?.avatar_url || "",
      address: employee?.address || "",
      birth_date: toDateInput(employee?.birth_date),
      gender: employee?.gender || "",
      emergency_contact: employee?.emergency_contact || "",
      emergency_phone: employee?.emergency_phone || "",
      hire_date: toDateInput(employee?.hire_date),
      status: employee?.status || "Đang làm việc",
      hourly_rate: employee?.hourly_rate || 0,
    });
  }, []);

  const fetchProfile = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [profileResult, prefsResult] = await Promise.allSettled([
        axios.get(`${API_URL}/employees/me`, {
          headers: authHeaders(),
        }),
        axios.get(`${API_URL}/employees/me/email-preferences`, {
          headers: authHeaders(),
        }),
      ]);

      if (profileResult.status !== "fulfilled") {
        const loadError = profileResult.reason;
        throw new Error(
          loadError.response?.data?.message ||
            loadError.response?.data?.error ||
            "Khong the tai ho so ca nhan",
        );
      }

      setProfile(profileResult.value.data);
      setProfileForm(profileResult.value.data);
      if (prefsResult.status === "fulfilled") {
        setEmailPrefs(prefsResult.value.data || {});
        setEmailPrefsDirty(false);
      }
    } catch (err) {
      setError(
        err.message ||
          err.response?.data?.message ||
          err.response?.data?.error ||
          "Không thể tải hồ sơ cá nhân",
      );
    } finally {
      setLoading(false);
    }
  }, [setProfileForm]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  const updateForm = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const emailChanged = Boolean(
    profile?.email &&
    String(form.email || "").trim() &&
    String(profile.email || "").trim() !== String(form.email || "").trim(),
  );

  const requestEmailOtp = async (purpose = "email_change") => {
    try {
      if (purpose === "email_change") setSendingEmailOtp(true);
      if (purpose === "password_change") setSendingPasswordOtp(true);
      const endpoint =
        purpose === "password_change"
          ? `${API_URL}/users/me/password-otp`
          : `${API_URL}/employees/me/email-otp`;
      await axios.post(endpoint, { purpose }, { headers: authHeaders() });
      window.appPopup?.({
        type: "success",
        title: "Đã gửi mã OTP",
        message: "Vui lòng kiểm tra email để lấy mã xác minh.",
      });
    } catch (err) {
      notifyProfileError(
        err.response?.data?.message || "Không thể gửi mã OTP",
        "Không thể gửi OTP",
      );
    } finally {
      setSendingEmailOtp(false);
      setSendingPasswordOtp(false);
    }
  };

  const saveEmailPreferences = async (nextPrefs = emailPrefs) => {
    try {
      setSavingEmailPrefs(true);
      const res = await axios.put(
        `${API_URL}/employees/me/email-preferences`,
        nextPrefs,
        { headers: authHeaders() },
      );
      setEmailPrefs(res.data || nextPrefs);
      setEmailPrefsDirty(false);
    } catch (err) {
      notifyProfileError(
        err.response?.data?.message || "Không thể lưu thiết lập email",
        "Không thể lưu thiết lập",
      );
    } finally {
      setSavingEmailPrefs(false);
    }
  };

  const toggleEmailPref = (key) => {
    const next = { ...emailPrefs, [key]: !emailPrefs[key] };
    setEmailPrefs(next);
    setEmailPrefsDirty(true);
  };

  const setAllEmailPrefs = (enabled) => {
    setEmailPrefs(
      emailNotificationOptions.reduce((prefs, item) => ({ ...prefs, [item.key]: enabled }), {}),
    );
    setEmailPrefsDirty(true);
  };

  const emailPreferenceGroups = useMemo(
    () => ["Vận hành", "Cá nhân", "Bảo mật"].map((group) => ({
      group,
      items: emailNotificationOptions.filter((item) => item.group === group),
    })),
    [],
  );

  const employeePayload = useCallback(
    (source, overrides = {}) => ({
      name: String(source?.name || "").trim(),
      email: String(source?.email || "").trim(),
      phone: String(source?.phone || "").trim(),
      avatar_url: source?.avatar_url || null,
      address: String(source?.address || "").trim(),
      birth_date: toDateInput(source?.birth_date) || null,
      gender: source?.gender || null,
      emergency_contact: String(source?.emergency_contact || "").trim(),
      emergency_phone: String(source?.emergency_phone || "").trim(),
      hire_date: toDateInput(profile?.hire_date) || null,
      status: profile?.status || "Đang làm việc",
      hourly_rate: profile?.hourly_rate,
      ...overrides,
    }),
    [profile],
  );

  const handleAvatarFile = async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Vui lòng chọn đúng định dạng ảnh");
      return;
    }

    try {
      if (!profile?.employee_id) return;
      setSavingAvatar(true);
      setError("");
      setSuccess("");
      const imageData = await resizeImageFile(file);
      const res = await axios.put(
        `${API_URL}/employees/${profile.employee_id}`,
        employeePayload(profile, { avatar_url: imageData }),
        { headers: authHeaders() },
      );

      setProfile(res.data);
      setForm((prev) => ({
        ...prev,
        avatar_url: res.data?.avatar_url || imageData,
      }));
      setSuccess("Đã cập nhật ảnh hồ sơ");
      window.appPopup?.({
        type: "success",
        title: "Đã đổi ảnh hồ sơ",
        message: "Ảnh đại diện mới đã được lưu.",
      });
      setSavingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      const message =
        err.response?.data?.message ||
        err.response?.data?.error ||
        "Không thể cập nhật ảnh hồ sơ";
      setError(message);
      window.appPopup?.({
        type: "error",
        title: "Không thể đổi ảnh",
        message,
      });
      setSavingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const cancelEdit = () => {
    setProfileForm(profile);
    setEditing(false);
    setError("");
  };

  const saveProfile = async () => {
    if (!profile?.employee_id) return;
    if (!form.name.trim() || !form.phone.trim()) {
      setError("Vui lòng nhập tên và số điện thoại");
      return;
    }
    if (emailChanged && !emailOtp.trim()) {
      notifyProfileError("Vui lòng nhập mã OTP đã gửi tới email cũ");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setSuccess("");
      const res = await axios.put(
        `${API_URL}/employees/${profile.employee_id}`,
        {
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          avatar_url: form.avatar_url || null,
          address: form.address.trim(),
          birth_date: form.birth_date || null,
          gender: form.gender || null,
          emergency_contact: form.emergency_contact.trim(),
          emergency_phone: form.emergency_phone.trim(),
          hire_date: toDateInput(profile.hire_date) || null,
          status: profile.status || "Đang làm việc",
          hourly_rate: profile.hourly_rate,
          emailOtp: emailChanged ? emailOtp.trim() : undefined,
        },
        { headers: authHeaders() },
      );
      setProfile(res.data);
      setProfileForm(res.data);
      setEmailOtp("");
      setEditing(false);
      window.appPopup?.({
        type: "success",
        title: "Đã lưu thông tin",
        message: "Hồ sơ cá nhân đã được cập nhật.",
      });
      setSuccess("Đã cập nhật hồ sơ cá nhân");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Không thể lưu hồ sơ",
      );
    } finally {
      setSaving(false);
    }
  };

  const notifyProfileError = (message, title = "Cần kiểm tra lại") => {
    setError(message);
    window.appPopup?.({
      type: "warning",
      title,
      message,
    });
  };

  const changePassword = async () => {
    if (!passwordForm.currentPassword) {
      notifyProfileError("Vui lòng nhập mật khẩu cũ");
      return;
    }
    if (!passwordForm.password || passwordForm.password.length < 6) {
      notifyProfileError("Mật khẩu mới cần ít nhất 6 ký tự");
      return;
    }
    if (passwordForm.password !== passwordForm.confirmPassword) {
      notifyProfileError("Mật khẩu xác nhận chưa khớp");
      return;
    }
    if (!passwordForm.otp.trim()) {
      notifyProfileError("Vui lòng nhập mã OTP đã gửi tới email");
      return;
    }

    try {
      setSavingPassword(true);
      setError("");
      setSuccess("");
      await axios.put(
        `${API_URL}/users/me/password`,
        {
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.password,
          otp: passwordForm.otp.trim(),
        },
        { headers: authHeaders() },
      );
      setPasswordForm({
        currentPassword: "",
        password: "",
        confirmPassword: "",
        otp: "",
      });
      setSuccess("Đã đổi mật khẩu tài khoản");
      window.appPopup?.({
        type: "success",
        title: "Đã đổi mật khẩu",
        message: "Mật khẩu tài khoản đã được cập nhật.",
      });
      setShowPasswordDialog(false);
    } catch (err) {
      const message =
        err.response?.data?.message ||
        err.response?.data?.error ||
        "Không thể đổi mật khẩu";
      setError(message);
      window.appPopup?.({
        type: "error",
        title: "Không thể đổi mật khẩu",
        message,
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const statusStyle = String(profile?.status || "")
    .toLowerCase()
    .includes("thử")
    ? "bg-amber-50 text-amber-700 ring-amber-200"
    : "bg-emerald-50 text-emerald-700 ring-emerald-200";

  return (
    <>
      <div className="mx-auto max-w-7xl space-y-5 pb-8">
        <OperationalPageHeader title="Hồ sơ cá nhân" />
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5">
          <div className="relative bg-indigo-50/60 px-4 py-5 sm:px-6 lg:px-8">
            <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="flex items-center gap-4">
                <div className="relative h-20 w-20 shrink-0 sm:h-28 sm:w-28">
                  <img
                    src={form.avatar_url || defaultEmployeeAvatar}
                    onError={(event) => {
                      event.currentTarget.onerror = null;
                      event.currentTarget.src = defaultEmployeeAvatar;
                    }}
                    alt={form.name || "Ảnh hồ sơ"}
                    className="h-full w-full rounded-3xl border-4 border-white object-cover shadow-xl"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={savingAvatar}
                    className="absolute -bottom-2 -right-2 flex h-11 w-11 items-center justify-center rounded-xl !bg-gray-200 !text-black shadow-lg ring-1 ring-emerald-100 transition hover:scale-105 hover:!bg-emerald-50 disabled:cursor-wait disabled:opacity-70"
                    aria-label="Chọn ảnh hồ sơ"
                  >
                    {savingAvatar ? (
                      <ArrowPathIcon className="h-5 w-5 animate-spin" />
                    ) : (
                      <CameraIcon className="h-5 w-5" />
                    )}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(event) =>
                      handleAvatarFile(event.target.files?.[0])
                    }
                    className="hidden"
                  />
                </div>

                <div className="min-w-0 pb-2">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${statusStyle}`}
                    >
                      {profile?.status || "Đang làm việc"}
                    </span>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                      {profile?.username ||
                        account.username ||
                        "Tài khoản nhân viên"}
                    </span>
                  </div>
                  <h2 className="break-words text-xl font-bold text-slate-950">
                    {form.name || "Hồ sơ cá nhân"}
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 [&>button]:justify-center max-sm:[&>button]:grow">
                <button
                  type="button"
                  onClick={fetchProfile}
                  disabled={loading}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-indigo-50 disabled:opacity-60"
                >
                  <ArrowPathIcon className="h-5 w-5" />
                  Làm mới
                </button>
                <button
                  type="button"
                  onClick={() => setShowEmailPrefs(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-indigo-50"
                >
                  <EnvelopeIcon className="h-5 w-5" />
                  Thông báo email
                </button>
                {editing ? (
                  <>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      disabled={saving}
                      className="inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold transition hover:brightness-95 disabled:opacity-60"
                      style={{
                        backgroundColor: "#ffffff",
                        borderColor: "#cbd5e1",
                        color: "#0f172a",
                      }}
                    >
                      <XMarkIcon className="h-5 w-5" />
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={saveProfile}
                      disabled={saving}
                      className="qs-button"
                    >
                      <CheckCircleIcon className="h-5 w-5" />
                      {saving ? "Đang lưu" : "Lưu hồ sơ"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="qs-button"
                  >
                    <PencilSquareIcon className="h-5 w-5" />
                    Sửa thông tin
                  </button>
                )}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="p-4 sm:p-6">
              <ProfileSkeleton />
            </div>
          ) : (
            <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:p-8">
              <section className="space-y-5">
                {(error || success) && (
                  <div
                    className={`rounded-2xl border px-4 py-3 text-sm font-semibold ${
                      error
                        ? "border-red-200 bg-red-50 text-red-700"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {error || success}
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-black text-slate-950">
                        Thông tin cá nhân
                      </h2>
                      <p className="text-sm font-medium text-slate-500">
                        Các thông tin này dùng cho hồ sơ nhân sự và liên hệ nội
                        bộ.
                      </p>
                    </div>
                    <SparklesIcon className="hidden h-7 w-7 text-amber-500 sm:block" />
                  </div>

                  {editing ? (
                    <div className="grid gap-4 md:grid-cols-2">
                      <TextInput
                        label="Họ và tên"
                        icon={UserIcon}
                        value={form.name}
                        onChange={(event) =>
                          updateForm("name", event.target.value)
                        }
                      />
                      <TextInput
                        label="Số điện thoại"
                        icon={PhoneIcon}
                        value={form.phone}
                        onChange={(event) =>
                          updateForm("phone", event.target.value)
                        }
                      />
                      <div className="space-y-2">
                        <TextInput
                          label="Email"
                          icon={EnvelopeIcon}
                          type="email"
                          value={form.email}
                          onChange={(event) =>
                            updateForm("email", event.target.value)
                          }
                        />
                        {emailChanged && (
                          <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-3">
                            <p className="text-xs font-semibold text-cyan-900">
                              Email đang được đổi. Vui lòng xác minh mã OTP gửi
                              tới email cũ.
                            </p>
                            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                              <input
                                value={emailOtp}
                                onChange={(event) =>
                                  setEmailOtp(event.target.value)
                                }
                                inputMode="numeric"
                                maxLength={6}
                                placeholder="Nhập OTP"
                                className="h-10 flex-1 rounded-lg border border-cyan-200 bg-white px-3 text-sm font-bold text-slate-900 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                              />
                              <button
                                type="button"
                                onClick={() => requestEmailOtp("email_change")}
                                disabled={sendingEmailOtp}
                                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-black text-white transition hover:bg-indigo-700 disabled:opacity-60"
                              >
                                {sendingEmailOtp ? (
                                  <ArrowPathIcon className="h-4 w-4 animate-spin" />
                                ) : (
                                  <EnvelopeIcon className="h-4 w-4" />
                                )}
                                Gửi mã
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                      <TextInput
                        label="Ngày sinh"
                        icon={CalendarDaysIcon}
                        type="date"
                        value={form.birth_date}
                        onChange={(event) =>
                          updateForm("birth_date", event.target.value)
                        }
                      />
                      <SelectInput
                        label="Giới tính"
                        icon={UserCircleIcon}
                        value={form.gender}
                        onChange={(event) =>
                          updateForm("gender", event.target.value)
                        }
                      >
                        <option value="">Chưa cập nhật</option>
                        <option value="Nam">Nam</option>
                        <option value="Nữ">Nữ</option>
                        <option value="Khác">Khác</option>
                      </SelectInput>
                      <TextInput
                        label="Người liên hệ khẩn cấp"
                        icon={UsersIcon}
                        value={form.emergency_contact}
                        onChange={(event) =>
                          updateForm("emergency_contact", event.target.value)
                        }
                      />
                      <TextInput
                        label="SĐT khẩn cấp"
                        icon={ShieldCheckIcon}
                        value={form.emergency_phone}
                        onChange={(event) =>
                          updateForm("emergency_phone", event.target.value)
                        }
                      />
                      <label className="block md:col-span-2">
                        <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                          <MapPinIcon className="h-4 w-4" />
                          Địa chỉ
                        </span>
                        <textarea
                          value={form.address}
                          onChange={(event) =>
                            updateForm("address", event.target.value)
                          }
                          rows={4}
                          className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                      <Field icon={PhoneIcon} label="Số điện thoại">
                        {profile?.phone}
                      </Field>
                      <Field icon={EnvelopeIcon} label="Email">
                        {profile?.email}
                      </Field>
                      <Field icon={CalendarDaysIcon} label="Ngày sinh">
                        {formatDate(profile?.birth_date)}
                      </Field>
                      <Field icon={UserCircleIcon} label="Giới tính">
                        {profile?.gender}
                      </Field>
                      <Field icon={UsersIcon} label="Liên hệ khẩn cấp">
                        {profile?.emergency_contact}
                      </Field>
                      <Field icon={ShieldCheckIcon} label="SĐT khẩn cấp">
                        {profile?.emergency_phone}
                      </Field>
                      <Field icon={MapPinIcon} label="Địa chỉ">
                        {profile?.address}
                      </Field>
                      <Field icon={BriefcaseIcon} label="Ngày vào làm">
                        {formatDate(profile?.hire_date)}
                      </Field>
                    </div>
                  )}
                </div>
              </section>

              <aside className="space-y-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-950 text-white">
                      <IdentificationIcon className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-black text-slate-950">
                        Tài khoản
                      </h2>
                      <p className="text-sm font-medium text-slate-500">
                        Thông tin đăng nhập
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <Field icon={UserIcon} label="Tên đăng nhập">
                      {profile?.username || account.username}
                    </Field>
                    <Field icon={BriefcaseIcon} label="Lương theo giờ">
                      {money(profile?.hourly_rate)}
                    </Field>
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
                      Mức lương chỉ do admin quản lý và không thể chỉnh sửa tại
                      trang hồ sơ.
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPasswordDialog(true)}
                  className="qs-button qs-button--secondary w-full"
                >
                  <KeyIcon className="h-5 w-5" aria-hidden="true" />
                  Đổi mật khẩu
                </button>

              </aside>
            </div>
          )}
        </div>
      </div>
      <AnimatePresence>
        {showEmailPrefs && (
          <PopupOverlay className="qs-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 px-4 py-6 backdrop-blur-sm">
            <PopupPanel className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/70 bg-white shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <EnvelopeIcon className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-950">
                      Thông báo email
                    </h2>
                    <p className="text-sm font-medium text-slate-500">
                      Chọn nội dung muốn nhận qua email.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmailPrefs(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Đóng thiết lập email"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>

              <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
                <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm leading-6 text-blue-900">
                  Chỉ những nhóm được bật mới nhận email. Thông báo bên trong Qshift vẫn hiển thị bình thường để bạn không bỏ lỡ công việc.
                </div>
                {!profile?.email && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                    Hãy cập nhật email trong hồ sơ trước khi bật nhận thông báo.
                  </div>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold text-gray-500">{emailNotificationOptions.filter((item) => emailPrefs[item.key]).length}/{emailNotificationOptions.length} nhóm đang bật</span>
                  <div className="flex gap-2"><button type="button" disabled={savingEmailPrefs || !profile?.email} onClick={() => setAllEmailPrefs(true)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-blue-700 transition hover:bg-blue-50 disabled:opacity-50">Bật tất cả</button><button type="button" disabled={savingEmailPrefs || !profile?.email} onClick={() => setAllEmailPrefs(false)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-gray-600 transition hover:bg-gray-100 disabled:opacity-50">Tắt tất cả</button></div>
                </div>
                <div className="mt-4 space-y-5">
                  {emailPreferenceGroups.map(({ group, items }) => (
                    <section key={group}>
                      <h3 className="mb-2 text-xs font-extrabold uppercase tracking-[0.12em] text-gray-500">{group}</h3>
                      <div className="space-y-2">{items.map((item) => <EmailPreferenceRow key={item.key} item={item} checked={Boolean(emailPrefs[item.key])} disabled={savingEmailPrefs || !profile?.email} onChange={() => toggleEmailPref(item.key)} />)}</div>
                    </section>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-4">
                <span className="text-xs font-medium text-gray-500">{emailPrefsDirty ? "Bạn có thay đổi chưa lưu" : "Thiết lập đã được lưu"}</span>
                <button type="button" onClick={() => saveEmailPreferences()} disabled={!emailPrefsDirty || savingEmailPrefs || !profile?.email} className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"><CheckCircleIcon className="h-4 w-4" />{savingEmailPrefs ? "Đang lưu..." : "Lưu lựa chọn"}</button>
              </div>
            </PopupPanel>
          </PopupOverlay>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showPasswordDialog && (
          <PopupOverlay className="qs-overlay fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 px-0 py-0 backdrop-blur-sm sm:items-center sm:px-4 sm:py-6">
            <PopupPanel className="w-full max-h-[95dvh] overflow-y-auto rounded-t-2xl border border-white/70 bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <LockClosedIcon className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-950">
                      Đổi mật khẩu
                    </h2>
                    <p className="text-sm font-medium text-slate-500">
                      Xác minh email để bảo vệ tài khoản.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswordDialog(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Đóng đổi mật khẩu"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>
              <div className="space-y-4 px-5 py-5">
                <label className="block">
                  <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">
                    Mật khẩu hiện tại
                  </span>
                  <input
                    type="password"
                    value={passwordForm.currentPassword}
                    onChange={(event) =>
                      setPasswordForm((prev) => ({
                        ...prev,
                        currentPassword: event.target.value,
                      }))
                    }
                    autoComplete="current-password"
                    className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50"
                  />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">
                      Mật khẩu mới
                    </span>
                    <input
                      type="password"
                      value={passwordForm.password}
                      onChange={(event) =>
                        setPasswordForm((prev) => ({
                          ...prev,
                          password: event.target.value,
                        }))
                      }
                      autoComplete="new-password"
                      placeholder="Tối thiểu 6 ký tự"
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">
                      Xác nhận mật khẩu
                    </span>
                    <input
                      type="password"
                      value={passwordForm.confirmPassword}
                      onChange={(event) =>
                        setPasswordForm((prev) => ({
                          ...prev,
                          confirmPassword: event.target.value,
                        }))
                      }
                      autoComplete="new-password"
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">
                    Mã OTP email
                  </span>
                  <div className="flex gap-2">
                    <input
                      value={passwordForm.otp}
                      onChange={(event) =>
                        setPasswordForm((prev) => ({
                          ...prev,
                          otp: event.target.value,
                        }))
                      }
                      inputMode="numeric"
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="Nhập mã gồm 6 số"
                      className="h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50"
                    />
                    <button
                      type="button"
                      onClick={() => requestEmailOtp("password_change")}
                      disabled={sendingPasswordOtp}
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-sm font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
                    >
                      {sendingPasswordOtp ? (
                        <ArrowPathIcon className="h-4 w-4 animate-spin" />
                      ) : (
                        <EnvelopeIcon className="h-4 w-4" />
                      )}
                      Gửi mã
                    </button>
                  </div>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <button
                  type="button"
                  onClick={() => setShowPasswordDialog(false)}
                  className="h-11 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-700 transition hover:bg-slate-100"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={changePassword}
                  disabled={savingPassword}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  <LockClosedIcon className="h-4 w-4" />
                  {savingPassword ? "Đang đổi..." : "Đổi mật khẩu"}
                </button>
              </div>
            </PopupPanel>
          </PopupOverlay>
        )}
      </AnimatePresence>
    </>
  );
}
