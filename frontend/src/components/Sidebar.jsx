import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  ArrowLeftOnRectangleIcon,
  BellIcon,
  ChevronRightIcon,
  KeyIcon,
  UserCircleIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import defaultEmployeeAvatar from "../assets/default-employee-avatar.svg";
import { getNavigation, NOTIFICATIONS_ITEM } from "./navigation";

function isItemActive(item, pathname) {
  const targetPath = item.path || item.to;
  return item.end
    ? pathname === targetPath
    : pathname === targetPath || pathname.startsWith(`${targetPath}/`);
}

function NavItem({ item, pathname, badge }) {
  const Icon = item.icon;
  const active = isItemActive(item, pathname);

  return (
    <NavLink
      to={item.to}
      aria-current={active ? "page" : undefined}
      className={`group flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors focus:outline-none ${
        active
          ? "bg-indigo-50 text-indigo-700"
          : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
      }`}
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {badge > 0 && (
        <span className="min-w-5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums text-white">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
      {active && badge === undefined && (
        <ChevronRightIcon className="h-4 w-4 text-indigo-500" aria-hidden="true" />
      )}
    </NavLink>
  );
}

function Avatar({ user, profile, className = "" }) {
  const name = profile?.name || user?.employee_name || user?.username || "Q";
  const avatarUrl = profile?.avatar_url || user?.avatar_url;

  return (
    <img
      src={avatarUrl || defaultEmployeeAvatar}
      alt={name}
      onError={(event) => {
        event.currentTarget.onerror = null;
        event.currentTarget.src = defaultEmployeeAvatar;
      }}
      className={`rounded-full border border-slate-200 object-cover ${className}`}
    />
  );
}

function AdminPasswordDialog({ open, onClose }) {
  const [form, setForm] = useState({
    currentPassword: "",
    password: "",
    confirmPassword: "",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open, saving]);

  if (!open) return null;

  const updateField = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));
  const close = (force = false) => {
    if (saving && !force) return;
    setForm({ currentPassword: "", password: "", confirmPassword: "" });
    onClose();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (
      !form.currentPassword ||
      !form.password ||
      form.password.length < 6 ||
      form.password !== form.confirmPassword
    ) {
      window.appPopup?.({
        type: "warning",
        title: "Kiểm tra lại mật khẩu",
        message:
          "Nhập mật khẩu hiện tại, mật khẩu mới từ 6 ký tự và xác nhận trùng khớp.",
      });
      return;
    }

    try {
      setSaving(true);
      await api.put("/users/me/password", {
        currentPassword: form.currentPassword,
        newPassword: form.password,
      });
      window.appPopup?.({
        type: "success",
        title: "Đã đổi mật khẩu",
        message: "Mật khẩu quản trị đã được cập nhật.",
      });
      setForm({ currentPassword: "", password: "", confirmPassword: "" });
      close(true);
    } catch (error) {
      window.appPopup?.({
        type: "error",
        title: "Không thể đổi mật khẩu",
        message:
          error.response?.data?.message ||
          error.response?.data?.error ||
          "Vui lòng thử lại.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10002] flex items-end justify-center bg-slate-950/40 p-4 backdrop-blur-sm sm:items-center"
      role="presentation"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-dialog-title"
      >
        <div className="border-b border-slate-100 px-5 py-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-indigo-600">
                Bảo mật tài khoản
              </p>
              <h2 id="password-dialog-title" className="mt-1 text-lg font-bold text-slate-950">
                Đổi mật khẩu quản trị
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Dùng mật khẩu hiện tại để xác nhận thay đổi.
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-950"
              aria-label="Đóng hộp thoại"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="space-y-4 px-5 py-5">
          {[
            ["currentPassword", "Mật khẩu hiện tại", "current-password"],
            ["password", "Mật khẩu mới", "new-password"],
            ["confirmPassword", "Xác nhận mật khẩu mới", "new-password"],
          ].map(([field, label, autoComplete]) => (
            <label key={field} className="block">
              <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
              <input
                type="password"
                autoComplete={autoComplete}
                value={form[field]}
                onChange={(event) => updateField(field, event.target.value)}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 transition placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
            </label>
          ))}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 p-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={close}
            className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <KeyIcon className="h-4 w-4" aria-hidden="true" />
            {saving ? "Đang lưu" : "Cập nhật mật khẩu"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Sidebar({
  role,
  user,
  profile,
  notificationCount,
  hasAvailabilityAccess,
  onLogout,
}) {
  const location = useLocation();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const navigation = getNavigation(role, hasAvailabilityAccess);
  const displayName =
    profile?.name || user?.employee_name || user?.username || "QShift user";
  const isAdmin = role === "ADMIN";

  return (
    <aside
      className="flex h-dvh w-72 shrink-0 flex-col border-r border-slate-200 bg-white px-4 py-5"
      aria-label="Điều hướng chính"
    >
      <div className="flex items-center justify-between px-2 py-2">
        <Link to="/" className="flex items-center gap-3 rounded-lg focus:outline-none">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white shadow-sm">
            Q
          </span>
          <span className="text-lg font-bold tracking-tight text-slate-950">QShift</span>
        </Link>
        <Link
          to={NOTIFICATIONS_ITEM.to}
          className="relative flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
          aria-label="Mở thông báo"
        >
          <BellIcon className="h-5 w-5" />
          {notificationCount > 0 && (
            <span className="absolute right-1.5 top-1.5 min-w-2 rounded-full bg-rose-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
              {notificationCount > 99 ? "99+" : notificationCount}
            </span>
          )}
        </Link>
      </div>

      <div className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <Avatar user={user} profile={profile} className="h-10 w-10 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-950">{displayName}</p>
          <p className="mt-0.5 text-xs font-medium text-slate-500">
            {isAdmin ? "Quản trị viên" : "Nhân viên"}
          </p>
        </div>
      </div>

      <nav className="mt-6 min-h-0 flex-1 overflow-y-auto pr-1">
        {navigation.map((section) => (
          <div key={section.label} className="mb-6">
            <p className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
              {section.label}
            </p>
            <div className="space-y-1">
              {section.items.map((item) => (
                <NavItem key={item.to} item={item} pathname={location.pathname} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-1 border-t border-slate-200 pt-4">
        {isAdmin ? (
          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
          >
            <KeyIcon className="h-5 w-5" aria-hidden="true" />
            Bảo mật tài khoản
          </button>
        ) : (
          <NavItem
            item={{ to: "/profile", label: "Hồ sơ cá nhân", icon: UserCircleIcon }}
            pathname={location.pathname}
          />
        )}
        <button
          type="button"
          onClick={onLogout}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
        >
          <ArrowLeftOnRectangleIcon className="h-5 w-5" aria-hidden="true" />
          Đăng xuất
        </button>
      </div>

      <AdminPasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </aside>
  );
}
