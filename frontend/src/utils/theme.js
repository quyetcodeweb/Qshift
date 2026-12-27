import { useSyncExternalStore } from "react";

const key = "qshift.night";
const event = "qshift-theme";
const current = () => document.documentElement.dataset.theme === "dark";

function apply(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#101827" : "#4338ca");
  window.dispatchEvent(new Event(event));
}

export function toggleTheme() {
  const dark = !current();
  apply(dark);
  try {
    localStorage.setItem(key, dark ? "yes" : "no");
  } catch { /* This page can still switch even when storage is disabled. */ }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", e => {
    if (e.key === key || e.key === null) apply(e.newValue === "yes");
  });
}

function subscribe(update) {
  window.addEventListener(event, update);
  return () => window.removeEventListener(event, update);
}

export function useNightMode() {
  return useSyncExternalStore(subscribe, current, () => false);
}
