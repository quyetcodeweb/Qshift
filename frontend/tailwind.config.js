import withMT from "@material-tailwind/react/utils/withMT";
import material from "@material-tailwind/react/theme/base/colors";
import colors from "tailwindcss/colors";

const palettes = [
  "slate", "gray", "zinc", "neutral", "stone", "rose", "red", "orange", "amber",
  "yellow", "lime", "green", "emerald", "teal", "cyan", "sky", "blue", "indigo",
  "violet", "purple", "fuchsia", "pink",
];

// Keep text, surfaces and borders independent. In particular, text-white on a
// solid action stays white while bg-white on a panel changes with the theme.
const night = {};
const channels = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair, 16)).join(" ");
function colorToken(name, light, dark) {
  night["--" + name] = channels(dark);
  return "rgb(var(--" + name + ", " + channels(light) + ") / <alpha-value>)";
}
const surface = { white: colorToken("surface", "#ffffff", "#192437") };
const ink = { black: colorToken("ink-black", "#000000", "#f8fafc") };
const line = {};
const neutral = new Set(["slate", "gray", "stone", "zinc", "neutral", "blue-gray"]);
for (const name of [...palettes, "blue-gray"]) {
  const scale = name === "gray" ? colors.slate : colors[name] || material[name];
  const muted = neutral.has(name);
  const shades = (kind, map) => Object.fromEntries(Object.entries(map).map(([level, value]) =>
    [level, colorToken([kind, name, level].join("-"), scale[level] || scale[900], value)]));
  surface[name] = shades("surface", muted
    ? { 50: "#202d42", 100: "#293950", 200: "#374860" }
    : { 50: scale[950], 100: scale[900] });
  line[name] = shades("line", muted
    ? { 50: "#253349", 100: "#2c3a51", 200: "#374861", 300: "#526580" }
    : { 50: scale[900], 100: scale[800], 200: scale[700], 300: scale[600] });
  ink[name] = shades("ink", muted
    ? { 300: "#8d9eb7", 400: "#99abc4", 500: "#aabad2", 600: "#c0cce0", 700: "#d6dfed", 800: "#e2eaf6", 900: "#f1f5f9", 950: "#f8fafc" }
    : { 500: scale[400], 600: scale[300], 700: scale[300], 800: scale[200], 900: scale[200], 950: scale[100] });
}

export default withMT({
  plugins: [
    ({ addBase }) => addBase({ 'html[data-theme="dark"]': night }),
  ],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      // Keep Material aliases while restoring Tailwind's missing palettes and shades.
      colors: {
        ...Object.fromEntries(palettes.map(name => [name, colors[name]])),
        gray: colors.slate,
      },
      backgroundColor: surface,
      gradientColorStops: surface,
      textColor: ink,
      placeholderColor: ink,
      fill: ink,
      borderColor: line,
      divideColor: line,
      ringColor: line,
      fontFamily: { sans: ["var(--qs-font)"], body: ["var(--qs-font)"] },
      borderRadius: { "2xl": "0.75rem", "3xl": "0.875rem" },
    },
  },
});
