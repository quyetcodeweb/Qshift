import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowPathIcon, ArrowRightIcon, ClockIcon } from "@heroicons/react/24/outline";
import { QQ } from "../components/QQ";
import DeviceTools from "../components/DeviceTools";
import api from "../services/api";
import { getUser } from "../utils/auth";
import { getCurrentPosition } from "../utils/position";
import { agenda, dateKey, localClock, shortDay, timeRange } from "../utils/personalSchedule";

function storedSchedule() {
  try {
    const data = JSON.parse(localStorage.getItem("qshift.agenda"));
    if (data?.owner === getUser()?.user_id && data?.saved) return data;
  } catch { /* Private browsing may disable storage. */ }
  return null;
}

function remember(shifts, owner) {
  try {
    if (getUser()?.user_id !== owner) return;
    const items = shifts.map(({ schedule_id, work_date, start_time, end_time, shift_name, role_name }) =>
      ({ schedule_id, work_date, start_time, end_time, shift_name, role_name }));
    localStorage.setItem("qshift.agenda", JSON.stringify({ owner, saved: Date.now(), shifts: items }));
    return true;
  } catch { return false; }
}

const linkStyle = "flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 font-semibold text-slate-700 shadow-sm transition hover:bg-indigo-50 active:scale-[.99]";
export default function EmployeeHome() {
  const [data, setData] = useState(null);
  const [clock, setClock] = useState(localClock);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [markError, setMarkError] = useState("");
  const pending = useRef(null);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const owner = getUser()?.user_id;
    try {
      const { data: result } = await api.get("/personal/today", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setData({ ...result, cached: remember(result.shifts, owner) });
      setError("");
    } catch (err) {
      if (controller.signal.aborted) return;
      setData(err.response ? null : storedSchedule());
      setError("Chưa thể tải lịch mới. Hãy kiểm tra kết nối.");
    }
    setClock(localClock());
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(() => setClock(localClock()), 15000);
    const update = () => { if (!document.hidden && navigator.onLine) refresh(); };
    const poll = setInterval(update, 120000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", refresh);
    return () => {
      pending.current?.abort();
      clearInterval(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", refresh);
    };
  }, [refresh]);

  const { active, action, message, next, missed } = agenda(data?.shifts || [], clock);
  const mark = async () => {
    if (busy || error || !action) return;
    setBusy(true);
    setMarkError("");
    try {
      const { data: { settings } } = await api.get("/attendance/settings");
      const payload = { schedule_id: active.schedule_id, action };
      if (settings.require_gps === true || String(settings.require_gps) === "1") {
        const { coords } = await getCurrentPosition();
        Object.assign(payload, { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy });
      }
      await api.post("/attendance/mark", payload);
      window.dispatchEvent(new Event("attendance-changed"));
      await refresh();
      window.appPopup?.({ type: "success", title: action === "check_in" ? "Đã chấm vào" : "Đã chấm ra" });
    } catch (err) {
      setMarkError(err.response?.data?.message || "Không thể chấm công. Kiểm tra mạng và quyền định vị.");
    } finally { setBusy(false); }
  };

  const offline = Boolean(data?.saved);
  const upcoming = offline ? data.shifts.filter(row => row.work_date >= dateKey(clock) || row.end_time <= row.start_time) : next;
  const request = data?.request;
  return (
    <div className="mx-auto max-w-5xl space-y-5 text-sm text-slate-800">
      <header className="flex items-center justify-between gap-4">
        <div>
          <p className="font-semibold capitalize text-indigo-700">{shortDay(dateKey(clock))} · Giờ Việt Nam</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">
            {data?.name ? "Chào " + data.name.split(" ").at(-1) + "!" : "Hôm nay"}
          </h1>
        </div>
        <button className="rounded-full bg-white p-3 shadow-sm hover:bg-indigo-50" onClick={refresh} aria-label="Cập nhật lịch"><ArrowPathIcon className="h-5 w-5"/></button>
      </header>
      {error && <p role="status" className="rounded-xl bg-amber-50 p-4 text-amber-900">{error}
        {offline && " Bản chỉ đọc lưu lúc " + new Date(data.saved).toLocaleString("vi-VN")}
        <button className="ml-2 underline" onClick={refresh}>Thử lại</button></p>}
      {!data && !error && <div className="h-60 animate-pulse rounded-3xl bg-slate-200" role="status"><span className="sr-only">Đang tải lịch</span></div>}
      {data && <div className="grid items-start gap-5 lg:grid-cols-[1.12fr_1fr]">
        {!offline && <section className="space-y-3">
          <div className="rounded-3xl bg-indigo-50 px-5 pb-5 pt-3 ring-1 ring-indigo-100 sm:px-6">
            <div className="mb-5 flex items-center gap-3 font-semibold text-indigo-900">
              <QQ mood={data.birthday ? "happy" : "idle"} size={56} className="shrink-0"/>
              <div>{data.birthday && <p>Chúc bạn sinh nhật vui vẻ!</p>}<p>{message}</p></div>
            </div>
            <p className="font-bold text-indigo-700">{active ? active.shift_name : "Ngày nghỉ"}</p>
            {active && <><h2 className="mt-1 text-3xl font-extrabold tabular-nums tracking-tight">{timeRange(active)}</h2>
              <p className="mt-1 text-slate-600">{[shortDay(active.work_date), active.role_name].filter(Boolean).join(" · ")}</p></>}
            {action && <button disabled={busy} onClick={mark} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 py-3.5 text-base font-bold text-white transition hover:bg-indigo-800 active:scale-[.99] disabled:opacity-60"><ClockIcon className="h-5 w-5"/>{busy ? "Đang kiểm tra…" : action === "check_in" ? "Chấm vào" : "Chấm ra"}</button>}
            {markError && <p role="alert" className="mt-3 text-red-700">{markError}</p>}
            <div className="mt-5 flex flex-wrap gap-4 border-t border-indigo-200 pt-4 font-semibold text-indigo-800">
              {active?.start > clock && !active.check_in && <Link to={"/attendance?late=15&shift=" + active.schedule_id}>Xin trễ</Link>}
              <Link to="/shifts?swap">Đổi ca</Link><Link to="/market">Nhận / nhường ca</Link>
            </div>
          </div>
          {request && <Link className={linkStyle} to={"/availabilityPage?month=" + request.month + "&year=" + request.year}>Đăng ký lịch rảnh tháng {request.month}/{request.year}<ArrowRightIcon className="h-4 w-4"/></Link>}
          {data.swaps > 0 && <Link className={linkStyle} to="/shifts?swap">{data.swaps} đề nghị đổi ca đang chờ bạn</Link>}
          {missed.length > 0 && <Link className={linkStyle} to="/attendance/history">Kiểm tra {missed.length} ca thiếu giờ vào</Link>}
        </section>}
        <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{offline ? "Lịch đã lưu" : "Ca tiếp theo"}</h2>
            {!offline && <Link to="/shifts" className="font-semibold text-indigo-700">Mở lịch</Link>}</div>
          {!upcoming.length && <p className="mt-4 text-slate-500">Chưa có ca sắp tới trong 60 ngày.</p>}
          <ul className="mt-2 divide-y divide-slate-100">{upcoming.slice(0, offline || showAll ? undefined : 5).map(row =>
            <li key={row.schedule_id} className="flex items-center justify-between gap-3 py-3">
              <div><p className="font-bold capitalize">{shortDay(row.work_date)}</p><span className="text-slate-500">{row.shift_name}</span></div>
              <b className="text-right tabular-nums">{timeRange(row)}</b>
            </li>)}</ul>
          {!offline && upcoming.length > 5 && <button className="mt-2 text-sm font-semibold text-indigo-700" onClick={() => setShowAll(!showAll)}>{showAll ? "Thu gọn" : "Xem thêm " + (upcoming.length - 5) + " ca"}</button>}
        </section>
      </div>}
      {data && !offline && <DeviceTools linked={data.linked} cached={data.cached}/>}
    </div>
  );
}
