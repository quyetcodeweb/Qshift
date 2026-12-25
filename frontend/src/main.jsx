import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App.jsx";
import AppPopupProvider from "./components/AppPopupProvider.jsx";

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
