import { useSyncExternalStore } from "react";

const compact = window.matchMedia("(max-width: 767px), (max-height: 500px) and (pointer: coarse)");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

function subscribe(listener) {
  compact.addEventListener("change", listener);
  reduced.addEventListener("change", listener);
  return () => {
    compact.removeEventListener("change", listener);
    reduced.removeEventListener("change", listener);
  };
}

function snapshot() {
  if (reduced.matches) return "reduced";
  return compact.matches ? "bubble" : "desktop";
}

export function usePopupMotion(side = "center") {
  const mode = useSyncExternalStore(subscribe, snapshot);
  const instant = mode === "reduced";
  const bubble = mode === "bubble";
  const right = side === "right" && !bubble;
  const originX = right ? 1 : 0.5;
  const originY = right ? 0 : bubble ? 0.85 : 0.5;
  const small = {
    opacity: 0,
    scale: instant ? 1 : bubble ? 0.68 : right ? 0.65 : 0.84,
    y: bubble ? 18 : 0,
    originX, originY,
    transition: { duration: instant ? 0 : 0.2, ease: [0.4, 0, 0.75, 0.3] },
  };
  const full = {
    opacity: 1, scale: 1, y: 0, originX, originY,
    transition: {
      duration: instant ? 0 : bubble ? 0.44 : 0.31,
      ease: bubble ? [0.2, 1.43, 0.35, 1] : [0.18, 0.8, 0.23, 1],
      opacity: { duration: instant ? 0 : 0.16 },
    },
  };
  return { initial: instant ? false : small, animate: full, exit: small };
}
