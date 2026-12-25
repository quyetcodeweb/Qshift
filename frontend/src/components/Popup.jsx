import { motion as Motion, useIsPresent, useReducedMotion } from "motion/react";
import { usePopupMotion } from "./usePopupMotion";

export function PopupOverlay(props) {
  const reduced = useReducedMotion();
  const present = useIsPresent();
  return (
    <Motion.div
      {...props}
      inert={present ? undefined : ""}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.2 }}
    />
  );
}

export function PopupPanel({ as = "div", side, ...props }) {
  const Panel = Motion[as];
  const animation = usePopupMotion(side);
  return <Panel {...props} {...animation} />;
}
