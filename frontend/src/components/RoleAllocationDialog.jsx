import { useState } from "react";
import { MinusIcon, PlusIcon, TrashIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { Dialog } from "./Dialog";
import RoleTemplates from "./RoleTemplates";
import {
  copyRules, describeAllocations, registrationWarnings,
  rulesFor, setRules, shortDate, totalRoles,
} from "../utils/roleAllocation";
import {
  DAYS_OF_WEEK, emptyPlan, inheritedLabel, isWeekday, scopeValue, weekdayName,
} from "../utils/shiftPlan";

function range(min, max) {
  return min === max ? min : `${min}–${max}`;
}

const control = "rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 transition hover:border-blue-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600";

export default function RoleAllocationDialog({
  roles, shifts, demand, plan, initial, availability, employeeRoles, dataStatus, onApply, onClose,
}) {
  const [draft, setDraft] = useState(plan);
  const summaries = describeAllocations(shifts, demand, draft.base, draft.days, draft.weekdays);
  const problem = summaries.find((item) => item.warning);
  const [activeId, setActiveId] = useState(() => initial?.shiftId ??
    (problem || summaries.find((item) => item.min) || summaries[0]).shift.shift_id,
  );
  const [date, setDate] = useState(initial?.date || "");
  const [panel, setPanel] = useState("");
  const [target, setTarget] = useState("");
  const [includeDays, setIncludeDays] = useState(false);
  const [copied, setCopied] = useState("");
  const summary = summaries.find((item) => item.shift.shift_id === activeId);
  const { shift, warning, entries } = summary;
  const weekly = isWeekday(date);
  const label = weekly ? weekdayName(date) : date ? `ngày ${shortDate(date)}` : "chung";
  const custom = scopeValue(draft, activeId, date) !== undefined;
  const inherited = inheritedLabel(draft, activeId, date);
  const scopedEntries = entries.filter((item) => !date ? !item.custom && !item.weekly
    : weekly ? item.weekday === date && !item.custom : item.date === date);
  const counts = scopedEntries.map((item) => item.count).filter((count) => count > 0);
  const min = counts.length ? Math.min(...counts) : 0;
  const max = counts.length ? Math.max(...counts) : 0;
  const selected = rulesFor(draft, activeId, date);
  const total = totalRoles(selected);
  const remaining = roles.filter((role) => !selected[role.role_id]);
  const risks = dataStatus === "ready"
    ? registrationWarnings([summary], draft, availability, employeeRoles)
      .filter((item) => !date || scopedEntries.some((entry) => entry.date === item.date))
    : [];

  function navigate(id, nextDate = "") {
    setActiveId(id);
    setDate(nextDate);
    setTarget("");
    setCopied("");
    setPanel("");
  }

  function update(id, value) {
    const next = { ...selected };
    if (value) next[id] = { ...next[id], ...value };
    else delete next[id];
    setDraft(setRules(draft, activeId, date, next));
    setCopied("");
  }

  function copy() {
    const destination = shifts.find((item) => String(item.shift_id) === target);
    setDraft(copyRules(draft, activeId, target, date, includeDays));
    setCopied(`Đã sao chép phân bổ ${label} sang ${destination.shift_name}.`);
    setPanel("");
    setTarget("");
  }

  return (
    <Dialog data-qs-dialog="panel" open handler={onClose} size="md"
      className="w-[min(96vw,680px)] overflow-hidden rounded-2xl">
      <div className="flex max-h-[90dvh] flex-col bg-white font-sans text-slate-900">
        <header className="flex items-start justify-between gap-4 px-5 pb-4 pt-5">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Phân bổ vai trò</h2>
            <p className="mt-1 text-sm text-slate-600">
              Ngày cụ thể được ưu tiên trước, tiếp theo là thứ trong tuần, rồi đến mức chung.
            </p>
          </div>
          <button type="button" aria-label="Đóng" className="rounded-lg p-2 hover:bg-slate-100" onClick={onClose}>
            <XMarkIcon className="h-5 w-5" />
          </button>
        </header>
        <div className="flex gap-2 overflow-x-auto border-b border-slate-200 px-5 pb-3 shrink-0" role="group" aria-label="Chọn ca">
          {summaries.map(({ shift: item, warning: issue, total: count, customCount: exceptions }) => (
            <button key={item.shift_id} type="button" aria-pressed={item.shift_id === activeId}
              onClick={() => navigate(item.shift_id, date)}
              className={`${control} shrink-0 px-3 py-2 aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-800`}>
              {item.shift_name}
              {issue ? <span className="ml-2 text-red-700">Vượt nhu cầu</span> : count > 0 && (
                <span className="ml-2 tabular-nums text-slate-500">{count}</span>
              )}
              {exceptions > 0 && <span className="ml-2 text-xs">· {exceptions} ngoại lệ</span>}
            </button>
          ))}
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-5">
          <div className="mb-3 flex flex-wrap gap-2">
            <select aria-label="Phạm vi phân bổ" value={date} onChange={(event) => navigate(activeId, event.target.value)}
              className={`${control} h-10 w-full px-2 sm:w-auto sm:flex-1`}>
              <option value="">Phân bổ chung</option>
              <optgroup label="Lặp lại theo thứ">
                {DAYS_OF_WEEK.map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}{draft.weekdays?.[index + 1]?.[activeId] !== undefined ? " · Đã chỉnh riêng" : ""}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Ngày cụ thể trong tháng">
                {entries.map((item) => (
                  <option key={item.date} value={item.date}>
                    {shortDate(item.date)} · {weekdayName(item.weekday)} · {item.count} người{item.custom ? " · Đã chỉnh riêng" : ""}
                  </option>
                ))}
              </optgroup>
            </select>
            {shifts.length > 1 && (
              <button type="button" aria-expanded={panel === "copy"}
                className={`${control} px-3 py-2`} onClick={() => setPanel(panel === "copy" ? "" : "copy")}>Sao chép</button>
            )}
            <button type="button" aria-expanded={panel === "templates"} className={`${control} px-3 py-2`}
              onClick={() => setPanel(panel === "templates" ? "" : "templates")}>Mẫu phân bổ</button>
          </div>
          {panel === "templates" && (
            <RoleTemplates draft={draft} roles={roles} shifts={shifts} demand={demand}
              invalid={Boolean(problem)} onLoad={(next) => { setDraft(next); setCopied(""); setDate(""); }} />
          )}
          {panel === "copy" && (
            <section className="mb-4 space-y-3 rounded-xl border border-slate-200 p-3 text-sm">
              <p>Thay phân bổ {label} của ca đích bằng phân bổ của {shift.shift_name}.</p>
              {!date && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={includeDays} onChange={(event) => setIncludeDays(event.target.checked)} />
                  Thay cả các thứ và ngày chỉnh riêng của ca đích
                </label>
              )}
              <div className="flex gap-2">
                <select className={`${control} h-10 min-w-0 flex-1 px-2`} aria-label="Ca đích" value={target}
                  onChange={(event) => setTarget(event.target.value)}>
                  <option value="">Chọn ca đích</option>
                  {shifts.filter((item) => item.shift_id !== activeId).map((item) =>
                    <option key={item.shift_id} value={item.shift_id}>{item.shift_name}</option>)}
                </select>
                <button type="button" disabled={!target} onClick={copy}
                  className="rounded-lg bg-blue-700 px-3 font-semibold text-white disabled:opacity-50">Sao chép sang ca</button>
              </div>
            </section>
          )}
          {copied && <p role="status" className="mb-3 text-sm text-emerald-800">{copied}</p>}
          {date && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-blue-800">
              <span>{label} · {custom ? "Đã chỉnh riêng" : `Đang dùng ${inherited}`}</span>
              {custom && (
                <button type="button" className="font-semibold underline"
                  onClick={() => setDraft(setRules(draft, activeId, date, null))}>Dùng lại {inherited}</button>
              )}
            </div>
          )}
          <div className="mb-4 rounded-xl bg-slate-50 p-4 text-sm tabular-nums" aria-live="polite">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">{shift.shift_name} · {shift.start_time?.slice(0, 5)} – {shift.end_time?.slice(0, 5)}</h3>
              <span>Nhu cầu <strong>{range(min, max)} người</strong></span>
            </div>
            {min > 0 ? (
              <>
                <progress className="my-3 block h-2 w-full accent-blue-700" value={total} max={min} aria-label="Số vị trí đã phân bổ so với nhu cầu thấp nhất" />
                <div className="flex flex-wrap justify-between gap-1 text-slate-700">
                  <span>Đã phân bổ <strong>{total}</strong></span>
                  {min >= total && <span>Không yêu cầu vai trò <strong>{range(min - total, max - total)}</strong></span>}
                </div>
                {min !== max && <p className="mt-2 text-xs text-slate-600">Nhu cầu thay đổi theo ngày. Có thể phân bổ tối đa {min} vị trí chung cho ca này.</p>}
              </>
            ) : (
              <p className="mt-2 text-slate-600">
                {!scopedEntries.length ? "Các ngày thuộc phạm vi này đều đã chỉnh riêng." : "Chưa có nhu cầu. Phân bổ sẽ áp dụng khi bạn nhập số người cần xếp."}
              </p>
            )}
          </div>
          {warning && (
            <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {warning}{" "}
              <button type="button" className="font-semibold underline" onClick={() => navigate(activeId, summary.invalid[0].date)}>
                Xem ngày vượt
              </button>
            </p>
          )}
          {dataStatus === "loading" && <p role="status" className="mb-3 text-sm text-slate-600">Đang kiểm tra đăng ký…</p>}
          {dataStatus === "error" && <p className="mb-3 text-sm text-orange-800">Không đủ dữ liệu để kiểm tra đăng ký.</p>}
          {risks.length > 0 && (
            <details key={date || activeId} className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950" open={Boolean(date) && !weekly}>
              <summary className="cursor-pointer font-semibold">{risks.length} ngày có thể thiếu người hoặc thiếu vai trò</summary>
              <div className="mt-2 max-h-36 overflow-auto">
                {risks.map((item) => (
                  <button type="button" key={item.date} onClick={() => navigate(activeId, item.date)}
                    className="block w-full py-1 text-left hover:underline">
                    {shortDate(item.date)} · {item.message}
                  </button>
                ))}
              </div>
            </details>
          )}
          {Object.keys(selected).length ? (
            <div className="divide-y divide-slate-100">
              <div className="hidden grid-cols-[1fr_7rem_8rem_2.5rem] gap-3 pb-2 text-xs font-semibold text-slate-500 sm:grid">
                <span>Vai trò</span><span className="text-center">Số người</span><span>Yêu cầu</span>
              </div>
              {Object.entries(selected).map(([id, { role_name: name, required_count: count, mode }]) => {
                const setCount = (value) => update(id, { required_count: Math.max(1, Number.parseInt(value, 10) || 1) });
                return (
                  <div key={id} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2 py-3 sm:grid-cols-[1fr_7rem_8rem_2.5rem] sm:gap-3">
                    <span className="col-span-3 break-words text-sm font-semibold sm:col-span-1">{name}</span>
                    <div className="flex h-10 items-center rounded-lg border border-slate-300 focus-within:border-blue-600">
                      <button type="button" className="p-2 hover:text-blue-700 disabled:text-slate-300" disabled={count <= 1}
                        aria-label={`Giảm số người ${name}`} onClick={() => setCount(count - 1)}><MinusIcon className="h-4 w-4" /></button>
                      <input aria-label={`Số người ${name}`} type="text" inputMode="numeric" value={count}
                        onFocus={(event) => event.target.select()} onChange={(event) => setCount(event.target.value)}
                        className="min-w-0 flex-1 text-center text-sm font-semibold tabular-nums" />
                      <button type="button" className="p-2 hover:text-blue-700"
                        aria-label={`Tăng số người ${name}`} onClick={() => setCount(count + 1)}><PlusIcon className="h-4 w-4" /></button>
                    </div>
                    <select className={`${control} h-10 min-w-0 px-2`} aria-label={`Yêu cầu ${name}`}
                      value={mode} onChange={(event) => update(id, { mode: event.target.value })}>
                      <option value="required">Bắt buộc</option>
                      <option value="preferred">Ưu tiên</option>
                    </select>
                    <button type="button" className="rounded-lg p-2.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                      aria-label={`Xóa ${name}`} onClick={() => update(id, null)}>
                      <TrashIcon className="h-5 w-5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mb-3 text-sm text-slate-600">{roles.length ? "Chưa giới hạn vai trò cho ca này." : "Chưa có vai trò để phân bổ."}</p>
          )}
          {remaining.length > 0 && (
            <select className={`${control} h-10 w-full border-dashed px-3 text-blue-700`} aria-label="Thêm vai trò"
              value="" onChange={(event) => {
                const role = remaining.find((item) => String(item.role_id) === event.target.value);
                if (role) update(role.role_id, { role_name: role.role_name, required_count: 1, mode: "required" });
              }}>
              <option value="" disabled>+ Thêm vai trò</option>
              {remaining.map((role) => <option key={role.role_id} value={role.role_id}>{role.role_name}</option>)}
            </select>
          )}
          <div className="mt-5 space-y-1 text-sm leading-6 text-slate-600">
            <p><strong>Bắt buộc</strong> chỉ xếp người đúng vai trò. Nếu thiếu, vị trí sẽ để trống.</p>
            <p><strong>Ưu tiên</strong> xếp người đúng vai trò trước, sau đó có thể dùng người khác đã đăng ký ca.</p>
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
          {summaries.some((item) => item.total > 0 || item.customCount) && (
            <button type="button" onClick={() => { setDraft(emptyPlan); setCopied(""); }}
              className="mr-auto rounded-lg py-2 text-sm font-medium text-red-700 hover:underline">
              Xóa mọi phân bổ
            </button>
          )}
          {problem && !warning && (
            <button type="button" onClick={() => navigate(problem.shift.shift_id, problem.invalid[0].date)} className="mr-auto text-sm font-medium text-red-700 underline">
              Kiểm tra {problem.shift.shift_name}
            </button>
          )}
          <button type="button" className={`${control} px-4 py-2.5`} onClick={onClose}>Hủy</button>
          <button type="button" disabled={Boolean(problem)} className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => onApply(draft)}>Áp dụng</button>
        </footer>
      </div>
    </Dialog>
  );
}
