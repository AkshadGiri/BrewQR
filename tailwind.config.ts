import type { Config } from "tailwindcss";

/**
 * Colour tokens are CSS variables (src/app/globals.css) with a light and a dark
 * set, so every utility switches automatically when <html> has the `dark` class.
 * Token names are historical; what they mean:
 *   cream   page backgrounds and subtle fills     ink     text and strong UI
 *   surface cards, inputs, panels                 clay    brand / primary action
 *   sage    success   saffron  warning   berry  danger   sky  info
 *   espresso, chalk   fixed dark panel + its light text (same in both modes)
 */
const v = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;
const scale = (name: string, steps: (string | number)[]) =>
  Object.fromEntries(steps.map((s) => [s, v(s === "DEFAULT" ? name : `${name}-${s}`)]));

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: v("surface"),
        cream: scale("cream", ["DEFAULT", 50, 100, 200, 300]),
        ink: scale("ink", ["DEFAULT", 600, 500, 400, 300]),
        espresso: scale("espresso", ["DEFAULT", 600]),
        chalk: scale("chalk", [50, 100, 200, 300]),
        clay: scale("clay", ["DEFAULT", 50, 100, 600, 700]),
        sage: scale("sage", ["DEFAULT", 50, 100, 700]),
        saffron: scale("saffron", ["DEFAULT", 50, 700]),
        berry: scale("berry", ["DEFAULT", 50]),
        sky: scale("sky", ["DEFAULT", 50]),
      },
      fontFamily: {
        display: ['"Fraunces"', "Georgia", "serif"],
        sans: ['"Plus Jakarta Sans"', "system-ui", "Segoe UI", "Roboto", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgb(var(--c-shadow) / 0.05), 0 4px 16px rgb(var(--c-shadow) / 0.07)",
        lift: "0 10px 30px rgb(var(--c-shadow) / 0.14)",
      },
      borderRadius: { xl2: "1.25rem" },
      keyframes: {
        "slide-up": { from: { transform: "translateY(100%)" }, to: { transform: "translateY(0)" } },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        pulse2: { "0%,100%": { boxShadow: "0 0 0 0 rgb(var(--c-clay) / 0.45)" }, "50%": { boxShadow: "0 0 0 8px rgb(var(--c-clay) / 0)" } },
      },
      animation: {
        "slide-up": "slide-up 0.25s ease-out",
        "fade-in": "fade-in 0.2s ease-out",
        pulse2: "pulse2 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
