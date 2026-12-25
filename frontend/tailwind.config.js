import withMT from "@material-tailwind/react/utils/withMT";
import colors from "tailwindcss/colors";

const palettes = [
  "slate", "gray", "zinc", "neutral", "stone", "rose", "red", "orange", "amber",
  "yellow", "lime", "green", "emerald", "teal", "cyan", "sky", "blue", "indigo",
  "violet", "purple", "fuchsia", "pink",
];

export default withMT({
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      // Keep Material aliases while restoring Tailwind's missing palettes and shades.
      colors: {
        ...Object.fromEntries(palettes.map(name => [name, colors[name]])),
        gray: colors.slate,
      },
      fontFamily: { sans: ["var(--qs-font)"], body: ["var(--qs-font)"] },
      borderRadius: { "2xl": "0.75rem", "3xl": "0.875rem" },
    },
  },
});
