import { useEffect, useState } from "react";
import {
  ArrowsRightLeftIcon, BanknotesIcon, BellAlertIcon, CalendarDaysIcon,
  CalendarIcon, ClockIcon, MegaphoneIcon, ArrowPathIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { pushCategories } from "../utils/pushCategories";
import Button from "./Button";

const icons = {
  availability: CalendarIcon, schedule: CalendarDaysIcon, swap: ArrowsRightLeftIcon,
  reminder: BellAlertIcon, attendance: ClockIcon, payroll: BanknotesIcon, other: MegaphoneIcon,
};
const endpoint = "/notifications/push-policy";

export default function PushSettings() {
  const [policy, setPolicy] = useState(null);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data }) => setPolicy(data))
      .catch(() => {
        if (!controller.signal.aborted) setError("Không tải được cài đặt thông báo.");
      });
    return () => controller.abort();
  }, [attempt]);

  async function toggle(key, label) {
    if (saving) return;
    setSaving(key);
    setError("");
    setStatus("");
    try {
      const { data } = await api.patch(endpoint, { [key]: !policy[key] });
      setPolicy(data);
      setStatus((data[key] ? "Đã bật " : "Đã tắt ") + "“" + label + "”.");
    } catch {
      setError("Chưa xác nhận được thay đổi. Hãy tải lại cài đặt.");
    } finally {
      setSaving("");
    }
  }

  return (
    <section id="push-settings" aria-labelledby="push-heading" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="push-heading" className="font-bold text-slate-950">Thông báo đẩy cho nhân viên</h2>
        {policy && <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs font-bold text-indigo-700">
          {pushCategories.filter(([key]) => policy[key]).length}/{pushCategories.length} nhóm đang bật
        </span>}
      </div>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        Áp dụng ngay cho tất cả thiết bị nhân viên đã đăng ký. Thông báo trong ứng dụng và email vẫn giữ nguyên.
      </p>
      {error && <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-rose-700">
        {error}
        <Button variant="secondary" onClick={() => { setError(""); setPolicy(null); setAttempt(n => n + 1); }}>Tải lại</Button>
      </div>}
      {policy && <div className="mt-4 grid gap-2 md:grid-cols-2">
        {pushCategories.map(([key, label, description]) => {
          const enabled = policy[key];
          const Icon = icons[key];
          return <button type="button" key={key} role="switch" aria-checked={enabled} aria-label={label}
            aria-describedby={"hint-" + key} aria-disabled={!!saving || !!error}
            onClick={() => !error && toggle(key, label)}
            className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50 aria-disabled:cursor-wait">
            <span className={`hidden shrink-0 rounded-xl p-2 sm:block ${enabled ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-500"}`}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-slate-900">{label}</span>
              <span id={"hint-" + key} className="mt-0.5 block text-xs leading-5 text-slate-600">{description}</span>
            </span>
            {saving === key && <ArrowPathIcon className="h-4 w-4 text-indigo-600 motion-safe:animate-spin" />}
            <span aria-hidden="true" className={`h-6 w-11 shrink-0 rounded-full p-0.5 motion-safe:transition-colors ${enabled ? "bg-indigo-600" : "bg-slate-400"}`}>
              <span className={`block h-5 w-5 rounded-full bg-[#fff] shadow-sm motion-safe:transition-transform motion-safe:duration-200 ${enabled ? "translate-x-5" : "translate-x-0"}`} />
            </span>
          </button>;
        })}
      </div>}
      <p role="status" className="mt-3 text-xs font-medium text-slate-600">
        {saving ? "Đang lưu…" : status || (policy ? "Bật lại một nhóm sẽ không gửi bù các thông báo đã tắt." : !error && "Đang tải cài đặt…")}
      </p>
    </section>
  );
}
