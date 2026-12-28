import ReserveCountField from "./ReserveCountField";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeftIcon, XMarkIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { QQ, QQAnswer, QQSendIcon, QQThinking } from "./QQ";
import {
  describeAllocations, registrationWarnings, restoreTemplate, rulesFor, shortDate, totalRoles,
} from "../utils/roleAllocation";
import {
  DAYS_OF_WEEK, emptyPlan, inheritedLabel, isWeekday, resolvedValue, scopeValue, setValue, weekdayName,
} from "../utils/shiftPlan";
import { applyInput, assistantSummary } from "../utils/scheduleAssistant";

const field = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50";
const primary = "rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50";
const steps = ["Thời gian", "Chọn mẫu", "Số người", "Vai trò", "Dự phòng", "Kiểm tra"];
const questions = [
  "Bạn muốn xếp lịch cho tháng nào?",
  "Bạn có muốn dùng mẫu đã lưu không?",
  "Mỗi ca cần bao nhiêu người?",
  "Mỗi ca cần những vai trò nào?",
  "Mỗi ca cần thêm bao nhiêu nhân viên dự phòng?",
  "Bạn muốn mình tạo lịch theo cấu hình này chứ?",
];
const blank = { staffing: emptyPlan, plan: emptyPlan };
const labelFor = (scope) => !scope ? "Mọi ngày" : isWeekday(scope) ? weekdayName(scope) : shortDate(scope);

function RegistrationCheck({ shifts, summary, plan }) {
  const [result, setResult] = useState(null);
  const { month, year, demand } = summary;
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    api.get(`/schedules/availability/${month}/${year}?compact=1`, options).then(({ data }) => {
      if (controller.signal.aborted) return;
      const entries = describeAllocations(shifts, demand, plan.base, plan.days, plan.weekdays);
      setResult(registrationWarnings(entries, plan, data.availability, data.employee_roles));
    }).catch(() => {
      if (!controller.signal.aborted) setResult("error");
    });
    return () => controller.abort();
  }, [month, year, demand, shifts, plan]);

  if (!result) return <p role="status">Đang đối chiếu đăng ký với từng ca…</p>;
  if (result === "error") return <p>Chưa kiểm tra được đăng ký. Bạn vẫn có thể tạo bản xem trước.</p>;
  if (!result.length) return <p className="text-emerald-800">Đủ đăng ký theo từng ca trước khi xét trùng giờ và giới hạn số ca.</p>;
  return (
    <details className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
      <summary className="cursor-pointer font-semibold">{result.length} ca có thể thiếu người hoặc vai trò</summary>
      <ul className="mt-2 max-h-36 divide-y divide-amber-200 overflow-auto">
        {result.map((row) => <li className="py-2" key={row.date + row.shift.shift_id}>
          {shortDate(row.date)} · {row.shift.shift_name} · {row.message}
        </li>)}
      </ul>
    </details>
  );
}

