import { preparePage } from "../utils/pageLoaders";
import InstallApp from "./InstallApp";
import "./employeeView.css";
import ThemeSwitch from "./ThemeSwitch";
import ShiftAlarm from "./ShiftAlarm";
import { AnimatePresence } from "motion/react";
import { PopupOverlay, PopupPanel } from "./Popup";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  BellIcon,
  EllipsisHorizontalIcon,
  KeyIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import Sidebar, { AdminPasswordDialog } from "./Sidebar";
import {
  getMobilePrimaryNavigation,
  getNavigation,
  NOTIFICATIONS_ITEM,
} from "./navigation";
import api from "../services/api";
import { getRole, getUser, logout } from "../utils/auth";

const AiManagerChat = lazy(() => import("./AiManagerChat"));

function isItemActive(item, pathname) {
  const targetPath = item.path || item.to;
  return item.end
    ? pathname === targetPath
    : pathname === targetPath || pathname.startsWith(`${targetPath}/`);
}

function MobileNavItem({ item, active, onClick, badge }) {
  const Icon = item.icon;
  const content = (
    <>
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span className="max-w-full truncate text-[10px] font-semibold leading-3">
        {item.label}
      </span>
      {badge > 0 && (
        <span
          className="absolute right-2 top-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white"
          aria-label={`${badge} thông báo chưa đọc`}
        />
      )}
    </>
  );
  const className = `relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 transition ${
    active
      ? "bg-indigo-50 text-indigo-700"
      : "text-slate-500 hover:bg-slate-100 hover:text-slate-950"
  }`;

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={className}
      aria-label={item.label}
      aria-pressed={active}
    >
      {content}
    </button>
  ) : (
    <Link to={item.to} className={className} aria-current={active ? "page" : undefined}>
      {content}
    </Link>
  );
}

