import { useRef, useSyncExternalStore } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";

const standalone = window.matchMedia("(display-mode: standalone)");
function subscribe(update) {
  window.addEventListener("qshift-install-ready", update);
  standalone.addEventListener?.("change", update);
  return () => {
    window.removeEventListener("qshift-install-ready", update);
    standalone.removeEventListener?.("change", update);
  };
}

function installState() {
  if (standalone.matches || navigator.standalone || window.qshiftInstalled) return "installed";
  return window.qshiftInstall ? "ready" : "manual";
}

export default function InstallApp({ compact = false }) {
  const state = useSyncExternalStore(subscribe, installState);
  const help = useRef(null);
  if (state === "installed") return compact ? null : <p>Qshift đã được cài trên thiết bị.</p>;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  async function install() {
    const prompt = window.qshiftInstall;
    if (!prompt) return help.current.showModal();
    window.qshiftInstall = null;
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === "accepted") help.current?.close();
    } catch {
      if (help.current && !help.current.open) help.current.showModal();
    } finally {
      window.dispatchEvent(new Event("qshift-install-ready"));
    }
  }
  return <>
    <button type="button" aria-label="Cài Qshift" onClick={install}
      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 active:scale-95">
      <ArrowDownTrayIcon className="h-4 w-4" />{compact ? "Cài" : "Cài Qshift"}
    </button>
    <dialog ref={help} aria-label="Cài Qshift" className="m-auto w-[min(90vw,22rem)] rounded-3xl bg-white p-5 text-left text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/50">
      <img src="/qq-192.png" alt="" className="mb-3 h-14 w-14 rounded-2xl" />
      <h2 className="text-lg font-bold">Cài Qshift lên màn hình chính?</h2>
      <p className="my-3 leading-6">{state === "ready" ? "Chọn Cài đặt rồi xác nhận trên thiết bị." : ios
        ? "Mở Qshift bằng Safari, nhấn Chia sẻ, chọn Thêm vào màn hình chính rồi nhấn Thêm."
        : "Trình duyệt chưa mở được hộp cài đặt. Mở Qshift bằng Chrome, nhấn ⋮ rồi chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính."}</p>
      <div className="flex justify-end gap-3">
        <button type="button" className="p-2 font-semibold" onClick={() => help.current.close()}>Đóng</button>
        {state === "ready" && <button type="button" className="rounded-xl bg-indigo-600 px-4 py-2 text-white" onClick={install}>Cài đặt</button>}
      </div>
    </dialog>
  </>;
}
