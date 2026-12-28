import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { shortDate } from "../utils/roleAllocation";
import { previewRequest } from "../utils/previewAssistant";
import { QQ, QQAnswer, QQSendIcon, QQThinking } from "./QQ";

const prompts = [
  "Thêm Hiền vào ca tối ngày 15",
  "Xóa Hiền khỏi bảng ngày 15",
  "Liệt kê các ca còn thiếu",
  "Bù các ca thiếu bằng người đã đăng ký",
  "Kiểm tra trùng giờ",
  "Thống kê số ca từng nhân viên",
];
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-indigo-400 hover:text-indigo-800 disabled:opacity-50";
const primary = "rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50";

export default function PreviewAssistant({ schedule, onClose, onApply }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState([]);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function ask(text, employeeId, allowUnregistered = false) {
    if (!text.trim() || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setMessage(text);
    setBusy(true);
    setResult(null);
    setSelected([]);
    try {
      const { data } = await api.post("/ai/preview-assist",
        previewRequest(schedule, text.trim(), employeeId, allowUnregistered),
        { signal: controller.signal });
      setResult({ ...data, snapshot: schedule, employeeId });
      setSelected(data.removals?.map(() => true) ?? (data.additions || []).map(row => row.registered));
    } catch (error) {
      if (!controller.signal.aborted) setResult({
        answer: error.response?.data?.message || "Chưa kết nối được với QQ. Bạn thử lại nhé.",
      });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const removing = Boolean(result?.removals);
  const changes = result?.removals ?? result?.additions ?? [];
  const chosen = changes.filter((_, i) => selected[i]);
  const unregistered = removing ? 0 : chosen.filter(row => !row.registered).length;
  const stale = result?.snapshot && result.snapshot !== schedule;

  return (
    <div className="flex max-h-[90dvh] min-h-0 flex-col bg-white text-sm text-slate-800">
      <header className="qq-assist-header flex items-center justify-between gap-3 border-b border-slate-200 p-4">
        <div className="flex items-center gap-3">
          <QQ mood={busy ? "thinking" : changes.length ? "happy" : message ? "listening" : "hello"} size={52} />
          <div>
            <h2 className="text-base font-bold">QQ · Hỗ trợ chỉnh lịch</h2>
            <p className="text-slate-600">Xem trước tháng {schedule.month}/{schedule.year}</p>
          </div>
        </div>
        <button type="button" className={button} onClick={onClose}>
          <ArrowLeftIcon className="mr-1 inline h-4 w-4" /> Về lịch
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5">
        <p className="qq-received mb-3 font-medium">
          <QQAnswer>Bạn muốn mình chỉnh gì? Có thể ghi thêm ngày, thứ hoặc cuối tuần.</QQAnswer>
        </p>
        <div className="mb-4 flex flex-wrap gap-2">
          {prompts.map((text, i) => (
            <button key={text} type="button" className={button + " qq-stagger"} style={{ "--qq-delay": i * 45 + "ms" }} disabled={busy} onClick={() => ask(text)}>
              {text}
            </button>
          ))}
        </div>
        <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); ask(message); }}>
          <textarea
            className="min-w-0 flex-1 resize-y rounded-lg border border-slate-300 px-3 py-2 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            rows={2} aria-label="Yêu cầu chỉnh lịch" maxLength={500}
            placeholder="Ca tối nếu thiếu người thì điền nhân viên Hiền vào"
            value={message} disabled={busy}
            onChange={e => { setMessage(e.target.value); setResult(null); }}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(message);
              }
            }}
          />
          <button type="submit" className={primary + " overflow-hidden"} disabled={busy || !message.trim()}>
            <QQSendIcon busy={busy} /> Gửi
          </button>
        </form>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Ghi rõ tên, ngày và ca để thêm người. “Xóa Hiền khỏi bảng” sẽ chọn cả tháng, kể cả lượt dự phòng. QQ chỉ sửa sau khi bạn xác nhận.
        </p>
        <div role="status" className="mt-4 font-semibold text-indigo-900">
          {busy ? <QQThinking>QQ đang rà soát lịch và đăng ký ca</QQThinking>
            : result && <p className="qq-received"><QQAnswer>{stale ? "Lịch đã thay đổi. Hãy gửi lại yêu cầu." : result.answer}</QQAnswer></p>}
        </div>
        {!stale && result && (
          <>
            {result.choices?.map(person => (
              <button type="button" className={button + " mr-2 mt-2"} key={person.employee_id}
                onClick={() => ask(message, person.employee_id)}>
                {person.name} · NV {person.employee_id}
              </button>
            ))}
            {changes.length > 0 && (
              <div className="qq-stagger mt-3 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200">
                <label className="flex cursor-pointer items-center gap-3 bg-slate-50 px-3 py-2 font-semibold">
                  <input type="checkbox" checked={selected.every(Boolean)}
                    onChange={e => setSelected(changes.map(() => e.target.checked))} />
                  Chọn tất cả ({changes.length})
                </label>
                {changes.map((row, i) => (
                  <label key={[row.work_date, row.shift_id, row.employee_id].join("_")}
                    className="flex cursor-pointer items-center gap-3 px-3 py-3 hover:bg-indigo-50">
                    <input type="checkbox" checked={selected[i] || false}
                      onChange={e => setSelected(selected.map((v, index) => index === i ? e.target.checked : v))} />
                    <span className="grid min-w-0 flex-1 items-center gap-1 sm:grid-cols-3">
                      <span className="font-semibold">{shortDate(row.work_date)} · {row.shift_name}</span>
                      <span>{row.start_time.slice(0, 5)} – {row.end_time.slice(0, 5)}</span>
                      <span>{row.employee_name}{row.role_name && " · " + row.role_name}</span>
                    </span>
                    {row.is_reserve && <span className="text-indigo-700">Dự phòng</span>}
                    {row.extra && <span className="text-amber-700">Ngoài nhu cầu</span>}
                    {!removing && !row.registered && <span className="text-xs font-bold text-orange-800">Chưa đăng ký</span>}
                  </label>
                ))}
              </div>
            )}
            {!!result.report?.length && (
              <div className="qq-stagger mt-4">
                {result.additions && <h3 className="mb-1 font-bold">Ca bỏ qua hoặc còn thiếu</h3>}
                {result.report.map((item, index) => (
                  <div className="flex flex-wrap justify-between gap-1 border-b border-slate-100 py-2" key={index}>
                    <span className="font-semibold">{item.title}</span>
                    <span className="text-slate-600">{item.detail}</span>
                  </div>
                ))}
              </div>
            )}
            {result.allowRetry && (
              <button type="button" className={button + " mt-3"} onClick={() => ask(message, result.employeeId, true)}>
                Xét thêm ca người này chưa đăng ký
              </button>
            )}
          </>
        )}
      </div>
      {changes.length > 0 && !stale && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4">
          <div>
            <p>Chỉ cập nhật bản xem trước. Bạn vẫn cần lưu hoặc công bố sau.</p>
            {unregistered > 0 && <p className="font-bold text-orange-800">Đã chọn {unregistered} lượt chưa đăng ký.</p>}
          </div>
          <button type="button" className={primary} disabled={!chosen.length}
            onClick={() => onApply(result.snapshot, chosen, removing)}>
            {removing ? "Xóa" : "Áp dụng"} {chosen.length} lượt
          </button>
        </footer>
      )}
    </div>
  );
}
