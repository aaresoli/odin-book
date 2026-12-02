/** @type {import('tailwindcss').Config} */

// Every colour is a CSS variable defined in src/index.css (`--color-*`, as
// space-separated RGB channels so Tailwind's `/<alpha>` modifiers work).
// Change the brand by editing the variables there, not by adding hex values here.
const token = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    screens: {
      sm: "640px",
      md: "768px",
      lg: "900px",
      xl: "1280px",
      "2xl": "1536px",
    },
    extend: {
      colors: {
        bg: token("bg"),
        fg: token("fg"),
        muted: token("muted"),
        surface: token("surface"),
        "surface-hover": token("surface-hover"),
        "surface-raised": token("surface-raised"),
        border: token("border"),
        "border-strong": token("border-strong"),
        accent: token("accent"),
        "accent-fg": token("accent-fg"),
        "accent-soft": token("accent-soft"),
        danger: token("danger"),
        "danger-strong": token("danger-strong"),
        "danger-soft": token("danger-soft"),
        success: token("success"),
        warning: token("warning"),
        like: token("like"),
        "like-soft": token("like-soft"),
        repost: token("repost"),
        "repost-soft": token("repost-soft"),
      },
      fontFamily: {
        sans: [
          '"Inter Variable"',
          "Inter",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "Roboto",
          '"Helvetica Neue"',
          "Arial",
          "sans-serif",
          '"Apple Color Emoji"',
          '"Segoe UI Emoji"',
          '"Noto Color Emoji"',
        ],
      },
      fontSize: {
        // 13 / 15 / 17 / 20 / 23 / 31 — the feed rhythm.
        "2xs": ["0.8125rem", { lineHeight: "1rem" }],
        body: ["0.9375rem", { lineHeight: "1.25rem" }],
      },
      borderRadius: {
        card: "1rem",
      },
      boxShadow: {
        elevated: "0 8px 40px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.06)",
      },
      zIndex: {
        overlay: "50",
        toast: "60",
        skip: "70",
      },
      animation: {
        "fade-in": "fade-in 200ms ease-out",
        "fade-out": "fade-out 150ms ease-in forwards",
        "slide-up": "slide-up 240ms ease-out",
        "dialog-in": "dialog-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1)",
        "dialog-out": "dialog-out 140ms ease-in forwards",
        "sheet-in": "sheet-in 220ms cubic-bezier(0.2, 0.9, 0.3, 1)",
        "sheet-out": "sheet-out 160ms ease-in forwards",
        "drawer-in": "drawer-in 220ms cubic-bezier(0.2, 0.9, 0.3, 1)",
        "drawer-out": "drawer-out 160ms ease-in forwards",
        "mark-pulse": "mark-pulse 1.4s ease-in-out infinite",
      },
      // Dialog keyframes use the individual `scale`/`translate` properties so
      // they compose with (instead of overwriting) Tailwind's transform-based
      // centring utilities.
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "fade-out": { from: { opacity: "1" }, to: { opacity: "0" } },
        "slide-up": {
          from: { opacity: "0", translate: "0 8px" },
          to: { opacity: "1", translate: "0 0" },
        },
        "dialog-in": {
          from: { opacity: "0", scale: "0.96" },
          to: { opacity: "1", scale: "1" },
        },
        "dialog-out": {
          from: { opacity: "1", scale: "1" },
          to: { opacity: "0", scale: "0.97" },
        },
        "sheet-in": {
          from: { opacity: "0.6", translate: "0 24px" },
          to: { opacity: "1", translate: "0 0" },
        },
        "sheet-out": {
          from: { opacity: "1", translate: "0 0" },
          to: { opacity: "0", translate: "0 24px" },
        },
        "drawer-in": {
          from: { translate: "-100% 0" },
          to: { translate: "0 0" },
        },
        "drawer-out": {
          from: { translate: "0 0" },
          to: { translate: "-100% 0" },
        },
        "mark-pulse": {
          "0%, 100%": { opacity: "1", scale: "1" },
          "50%": { opacity: "0.55", scale: "0.94" },
        },
      },
    },
  },
  plugins: [],
};
