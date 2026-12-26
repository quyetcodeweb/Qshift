import { useEffect, useMemo, useState } from "react";
import { completeWeeks, repeatWeek, weekPattern, suggestedWeek } from "../utils/availabilityWeek";

const control = "rounded-lg bg-white px-3 py-2 text-xs font-bold text-indigo-800 ring-1 ring-indigo-100 hover:bg-indigo-100 disabled:opacity-50";
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

export default function WeekTools({ grid, original, month, year, owner, requestId, suggestion, busyDays, change, shifts }) {
  const key = "qshift.week." + owner;
  const draftKey = ["qshift.draft", owner, requestId, year, month].join(".");
  const signature = shifts.map(shift => shift.shift_id).sort().join(",");
  const [saved, setSaved] = useState(() => read(key));
  const [draft, setDraft] = useState(() => read(draftKey));
  const [choice, setChoice] = useState("");
  const [undo, setUndo] = useState(null);
  const [note, setNote] = useState("");
  const weeks = useMemo(() => completeWeeks(grid, busyDays), [grid, busyDays]);
  const start = weeks.includes(Number(choice)) ? Number(choice) : weeks[0];
  const pattern = start && weekPattern(grid, start, month, year);
  const edited = grid !== original && (busyDays.length || JSON.stringify(grid) !== JSON.stringify(original));

  useEffect(() => {
    if (draft) return;
    try {
      if (!edited) { localStorage.removeItem(draftKey); return; }
      localStorage.setItem(draftKey, JSON.stringify({ grid, busyDays, signature }));
    } catch { window.appPopup?.({type: "error", title: "Thiết bị không cho phép lưu nháp."}); }
  }, [edited, draft, draftKey, grid, busyDays, signature]);

  const hasQQ = suggestion && suggestion.requestId === requestId;
  const qq = hasQQ && suggestedWeek(grid, shifts, suggestion, month, year);
  const apply = async (source, preset) => {
    const { next, changed } = preset || repeatWeek(grid, source, month, year);
    if (!changed.length) return setNote("Các ngày trong tháng đã khớp với tuần này.");
    const ok = await window.appConfirm({
      title: "Áp dụng cho tất cả các thứ trong tháng?",
      message: "Lịch mới sẽ thay đổi " + changed.length + " ngày (" + changed.join(", ") +
        ") trong tháng " + month + "/" + year + ". Các lựa chọn riêng sẽ được thay thế. Bạn vẫn có thể sửa trước khi gửi.",
      confirmText: "Áp dụng", cancelText: "Giữ nguyên",
    });
    if (!ok) return;
    setChoice(String(start || 1));
    setUndo({ grid, busyDays });
    change(next, Object.keys(next).filter(day => !Object.values(next[day]).some(Boolean)).map(Number));
    setNote("Đã áp dụng. Bạn có thể chỉnh từng ngày rồi nhấn Lưu lịch rảnh.");
  };
  const save = async () => {
    if (saved && !await window.appConfirm({ title: "Thay mẫu đã lưu?", message: "Mẫu tuần cũ trên thiết bị này sẽ được thay thế." })) return;
    try {
      localStorage.setItem(key, JSON.stringify({ pattern, signature }));
      setSaved({ pattern, signature });
      setNote("Đã lưu mẫu tuần trên thiết bị này.");
    } catch { setNote("Không thể lưu mẫu trên thiết bị."); }
  };
  return <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50 px-4 py-2 text-xs text-indigo-950">
    {hasQQ && <div className="flex w-full flex-wrap items-center justify-between gap-2 border-b border-indigo-200 pb-2">
      {qq ? <><span>QQ gợi ý · {qq.description}</span>
        <button className={control} onClick={() => apply(null, qq)}>Dùng gợi ý</button></>
        : "QQ chưa xác định được một ca duy nhất. Bạn chọn ca trong bảng nhé."}
    </div>}
    <div className="min-w-0">
      {weeks.length ? <label className="font-semibold">Tuần mẫu
        <select className="ml-2 rounded-lg border-0 bg-white p-2" value={start} onChange={e => setChoice(e.target.value)}>
          {weeks.map(day => <option key={day} value={day}>Ngày {day} – {day + 6}</option>)}
        </select>
      </label> : "Chọn ca hoặc đánh dấu Bận cả ngày cho 7 ngày liên tiếp để lặp theo thứ."}
      {edited && !draft && !note && <span className="ml-2">Nháp trên máy</span>}
    </div>
    <div className="ml-auto flex flex-wrap justify-end gap-2">
      {draft && <>{draft.signature === signature && <button className={control} onClick={() => {
        change(draft.grid, draft.busyDays); setDraft(null);
      }}>Khôi phục nháp</button>}
      <button className={control} onClick={() => { localStorage.removeItem(draftKey); setDraft(null); }}>Bỏ nháp</button></>}
      {undo && <button className={control} onClick={() => { change(undo.grid, undo.busyDays); setUndo(null); setNote(""); }}>Hoàn tác</button>}
      {saved?.signature === signature && <button className={control} onClick={() => apply(saved.pattern)}>Dùng mẫu đã lưu</button>}
      {pattern && <><button className={control} onClick={save}>Lưu mẫu</button>
        <button onClick={() => apply(pattern)} className="rounded-lg bg-indigo-700 px-3 py-2 font-bold text-white hover:bg-indigo-800">Áp dụng cho cả tháng</button></>}
    </div>
    {note && <p role="status" className="w-full">{note}</p>}
  </div>;
}
