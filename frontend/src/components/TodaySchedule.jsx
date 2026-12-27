import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRightIcon, CalendarDaysIcon, CheckCircleIcon, ChevronDownIcon, ClockIcon, MoonIcon,
} from "@heroicons/react/24/outline";
import { dateKey, durationLabel, scheduleWeek, shortDay, timeRange } from "../utils/personalSchedule";
import { QQ } from "./QQ";

const weekdays = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

function Sky({ night, birthday }) {
  return <div className="today-sky" aria-hidden="true">
    <svg viewBox="0 0 160 160" fill="white">
      {night ? <path fill="#ffefb3" d="M109 15a18 18 0 1 0 22 22 19 19 0 0 1-22-22Z"/> :
        <g fill="#ffda80"><circle cx="116" cy="32" r="24" opacity=".21"/><circle cx="116" cy="32" r="16"/></g>}
      <path opacity=".55" d="M81 51q0-7 9-7c3-13 22-14 26-2q14-2 14 9ZM8 83q0-6 8-6c2-10 14-10 18-3q11-1 12 9Z"/>
      <path d="m42 24 2 7 6 2-6 2-2 7-2-7-6-2 6-2Zm98 45 1.5 5 5 1.5-5 1.5-1.5 5-1.5-5-5-1.5 5-1.5Z"/>
      <circle cx="67" cy="15" r="2"/><circle cx="21" cy="57" r="2"/>
      <ellipse cx="80" cy="135" rx="58" ry="9" opacity=".27"/>
    </svg>
    <QQ size="68%" mood={birthday ? "happy" : "hello"}/>
  </div>;
}

export function ShiftCard({ schedule, clock, birthday, mark, busy, markError }) {
  const { active, next, label, message, action, opensAt, progress } = schedule;
  const row = active || next[0];
  const hour = new Date(clock).getUTCHours();
  const night = hour < 6 || hour >= 18;
  const showDate = active && active.work_date !== dateKey(clock);
  return <section className="today-hero" data-night={night} aria-label="Thông tin ca làm">
    <div className="today-scene">
      <Sky night={night} birthday={birthday}/>
      <div className="today-copy">
        <p className="today-label">
          {active?.check_in ? <CheckCircleIcon/> : active ? <ClockIcon/> : <MoonIcon/>}{label}
        </p>
        {row ? <>
          {!active && <p className="mt-3 font-semibold text-indigo-100">Ca tiếp theo</p>}
          <h2 className="today-time">{row.start_time.slice(0, 5)} – {row.end_time.slice(0, 5)}</h2>
          <p className="font-semibold">{[row.shift_name, row.role_name, row.end_time <= row.start_time && "Qua đêm"].filter(Boolean).join(" · ")}</p>
          {showDate && <p className="mt-1 text-indigo-100">{shortDay(row.work_date)}</p>}
        </> : <h2 className="mt-4 text-2xl font-bold">Chúc bạn một ngày vui!</h2>}
      </div>
    </div>
    <div className="today-info">
      {progress != null && <div className="today-meter" role="progressbar" aria-label="Thời gian ca đã qua"
        aria-valuenow={Math.floor(progress * 100)}><div style={{ width: progress * 100 + "%" }}/></div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{active ? message : row ? shortDay(row.work_date) : "Chưa có ca trong 60 ngày tới."}</p>
        {!active && <Link className="inline-flex items-center gap-1 rounded-lg py-2 font-bold" to="/shifts">
          Xem lịch <ArrowRightIcon className="h-4 w-4"/></Link>}
        {opensAt && <span className="text-indigo-100">Chấm vào từ {opensAt}</span>}
      </div>
      {action && <button disabled={busy} onClick={mark} className="today-mark">
        <ClockIcon className="h-5 w-5"/>{busy ? "Đang kiểm tra…" : action === "check_in" ? "Chấm vào" : "Chấm ra"}
      </button>}
      {markError && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 font-semibold text-rose-900">{markError}</p>}
    </div>
  </section>;
}

function ShiftList({ rows, empty, singleDay }) {
  if (!rows.length) return <div className="flex items-center gap-3 py-5 text-slate-500">
    <CalendarDaysIcon className="h-6 w-6 shrink-0"/><p>{empty}</p>
  </div>;
  return <ul className="divide-y divide-slate-100">
    {rows.map(row => <li key={row.schedule_id} className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-bold">{singleDay ? row.shift_name : shortDay(row.work_date)}</p>
        <p className="mt-0.5 text-[13px] text-slate-500">{[!singleDay && row.shift_name, row.role_name].filter(Boolean).join(" · ")}</p>
      </div>
      <span className="text-right font-bold tabular-nums">{timeRange(row)}</span>
    </li>)}
  </ul>;
}

export function WeekSchedule({ shifts, clock, next, offline }) {
  const [selection, select] = useState(null);
  const [expanded, expand] = useState(false);
  if (offline) return <section className="today-panel">
    <h2 className="text-lg font-bold">Lịch đã lưu</h2>
    <ShiftList rows={next} empty="Không còn ca nào trong lịch đã lưu."/>
  </section>;

  const { days, count, duration } = scheduleWeek(shifts, clock);
  const selected = days.find(day => day.date === selection);
  return <section className="today-panel" aria-label="Lịch làm việc cá nhân">
    <div className="flex items-center justify-between gap-2">
      <div>
        <h2 className="text-lg font-bold">7 ngày tới</h2>
        <p className="text-[13px] text-slate-500">{count ? count + " ca · " + durationLabel(duration) + " theo lịch" : "Chưa có ca được xếp"}</p>
      </div>
      <Link className="today-link" to="/shifts">Lịch tháng <ArrowRightIcon className="h-4 w-4"/></Link>
    </div>
    <div className="today-week" role="group" aria-label="Chọn ngày xem ca">
      {days.map(({ date, rows }, index) => <button key={date}
        aria-label={(index === 0 ? "Hôm nay, " : "") + shortDay(date) + ", " + rows.length + " ca"}
        aria-current={index === 0 ? "date" : undefined}
        aria-pressed={selected?.date === date}
        onClick={() => select(selected?.date === date ? null : date)}>
        <span>{weekdays[new Date(date).getUTCDay()]}</span>
        <b>{date.slice(-2)}</b>
        <span className="today-dot" data-shift={rows.length > 0}/>
      </button>)}
    </div>
    <div className="today-legend"><span className="today-dot" data-shift="true"/>Có ca
      <span className="ml-auto">Hôm nay · {days[0].date.slice(-2)}/{days[0].date.slice(5, 7)}</span>
    </div>
    <div aria-live="polite">
      <div className="flex min-h-11 items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <h3 className="text-base font-bold">{selected ? "Lịch " + shortDay(selected.date) : "Ca tiếp theo"}</h3>
        {selected && <button className="today-link" onClick={() => select(null)}>Bỏ lọc</button>}
      </div>
      <ShiftList singleDay={Boolean(selected)} rows={selected ? selected.rows : next.slice(0, expanded ? undefined : 4)}
        empty={selected ? "Bạn không có ca bắt đầu trong ngày này." : "Chưa có ca tiếp theo trong 60 ngày tới."}/>
      {!selected && next.length > 4 && <button className="today-link w-full justify-center" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        {expanded ? "Thu gọn" : "Xem thêm " + (next.length - 4) + " ca"}
        <ChevronDownIcon className={"h-4 w-4 " + (expanded ? "rotate-180" : "")}/>
      </button>}
    </div>
  </section>;
}
