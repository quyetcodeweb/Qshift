import { useEffect, useState } from "react";
import {
  ArrowLeftIcon, BookOpenIcon, DocumentTextIcon, HeartIcon, PencilSquareIcon, PlusIcon, TrashIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { importText } from "../utils/qqImport";

const base = "/ai/library/";
const emptyDocument = { title: "", body: "", audience: "ADMIN" };
const control = "w-full rounded-xl border border-indigo-100 bg-white p-3 text-sm font-normal text-slate-800";

function LibraryPage({ documents, back, changeTab, admin }) {
  const url = base + (documents ? "documents" : "memories");
  const [rows, setRows] = useState(null);
  const [draft, setDraft] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get(url, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setRows(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Không tải được danh sách. Bạn thử lại nhé.");
    });
    return () => controller.abort();
  }, [url, retry]);

  async function perform(task) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await task(); }
    catch (err) { setError(err.response?.data?.message || (err.isAxiosError ? "Không thể lưu thay đổi. Hãy thử lại." : err.message)); }
    finally { setBusy(false); }
  }

  function save(event) {
    event.preventDefault();
    perform(async () => {
      const { data } = draft?.id ? await api.put(url + "/" + draft.id, draft)
        : await api.post(url, documents ? draft : { content: note });
      setRows(current => [data, ...current.filter(row => row.id !== data.id)]);
      setDraft(null);
      setNote("");
      setNotice(documents ? "Đã lưu. QQ có thể tra cứu ngay." : "Đã lưu vào bộ nhớ riêng của bạn.");
    });
  }

  async function remove(row) {
    if (!await window.appConfirm({
      title: documents ? "Xóa tài liệu?" : "Xóa ghi nhớ?",
      message: documents ? "QQ sẽ ngừng tra cứu “" + row.title + "”." : "QQ sẽ không dùng ghi nhớ này trong những lần trò chuyện sau.",
    })) return;
    perform(async () => {
      await api.delete(url + "/" + row.id);
      setRows(current => current.filter(item => item.id !== row.id));
      setNotice(documents ? "Đã xóa tài liệu." : "Đã xóa ghi nhớ.");
    });
  }

  async function loadFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (draft.body && !await window.appConfirm({ title: "Thay nội dung hiện tại?", message: "Văn bản từ tệp sẽ thay phần nội dung đang chỉnh sửa." })) return;
    perform(async () => {
      const data = await importText(file);
      setDraft({ ...draft, title: draft.title || data.title, body: data.body });
      setNotice("Đã đọc văn bản trên thiết bị. Kiểm tra lại trước khi lưu.");
    });
  }

  function dismiss() {
    if (!draft) return back();
    setDraft(null);
    setNotice("");
    setError("");
  }

  return <div className="qq-library flex min-h-0 flex-1 flex-col" onKeyDown={event => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
      event.stopPropagation();
      if (!busy) dismiss();
    }
  }}>
    <header className="qq-topbar">
      <button type="button" autoFocus disabled={busy} aria-label={draft ? "Hủy chỉnh sửa" : "Trở lại trò chuyện"} onClick={dismiss}><ArrowLeftIcon/></button>
      <h2>{draft ? draft.id ? "Sửa tài liệu" : "Thêm tài liệu" : "Thư viện QQ"}</h2>
    </header>
    <div className="qq-thread space-y-4" key={draft ? "edit" : "list"}>
      {!draft && admin && <div className="flex gap-1 rounded-2xl bg-indigo-100/70 p-1">
        <button aria-pressed={documents} disabled={busy} onClick={() => changeTab(true)}><BookOpenIcon/>Tài liệu</button>
        <button aria-pressed={!documents} disabled={busy} onClick={() => changeTab(false)}><HeartIcon/>Bộ nhớ</button>
      </div>}
      {draft ? <form className="space-y-3" onSubmit={save}>
        <fieldset disabled={busy} className="space-y-3">
          <label>Nhập từ tệp
            <input className="mt-1 block w-full text-xs font-normal file:mr-2 file:rounded-xl file:border-0 file:bg-indigo-100 file:px-3 file:py-3 file:font-semibold file:text-indigo-800"
              type="file" accept=".pdf,.docx,.txt,.md" onChange={loadFile}/>
          </label>
          <p>PDF có chữ, Word (.docx), TXT hoặc Markdown, tối đa 8 MB. Chỉ lưu văn bản sau khi bạn xác nhận.</p>
          <label>Tiêu đề
            <input className={control} required maxLength={140} placeholder="Ví dụ, Quy định đồng phục"
              value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })}/>
          </label>
          <label>Ai được hỏi QQ về tài liệu này?
            <select className={control} value={draft.audience} onChange={e => setDraft({ ...draft, audience: e.target.value })}>
              <option value="ADMIN">Chỉ quản trị viên</option>
              <option value="ALL">Quản trị viên và nhân viên</option>
            </select>
          </label>
          <label>Nội dung · {draft.body.length.toLocaleString("vi-VN")}/60.000
            <textarea className={control} rows={7} required maxLength={60000} placeholder="Nhập hoặc dán nội dung tại đây…"
              value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })}/>
          </label>
          <p>QQ có thể gửi trích đoạn liên quan đến dịch vụ AI và hiển thị cho người có quyền xem. Tránh đưa thông tin nhạy cảm vào đây.</p>
          <button className="qq-save" disabled={!draft.title.trim() || !draft.body.trim()}>Lưu tài liệu</button>
        </fieldset>
      </form> : <>
        <div>
          <h3 className="font-bold text-indigo-950">{documents ? "Tài liệu nội bộ" : "Bộ nhớ của bạn"}</h3>
          <p className="mt-1">{documents ? "Thêm nội quy hoặc hướng dẫn riêng để QQ tra cứu và dẫn nguồn khi trả lời."
            : "QQ chỉ lưu điều bạn chủ động thêm. Ghi nhớ được gửi cho AI khi trò chuyện và vẫn còn khi bạn tạo cuộc trò chuyện mới. Đừng lưu thông tin nhạy cảm."}</p>
        </div>
        {rows && (documents ? <button className="qq-save" disabled={busy} onClick={() => {
          setNotice(""); setError(""); setDraft(emptyDocument);
        }}><PlusIcon/>Thêm tài liệu</button> :
          <form onSubmit={save} className="space-y-2">
            <label>Thêm ghi nhớ · {rows.length}/20
              <textarea className={control} rows={2} required maxLength={240} value={note} disabled={busy}
                placeholder="Ví dụ, Gọi mình là An nhé" onChange={e => setNote(e.target.value)}/>
            </label>
            <button className="qq-save" disabled={busy || !note.trim() || rows.length >= 20}><PlusIcon/>Lưu ghi nhớ</button>
          </form>)}
        {rows?.length === 0 && <p className="py-4 text-center">{documents ? "Chưa có tài liệu nội bộ." : "Bạn cũng có thể nhắn “Ghi nhớ: Mình thích câu trả lời ngắn”."}</p>}
      </>}
      {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}
        {!rows && <button className="ml-2 underline" onClick={() => { setError(""); setRetry(retry + 1); }}>Thử lại</button>}
      </div>}
      {(!rows && !error || busy || notice) && <p role="status">{busy ? "Đang xử lý…" : notice || "Đang tải…"}</p>}
      {!draft && rows?.map(row => <article key={row.id} className="flex items-center gap-1 rounded-2xl border border-indigo-100 bg-white p-3">
        {documents && <DocumentTextIcon className="mr-1 h-5 w-5 shrink-0 text-indigo-600"/>}
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <div className="font-semibold">{documents ? row.title : row.content}</div>
          {documents && <p>{row.audience === "ALL" ? "Toàn bộ nhân viên" : "Chỉ quản trị viên"}</p>}
        </div>
        {documents && <button type="button" disabled={busy} aria-label={"Sửa " + row.title} onClick={() => perform(async () => {
          setDraft((await api.get(url + "/" + row.id)).data);
        })}><PencilSquareIcon/></button>}
        <button type="button" disabled={busy} aria-label={"Xóa " + (row.title || row.content)} onClick={() => remove(row)}><TrashIcon/></button>
      </article>)}
    </div>
  </div>;
}

export default function QQLibrary({ admin, back }) {
  const [documents, setDocuments] = useState(admin);
  return <LibraryPage key={String(documents)} documents={documents} admin={admin} back={back} changeTab={setDocuments}/>;
}