function MobileMoreSheet({
  open,
  onClose,
  navigation,
  pathname,
  notificationCount,
  onChangePassword,
  onLogout,
}) {

  return (
    <AnimatePresence>
      {open && (
        <PopupOverlay className="fixed inset-0 z-50 lg:hidden" role="presentation">
          <button
            type="button"
            className="absolute inset-0 h-full w-full bg-slate-950/35 backdrop-blur-[1px]"
            onClick={onClose}
            aria-label="Đóng menu"
          />
          <PopupPanel as="section"
            className="absolute inset-x-0 bottom-0 max-h-[78dvh] overflow-y-auto rounded-t-2xl bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Thêm điều hướng"
          >
            <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-200" />
            <div className="mt-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-950">Thêm</h2>
              <button
                type="button"
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Đóng menu"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-3 space-y-5" aria-label="Điều hướng bổ sung">
              {navigation.map((section) => (
                <div key={section.label}>
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-slate-400">
                    {section.label}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const active = isItemActive(item, pathname);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={onClose}
                          className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${
                            active
                              ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                              : "border-slate-200 text-slate-700"
                          }`}
                        >
                          <Icon className="h-5 w-5" />
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="border-t border-slate-200 pt-4">
                <Link
                  to={NOTIFICATIONS_ITEM.to}
                  onClick={onClose}
                  className="flex min-h-12 items-center justify-between rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"
                >
                  <span className="flex items-center gap-2">
                    <BellIcon className="h-5 w-5" /> Thông báo
                  </span>
                  {notificationCount > 0 && (
                    <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs text-white">
                      {notificationCount > 99 ? "99+" : notificationCount}
                    </span>
                  )}
                </Link>
                {onChangePassword && (
                  <button
                    type="button"
                    onClick={onChangePassword}
                    className="mt-2 flex min-h-12 w-full items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"
                  >
                    <KeyIcon className="h-5 w-5" aria-hidden="true" />
                    Bảo mật tài khoản
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="mt-2 flex min-h-12 w-full items-center justify-center rounded-xl bg-rose-50 px-3 text-sm font-semibold text-rose-700"
                >
                  Đăng xuất
                </button>
              </div>
            </nav>
          </PopupPanel>
        </PopupOverlay>
      )}
    </AnimatePresence>
  );
}

export default function Layout() {
  const role = getRole();
  const user = useMemo(() => getUser() || {}, []);
  const location = useLocation();
  const [profile, setProfile] = useState(null);
  const employeeView = role === "EMPLOYEE" && ["/", "/market"].includes(location.pathname);
  const [notificationCount, setNotificationCount] = useState(0);
  const [hasAvailabilityAccess, setHasAvailabilityAccess] = useState(role === "ADMIN");
  const [moreOpen, setMoreOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const openAdminPassword = role === "ADMIN" ? () => {
    setMoreOpen(false);
    setPasswordOpen(true);
  } : undefined;

  const summaryPending = useRef(false);
  const refreshShellData = useCallback(async () => {
    if (summaryPending.current) return;
    summaryPending.current = true;
    try {
      const { data } = await api.get("/notifications?summary=1");
      setNotificationCount(Number(data?.unread_count || 0));
    } catch {
      // Keep the last known count if a background refresh fails.
    } finally {
      summaryPending.current = false;
    }
  }, []);

  useEffect(() => {
    const initialRefreshId = window.setTimeout(refreshShellData, 0);
    const intervalId = window.setInterval(() => {
      if (!document.hidden) refreshShellData();
    }, 15000);
    window.addEventListener("notification-count-changed", refreshShellData);
    return () => {
      window.clearTimeout(initialRefreshId);
      window.clearInterval(intervalId);
      window.removeEventListener("notification-count-changed", refreshShellData);
    };
  }, [refreshShellData]);

  useEffect(() => {
    if (role !== "EMPLOYEE") return;
    // The profile is only rendered by the desktop sidebar.
    const desktop = window.matchMedia("(min-width: 1024px)");
    const controller = new AbortController();
    const load = () => {
      if (!desktop.matches) return;
      desktop.removeEventListener("change", load);
      api.get("/employees/me", { signal: controller.signal })
        .then(({ data }) => setProfile(data || null))
        .catch(() => {});
    };
    desktop.addEventListener("change", load);
    load();
    return () => {
      desktop.removeEventListener("change", load);
      controller.abort();
    };
  }, [role]);

  useEffect(() => {
    if (role !== "EMPLOYEE") return undefined;
    const refreshAvailability = async () => {
      try {
        const { data } = await api.get("/availability/request/active");
        setHasAvailabilityAccess(Boolean(data?.active));
      } catch {
        setHasAvailabilityAccess(false);
      }
    };
    // The employee landing page already receives the current request with its agenda.
    if (window.location.pathname !== "/") refreshAvailability();
    const intervalId = window.setInterval(() => {
      if (!document.hidden) refreshAvailability();
    }, 60000);
    window.addEventListener("availability-access-changed", refreshAvailability);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("availability-access-changed", refreshAvailability);
    };
  }, [role]);

  const navigation = getNavigation(role, hasAvailabilityAccess);
  const primaryItems = getMobilePrimaryNavigation(role, hasAvailabilityAccess);
  const moreItem = { to: "#more", label: "Thêm", icon: EllipsisHorizontalIcon };

  return (
    <div onPointerOver={preparePage} onFocus={preparePage} onPointerDown={preparePage}
      data-employee-view={employeeView || undefined} className="min-h-dvh bg-[var(--qs-canvas)] lg:flex lg:h-dvh lg:overflow-hidden">
      {role === "EMPLOYEE" && <ShiftAlarm userId={user.user_id}/>}
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Bỏ qua điều hướng
      </a>
      <div className="hidden lg:block">
        <Sidebar
          role={role}
          user={user}
          profile={profile}
          notificationCount={notificationCount}
          hasAvailabilityAccess={hasAvailabilityAccess}
          onChangePassword={openAdminPassword}
          onLogout={logout}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
          <Link to="/" className="flex items-center gap-2 font-bold text-slate-950">
            <img src="/qq-96.png" alt="" className="h-8 w-8 rounded-lg" />
            QShift
          </Link>
          <div className="flex items-center gap-1">
            <InstallApp compact />
            <ThemeSwitch />
            <Link
              to="/notifications"
              className="relative flex h-11 w-11 items-center justify-center rounded-xl text-slate-600"
              aria-label="Mở thông báo"
            >
              <BellIcon className="h-5 w-5" />
              {notificationCount > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
              )}
            </Link>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex="-1"
          className="min-w-0 flex-1 overflow-x-hidden px-4 py-5 pb-28 outline-none sm:px-6 lg:pb-12 lg:overflow-y-auto lg:px-8 lg:py-8"
        >
          <Suspense fallback={<p role="status" className="p-4 text-sm text-slate-600">Đang tải…</p>}>
            <Outlet context={setHasAvailabilityAccess} />
          </Suspense>
        </main>
      </div>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex gap-1 border-t border-slate-200 bg-white/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur lg:hidden"
        aria-label="Điều hướng chính trên di động"
      >
        {primaryItems.map((item) => (
          <MobileNavItem
            key={item.to}
            item={item}
            active={isItemActive(item, location.pathname)}
          />
        ))}
        <MobileNavItem
          item={moreItem}
          active={moreOpen}
          onClick={() => setMoreOpen(true)}
          badge={notificationCount}
        />
      </nav>
      <MobileMoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        navigation={navigation}
        pathname={location.pathname}
        notificationCount={notificationCount}
        onChangePassword={openAdminPassword}
        onLogout={logout}
      />
      <AnimatePresence>
        {role === "ADMIN" && passwordOpen && (
          <AdminPasswordDialog onClose={() => setPasswordOpen(false)} />
        )}
      </AnimatePresence>
      <Suspense fallback={null}><AiManagerChat /></Suspense>
    </div>
  );
}
