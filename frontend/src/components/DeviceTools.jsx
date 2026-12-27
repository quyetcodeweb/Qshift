import { applicationKey, needsRenewal, probeDevice } from "../utils/devicePush";
import { pushCategories } from "../utils/pushCategories";
import { useEffect, useState } from "react";
import { BellIcon, ChevronDownIcon, CalendarDaysIcon, DevicePhoneMobileIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import PersonalCalendar from "./PersonalCalendar";
import { AlarmControl } from "./ShiftAlarm";

const control = "rounded-xl bg-indigo-50 px-3 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 active:scale-[.98] disabled:opacity-50";
const secondary = "px-2 py-2 text-sm font-semibold text-slate-600 underline underline-offset-4";
const supported = "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
function DeviceSection({ icon, title, children, onToggle }) {
  const Icon = icon;
  return <details className="group" onToggle={onToggle}>
    <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 font-semibold">
      <Icon className="h-5 w-5 shrink-0 text-indigo-700"/>{title}
      <ChevronDownIcon className="ml-auto h-4 w-4 shrink-0 text-slate-500 motion-safe:transition-transform group-open:rotate-180"/>
    </summary>
    <div className="space-y-3 pb-4 leading-6 text-slate-600 sm:pl-8">{children}</div>
  </details>;
}

export default function DeviceTools({ linked, cached }) {
  const [prompt, setPrompt] = useState(window.qshiftInstall);
  const [installed, setInstalled] = useState(standalone);
  const [showCalendar, setShowCalendar] = useState(false);
  const [legacyRevoked, setLegacyRevoked] = useState(false);
  const [status, setStatus] = useState(null);
  const muted = pushCategories.filter(([key]) => status?.policy?.[key] === false);
  const reminder = status?.policy?.reminder !== false;
  const [minutes, setMinutes] = useState(30);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const refreshPush = () => setRevision(n => n + 1);

  useEffect(() => {
    let current = true;
    const resume = () => { if (!document.hidden) setRevision(n => n + 1); };
    document.addEventListener("visibilitychange", resume);
    const available = () => setPrompt(window.qshiftInstall);
    const done = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener("qshift-install-ready", available);
    window.addEventListener("appinstalled", done);
    if ("serviceWorker" in navigator) navigator.serviceWorker.ready.then(async reg => {
      if (!current) return;
      setReady(true);
      if (!supported) return;
      try {
        const sub = await reg.pushManager.getSubscription();
        const { data } = await api.post("/personal/push/status", { endpoint: sub?.endpoint });
        if (!current) return;
        setMinutes(data.minutes || 30);
        const expired = needsRenewal(sub, data.key);
        const permission = Notification.permission;
        setStatus({ ...data, minutes: !expired && permission === "granted" && sub ? data.minutes : null, expired, sub, permission });
      } catch { if (current) setStatus({ error: true }); }
    });
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("qshift-install-ready", available);
      window.removeEventListener("appinstalled", done);
    };
  }, [revision]);

  async function perform(fn) {
    setNote("");
    setBusy(true);
    try { setNote(await fn() || ""); }
    catch (err) { setNote(err.response?.data?.message || "Không thực hiện được. Kiểm tra kết nối và quyền của trình duyệt."); }
    finally { setBusy(false); }
  }
  async function enable() {
    if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") {
      refreshPush();
      return "Hãy cho phép thông báo trong cài đặt của trang.";
    }
    const reg = await navigator.serviceWorker.ready;
    const current = await reg.pushManager.getSubscription();
    const renew = status.expired || needsRenewal(current, status.key);
    if (current && renew) {
      await api.delete("/personal/push", { data: { endpoint: current.endpoint } });
      await current.unsubscribe();
    }
    const sub = current && !renew ? current : await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: applicationKey(status.key),
    });
    await api.post("/personal/push", { subscription: sub.toJSON(), minutes });
    setStatus({ ...status, sub, minutes, expired: false, permission: "granted" });
    refreshPush();
    return "Đã lưu thời gian nhắc. Bạn có thể gửi thử một thông báo.";
  }
  async function testPush() {
    setNote("Đang chờ thiết bị nhận thông báo thử…");
    try {
      const confirmed = await probeDevice(navigator.serviceWorker, probe =>
        api.post("/personal/push/test", { endpoint: status.sub.endpoint, probe }));
      return confirmed
        ? "Thiết bị đã nhận thông báo thử. Nếu không nghe thấy âm báo, hãy kiểm tra Âm thanh và chế độ Tập trung."
        : "Dịch vụ đẩy đã nhận yêu cầu. Chưa có xác nhận từ thiết bị. Hãy mở lại Qshift và kiểm tra quyền thông báo.";
    } catch (err) {
      if ([404, 410].includes(err.response?.status)) {
        setStatus({ ...status, minutes: null, expired: true });
      }
      throw err;
    }
  }
  async function disable() {
    await api.delete("/personal/push", { data: { endpoint: status.sub.endpoint } });
    setStatus({ key: status.key, policy: status.policy });
    await status.sub.unsubscribe();
    return "Đã tắt thông báo trên thiết bị này.";
  }
  return <section id="device" className="today-panel divide-y divide-slate-100">
    <h2 className="pb-3 text-base font-bold">Tiện ích cá nhân</h2>
    <DeviceSection icon={DevicePhoneMobileIcon} title={installed ? "Qshift trên thiết bị" : "Cài Qshift và xem lịch ngoại tuyến"}>
      {!installed && (prompt ? <button className={control} onClick={() => perform(async () => {
        await prompt.prompt(); await prompt.userChoice; window.qshiftInstall = null; setPrompt(null);
      })}>Cài Qshift</button> : <p>Trên iPhone, mở bằng Safari, chọn Chia sẻ → Thêm vào màn hình chính. Trên Android, mở menu trình duyệt và chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính.</p>)}
      <p>{cached && ready ? "Đã lưu lịch cá nhân. Khi mất mạng, mở lại Qshift để xem bản chỉ đọc trong khi phiên còn hiệu lực." : "Chưa sẵn sàng ngoại tuyến. Mở lại bằng kết nối HTTPS và cho phép lưu dữ liệu."}</p>
    </DeviceSection>
    <DeviceSection icon={BellIcon} title="Thông báo đẩy và nhắc ca">
      {!supported || !ready ? <p>Dùng HTTPS và trình duyệt hỗ trợ thông báo. Trên iPhone, thêm Qshift vào màn hình chính từ Safari rồi mở bằng biểu tượng đã cài.</p>
        : !status ? <p>Đang kiểm tra thiết bị…</p>
        : <div className="space-y-2">
          {status.minutes && <p className="font-semibold text-emerald-700">Đã bật trên thiết bị này{reminder && " · Nhắc trước ca " + status.minutes + " phút"}</p>}
          {status.permission === "denied" && <p className="text-rose-700">Thiết bị đang chặn thông báo. Mở Cài đặt → Thông báo → Qshift để cấp quyền, sau đó quay lại đây.</p>}
          {status.expired && <p className="text-amber-800">Đăng ký cần làm mới. Nhấn Bật thông báo để đăng ký lại.</p>}
          {muted.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-amber-800">
            Quản lý đã tắt các nhóm sau trên mọi thiết bị. {muted.map(([, label]) => label).join(" · ")}
          </p>}
          {!status.key ? <p>{status.error ? "Chưa kiểm tra được thiết bị." : "Máy chủ chưa cấu hình Web Push."} <button className={secondary} onClick={refreshPush}>Kiểm tra lại</button></p> :
            <div className="flex flex-wrap items-center gap-2">
              {reminder && <select aria-label="Nhắc trước ca" className="rounded-xl border border-slate-200 p-2" value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
                {[10,15,30,60].map(n => <option key={n} value={n}>Trước {n} phút</option>)}
              </select>}
              {(!status.minutes || reminder) && <button className={control} disabled={busy} onClick={() => perform(enable)}>{status.minutes ? "Lưu" : "Bật thông báo"}</button>}
              {status.minutes && <button className={control} disabled={busy} onClick={() => perform(testPush)}>Gửi thử</button>}
            </div>}
          {status.minutes && reminder && <AlarmControl/>}
          {status.minutes && <button className={secondary} disabled={busy} onClick={() => perform(disable)}>Tắt trên thiết bị này</button>}
        </div>}
    </DeviceSection>
    <DeviceSection icon={CalendarDaysIcon} title="Đồng bộ lịch cá nhân"
      onToggle={event => setShowCalendar(event.currentTarget.open)}>
      {showCalendar && <PersonalCalendar legacy={linked && !legacyRevoked} onRevokeLegacy={() => setLegacyRevoked(true)}/>}
    </DeviceSection>
    {note && <p role="status" className="py-3 font-semibold text-indigo-800">{note}</p>}
  </section>;
}