export default function ScheduleAssistant({
  period, setup, shifts, roles, defaultReserves, loading, onExit, onAccept,
}) {
  const [step, setStep] = useState(0);
  const [target, setTarget] = useState(period);
  const [config, setConfig] = useState(blank);
  const [scope, setScope] = useState("");
  const [source, setSource] = useState("");
  const [templates, setTemplates] = useState([]);
  const [templateStatus, setTemplateStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState([]);
  const summary = useMemo(() => assistantSummary(config, shifts, target), [config, shifts, target]);
  const { staffing, plan } = config;
  const existing = setup.months[target];

  useEffect(() => {
    const controller = new AbortController();
    api.get("/schedules/role-templates", { signal: controller.signal }).then(({ data }) => {
      setTemplates(data);
      setTemplateStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setTemplateStatus("error");
    });
    return () => controller.abort();
  }, []);

  function go(next) {
    setNotice("");
    setStep(next);
  }

  function choose(next, name, review, ignored = []) {
    setConfig({ ...next, reserveCount: existing?.reserveCount ?? defaultReserves });
    setSource(name);
    setScope("");
    setMessage("");
    setSkipped(ignored);
    go(review ? 4 : 2);
  }

  function chooseTemplate(item) {
    const result = restoreTemplate(item.plan, summary.demand, shifts, roles);
    choose({ staffing: result.staffing || emptyPlan, plan: result.plan },
      item.name, Boolean(result.staffing), result.skipped);
  }

  function update(layer, id, value) {
    setConfig({ ...config, [layer]: setValue(config[layer], id, scope, value) });
    setNotice("");
  }

  async function interpret() {
    setBusy(true);
    try {
      const { data } = await api.post("/ai/schedule-input", { message });
      if (!data.shifts?.length) {
        setNotice(data.clarification || "Mình chưa đọc được nhu cầu này.");
        return;
      }
      setConfig(applyInput(config, scope, data.shifts));
      setNotice(`Mình đã điền ${data.shifts.length} ca cho phạm vi “${labelFor(scope)}”. Bạn kiểm tra số người trước khi tiếp tục nhé.`);
      setMessage("");
    } catch (error) {
      setNotice(error.response?.data?.message || "Không phân tích được. Bạn có thể nhập số người ngay bên dưới.");
    } finally {
      setBusy(false);
    }
  }

  async function accept(generate) {
    const error = await onAccept(target, config, generate);
    if (error) setNotice(error);
  }

  return (
    <section aria-label="Xếp lịch cùng QQ" className="flex max-h-[88dvh] flex-col bg-white font-sans text-slate-900">
      <header className="qq-assist-header flex items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
        <QQ mood={busy || loading ? "thinking" : step === 0 ? "hello" : message ? "listening" : step === 5 && summary.total && !summary.warning && !notice ? "happy" : "idle"} size={52} />
        <div className="flex-1">
          <h2 className="font-bold text-slate-950">QQ · Trợ lý xếp lịch</h2>
          <p className="text-xs text-slate-500">Bước {step + 1}/{steps.length} · {steps[step]} {step > 0 && ` · Tháng ${summary.month}/${summary.year}`}</p>
        </div>
        <button type="button" className={button} onClick={onExit} disabled={loading} aria-label="Đóng trợ lý">
          <XMarkIcon className="h-5 w-5" />
        </button>
      </header>
      <div key={step} className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6">
        <div className="mx-auto max-w-2xl space-y-4">
          {source && step >= 2 && <p className="text-right text-sm font-medium text-indigo-700">{source}</p>}
          <div className="qq-received w-fit rounded-2xl rounded-tl-sm border border-indigo-100 bg-white px-4 py-3 shadow-sm">
            <h3 className="font-semibold"><QQAnswer>{questions[step]}</QQAnswer></h3>
          </div>
          {step === 0 && (
            <div className="space-y-3">
              <label className="block text-sm font-semibold">Tháng và năm
                <input type="month" min="2000-01" max="2100-12" value={target}
                  onChange={(event) => { if (event.target.value) setTarget(event.target.value); }}
                  className={`${field} ml-3`} />
              </label>
              <p className="text-sm text-slate-600">Mình sẽ tạo bản xem trước. Bạn có thể chỉnh sửa rồi quyết định lưu nháp hoặc công bố.</p>
            </div>
          )}
          {step === 1 && (
            <div className="grid gap-2">
              <button type="button" className={`${button} text-left`} onClick={() => choose(blank, "Thiết lập mới", false)}>
                Không dùng mẫu · Hỏi mình từng bước
              </button>
              {existing && <button type="button" className={`${button} text-left`}
                onClick={() => choose(existing, "Cấu hình đang nhập", true)}>Dùng cấu hình đang nhập của tháng này</button>}
              {templateStatus === "loading" && <p role="status">Đang tải mẫu…</p>}
              {templateStatus === "error" && <p className="text-sm text-amber-800">Không tải được mẫu. Bạn vẫn có thể thiết lập mới.</p>}
              {templateStatus === "ready" && !templates.length && <p className="text-sm text-slate-600">Tài khoản của bạn chưa lưu mẫu nào.</p>}
              {templates.map((item) => (
                <button type="button" className={`${button} flex flex-wrap items-center justify-between gap-2 text-left`}
                  key={item.template_id} onClick={() => chooseTemplate(item)}>
                  <span className="break-all">{item.name}</span>
                  <span className="text-xs font-medium text-indigo-700">{item.plan.staffing ? "Số người và vai trò → Dự phòng" : "Chỉ vai trò → Nhập số người"}</span>
                </button>
              ))}
            </div>
          )}
          {step >= 2 && skipped.length > 0 && <p role="status" className="text-sm text-amber-800">Mẫu đã bỏ qua {skipped.join(", ")} vì không còn phù hợp.</p>}
          {(step === 2 || step === 3) && (
            <fieldset disabled={busy} className="space-y-3">
              <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Phạm vi
                <select className={field} value={scope} onChange={(event) => { setScope(event.target.value); setNotice(""); }}>
                  <option value="">Mọi ngày</option>
                  <optgroup label="Lặp lại mỗi tuần">{DAYS_OF_WEEK.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</optgroup>
                  <optgroup label="Ngày riêng">{Object.keys(summary.demand).map((date) =>
                    <option key={date} value={date}>{shortDate(date)}</option>)}</optgroup>
                </select>
              </label>
              {step === 2 ? (
                <>
                  <p className="text-sm text-slate-600">Nhập bằng lời hoặc điền từng ca. Đặt 0 nếu không mở ca. Đổi phạm vi để chỉnh riêng cuối tuần hoặc ngày lễ.</p>
                  <div className="flex items-end gap-2">
                    <textarea rows={2} maxLength={1500} value={message} aria-label="Mô tả nhu cầu"
                      placeholder={`Ví dụ: ${shifts[0]?.shift_name} 3 người${roles.length ? ", 1 " + roles[0].role_name : ""}`}
                      onChange={(event) => setMessage(event.target.value)}
                      className={`${field} flex-1`} />
                    <button type="button" onClick={interpret} disabled={!message.trim()} className={button + " overflow-hidden"}>
                      <QQSendIcon busy={busy} /> {busy ? "Đang đọc…" : "QQ điền giúp"}
                    </button>
                  </div>
                  {busy && <p role="status" className="qq-received text-sm text-indigo-800"><QQThinking>QQ đang đọc nhu cầu của bạn</QQThinking></p>}
                  {!!notice && !busy && <p role="status" className="qq-received rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900"><QQAnswer>{notice}</QQAnswer></p>}
                </>
              ) : <p className="text-sm text-slate-600">Bạn có thể bỏ qua. Vị trí bắt buộc sẽ để trống nếu thiếu người đúng vai trò. Vị trí ưu tiên có thể dùng người khác.</p>}
              {shifts.map((shift) => {
                const id = shift.shift_id;
                const count = resolvedValue(staffing, id, scope) ?? 0;
                const rules = rulesFor(plan, id, scope);
                const layer = step === 2 ? "staffing" : "plan";
                const changeRule = (roleId, value) => {
                  const next = { ...rules };
                  if (value) next[roleId] = { ...next[roleId], ...value };
                  else delete next[roleId];
                  update("plan", id, next);
                };
                return (
                  <div key={id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{shift.shift_name} · {shift.start_time?.slice(0, 5)}–{shift.end_time?.slice(0, 5)}</span>
                      {step === 2 ? <label>
                        <input type="number" min={0} max={9999} aria-label={`Số người ${shift.shift_name}`} value={count}
                          onFocus={(event) => event.target.select()} className={`${field} w-20`}
                          onChange={(event) => update("staffing", id, Math.max(0, Math.min(9999, parseInt(event.target.value, 10) || 0)))} /> người
                      </label> : <span>{totalRoles(rules)}/{count} vị trí</span>}
                    </div>
                    {step === 3 && (
                      <>
                        {Object.entries(rules).map(([key, rule]) => (
                          <div key={key} className="flex flex-wrap items-center gap-2">
                            <span className="flex-1">{rule.role_name}</span>
                            <input type="number" min={1} aria-label={`Số người ${rule.role_name}`} className={`${field} w-16`}
                              value={rule.required_count} onFocus={(event) => event.target.select()}
                              onChange={(event) => changeRule(key, { required_count: Math.max(1, parseInt(event.target.value, 10) || 1) })} />
                            <select value={rule.mode} aria-label={`Yêu cầu ${rule.role_name}`} className={field}
                              onChange={(event) => changeRule(key, { mode: event.target.value })}>
                              <option value="required">Bắt buộc</option><option value="preferred">Ưu tiên</option>
                            </select>
                            <button type="button" className="p-2 text-red-700" onClick={() => changeRule(key, null)}>Xóa</button>
                          </div>
                        ))}
                        {roles.some((role) => !rules[role.role_id]) && (
                          <select className={`${field} w-full`} aria-label={`Thêm vai trò ${shift.shift_name}`} value=""
                            onChange={(event) => {
                              const role = roles.find((r) => String(r.role_id) === event.target.value);
                              if (role) changeRule(role.role_id, { role_name: role.role_name, required_count: 1, mode: "required" });
                            }}>
                            <option value="" disabled>+ Thêm vai trò</option>
                            {roles.filter((r) => !rules[r.role_id]).map((role) =>
                              <option key={role.role_id} value={role.role_id}>{role.role_name}</option>)}
                          </select>
                        )}
                      </>
                    )}
                    {scope && scopeValue(config[layer], id, scope) !== undefined && (
                      <button type="button" className="text-xs font-semibold text-indigo-700" onClick={() => update(layer, id, null)}>
                        Dùng lại {inheritedLabel(config[layer], id, scope)}
                      </button>
                    )}
                  </div>
                );
              })}
            </fieldset>
          )}
          {step === 4 && (
            <ReserveCountField monthly value={config.reserveCount ?? defaultReserves}
              onChange={reserveCount => setConfig(prev => ({ ...prev, reserveCount }))} />
          )}
          {step === 5 && (
            <div className="space-y-3 text-sm">
              <p className="font-semibold">{summary.days} ngày có nhu cầu · {summary.total} vị trí chính · {config.reserveCount ?? defaultReserves} dự phòng mỗi ca</p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">
                {summary.rows.map(({ shift, scope: key, count, rules }) => (
                  <div className="py-3" key={shift.shift_id + "_" + key}>
                    <strong>{shift.shift_name} · {labelFor(key)} · {count} người</strong>
                    <p className="text-slate-600">{Object.values(rules).map((r) =>
                      r.required_count + " " + r.role_name + (r.mode === "required" ? " (bắt buộc)" : " (ưu tiên)")).join(", ") || "Không giới hạn vai trò"}</p>
                  </div>
                ))}
              </div>
              {summary.total > 0 && !summary.warning && <RegistrationCheck shifts={shifts} summary={summary} plan={plan} />}
              <p className="text-slate-600">Mình sẽ áp dụng cho tháng đang chọn và giữ nguyên mẫu gốc. Hệ thống chỉ tự xếp người đã đăng ký.</p>
              <button type="button" disabled={loading} className={button} onClick={() => { setScope(""); go(2); }}>Chỉnh nhu cầu</button>
            </div>
          )}
          {step >= 2 && summary.warning && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{summary.warning}</p>}
          {step === 5 && !summary.total && <p role="alert" className="text-sm text-amber-800">Hãy nhập số người cho ít nhất một ca.</p>}
          {notice && step !== 2 && <p role="status" className="qq-received rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900"><QQAnswer>{notice}</QQAnswer></p>}
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 p-4">
        {step > 0 && <button type="button" className={`${button} mr-auto flex items-center gap-1`} disabled={busy || loading}
          onClick={() => go(step - 1)}><ArrowLeftIcon className="h-4 w-4" /> Quay lại</button>}
        {step === 5 ? (
          <>
            <button type="button" disabled={loading} className={button} onClick={() => accept(false)}>Mở trong bảng</button>
            <button type="button" disabled={loading || !summary.total || Boolean(summary.warning)} className={primary}
              onClick={() => accept(true)}>{loading ? "Đang xếp…" : "Xếp lịch và xem trước"}</button>
          </>
        ) : step !== 1 && (
          <button type="button" className={primary} disabled={busy || summary.year < 2000 || summary.year > 2100}
            onClick={() => {
              if (step === 2 && message.trim()) return interpret();
              if (step === 2 && !summary.total) return setNotice("Bạn cần nhập số người cho ít nhất một ca.");
              go(step + 1);
            }}>{step === 4 ? "Kiểm tra nhu cầu" : "Tiếp tục"}</button>
        )}
      </footer>
    </section>
  );
}
