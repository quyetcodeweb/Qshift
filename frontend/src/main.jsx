import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App.jsx";
import AppPopupProvider from "./components/AppPopupProvider.jsx";

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  window.qshiftInstalled = false;
  window.qshiftInstall = event;
  window.dispatchEvent(new Event("qshift-install-ready"));
});
window.addEventListener("appinstalled", () => {
  window.qshiftInstall = null;
  window.qshiftInstalled = true;
  window.dispatchEvent(new Event("qshift-install-ready"));
});
if ("serviceWorker" in navigator && (import.meta.env.PROD || import.meta.env.VITE_ENABLE_PWA === "true")) {
  navigator.serviceWorker.register("/sw.js").catch(() => console.warn("Không thể bật chế độ ngoại tuyến."));
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppPopupProvider>
      <BrowserRouter>
        <Suspense fallback={<p role="status" className="p-6 text-sm text-slate-600">Đang tải…</p>}>
          <App />
        </Suspense>
      </BrowserRouter>
    </AppPopupProvider>
  </StrictMode>,
);
