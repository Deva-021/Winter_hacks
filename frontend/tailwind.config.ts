import type { Config } from "tailwindcss";

/**
 * WarmSeatAI design system — "luxury wedding editorial meets modern
 * enterprise SaaS": warm ivory, champagne, deep forest green, muted gold,
 * charcoal. Serif display headings + clean sans interface text.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ivory: "#FBF8F2",
        sand: "#F1E9DC",
        champagne: "#E7D9BE",
        gold: { DEFAULT: "#B08D3E", soft: "#C9A96A", deep: "#8A6D2F" },
        forest: {
          DEFAULT: "#1F3D2B",
          deep: "#152B1E",
          soft: "#3D6B4C",
        },
        charcoal: "#26251F",
        warmgrey: "#6E6A5E",
        ember: "#B4532A",
        berry: "#7C2D3E",
      },
      fontFamily: {
        display: ["Fraunces", "Cormorant Garamond", "Georgia", "serif"],
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(38,37,31,.06), 0 8px 24px -12px rgba(38,37,31,.18)",
        lift: "0 2px 6px rgba(38,37,31,.08), 0 16px 40px -16px rgba(38,37,31,.28)",
      },
      borderRadius: { xl2: "1.1rem" },
    },
  },
  plugins: [],
};
export default config;
