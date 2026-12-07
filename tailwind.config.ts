import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        cream: { DEFAULT: "#F6F1EA", 50: "#FCFAF7", 100: "#F6F1EA", 200: "#EDE4D8", 300: "#DFD2C1" },
        ink: { DEFAULT: "#221D19", 600: "#3A322C", 500: "#5A5048", 400: "#7D7168", 300: "#A99D92" },
        espresso: { DEFAULT: "#3B2418", 600: "#4E3122" },
        clay: { DEFAULT: "#B5542D", 50: "#FBEEE7", 100: "#F5D9CB", 600: "#9A4423", 700: "#7C361C" },
        sage: { DEFAULT: "#4F6F52", 50: "#EBF1EB", 100: "#D3E0D4", 700: "#3A533C" },
        saffron: { DEFAULT: "#C98A1B", 50: "#FBF3E2" },
        berry: { DEFAULT: "#A23A44", 50: "#F8E8EA" },
        sky: { DEFAULT: "#2F5D8A", 50: "#E8EFF6" },
      },
      fontFamily: {
        display: ['"Fraunces"', "Georgia", "serif"],
        sans: ['"Plus Jakarta Sans"', "system-ui", "Segoe UI", "Roboto", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(34,29,25,0.04), 0 4px 16px rgba(34,29,25,0.06)",
        lift: "0 10px 30px rgba(34,29,25,0.12)",
      },
      borderRadius: { xl2: "1.25rem" },
      keyframes: {
        "slide-up": { from: { transform: "translateY(100%)" }, to: { transform: "translateY(0)" } },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        pulse2: { "0%,100%": { boxShadow: "0 0 0 0 rgba(181,84,45,0.45)" }, "50%": { boxShadow: "0 0 0 8px rgba(181,84,45,0)" } },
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
