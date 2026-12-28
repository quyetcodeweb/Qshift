import { autoUpdate, computePosition, flip, hide, offset, shift } from "@floating-ui/dom";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { XMarkIcon } from "@heroicons/react/24/outline";

// Keep hover and typing local to the active card, even in a crowded month.
const ActiveCard = createContext(null);

export function CalendarCards({ children }) {
  const activeRef = useRef(null);
  return <ActiveCard.Provider value={activeRef}>{children}</ActiveCard.Provider>;
}

function FloatingDetails({ anchor, id, label, close, cancelLeave, leave, pin, details }) {
  const panel = useRef(null);
  useLayoutEffect(() => {
    const target = anchor.current;
    const element = panel.current;
    let disposed = false;
    const stop = autoUpdate(target, element, async () => {
      const { x, y, middlewareData } = await computePosition(target, element, {
        strategy: "fixed", placement: "top-start",
        middleware: [offset(6), flip({ padding: 10 }), shift({ padding: 10, crossAxis: true }), hide()],
      });
      if (disposed) return;
      if (middlewareData.hide?.referenceHidden && !element.querySelector("textarea")) return close();
      Object.assign(element.style, { left: x + "px", top: y + "px", visibility: "visible" });
    });
    function outside(event) {
      if (!target.contains(event.target) && !element.contains(event.target)) close();
    }
    function escape(event) {
      if (event.key === "Escape") {
        target.focus({ preventScroll: true });
        close();
      }
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      disposed = true;
      stop();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [anchor, close]);

  return createPortal(
    <div ref={panel} id={id} role="dialog" aria-label={label}
      onPointerEnter={cancelLeave} onPointerLeave={leave} onPointerDown={pin}
      onFocus={pin} style={{ visibility: "hidden" }}
      className="fixed z-[1200] max-h-[min(23rem,70dvh)] w-[min(18rem,calc(100vw-20px))] overflow-y-auto overscroll-contain rounded-xl border border-[var(--qs-border)] bg-[var(--qs-surface)] p-3 text-left text-sm leading-5 text-[var(--qs-text)] shadow-xl ring-1 ring-black/5 [overflow-wrap:anywhere]">
      <button type="button" aria-label="Đóng thông tin ca" onClick={close}
        className="float-right -mr-1.5 -mt-1.5 ml-1 grid h-8 w-8 place-items-center rounded-lg text-[var(--qs-text-muted)] hover:bg-[var(--qs-primary-soft)]">
        <XMarkIcon className="h-4 w-4" />
      </button>
      {details(close)}
    </div>, document.body,
  );
}

export function CalendarCard({ children, label, details, ...props }) {
  const activeRef = useContext(ActiveCard);
  const id = useId();
  const anchor = useRef(null);
  const timer = useRef(null);
  const [open, setOpen] = useState(false);
  const cancelLeave = () => clearTimeout(timer.current);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    if (activeRef.current?.id === id) activeRef.current = null;
    setOpen(false);
  }, [activeRef, id]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (activeRef.current?.id === id) activeRef.current = null;
  }, [activeRef, id]);

  function show(pinned) {
    cancelLeave();
    if (activeRef.current?.id === id) {
      if (pinned) activeRef.current.pinned = true;
      return;
    }
    if (activeRef.current?.pinned && !pinned) return;
    activeRef.current?.close();
    activeRef.current = { id, close, pinned };
    setOpen(true);
  }
  function leave() {
    cancelLeave();
    if (!activeRef.current?.pinned) timer.current = setTimeout(close, 200);
  }
  const pin = () => show(true);
  return (
    <>
      <button {...props} type="button" ref={anchor} aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined}
        onPointerEnter={event => { if (event.pointerType === "mouse") show(false); }}
        onPointerLeave={leave}
        onClick={event => {
          if (activeRef.current?.id === id && activeRef.current.pinned) close();
          else {
            pin();
            if (!event.detail) requestAnimationFrame(() => document.getElementById(id)?.querySelector("button")?.focus());
          }
        }}>
        {children}
      </button>
      {open && (
        <FloatingDetails {...{ anchor, id, label, close, cancelLeave, leave, pin, details }} />
      )}
    </>
  );
}
