import { usePopupMotion } from "./usePopupMotion";
import { PopupPanel, PopupOverlay } from "./Popup";
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion as Motion, useReducedMotion } from "motion/react";
import { ExclamationTriangleIcon as AlertTriangle, BellIcon as Bell, CheckCircleIcon as CheckCircle2, InformationCircleIcon as Info, XMarkIcon as X, XCircleIcon as XCircle } from "@heroicons/react/24/outline";
import Button from "./Button";

const DEFAULT_DURATION = 5200;


const typeConfig = {
  success: {
    icon: CheckCircle2,
    label: "Thành công",
    accent: "#059669",
    accentSoft: "bg-emerald-50 text-emerald-600",
    accentBorder: "border-emerald-200",
    accentText: "text-emerald-700",
  },
  error: {
    icon: XCircle,
    label: "Lỗi",
    accent: "#dc2626",
    accentSoft: "bg-red-50 text-red-600",
    accentBorder: "border-red-200",
    accentText: "text-red-700",
  },
  warning: {
    icon: AlertTriangle,
    label: "Cảnh báo",
    accent: "#d97706",
    accentSoft: "bg-amber-50 text-amber-600",
    accentBorder: "border-amber-200",
    accentText: "text-amber-700",
  },
  info: {
    icon: Info,
    label: "Thông tin",
    accent: "#0284c7",
    accentSoft: "bg-sky-50 text-sky-600",
    accentBorder: "border-sky-200",
    accentText: "text-sky-700",
  },
  default: {
    icon: Bell,
    label: "Thông báo",
    accent: "#7c3aed",
    accentSoft: "bg-violet-50 text-violet-600",
    accentBorder: "border-violet-200",
    accentText: "text-violet-700",
  },
};

function guessType(message, requestedType) {
  if (requestedType && typeConfig[requestedType]) return requestedType;

  const text = String(message || "").toLowerCase();
  if (text.includes("lỗi") || text.includes("không thể") || text.includes("thất bại")) return "error";
  if (text.includes("vui lòng") || text.includes("cảnh báo") || text.includes("sắp")) return "warning";
  if (text.includes("đã") || text.includes("thành công") || text.includes("hoàn tất")) return "success";
  return "default";
}

function defaultTitle(type) {
  if (type === "error") return "Có lỗi xảy ra";
  if (type === "warning") return "Cần chú ý";
  return typeConfig[type]?.label || "Thông báo";
}

function normalizeToast(input) {
  if (typeof input === "object" && input !== null) {
    const message = input.message || input.title || "";
    const type = guessType(message, input.type);
    return {
      id: input.id || Date.now() + Math.random(),
      type,
      title: input.title || defaultTitle(type),
      message: input.message || "",
      duration: input.duration ?? DEFAULT_DURATION,
      action: input.action,
    };
  }

  const message = String(input ?? "");
  const type = guessType(message);
  return {
    id: Date.now() + Math.random(),
    type,
    title: defaultTitle(type),
    message,
    duration: DEFAULT_DURATION,
  };
}

function normalizeConfirm(input) {
  if (typeof input === "object" && input !== null) {
    const message = input.message || "";
    const type = guessType(message || input.title, input.type || "warning");
    return {
      title: input.title || "Xác nhận thao tác",
      message,
      type,
      confirmText: input.confirmText || "Xác nhận",
      cancelText: input.cancelText || "Hủy",
      resolve: input.resolve,
    };
  }

  return {
    title: "Xác nhận thao tác",
    message: String(input ?? ""),
    type: "warning",
    confirmText: "Xác nhận",
    cancelText: "Hủy",
  };
}

const NotificationItem = forwardRef(function NotificationItem({ toast, onDismiss }, ref) {
  const cfg = typeConfig[toast.type] || typeConfig.default;
  const Icon = cfg.icon;
  const track = useRef(null);
  const reduced = useReducedMotion();
  const animation = usePopupMotion("right");
  const persistent = toast.type === "error" && toast.action?.label;

  useEffect(() => {
    if (persistent) return;
    const bar = track.current;
    const card = bar.closest("[data-toast]");
    const duration = Math.max(toast.duration || DEFAULT_DURATION, 800);
    if (!bar.animate) {
      const timer = window.setTimeout(() => onDismiss(toast.id), duration);
      return () => window.clearTimeout(timer);
    }
    const animation = bar.animate(
      [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
      { duration, fill: "forwards" },
    );
    animation.onfinish = () => onDismiss(toast.id);
    const sync = () => {
      if (document.hidden || card.matches(":focus-within") ||
          (window.matchMedia("(hover: hover)").matches && card.matches(":hover"))) {
        animation.pause();
      } else if (animation.playState === "paused") {
        animation.play();
      }
    };
    const events = ["mouseenter", "mouseleave", "focusin", "focusout"];
    events.forEach(event => card.addEventListener(event, sync));
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      animation.onfinish = null;
      animation.cancel();
      events.forEach(event => card.removeEventListener(event, sync));
      document.removeEventListener("visibilitychange", sync);
    };
  }, [onDismiss, persistent, toast.duration, toast.id]);

  return (
    <Motion.div
      ref={ref}
      data-toast
      layout={reduced ? false : "position"}
      {...animation}
      className="pointer-events-auto relative w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg shadow-slate-900/10"
      role={toast.type === "error" ? "alert" : "status"}
    >
      <div className="flex items-start gap-3 py-2 pl-4 pr-2">
        <Icon className={"mt-2.5 h-5 w-5 shrink-0 " + cfg.accentText} aria-hidden="true" />
        <div className="min-w-0 flex-1 py-2 text-sm [overflow-wrap:anywhere]">
          <p className="font-bold text-slate-950">{toast.title}</p>
          {toast.message && toast.message !== toast.title && (
            <p className="mt-1 whitespace-pre-line text-slate-600">{toast.message}</p>
          )}
          {toast.action?.label && (
            <button type="button" onClick={toast.action.onClick} className="min-h-11 font-semibold text-indigo-700 hover:underline">
              {toast.action.label}
            </button>
          )}
        </div>
        <button type="button" onClick={() => onDismiss(toast.id)} aria-label="Đóng thông báo"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
          <X className="h-5 w-5" />
        </button>
      </div>
      {!persistent && <div aria-hidden="true" ref={track} className="h-0.5 origin-left motion-reduce:invisible" style={{ background: cfg.accent }} />}
    </Motion.div>
  );
});

