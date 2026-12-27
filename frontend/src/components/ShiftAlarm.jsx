import { useEffect, useRef, useState } from "react";
import { BellAlertIcon } from "@heroicons/react/24/outline";
import { alarmKey, enabledAlarm, pulse, shouldRing } from "../utils/shiftAlarm";
import { getUser } from "../utils/auth";
import Button from "./Button";

const previewEvent = "qshift-alarm-preview";
const changeEvent = "qshift-alarm-change";

export function AlarmControl() {
  const id = getUser()?.user_id;
  const [enabled, setEnabled] = useState(() => enabledAlarm(id));
  const [error, setError] = useState("");
  function toggle() {
    try {
      localStorage.setItem(alarmKey(id), enabled ? "no" : "yes");
      setEnabled(!enabled);
      setError("");
      window.dispatchEvent(new Event(changeEvent));
    } catch { setError("Cần cho phép lưu cài đặt trên thiết bị để bật chuông."); }
  }
  return <div className="rounded-xl bg-slate-50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" role="switch" aria-checked={enabled} onClick={toggle}
        className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-900">
        <span className={`h-6 w-11 rounded-full p-0.5 motion-safe:transition-colors ${enabled ? "bg-indigo-600" : "bg-slate-400"}`}>
          <span className={`block h-5 w-5 rounded-full bg-[#fff] shadow-sm motion-safe:transition-transform ${enabled ? "translate-x-5" : ""}`}/>
        </span>
        Chuông nhắc trước ca
      </button>
      <button type="button" className="min-h-11 font-semibold text-indigo-700 hover:underline"
        onClick={() => window.dispatchEvent(new Event(previewEvent))}>Nghe thử</button>
    </div>
    <p className="text-xs leading-5 text-slate-600">Chuông lặp tối đa 30 giây khi bạn đang dùng Qshift. Khi khóa màn hình hoặc đóng ứng dụng, âm báo theo cài đặt điện thoại.</p>
    {error && <p role="alert">{error}</p>}
  </div>;
}

// Keep a single player mounted across employee routes. Audio must be unlocked
// by a gesture in this page, even when the preference was saved previously.
export default function ShiftAlarm({ userId }) {
  const dialog = useRef(null);
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    const panel = dialog.current;
    let context, interval, timeout, disconnect;
    let lastTag;

    function unlock() {
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        context ??= new Audio();
        if (context.state !== "running") context.resume().catch(() => {});
      } catch { /* The visual alarm is available even when audio is blocked. */ }
    }
    function gesture() {
      if (enabledAlarm(userId) && context?.state !== "running") unlock();
    }
    function stop() {
      clearInterval(interval);
      clearTimeout(timeout);
      disconnect?.();
      disconnect = undefined;
      if (panel.open) panel.close();
    }
    function start(body, preview) {
      stop();
      setNotice({ body, preview, muted: false });
      panel.showModal();
      unlock();
      function tick() {
        disconnect?.();
        if (context?.state === "running") {
          disconnect = pulse(context);
          setNotice(prev => prev?.muted ? { ...prev, muted: false } : prev);
        } else {
          setNotice(prev => ({ ...prev, muted: true }));
        }
      }
      tick();
      interval = setInterval(tick, 1500);
      timeout = setTimeout(stop, preview ? 4500 : 30000);
    }
    function push({ data }) {
      if (document.hidden || !enabledAlarm(userId) || !shouldRing(data, userId) ||
          lastTag === data.tag || getUser()?.user_id !== userId) return;
      lastTag = data.tag;
      start(data.body, false);
    }
    function preview() { start("Đây là âm báo mẫu trên thiết bị này.", true); }
    function visibility() { if (document.hidden) stop(); }
    // A queued close event from an earlier alert can arrive after a new one opens.
    function closed() { if (!panel.open) stop(); }
    navigator.serviceWorker?.addEventListener("message", push);
    window.addEventListener(previewEvent, preview);
    window.addEventListener(changeEvent, gesture);
    window.addEventListener("click", gesture);
    window.addEventListener("keydown", gesture);
    document.addEventListener("visibilitychange", visibility);
    panel.addEventListener("close", closed);
    return () => {
      panel.removeEventListener("close", closed);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", gesture);
      window.removeEventListener("click", gesture);
      window.removeEventListener(changeEvent, gesture);
      window.removeEventListener(previewEvent, preview);
      navigator.serviceWorker?.removeEventListener("message", push);
      stop();
      context?.close().catch(() => {});
    };
  }, [userId]);

  return <dialog ref={dialog} aria-labelledby="alarm-title"
    className="m-auto w-[min(90vw,22rem)] rounded-3xl bg-white p-6 text-center text-slate-900 shadow-2xl backdrop:bg-slate-950/60">
    <BellAlertIcon className="mx-auto mb-3 h-12 w-12 text-indigo-600 motion-safe:animate-pulse" />
    <h2 id="alarm-title" className="text-xl font-bold">{notice?.preview ? "Nghe thử chuông" : "Sắp đến ca làm"}</h2>
    <p className="my-3 text-sm text-slate-600">{notice?.body}</p>
    {notice?.muted && <p className="mb-3 text-sm text-amber-700">Chưa phát được âm thanh. Kiểm tra quyền âm thanh của trình duyệt.</p>}
    <Button className="w-full" onClick={() => dialog.current.close()}>Tắt chuông</Button>
  </dialog>;
}
