import { Dialog as MaterialDialog } from "@material-tailwind/react/components/Dialog";
import { usePopupMotion } from "./usePopupMotion";

export { DialogBody, DialogFooter, DialogHeader } from "@material-tailwind/react/components/Dialog";

export function Dialog(props) {
  const { animate, exit } = usePopupMotion();
  return <MaterialDialog {...props} animate={{ mount: animate, unmount: exit }} />;
}
