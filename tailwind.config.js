/**
 * The palette is driven by CSS variables declared in `src/index.css`.
 *
 * The `.dark` values are the mandated VideoVault brand colors (background
 * #0F172A, surface #1E293B, primary #2563EB, success #22C55E, danger #EF4444,
 * text #F8FAFC, accent #38BDF8); `.light` holds the tuned light counterparts.
 * Going through variables is what lets a single class like `bg-surface` work in
 * both themes.
 */

/** @param {string} variable */
const withOpacity = (variable) => `rgb(var(${variable}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        background: withOpacity("--vv-background"),
        surface: withOpacity("--vv-surface"),
        "surface-raised": withOpacity("--vv-surface-raised"),
        primary: {
          DEFAULT: withOpacity("--vv-primary"),
          hover: withOpacity("--vv-primary-hover"),
          foreground: withOpacity("--vv-primary-foreground"),
        },
        success: {
          DEFAULT: withOpacity("--vv-success"),
          foreground: withOpacity("--vv-success-foreground"),
        },
        danger: {
          DEFAULT: withOpacity("--vv-danger"),
          foreground: withOpacity("--vv-danger-foreground"),
        },
        warning: {
          DEFAULT: withOpacity("--vv-warning"),
          foreground: withOpacity("--vv-warning-foreground"),
        },
        accent: {
          DEFAULT: withOpacity("--vv-accent"),
          foreground: withOpacity("--vv-accent-foreground"),
        },
        foreground: withOpacity("--vv-foreground"),
        muted: {
          DEFAULT: withOpacity("--vv-muted"),
          foreground: withOpacity("--vv-muted-foreground"),
        },
        border: withOpacity("--vv-border"),
        card: {
          DEFAULT: withOpacity("--vv-card"),
          foreground: withOpacity("--vv-foreground"),
        },
        ring: withOpacity("--vv-ring"),
      },
      borderRadius: {
        xl: "16px",
        lg: "12px",
        md: "10px",
        sm: "8px",
      },
      fontFamily: {
        sans: ['"DM Sans"', "system-ui", "sans-serif"],
        display: ['"Outfit"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      boxShadow: {
        glass: "0 8px 32px rgba(0, 0, 0, 0.35)",
        glow: "0 0 24px rgba(37, 99, 235, 0.25)",
        "glow-accent": "0 0 24px rgba(56, 189, 248, 0.22)",
      },
      backgroundImage: {
        "app-gradient":
          "radial-gradient(ellipse 80% 50% at 20% -10%, rgb(var(--vv-glow-primary) / 0.18), transparent), radial-gradient(ellipse 60% 40% at 100% 0%, rgb(var(--vv-glow-accent) / 0.12), transparent), linear-gradient(180deg, rgb(var(--vv-background)) 0%, rgb(var(--vv-background-deep)) 100%)",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "indeterminate-bar": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(300%)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.35s ease-out",
        shimmer: "shimmer 1.6s linear infinite",
        "indeterminate-bar": "indeterminate-bar 1.4s ease-in-out infinite",
      },
      transitionTimingFunction: {
        "out-expo": "cubic-bezier(0.16, 1, 0.3, 1)",
      },
    },
  },
  plugins: [],
};
