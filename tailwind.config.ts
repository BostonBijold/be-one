import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Backgrounds
        bg: "#18160f",
        card: "#211f17",
        "card-hover": "#2a2720",
        // Text — contrast on card / card-hover: text ≈13.1 / 11.9, muted ≈8.5 / 7.7,
        // dim ≈5.5 / 5.0. Readability pass 2 (Dec 2026) lifted dim + muted so the
        // most common tiers sit well above the WCAG AA floor, not on it.
        text: "#ece5d3",
        muted: "#c2baa5",
        dim: "#9d9581",
        // Accents
        olive: "#7a9248",
        "olive-light": "#8aaa55",
        gold: "#c4a84a",
        // tobacco / burgundy-light / blue-muted are used as text, so they're
        // lifted to ≥4.5:1 on card. burgundy stays dark — it's a fill color.
        tobacco: "#b57e4b",
        burgundy: "#7a2e2e",
        "burgundy-light": "#cf6a5f",
        amber: "#c47a2a",
        // blue-muted is the fill (cream text on it ≈4.6:1); blue-light is the
        // text/icon version of the same hue (≈4.8:1 on card).
        "blue-muted": "#3f6a87",
        "blue-light": "#6390b0",
        // Schedule block fills (Dec 2026) — dark washes of olive / blue so a
        // routine and an event read apart at a glance. Both stay darker than
        // card-hover, so text / muted / dim keep their AA contrast on them.
        "olive-wash": "#232a17",
        "blue-wash": "#1b2630",
        // Borders
        border: "#38352a",
        "border-light": "#4d4a3c",
      },
      fontFamily: {
        heading: ["var(--font-playfair)", "serif"],
        mono: ["var(--font-ibm-mono)", "monospace"],
        body: ["var(--font-inter)", "sans-serif"],
      },
      fontSize: {
        // Type scale, raised one step in readability pass 2 (Dec 2026).
        // Floor is micro (12px); xs/sm are overridden so every existing class grew.
        micro: ["12px", { lineHeight: "16px" }],
        caption: ["13px", { lineHeight: "18px" }],
        xs: ["13px", { lineHeight: "18px" }],
        sm: ["15px", { lineHeight: "22px" }],
      },
      borderRadius: {
        // Cards: 12px, Modals: 16px top, Buttons: 8px, Pills: 20px
        card: "12px",
        modal: "16px",
        pill: "20px",
      },
      maxWidth: {
        mobile: "420px",
      },
    },
  },
  plugins: [],
};
export default config;
