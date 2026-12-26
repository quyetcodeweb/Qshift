import { useEffect, useRef, useState } from "react";

export const LAUNCHER_SIZE = 60;
const key = "qshift:qq-launcher-position";
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const limit = (x, y) => ({
  left: clamp(x, 8, Math.max(8, window.innerWidth - LAUNCHER_SIZE - 8)),
  top: clamp(y, 8, Math.max(8, window.innerHeight - LAUNCHER_SIZE - 8)),
});

function readPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Number.isFinite(saved?.left) && Number.isFinite(saved?.top)) return limit(saved.left, saved.top);
  } catch {
    // Use the default position when storage is unavailable.
  }
  return null;
}

function clearTimers(drag) {
  window.clearTimeout(drag?.holdTimer);
  window.clearTimeout(drag?.swingTimer);
}

export function useQQDrag(open, reduced) {
  const activeDrag = useRef(null);
  const suppressClick = useRef(false);
  const [position, setPosition] = useState(readPosition);
  const [dragging, setDragging] = useState(false);

  useEffect(() => () => {
    clearTimers(activeDrag.current);
    activeDrag.current = null;
  }, []);

  function start(event) {
    if (open || event.button !== 0 || activeDrag.current) return;
    suppressClick.current = false;
    const button = event.currentTarget;
    const bounds = button.getBoundingClientRect();
    const left = bounds.left + (bounds.width - LAUNCHER_SIZE) / 2;
    const top = bounds.top + (bounds.height - LAUNCHER_SIZE) / 2;
    const drag = {
      pointerId: event.pointerId, button, startX: event.clientX, startY: event.clientY,
      lastX: event.clientX, left, top, held: false,
    };
    // The glove is centred at (100, 16) in QQ's 120-unit SVG.
    drag.lift = () => {
      if (drag.held || activeDrag.current !== drag) return;
      drag.held = true;
      button.style.setProperty("--grip-x", (drag.startX - left - LAUNCHER_SIZE * 100 / 120) + "px");
      button.style.setProperty("--grip-y", (drag.startY - top - LAUNCHER_SIZE * 16 / 120) + "px");
      setDragging(true);
    };
    drag.holdTimer = window.setTimeout(drag.lift, 200);
    activeDrag.current = drag;
    button.setPointerCapture(event.pointerId);
  }

  function move(event) {
    const drag = activeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.held && Math.hypot(dx, dy) < 5) return;
    drag.lift();
    if (!reduced) {
      const tilt = clamp((event.clientX - drag.lastX) * 2, -24, 24);
      drag.lastX = event.clientX;
      drag.button.style.setProperty("--qq-tilt", tilt + "deg");
      window.clearTimeout(drag.swingTimer);
      drag.swingTimer = window.setTimeout(() => drag.button.style.removeProperty("--qq-tilt"), 100);
    }
    drag.position = limit(drag.left + dx, drag.top + dy);
    setPosition(drag.position);
  }

  function finish(event) {
    const drag = activeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    activeDrag.current = null;
    clearTimers(drag);
    drag.button.style.removeProperty("--qq-tilt");
    if (drag.button.hasPointerCapture?.(drag.pointerId)) drag.button.releasePointerCapture(drag.pointerId);
    if (!drag.held) return;
    suppressClick.current = true;
    setDragging(false);
    if (drag.position) {
      try {
        localStorage.setItem(key, JSON.stringify(drag.position));
      } catch {
        // Keep the position for this session if storage is unavailable.
      }
    }
    if (!reduced) {
      drag.button.animate?.([
        { transform: "none" },
        { transform: "translateY(3px) scale(1.09,.9)", offset: .34 },
        { transform: "translateY(-4px) scale(.97,1.04)", offset: .65 },
        { transform: "none" },
      ], { duration: 400, easing: "ease-out" });
    }
  }

  const edge = LAUNCHER_SIZE + 8;
  return {
    dragging,
    launcherProps: {
      onPointerDown: start, onPointerMove: move, onPointerUp: finish,
      onPointerCancel: finish, onLostPointerCapture: finish,
      onContextMenu: event => { if (activeDrag.current) event.preventDefault(); },
      onClickCapture: event => {
        if (suppressClick.current && event.detail !== 0) event.stopPropagation();
        suppressClick.current = false;
      },
      style: position && !open ? {
        left: "clamp(8px," + position.left + "px,calc(100vw - " + edge + "px))",
        top: "clamp(8px," + position.top + "px,calc(100dvh - " + edge + "px))",
      } : undefined,
    },
  };
}
