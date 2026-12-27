import { useEffect, useState } from "react";
import { ArrowDownTrayIcon, ArrowTopRightOnSquareIcon, CalendarDaysIcon, LinkIcon, ShareIcon } from "@heroicons/react/24/outline";
import api, { API_URL } from "../services/api";
import { dateKey, localClock } from "../utils/personalSchedule";
import { periodText, samePeriod, subscriptionUrl } from "../utils/calendarLinks";
import { monthRange, validCalendarRange } from "../../../shared/calendarRange.mjs";
import Button from "./Button";

const path = "/personal/calendar/links";
const calendarUrl = link => new URL(API_URL + link.path, window.location.origin).href;
const field = "block h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-900";
const quiet = "inline-flex min-h-11 items-center justify-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline disabled:opacity-50";
const remove = "min-h-11 text-sm font-semibold text-rose-700 hover:underline disabled:opacity-50";

async function download(range) {
  const { data } = await api.get("/personal/calendar.ics", { params: range, responseType: "blob" });
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = "Qshift-" + range.from + "-" + range.to + ".ics";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return "Mở tệp .ics bằng ứng dụng lịch để nhập bản sao. Bản sao không tự cập nhật.";
}

export default function PersonalCalendar({ legacy, onRevokeLegacy }) {
  const today = dateKey(localClock());
  const [range, setRange] = useState(() => monthRange(today));
  const [provider, setProvider] = useState("device");
  const [links, setLinks] = useState(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const valid = validCalendarRange(range.from, range.to);
  const personal = links?.personal;
  const share = links?.share;
  const sharedUrl = share && calendarUrl(share);
  const openUrl = personal && subscriptionUrl(calendarUrl(personal), provider);

  useEffect(() => {
    const controller = new AbortController();
    api.get(path, { signal: controller.signal }).then(({ data }) => {
      setLinks(data);
      if (data.personal) setRange({ from: data.personal.from, to: data.personal.to });
    }).catch(() => {
      if (!controller.signal.aborted) setError("Không tải được cài đặt lịch. Kiểm tra kết nối và thử lại.");
    });
    return () => controller.abort();
  }, [retry]);

  async function perform(action) {
    if (busy) return;
    setBusy(true);
    setError("");
    setInfo("");
    try { setInfo(await action() || ""); }
    catch (err) {
      if (err.name !== "AbortError") setError(err.response?.data?.message || "Không thực hiện được. Vui lòng thử lại.");
    } finally { setBusy(false); }
  }

  function choose(next) {
    setRange(next);
    setInfo("");
    setError("");
  }

  async function sync() {
    const { data } = await api.put(path + "/personal", range);
    setLinks(old => ({ ...old, personal: data }));
    if (personal) return "Đã đổi khoảng ngày. Lịch đã đăng ký sẽ cập nhật trong lần làm mới tiếp theo.";
    window.location.assign(subscriptionUrl(calendarUrl(data), provider));
    return "Xác nhận đăng ký trong ứng dụng lịch. Nếu chưa mở được, nhấn Mở lại hoặc tải tệp .ics.";
  }

  async function createShare() {
    if (share && !await window.appConfirm({
      title: "Thay liên kết chia sẻ?",
      message: "Liên kết cũ sẽ ngừng cập nhật. Bạn cần gửi URL mới cho người muốn chia sẻ.",
    })) return;
    const { data } = await api.put(path + "/share", range);
    setLinks(old => ({ ...old, share: data }));
    return "Đã tạo liên kết chia sẻ cho " + periodText(data) + ".";
  }

  async function revoke(kind) {
    const personalLink = kind === "personal";
    if (!await window.appConfirm({
      title: personalLink ? "Dừng đồng bộ lịch cá nhân?" : "Thu hồi liên kết " + (kind === "legacy" ? "cũ?" : "chia sẻ?"),
      message: "Các thiết bị dùng liên kết này sẽ ngừng nhận cập nhật. Các ca đã lưu có thể vẫn còn trên máy.",
    })) return;
    await api.delete(kind === "legacy" ? "/personal/calendar" : path + "/" + kind);
    if (kind === "legacy") onRevokeLegacy();
    else setLinks(old => ({ ...old, [kind]: null }));
    return personalLink ? "Đã dừng đồng bộ lịch cá nhân." : "Đã thu hồi liên kết.";
  }

  if (!links) return error ? <div role="alert">{error} <button className={quiet} onClick={() => {
    setError(""); setRetry(value => value + 1);
  }}>Thử lại</button></div> : <p role="status">Đang tải cài đặt lịch…</p>;

  return <div className="space-y-4 text-sm">
    <fieldset className="min-w-0 space-y-2" disabled={busy}>
      <legend className="font-bold text-slate-900">Khoảng ngày làm việc</legend>
      <div className="flex flex-wrap gap-2">
        {["Tháng này", "Tháng sau"].map((label, i) => {
          const dates = monthRange(today, i);
          return <button key={label} type="button" aria-pressed={samePeriod(range, dates)} onClick={() => choose(dates)}
            className="min-h-10 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-700 aria-pressed:bg-indigo-600 aria-pressed:text-white">{label}</button>;
        })}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-2">
        {["from", "to"].map(key => <label key={key} className="min-w-0 space-y-1 text-xs font-semibold text-slate-600">
          <span>{key === "from" ? "Từ ngày" : "Đến ngày"}</span>
          <input className={field} type="date" required value={range[key]} aria-invalid={!valid}
            onChange={event => choose({ ...range, [key]: event.target.value })}/>
        </label>)}
      </div>
      {!valid && <p role="alert" className="text-rose-700">Chọn đủ hai ngày. Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</p>}
      <p className="text-xs leading-5">Gồm các ca đã công bố có ngày bắt đầu trong khoảng này, kể cả ca qua đêm.</p>
    </fieldset>

    <div className="space-y-2 border-t border-slate-200 pt-3">
      <label className="block space-y-2 font-bold text-slate-900">
        <span>Đồng bộ trên máy của bạn</span>
        <select className={field} value={provider} disabled={busy} onChange={e => { setProvider(e.target.value); setInfo(""); }}>
          <option value="device">Ứng dụng lịch trên máy</option>
          <option value="google">Google Calendar trên web</option>
        </select>
      </label>
      <p className="text-xs leading-5">{provider === "google"
        ? "Google Calendar yêu cầu đăng ký bằng trình duyệt máy tính. Dùng cùng tài khoản Google trên điện thoại để xem lịch."
        : "Xác nhận đăng ký trong ứng dụng lịch hỗ trợ WebCal. Lịch chỉ đọc và tự làm mới theo ứng dụng."}</p>
      {personal && <p className="text-xs text-slate-600">Khoảng đã lưu · {periodText(personal)}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {personal && samePeriod(personal, range)
          ? <a href={openUrl} referrerPolicy="no-referrer" className="qs-button qs-button--primary">
            <ArrowTopRightOnSquareIcon className="h-4 w-4"/>Mở lại trong lịch</a>
          : <Button disabled={busy || !valid} onClick={() => perform(sync)}>
            <CalendarDaysIcon className="h-5 w-5"/>{personal ? "Cập nhật khoảng ngày" : "Đồng bộ"}</Button>}
        <button type="button" className={quiet} disabled={busy || !valid} onClick={() => perform(() => download(range))}>
          <ArrowDownTrayIcon className="h-4 w-4"/>Tải tệp .ics</button>
        {personal && <button type="button" className={remove} disabled={busy} onClick={() => perform(() => revoke("personal"))}>Dừng đồng bộ</button>}
      </div>
      <p className="text-xs leading-5">Nếu máy không hỗ trợ đăng ký, mở tệp .ics để nhập lịch một lần.</p>
    </div>

    {busy && <p role="status">Đang xử lý…</p>}
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {info && <p role="status" className="font-semibold text-indigo-700">{info}</p>}
    <div className="space-y-2 border-t border-slate-200 pt-3">
      <h3 className="flex items-center gap-2 font-bold text-slate-900"><LinkIcon className="h-4 w-4"/>Chia sẻ lịch bằng URL</h3>
      <p className="text-xs leading-5">Ai có liên kết đều xem được lịch và nhận cập nhật trong khoảng đã chia sẻ. Chỉ gửi cho người bạn tin tưởng.</p>
      {share && <>
        <p className="font-semibold text-indigo-700">Đang chia sẻ · {periodText(share)}</p>
        {!samePeriod(share, range) && <p className="text-xs text-amber-800">URL bên dưới vẫn dùng khoảng ngày đã chia sẻ. Tạo URL mới nếu muốn thay đổi.</p>}
        <input readOnly type="url" aria-label="URL chia sẻ lịch" value={sharedUrl} className={field}
          onFocus={event => event.target.select()} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {navigator.share && <Button disabled={busy} onClick={() => perform(() => navigator.share({
            title: "Lịch làm Qshift", url: sharedUrl,
          }))}><ShareIcon className="h-4 w-4"/>Chia sẻ</Button>}
          <button type="button" className={quiet} disabled={busy} onClick={() => perform(async () => {
            try { await navigator.clipboard.writeText(sharedUrl); return "Đã sao chép URL chia sẻ."; }
            catch { return "Chạm giữ ô URL và chọn Sao chép."; }
          })}>Sao chép URL</button>
          <button type="button" className={remove} disabled={busy} onClick={() => perform(() => revoke("share"))}>Thu hồi</button>
        </div>
      </>}
      <Button variant="secondary" disabled={busy || !valid} onClick={() => perform(createShare)}>
        {!share ? "Tạo URL chia sẻ" : samePeriod(share, range) ? "Thay URL chia sẻ" : "Tạo URL cho khoảng đã chọn"}
      </Button>
    </div>
    {legacy && <div className="border-t border-slate-200 pt-3 text-xs">
      <p>Liên kết cũ vẫn cập nhật từ 30 ngày trước đến 365 ngày tới, độc lập với khoảng ngày ở trên.</p>
      <button type="button" className={remove} disabled={busy} onClick={() => perform(() => revoke("legacy"))}>Thu hồi liên kết cũ</button>
    </div>}
  </div>;
}
