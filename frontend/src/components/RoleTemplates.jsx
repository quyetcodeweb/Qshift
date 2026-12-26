import { useEffect, useState } from "react";
import api from "../services/api";
import { makeTemplate, restoreTemplate, totalRoles } from "../utils/roleAllocation";
import { hasValues } from "../utils/shiftPlan";

const path = "/schedules/role-templates";
const action = "rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-blue-800 hover:border-blue-500 disabled:opacity-50";
const field = "min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-2 text-slate-900";

export default function RoleTemplates({ draft, staffing, demand, roles, shifts, onLoad, invalid }) {
  const [templates, setTemplates] = useState([]);
  const [name, setName] = useState("");
  const [includeDays, setIncludeDays] = useState(false);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const current = templates.find((item) => String(item.template_id) === selected);
  const schedule = Boolean(staffing);
  const plan = makeTemplate(draft, includeDays, staffing);
  const hasDates = Object.keys(draft.days).length > 0 || Object.keys(staffing?.days || {}).length > 0;
  const canUse = (allocation, counts) => schedule
    ? hasValues(counts, (n) => n > 0)
    : hasValues(allocation, (rules) => totalRoles(rules) > 0);
  const canSave = canUse(plan, plan.staffing);

  useEffect(() => {
    const controller = new AbortController();
    api.get(path, { signal: controller.signal })
      .then(({ data }) => setTemplates(data.filter((item) => Boolean(item.plan.staffing) === schedule)))
      .catch(() => {
        if (!controller.signal.aborted) setMessage("Không tải được danh sách mẫu.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [schedule]);

  async function save() {
    setBusy(true);
    try {
      const { data } = await api.post(path, { name: name.trim(), plan });
      setTemplates([data, ...templates]);
      setSelected(String(data.template_id));
      setName("");
      setConfirmDelete(false);
      setMessage(`Đã lưu mẫu “${data.name}” vào tài khoản của bạn.`);
    } catch (error) {
      setMessage(error.response?.data?.message || "Không lưu được mẫu.");
    } finally {
      setBusy(false);
    }
  }

  function load() {
    const { plan: next, staffing: counts, skipped } = restoreTemplate(current.plan, demand, shifts, roles);
    const usable = canUse(next, counts);
    if (usable) onLoad(next, counts);
    const result = !usable ? "Mẫu không còn cấu hình phù hợp." : schedule
      ? "Đã nạp mẫu cho tháng này. Bạn có thể chỉnh và tạo lịch ngay."
      : "Đã nạp mẫu. Chọn Áp dụng để xác nhận.";
    setMessage(skipped.length ? `${result} Bỏ qua ${skipped.join(", ")}.` : result);
  }

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`${path}/${current.template_id}`);
      setTemplates(templates.filter((item) => item !== current));
      setSelected("");
      setMessage("Đã xóa mẫu.");
    } catch {
      setMessage("Không xóa được mẫu.");
    } finally {
      setConfirmDelete(false);
      setBusy(false);
    }
  }

  return (
    <section aria-label={schedule ? "Mẫu xếp lịch" : "Mẫu phân bổ"} className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="font-semibold">{schedule ? "Mẫu xếp lịch · Số người và vai trò" : "Mẫu phân bổ · Chỉ vai trò"}</p>
      <div className="flex flex-wrap gap-2">
        <select className={field} aria-label="Mẫu đã lưu" value={selected} disabled={busy}
          onChange={(event) => { setSelected(event.target.value); setConfirmDelete(false); setMessage(""); }}>
          <option value="">{busy ? "Đang xử lý…" : templates.length ? "Chọn mẫu" : "Chưa lưu mẫu nào"}</option>
          {templates.map((item) => <option key={item.template_id} value={item.template_id}>{item.name}</option>)}
        </select>
        <button type="button" className={action} disabled={!current || busy} onClick={load}>Nạp mẫu</button>
        {current && <button type="button" disabled={busy} className="px-2 text-red-700" onClick={() => setConfirmDelete(true)}>Xóa mẫu</button>}
      </div>
      {confirmDelete && (
        <div className="flex flex-wrap gap-3">
          <span>Xóa vĩnh viễn mẫu “{current.name}”?</span>
          <button type="button" disabled={busy} className="font-semibold text-red-700" onClick={remove}>Xóa</button>
          <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Giữ lại</button>
        </div>
      )}
      <p className="text-xs leading-5 text-slate-600">
        {schedule ? "Nạp mẫu thay số người và vai trò của mọi ca trong tháng đang chọn." :
          "Nạp mẫu thay phân bổ vai trò của mọi ca và giữ nguyên số người."} Các thứ được tính theo lịch tháng mới. Chỉnh sửa không làm thay đổi mẫu đã lưu.
      </p>
      <div className="flex gap-2 border-t border-slate-200 pt-3">
        <input aria-label="Tên mẫu mới" placeholder="Tên mẫu mới" maxLength={100} value={name}
          onChange={(event) => setName(event.target.value)} className={field} />
        <button type="button" className={action} disabled={busy || !name.trim() || !canSave || invalid} onClick={save}>Lưu mẫu mới</button>
      </div>
      {hasDates && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={includeDays} onChange={(event) => setIncludeDays(event.target.checked)} />
          Lưu cả ngày cụ thể theo số ngày trong tháng (ví dụ ngày 15)
        </label>
      )}
      {!canSave && <p className="text-xs text-slate-600">
        {schedule ? "Cần có số người cho ít nhất một ca để lưu mẫu." : "Cần có ít nhất một vai trò để lưu mẫu."}
        {hasDates && !includeDays && " Ngày cụ thể đang được loại khỏi mẫu."}
      </p>}
      {message && <p role="status" className="font-medium text-slate-800">{message}</p>}
    </section>
  );
}
