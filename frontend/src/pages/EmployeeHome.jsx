import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  ArrowPathIcon, ArrowsRightLeftIcon, CalendarDaysIcon, ChevronRightIcon,
  ClockIcon, HandRaisedIcon, PlusCircleIcon, ExclamationCircleIcon,
} from "@heroicons/react/24/outline";
import { ShiftCard, WeekSchedule } from "../components/TodaySchedule";
import { shiftBounds } from "../../../shared/shiftTime.mjs";
import "./employeeHome.css";
import DeviceTools from "../components/DeviceTools";
import api from "../services/api";
import { getUser } from "../utils/auth";
import { getCurrentPosition } from "../utils/position";
import { agenda, dateKey, localClock } from "../utils/personalSchedule";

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

const fullDate = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "UTC", weekday: "long", day: "numeric", month: "long",
});

function Shortcuts({ lateId }) {
  const links = [
    lateId ? [<ClockIcon className="h-6 w-6"/>, "Xin trễ", "/attendance?late=15&shift=" + lateId] : [<ClockIcon className="h-6 w-6"/>, "Chấm công", "/attendance"],
    [<ArrowsRightLeftIcon className="h-6 w-6"/>, "Đổi ca", "/shifts?swap"],
    [<PlusCircleIcon className="h-6 w-6"/>, "Nhận ca", "/market"],
    [<HandRaisedIcon className="h-6 w-6"/>, "Nhường ca", "/market?mine"],
  ];
  return <nav aria-label="Thao tác nhanh" className="today-actions">
    {links.map(([icon, label, path]) => <Link key={label} to={path}>
      <span>{icon}</span>{label}
    </Link>)}
  </nav>;
}

function Reminders({ request, swaps, missed }) {
  const links = [
    missed > 0 && [<ExclamationCircleIcon className="h-5 w-5 shrink-0"/>, missed + " ca chưa ghi nhận giờ vào", "/attendance/history"],
    swaps > 0 && [<ArrowsRightLeftIcon className="h-5 w-5 shrink-0"/>, swaps + " đề nghị đổi ca đang chờ bạn", "/shifts?swap"],
    request && [<CalendarDaysIcon className="h-5 w-5 shrink-0"/>, "Đăng ký lịch rảnh tháng " + request.month + "/" + request.year,
      "/availabilityPage?month=" + request.month + "&year=" + request.year],
  ].filter(Boolean);
  if (!links.length) return null;
  return <section className="today-panel" aria-label="Việc cần làm">
    <h2 className="mb-1 text-base font-bold">Việc cần làm</h2>
    <div className="divide-y divide-slate-100">{links.map(([icon, label, path]) =>
      <Link key={path} to={path} className="flex items-center gap-3 py-3 font-semibold text-indigo-800 hover:text-indigo-600">
        {icon}{label}<ChevronRightIcon className="ml-auto h-4 w-4 shrink-0"/>
      </Link>)}</div>
  </section>;
}

export default function EmployeeHome() {
  const setAvailabilityAccess = useOutletContext();
  const [data, setData] = useState(null);
  const [clock, setClock] = useState(localClock);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [markError, setMarkError] = useState("");
  const pending = useRef(null);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setRefreshing(true);
    const owner = getUser()?.user_id;
    try {
      const { data: result } = await api.get("/personal/today", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setAvailabilityAccess(Boolean(result.request));
      setData({ ...result, cached: remember(result.shifts, owner) });
      setError("");
    } catch (err) {
      if (controller.signal.aborted) return;
      setData(err.response ? null : storedSchedule());
      setError("Chưa thể tải lịch mới. Hãy kiểm tra kết nối.");
    }
    setRefreshing(false);
    setClock(localClock());
  }, [setAvailabilityAccess]);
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

  const schedule = agenda(data?.shifts || [], clock);
  const { active, action, next, missed } = schedule;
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
  const upcoming = offline ? data.shifts.filter(row => shiftBounds(row).end > clock) : next;
  const time = new Date(clock).toISOString().slice(11, 16);
  const name = data?.name?.trim().split(/\s+/).at(-1);
  const lateId = active?.start > clock && !active.check_in ? active.schedule_id : null;
  return (
    <div className="today-home mx-auto max-w-6xl text-sm text-slate-800">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            {name ? "Chào " + name + "!" : "Hôm nay"}
          </h1>
          <p className="mt-1 text-slate-600 first-letter:uppercase">{fullDate.format(clock)}</p>
          {data?.birthday && <p className="mt-1 font-semibold text-indigo-700">Chúc bạn sinh nhật vui vẻ!</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:gap-4">
          <div className="text-right">
            <time className="text-xl font-bold tabular-nums" dateTime={time}>
              {time}
            </time>
            <p className="text-xs text-slate-500">Giờ Việt Nam</p>
          </div>
          <button className="today-refresh" onClick={refresh} aria-label={refreshing ? "Đang tải lịch" : "Cập nhật lịch"}
            disabled={refreshing || busy} title="Cập nhật lịch">
            <ArrowPathIcon className={"h-5 w-5 " + (refreshing ? "motion-safe:animate-spin" : "")}/>
          </button>
        </div>
      </header>
      {error && <div role="status" className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-amber-900">
        <p>{error}</p>
        {offline && <p>Bản chỉ đọc lưu lúc {new Date(data.saved).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.</p>}
        <button className="mt-1 py-2 font-bold underline" disabled={refreshing} onClick={refresh}>Thử lại</button>
      </div>}
      {!data && !error && <div className="today-layout motion-safe:animate-pulse" role="status">
        <span className="sr-only">Đang tải lịch</span>
        <div className="h-64 rounded-3xl bg-indigo-50"/><div className="h-80 rounded-3xl bg-white"/>
      </div>}
      {data && <div className={offline ? "" : "today-layout"}>
        {!offline && <div className="today-left">
          <ShiftCard schedule={schedule} clock={clock} birthday={data.birthday} mark={mark} busy={busy} markError={markError}/>
          <Shortcuts lateId={lateId}/>
          <Reminders request={data.request} swaps={data.swaps} missed={missed.length}/>
          <DeviceTools linked={data.linked} cached={data.cached}/>
        </div>}
        <WeekSchedule key={dateKey(clock)} shifts={data.shifts} clock={clock} next={upcoming} offline={offline}/>
      </div>}
    </div>
  );
}
