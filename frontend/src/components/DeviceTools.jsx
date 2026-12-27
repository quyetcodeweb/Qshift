import { toggleTheme, useNightMode } from "../utils/theme";
import { pushCategories } from "../utils/pushCategories";
import { useEffect, useState } from "react";
import { BellIcon, ChevronDownIcon, CalendarDaysIcon, DevicePhoneMobileIcon } from "@heroicons/react/24/outline";
import api, { API_URL } from "../services/api";

const control = "rounded-xl bg-indigo-50 px-3 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 active:scale-[.98] disabled:opacity-50";
const secondary = "px-2 py-2 text-sm font-semibold text-slate-600 underline underline-offset-4";
const supported = "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
function DeviceSection({ icon, title, children }) {
  const Icon = icon;
  return <details className="group">
    <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 font-semibold">
      <Icon className="h-5 w-5 shrink-0 text-indigo-700"/>{title}
      <ChevronDownIcon className="ml-auto h-4 w-4 shrink-0 text-slate-500 motion-safe:transition-transform group-open:rotate-180"/>
    </summary>
    <div className="space-y-3 pb-4 leading-6 text-slate-600 sm:pl-8">{children}</div>
  </details>;
}

export default function DeviceTools({ linked, cached }) {
  const dark = useNightMode();
  const [prompt, setPrompt] = useState(window.qshiftInstall);
  const [installed, setInstalled] = useState(standalone);
  const [feed, setFeed] = useState("");
  const [active, setActive] = useState(linked);
  const [status, setStatus] = useState(null);
  const muted = pushCategories.filter(([key]) => status?.policy?.[key] === false);
  const reminder = status?.policy?.reminder !== false;
  const [minutes, setMinutes] = useState(30);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let current = true;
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
        setStatus({ ...data, sub });
      } catch { if (current) setStatus({ error: true }); }
    });
    return () => {
      current = false;
      window.removeEventListener("qshift-install-ready", available);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  async function perform(fn) {
    setNote("");
    setBusy(true);
    try { setNote(await fn() || ""); }
    catch (err) { setNote(err.response?.data?.message || "Không thực hiện được. Kiểm tra kết nối và quyền của trình duyệt."); }
    finally { setBusy(false); }
  }
  async function createLink() {
    if (active && !await window.appConfirm({ title: "Tạo lại liên kết?", message: "Liên kết cũ sẽ ngừng cập nhật trên mọi thiết bị." })) return;
    const { data } = await api.post("/personal/calendar");
    setFeed(new URL(API_URL + data.path, location.origin).href);
    setActive(true);
    return "Sao chép liên kết ngay. Khi rời trang, bạn cần tạo lại nếu muốn xem liên kết.";
  }
  async function revoke() {
    if (!await window.appConfirm({ title: "Thu hồi liên kết lịch?", message: "Ứng dụng lịch đã đăng ký sẽ ngừng nhận cập nhật. Các bản đã nhập vẫn nằm trên thiết bị." })) return;
    await api.delete("/personal/calendar");
    setFeed("");
    setActive(false);
    return "Đã thu hồi liên kết.";
  }
  async function download() {
    const { data } = await api.get("/personal/calendar.ics", { responseType: "blob" });
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "Qshift.ics";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return "Tệp chỉ chứa lịch tại thời điểm tải.";
  }
  async function enable() {
    if (await Notification.requestPermission() !== "granted") return "Hãy cho phép thông báo trong cài đặt của trang.";
    const reg = await navigator.serviceWorker.ready;
    const key = status.key.replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(key), c => c.charCodeAt(0));
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: bytes,
    });
    await api.post("/personal/push", { subscription: sub.toJSON(), minutes });
    setStatus({ ...status, sub, minutes });
    return "Đã lưu thời gian nhắc. Bạn có thể gửi thử một thông báo.";
  }
  async function disable() {
    await api.delete("/personal/push", { data: { endpoint: status.sub.endpoint } });
    await status.sub.unsubscribe();
    setStatus({ key: status.key, policy: status.policy });
    return "Đã tắt thông báo trên thiết bị này.";
  }
  return <section id="device" className="today-panel divide-y divide-slate-100">
    <h2 className="pb-3 text-base font-bold">Tiện ích cá nhân</h2>
    <DeviceSection icon={DevicePhoneMobileIcon} title={installed ? "Qshift trên thiết bị" : "Cài Qshift và xem lịch ngoại tuyến"}>
      {!installed && (prompt ? <button className={control} onClick={() => perform(async () => {
        await prompt.prompt(); await prompt.userChoice; window.qshiftInstall = null; setPrompt(null);
      })}>Cài Qshift</button> : <p>Trên iPhone, mở bằng Safari, chọn Chia sẻ → Thêm vào màn hình chính. Trên Android, mở menu trình duyệt và chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính.</p>)}
      <button className={control} aria-pressed={dark} onClick={toggleTheme}>{dark ? "Dùng giao diện sáng" : "Dùng giao diện tối"}</button>
      <p>{cached && ready ? "Đã lưu lịch cá nhân. Khi mất mạng, mở lại Qshift để xem bản chỉ đọc trong khi phiên còn hiệu lực." : "Chưa sẵn sàng ngoại tuyến. Mở lại bằng kết nối HTTPS và cho phép lưu dữ liệu."}</p>
    </DeviceSection>
    <DeviceSection icon={BellIcon} title={status?.minutes ? (reminder ? "Nhắc trước ca " + status.minutes + " phút" : "Thông báo đẩy trên thiết bị") : "Thông báo đẩy và nhắc ca"}>
      {!supported || !ready ? <p>Dùng HTTPS và trình duyệt hỗ trợ thông báo. Trên iPhone, thêm Qshift vào màn hình chính từ Safari rồi mở bằng biểu tượng đã cài.</p>
        : !status ? <p>Đang kiểm tra thiết bị…</p>
        : <div className="space-y-2">
          <p>Nhận thông báo mới trên thiết bị này. {reminder && "Nhắc ca tính theo giờ Việt Nam và có thể đến trễ."}</p>
          {muted.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-amber-800">
            Quản lý đã tắt các nhóm sau trên mọi thiết bị. {muted.map(([, label]) => label).join(" · ")}
          </p>}
          {!status.key ? <p>{status.error ? "Chưa kiểm tra được thiết bị." : "Máy chủ chưa cấu hình Web Push."}</p> :
            <div className="flex flex-wrap items-center gap-2">
              {reminder && <select aria-label="Nhắc trước ca" className="rounded-xl border border-slate-200 p-2" value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
                {[10,15,30,60].map(n => <option key={n} value={n}>Trước {n} phút</option>)}
              </select>}
              {(!status.minutes || reminder) && <button className={control} disabled={busy} onClick={() => perform(enable)}>{status.minutes ? "Lưu" : "Bật thông báo"}</button>}
              {status.minutes && <button className={control} disabled={busy} onClick={() => perform(async () => {
                await api.post("/personal/push/test", { endpoint: status.sub.endpoint }); return "Đã gửi thông báo thử.";
              })}>Gửi thử</button>}
            </div>}
          {status.minutes && <button className={secondary} disabled={busy} onClick={() => perform(disable)}>Tắt trên thiết bị này</button>}
        </div>}
    </DeviceSection>
    <DeviceSection icon={CalendarDaysIcon} title="Đồng bộ lịch cá nhân">
      <p>Đăng ký bằng URL trong Google Calendar hoặc Apple Calendar để nhận các ca đã công bố từ 30 ngày trước đến 365 ngày tới. Đồng bộ một chiều, tốc độ cập nhật tùy ứng dụng lịch.</p>
      <p className="font-semibold">Ai có liên kết đều xem được ca của bạn. Chỉ thêm vào lịch riêng.</p>
      {feed && <div className="flex flex-wrap gap-2">
        <input className="min-w-0 flex-1 rounded-lg border p-2" aria-label="Liên kết lịch cá nhân" readOnly value={feed} onFocus={e => e.target.select()}/>
        <button className={control} onClick={() => perform(async () => {
          await navigator.clipboard.writeText(feed); return "Đã sao chép liên kết.";
        })}>Sao chép</button>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} className={control} onClick={() => perform(createLink)}>{active ? "Tạo lại liên kết" : "Tạo liên kết riêng"}</button>
        <button disabled={busy} className={control} onClick={() => perform(download)}>Tải tệp .ics</button>
        {active && <button disabled={busy} className={secondary} onClick={() => perform(revoke)}>Thu hồi</button>}
      </div>
    </DeviceSection>
    {note && <p role="status" className="py-3 font-semibold text-indigo-800">{note}</p>}
  </section>;
}
