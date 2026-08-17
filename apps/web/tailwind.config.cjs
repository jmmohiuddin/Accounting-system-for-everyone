/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: { '2xl': '1400px' },
    },
    extend: {
      // System font stack, no webfont (Document 8 §4) — this is a working
      // tool opened daily, not a marketing site, and a webfont buys nothing
      // that justifies the load or the flash of unstyled text.
      //
      // `Noto Sans Bengali` is appended because the default stack does not
      // cover Bengali script. Decision DD-05 is English at launch WITH the
      // layout built for Bengali from the start: retrofitting a script is
      // expensive and leaving room for one is nearly free. It sits after the
      // Latin faces so it is only reached for glyphs they do not have.
      fontFamily: {
        sans: [
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'Noto Sans Bengali',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        border: 'hsl(var(--border))',
        // A-09-compliant control boundary — see index.css for the measured
        // ratios and for when to use this rather than `border`.
        'border-strong': 'hsl(var(--border-strong))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          // The INK — `text-destructive`, `border-destructive`. Readable on
          // the page in both themes (A-09 >= 4.5:1).
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
          // The FILL — `bg-destructive-surface`, always paired with
          // `text-destructive-foreground`. Never use the ink as a fill: see
          // index.css for why one token provably cannot do both jobs.
          surface: 'hsl(var(--destructive-surface))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // The one official Nimikh brand accent color (the logo's terracotta
        // dot, #D85A30). Use sparingly — see brand/README.md. Never add a
        // second "brand" color alongside it.
        brand: {
          accent: 'hsl(var(--brand-accent))',
          'accent-foreground': 'hsl(var(--brand-accent-foreground))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};
