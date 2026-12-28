import { useEffect, useRef, useState } from "react";
import { BellAlertIcon } from "@heroicons/react/24/outline";
import { alarmKey, enabledAlarm, pulse, shouldRing, loopTrack, selectedTrack, trackKey, tracks } from "../utils/shiftAlarm";
import { getUser } from "../utils/auth";
import Button from "./Button";

const previewEvent = "qshift-alarm-preview";
const changeEvent = "qshift-alarm-change";

export function AlarmControl() {
  const id = getUser()?.user_id;
  const [enabled, setEnabled] = useState(() => enabledAlarm(id));
  const [track, setTrack] = useState(() => selectedTrack(id));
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
    <label className="mb-2 block text-xs font-semibold text-slate-700">Nhạc đánh thức
      <select className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900"
        value={track.id} onChange={event => {
          try {
            localStorage.setItem(trackKey(id), event.target.value);
            setTrack(selectedTrack(id));
            setError("");
            window.dispatchEvent(new Event(changeEvent));
          } catch { setError("Không lưu được nhạc trên thiết bị này."); }
        }}>
        {tracks.map(item => <option key={item.id} value={item.id}>{item.name} · {item.style}</option>)}
      </select>
    </label>
    <p className="text-xs leading-5 text-slate-600">Nhạc lặp tối đa 60 giây khi đang mở Qshift. Hãy chỉnh âm lượng phương tiện trước khi nghe thử. Khi khóa máy hoặc đóng ứng dụng, điện thoại dùng âm thông báo hệ thống.</p>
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
    let lastTag, run = 0, playing = false;
    const sounds = new Map();
    function load(track) {
      if (!sounds.has(track.id)) {
        const audio = context;
        sounds.set(track.id, fetch("/alarms/" + track.id + ".mp3")
          .then(response => {
            if (!response.ok) throw new Error("Audio unavailable");
            return response.arrayBuffer();
          })
          .then(bytes => audio.decodeAudioData(bytes))
          .catch(() => { sounds.delete(track.id); return null; }));
      }
      return sounds.get(track.id);
    }

    function unlock() {
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        context ??= new Audio();
        if (context.state !== "running") context.resume().catch(() => {});
      } catch { /* The visual alarm is available even when audio is blocked. */ }
    }
    function resume() {
      if (panel.open) unlock();
    }
    function gesture() {
      if (!enabledAlarm(userId)) return;
      if (context?.state !== "running") unlock();
      if (context) load(selectedTrack(userId));
    }
    function stop() {
      run++;
      playing = false;
      clearInterval(interval);
      clearTimeout(timeout);
      disconnect?.();
      disconnect = undefined;
      if (context) context.onstatechange = null;
      if (panel.open) panel.close();
    }
    function start(body, preview) {
      stop();
      const token = run;
      const track = selectedTrack(userId);
      setNotice({ body, preview, muted: false, track });
      panel.showModal();
      unlock();
      timeout = setTimeout(stop, preview ? 24000 : 60000);
      const tick = () => {
        if (run !== token || playing) return;
        if (context?.state !== "running") {
          setNotice(prev => prev?.muted ? prev : { ...prev, muted: true });
          return;
        }
        setNotice(prev => prev?.muted ? { ...prev, muted: false } : prev);
        disconnect?.();
        disconnect = pulse(context);
      };
      // Keep a local fallback if the download is slow or unavailable.
      interval = setInterval(tick, 1500);
      if (context) load(track).then(buffer => {
        if (run !== token || !buffer) return;
        disconnect?.();
        disconnect = loopTrack(context, buffer);
        playing = true;
        clearInterval(interval);
        const refresh = () => {
          if (token === run) setNotice(prev => ({ ...prev, muted: context.state !== "running" }));
        };
        context.onstatechange = refresh;
        refresh();
      });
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
    panel.addEventListener("resume-alarm", resume);
    navigator.serviceWorker?.addEventListener("message", push);
    window.addEventListener(previewEvent, preview);
    window.addEventListener(changeEvent, gesture);
    window.addEventListener("click", gesture);
    window.addEventListener("keydown", gesture);
    document.addEventListener("visibilitychange", visibility);
    panel.addEventListener("close", closed);
    return () => {
      panel.removeEventListener("resume-alarm", resume);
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
    <p className="mt-2 font-semibold text-indigo-700">{notice?.track?.name}</p>
    <p className="my-3 text-sm text-slate-600">{notice?.body}</p>
    {notice?.muted && <p className="mb-3 text-sm text-amber-700">Chưa phát được âm thanh. Kiểm tra quyền âm thanh của trình duyệt.</p>}
    {notice?.muted && <Button className="mb-2 w-full" onClick={() => dialog.current.dispatchEvent(new Event("resume-alarm"))}>Phát nhạc</Button>}
    <Button className="w-full" onClick={() => dialog.current.close()}>Tắt chuông</Button>
  </dialog>;
}
