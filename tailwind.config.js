/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        accent: { DEFAULT: '#6C63FF', dark: '#4b44cc', light: '#ede9ff' },
        surface: { DEFAULT: '#16161d', 2: '#1f1f2a', 3: '#272733' },
      },
      // FIX-ROUND-7 P2 (phone audit 5, V3) — `--font-sora` is defined nowhere, so `font-sans` on <body> made
      // the whole font-family declaration invalid and every page that did not set its own font fell back
      // to the browser's default serif. A var() with no fallback poisons the stack; each var now carries
      // the designed face as its fallback (Outfit body, from next/font) and ends in a generic family.
      fontFamily: { sans: ['var(--font-sora, var(--font-body, Outfit))', 'system-ui', 'sans-serif'], mono: ['var(--font-mono, "JetBrains Mono")', 'monospace'] },
      animation: { float: 'float 3s ease-in-out infinite', pulse2: 'pulse2 2s infinite' },
      keyframes: {
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
        pulse2: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.3 } },
      },
    },
  },
  plugins: [],
};
