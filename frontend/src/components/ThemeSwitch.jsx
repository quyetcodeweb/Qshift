import { MoonIcon, SunIcon } from "@heroicons/react/24/solid";
import { toggleTheme, useNightMode } from "../utils/theme";
import "./themeSwitch.css";

export default function ThemeSwitch() {
  const dark = useNightMode();
  return (
    <button className="qs-theme-switch" type="button" role="switch" aria-checked={dark}
      aria-label="Giao diện tối" title={dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
      onClick={toggleTheme}>
      <span className="qs-theme-sky" aria-hidden="true">
        <span className="qs-theme-cloud"/>
        <span className="qs-theme-stars"/>
        <span className="qs-theme-knob">
          <SunIcon/><MoonIcon/>
        </span>
      </span>
    </button>
  );
}