function NotificationStack({ toasts, onDismiss }) {
  const [limit, setLimit] = useState(() => window.innerWidth < 640 ? 2 : 3);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setLimit(query.matches ? 2 : 3);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return (
    <div className="pointer-events-none fixed right-3 top-3 z-[10002] flex w-[calc(100vw-1.5rem)] max-w-[380px] flex-col gap-2 sm:right-4 sm:top-4">
      <AnimatePresence mode="popLayout">
        {toasts.slice(0, limit).map(toast => (
          <NotificationItem key={toast.id} toast={toast} onDismiss={onDismiss} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ConfirmDialog({ confirm, onClose }) {
  const cfg = typeConfig[confirm?.type] || typeConfig.warning;
  const Icon = cfg.icon;

  return (
    <AnimatePresence>
      {confirm && (
        <PopupOverlay
          className="qs-overlay fixed inset-0 z-[10001] flex items-end justify-center bg-slate-950/35 p-3 backdrop-blur-sm sm:items-center"
        >
          <PopupPanel
            className={"w-full max-w-md overflow-hidden rounded-2xl border bg-white shadow-2xl shadow-slate-950/20 " + cfg.accentBorder}
          >
            <div className="flex gap-3 px-4 pb-4 pt-5 sm:px-5">
              <div
                className={"flex h-11 w-11 shrink-0 items-center justify-center rounded-xl " + cfg.accentSoft}
              >
                <Icon className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-black text-slate-950">{confirm.title}</div>
                <div className="mt-1 whitespace-pre-line text-sm font-medium leading-6 text-slate-600">
                  {confirm.message}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onClose(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/70 p-4 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => onClose(false)}>{confirm.cancelText}</Button>
              <Button variant={confirm.type === "error" || /xóa|từ chối/i.test(confirm.confirmText) ? "danger" : "primary"} onClick={() => onClose(true)}>
                {confirm.confirmText}
              </Button>
            </div>
          </PopupPanel>
        </PopupOverlay>
      )}
    </AnimatePresence>
  );
}

export default function AppPopupProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmQueue, setConfirmQueue] = useState([]);
  const nativeAlertRef = useRef(null);

  const dismissToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((input) => {
    const nextToast = normalizeToast(input);
    setToasts(current => current.some(t => t.id === nextToast.id || (
      !t.action && !nextToast.action && t.type === nextToast.type &&
      t.title === nextToast.title && t.message === nextToast.message
    )) ? current : [...current, nextToast]);
    return nextToast.id;
  }, []);

  const currentConfirm = confirmQueue[0] || null;

  const closeConfirm = useCallback(
    (value) => {
      if (currentConfirm?.resolve) currentConfirm.resolve(value);
      setConfirmQueue((current) => current.slice(1));
    },
    [currentConfirm],
  );

  const api = useMemo(
    () => ({
      notify: pushToast,
      confirm: (input) =>
        new Promise((resolve) => {
          setConfirmQueue((current) => [
            ...current,
            normalizeConfirm({ ...normalizeConfirm(input), resolve }),
          ]);
        }),
    }),
    [pushToast],
  );

  useEffect(() => {
    nativeAlertRef.current = window.alert;

    window.appPopup = api.notify;
    window.appConfirm = api.confirm;
    window.alert = (message) => {
      api.notify(message);
    };

    return () => {
      if (nativeAlertRef.current) window.alert = nativeAlertRef.current;
      delete window.appPopup;
      delete window.appConfirm;
    };
  }, [api]);

  return (
    <>
      {children}
      <NotificationStack toasts={toasts} onDismiss={dismissToast} />
      <ConfirmDialog confirm={currentConfirm} onClose={closeConfirm} />
    </>
  );
}
