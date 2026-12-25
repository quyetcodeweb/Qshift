import { useState } from "react";
import { EnvelopeIcon, KeyIcon } from "@heroicons/react/24/outline";
import api from "../../services/api";
import { Field, SettingsSection } from "./SettingsSection";
import { getErrorMessage, inputClassName, notify, primaryButtonClassName, secondaryButtonClassName } from "./settingsUtils";

const EMPTY_FORM = { currentPassword: "", password: "", confirmPassword: "", otp: "" };

export default function SecuritySettings({ user }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [saving, setSaving] = useState(false);

  const updateField = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const sendOtp = async () => {
    try {
      setSendingOtp(true);
      await api.post("/users/me/password-otp", { purpose: "password_change" });
      setOtpSent(true);
      notify("success", "Đã gửi mã OTP", "Vui lòng kiểm tra email để lấy mã xác minh.");
    } catch (error) {
      notify("error", "Không thể gửi OTP", getErrorMessage(error, "Vui lòng thử lại."));
    } finally {
      setSendingOtp(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!form.currentPassword || form.password.length < 6) {
      notify("warning", "Kiểm tra lại mật khẩu", "Nhập mật khẩu hiện tại và mật khẩu mới từ 6 ký tự.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      notify("warning", "Mật khẩu chưa khớp", "Mật khẩu xác nhận phải trùng với mật khẩu mới.");
      return;
    }
    if (!form.otp.trim()) {
      notify("warning", "Thiếu mã OTP", "Gửi mã OTP và nhập mã đã nhận qua email.");
      return;
    }

    try {
      setSaving(true);
      await api.put("/users/me/password", {
        currentPassword: form.currentPassword,
        newPassword: form.password,
        otp: form.otp.trim(),
      });
      setForm(EMPTY_FORM);
      setOtpSent(false);
      notify("success", "Đã đổi mật khẩu", "Mật khẩu tài khoản đã được cập nhật.");
    } catch (error) {
      notify("error", "Không thể đổi mật khẩu", getErrorMessage(error, "Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title="Thông tin đăng nhập"
        description="Tài khoản bạn đang sử dụng để truy cập QShift."
      >
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <dt className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500">
              Tên đăng nhập
            </dt>
            <dd className="mt-1 truncate text-sm font-semibold text-slate-950">
              {user?.username || "—"}
            </dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <dt className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500">
              Vai trò
            </dt>
            <dd className="mt-1 text-sm font-semibold text-slate-950">
              {user?.role === "ADMIN" ? "Quản trị viên" : "Nhân viên"}
            </dd>
          </div>
        </dl>
      </SettingsSection>

      <form onSubmit={submit}>
        <SettingsSection
          title="Đổi mật khẩu"
          description="Để bảo vệ tài khoản, mỗi lần đổi mật khẩu cần mật khẩu hiện tại và mã OTP gửi tới email của bạn."
          footer={
            <button type="submit" disabled={saving} className={primaryButtonClassName}>
              <KeyIcon className="h-4 w-4" aria-hidden="true" />
              {saving ? "Đang lưu" : "Cập nhật mật khẩu"}
            </button>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Mật khẩu hiện tại">
                <input
                  type="password"
                  autoComplete="current-password"
                  value={form.currentPassword}
                  onChange={updateField("currentPassword")}
                  className={inputClassName}
                />
              </Field>
            </div>
            <Field label="Mật khẩu mới" hint="Tối thiểu 6 ký tự.">
              <input
                type="password"
                autoComplete="new-password"
                value={form.password}
                onChange={updateField("password")}
                className={inputClassName}
              />
            </Field>
            <Field label="Xác nhận mật khẩu mới">
              <input
                type="password"
                autoComplete="new-password"
                value={form.confirmPassword}
                onChange={updateField("confirmPassword")}
                className={inputClassName}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field
                label="Mã OTP"
                hint={otpSent ? "Mã đã được gửi. Kiểm tra cả hộp thư rác nếu chưa thấy." : undefined}
              >
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={form.otp}
                    onChange={updateField("otp")}
                    placeholder="Nhập mã 6 số"
                    className={inputClassName}
                  />
                  <button
                    type="button"
                    onClick={sendOtp}
                    disabled={sendingOtp}
                    className={`${secondaryButtonClassName} shrink-0`}
                  >
                    <EnvelopeIcon className="h-4 w-4" aria-hidden="true" />
                    {sendingOtp ? "Đang gửi" : otpSent ? "Gửi lại mã" : "Gửi mã OTP"}
                  </button>
                </div>
              </Field>
            </div>
          </div>
        </SettingsSection>
      </form>
    </div>
  );
}
