/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    // Default screens (sm: 640, md: 768, lg: 1024, xl: 1280, 2xl: 1536) — keep in sync with src/config/responsive.ts
    screens: {
      sm: "640px",
      md: "768px",
      lg: "1024px",
      xl: "1280px",
      "2xl": "1536px",
    },
    extend: {
      colors: {
        // ── Searchcraft landing design tokens (fixed scale, light-only marketing site) ──
        brand: {
          DEFAULT: "#2f63ef",
          50: "#eef4ff", 100: "#d9e6ff", 200: "#bcd2ff", 300: "#8eb2ff",
          400: "#5b86f8", 500: "#2f63ef", 600: "#1f4ce0", 700: "#1b3cbd",
          800: "#1b3398", 900: "#1a2d78", 950: "#131f4d",
        },
        flame: {
          50: "#fff6ec", 100: "#ffe8cf", 200: "#fecb9c", 300: "#ffab5e",
          400: "#ff7d3a", 500: "#fb5a1f", 600: "#f5333f", 700: "#d11f3a",
          800: "#a81f33", 900: "#861d2e",
        },
        glow: { 400: "#ec5cb0", 500: "#d6309a" },
        lilac: { 100: "#f0e8f9", 200: "#e3d4f3", 300: "#cdade9", 400: "#b48edb" },
        ink: { DEFAULT: "#15224a", 700: "#16245c", 800: "#0f1a45", 900: "#0a1230", 950: "#060c22" },
        canvas: "#ffffff",
        surface: { DEFAULT: "#f6f8ff", 2: "#eef2fc" },
        line: "#e6ebf7",
        // ── Searchcraft app semantic tokens (theme-reactive via CSS vars) ──
        primary: {
          DEFAULT: "var(--color-primary)",
          hover: "var(--color-primary-hover)",
          bg: "var(--color-primary-bg)",
          light: "var(--color-primary-light)",
        },
        accent: {
          DEFAULT: "var(--color-accent)",
          hover: "var(--color-accent-hover)",
          bg: "var(--color-accent-bg)",
        },
        secondary: {
          DEFAULT: "var(--color-secondary)",
          hover: "var(--color-secondary-hover)",
          bg: "var(--color-secondary-bg)",
          solid: "var(--color-secondary-bg-solid)",
        },
        foreground: "var(--color-text)",
        muted: "var(--color-text-secondary)",
        tertiary: "var(--color-text-tertiary)",
        border: "var(--color-border)",
        "border-light": "var(--color-border-light)",
        background: "var(--color-bg)",
        "background-elevated": "var(--color-bg-elevated)",
        "hero-dark": "var(--color-hero-dark)",
        "hero-end": "var(--color-hero-gradient-end)",
        "loading-overlay": "var(--color-loading-overlay)",
        "surface-muted": "var(--color-surface-muted)",
        error: {
          DEFAULT: "var(--color-error)",
          bg: "var(--color-error-bg)",
          border: "var(--color-error-border)",
        },
        success: {
          DEFAULT: "var(--color-success)",
          bg: "var(--color-success-bg)",
          border: "var(--color-success-border)",
        },
      },
      fontFamily: {
        sans: "var(--font-sans), system-ui, sans-serif",
        display: ["Sora", "var(--font-sans)", "system-ui", "sans-serif"],
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        card: "1.25rem",
        xl2: "1.75rem",
        pill: "999px",
      },
      boxShadow: {
        soft: "0 1px 2px rgba(19, 31, 77, 0.05), 0 8px 24px rgba(19, 31, 77, 0.07)",
        card: "0 12px 40px -12px rgba(19, 31, 77, 0.18)",
        float: "0 24px 60px -18px rgba(19, 31, 77, 0.32)",
        glow: "0 18px 50px -12px rgba(47, 99, 239, 0.5)",
        flame: "0 18px 50px -12px rgba(249, 99, 22, 0.45)",
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-14px)" },
        },
        aurora: {
          "0%, 100%": { transform: "translate3d(0,0,0) scale(1)", opacity: "0.85" },
          "50%": { transform: "translate3d(4%,-3%,0) scale(1.12)", opacity: "1" },
        },
        marquee: {
          from: { transform: "translateX(0)" },
          to: { transform: "translateX(-50%)" },
        },
        shimmer: {
          from: { backgroundPosition: "200% 0" },
          to: { backgroundPosition: "-200% 0" },
        },
      },
      animation: {
        float: "float 7s ease-in-out infinite",
        "float-slow": "float 11s ease-in-out infinite",
        aurora: "aurora 16s ease-in-out infinite",
        marquee: "marquee 38s linear infinite",
        shimmer: "shimmer 2.6s linear infinite",
        "spin-slow": "spin 22s linear infinite",
      },
      maxWidth: {
        "container-sm": "var(--container-max-w-sm)",
        "container-md": "var(--container-max-w-md)",
        "container-lg": "var(--container-max-w-lg)",
        "container-xl": "var(--container-max-w-xl)",
        "container-2xl": "var(--container-max-w-2xl)",
      },
      spacing: {
        "section-gap": "var(--spacing-section-gap)",
        "content-gap": "var(--spacing-content-gap)",
        "content-y": "var(--spacing-content-y)",
        "content-y-sm": "var(--spacing-content-y-sm)",
        "empty-state": "var(--spacing-empty-state)",
        "page-header-gap": "var(--spacing-page-header-gap)",
        "page-header-margin": "var(--spacing-page-header-margin)",
        "container": "var(--spacing-container)",
        "container-sm": "var(--spacing-container-sm)",
      },
      minHeight: {
        "loading-min-height": "var(--loading-min-height)",
      },
    },
  },
  plugins: [require("@tailwindcss/typography")],
};
