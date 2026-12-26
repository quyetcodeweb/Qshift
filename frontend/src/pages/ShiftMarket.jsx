import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import api from "../services/api";
import { getRole } from "../utils/auth";
import { shortDay, timeRange } from "../utils/personalSchedule";

const button = "rounded-xl bg-indigo-700 px-4 py-2.5 font-bold text-white hover:bg-indigo-800 disabled:opacity-50";
export default function ShiftMarket() {
  const admin = getRole() === "ADMIN";
  const { search } = useLocation();
  const mine = !admin && new URLSearchParams(search).has("mine");
  const [data, setData] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try { setData((await api.get("/market")).data); }
    catch (err) { setError(err.response?.data?.message || "Chưa tải được danh sách."); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const act = async (row, action, label) => {
    const extra = row.kind === "extra";
    const prompt = action === "offer" ? "Bạn vẫn chịu trách nhiệm đến khi chuyển ca thành công."
      : action === "claim" && !extra && data.require_review ? "Ca chỉ được chuyển sau khi quản lý duyệt."
      : "Kiểm tra ngày và giờ trước khi xác nhận.";
    if (!await window.appConfirm({ title: label + "?", message: [row.shift_name, shortDay(row.work_date), timeRange(row), prompt].join(" · "), confirmText: label })) return;
    setPending(true);
    setError("");
    try {
      const result = action === "offer" ? await api.post("/market/offer", { schedule_id: row.schedule_id })
        : await api.post(extra ? "/schedules/supplemental-requests/" + row.id + "/accept"
          : "/market/" + (row.offer_id || row.id) + "/" + action);
      window.appPopup?.({ type: "success", title: result.data?.message || "Lịch đã cập nhật" });
    } catch (err) { setError(err.response?.data?.message || "Không thể cập nhật ca."); }
    finally { await refresh(); setPending(false); }
  };
  async function toggle() {
    const review = !data.require_review;
    if (!await window.appConfirm({ title: review ? "Bật duyệt nhường ca?" : "Cho phép tự động chuyển ca?",
      message: "Áp dụng với lượt nhận ca mới. Yêu cầu đang chờ vẫn cần quản lý xử lý." })) return;
    setPending(true);
    try { await api.put("/market/policy", { require_review: review }); await refresh(); }
    catch { setError("Không thể lưu chế độ duyệt."); }
    finally { setPending(false); }
  }
  const rows = mine ? data?.mine : data?.rows;
  return <div className="mx-auto max-w-3xl space-y-4 text-sm text-slate-800">
    <header className="flex items-center justify-between gap-4">
      <h1 className="text-2xl font-extrabold">Chợ ca</h1>
      <button className="font-semibold text-indigo-700" onClick={() => { setError(""); refresh(); }}>Cập nhật</button>
    </header>
    {!admin && <nav className="flex gap-4 border-b border-slate-200 font-semibold">
      <Link className={!mine ? "border-b-2 border-indigo-600 pb-3 text-indigo-700" : ""} to="/market">Nhận ca</Link>
      <Link className={mine ? "border-b-2 border-indigo-600 pb-3 text-indigo-700" : ""} to="/market?mine">Nhường ca</Link>
      <Link to="/shifts?swap">Đổi ca</Link>
    </nav>}
    {data && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 p-4 text-indigo-900">
      <span>{data.require_review ? "Quản lý duyệt trước khi chuyển ca nhường." : "Chuyển ca nhường ngay khi có người nhận hợp lệ."}
        {!admin && " Ca bổ sung được nhận trực tiếp."}</span>
      {admin && <button disabled={pending} className="font-bold underline" onClick={toggle}>{data.require_review ? "Chuyển sang tự động" : "Bật duyệt"}</button>}
    </div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!data && !error && <p role="status">Đang tải…</p>}
    {rows?.length === 0 && <p className="rounded-xl bg-white p-6">{admin ? "Không có đề nghị chờ duyệt." : mine ? "Chưa có ca phù hợp để nhường." : "Hiện chưa có ca phù hợp với vai trò và lịch của bạn."}</p>}
    {rows?.map(row => {
      const action = admin ? "approve" : mine ? row.offer_id ? "cancel" : "offer" : row.pending ? "withdraw" : "claim";
      const label = { approve: "Duyệt", offer: "Đăng nhường", cancel: "Hủy nhường", withdraw: "Rút đề nghị", claim: "Nhận ca" }[action];
      return <article key={(row.kind || "") + (row.schedule_id || row.id || row.offer_id)} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm">
        <div>
          <p className="text-xs font-bold text-indigo-700">{admin ? row.owner + " → " + row.claimant : row.pending ? "Đang chờ duyệt" : mine ? row.offer_id ? "Đang tìm người" : "Ca của bạn" : row.kind === "extra" ? "Ca bổ sung" : "Đồng nghiệp nhường"}{row.registered && " · Đã đăng ký rảnh"}</p>
          <h2 className="my-1 text-lg font-bold capitalize tabular-nums">{shortDay(row.work_date)} · {timeRange(row)}</h2>
          <p>{[row.shift_name, row.role_name].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex gap-4">
          {admin && <button disabled={pending} className="font-semibold text-red-700" onClick={() => act(row, "reject", "Từ chối")}>Từ chối</button>}
          <button disabled={pending} className={button} onClick={() => act(row, action, label)}>{label}</button>
        </div>
      </article>;
    })}
  </div>;
}
