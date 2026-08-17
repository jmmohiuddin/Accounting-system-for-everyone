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
      // ── The optical scale ───────────────────────────────────────────────
      //
      // A single `letter-spacing` for every size is wrong somewhere, and it
      // was wrong here: the stack shipped Tailwind's defaults, which set no
      // tracking at all. Letters read progressively too far apart as type
      // grows and too close together as it shrinks, so tracking has to be a
      // function of size — negative as it grows, slightly positive at caption
      // size. Every entry below carries its own tracking, so `text-2xl` in a
      // page written by anyone gets the right value without that person
      // having to know this rule exists.
      //
      // **`sm` is deliberately unchanged at 0.** `text-sm` is Body (§4.1) and
      // therefore the type of nearly the whole product — every table row,
      // every field, every label. It is also the size at which 106 columns of
      // `tabular-nums` are set. Tracking those would widen every financial
      // column in the app to buy an optical correction that 14px does not
      // need. The curve bites where type is expressive and leaves the dense
      // surfaces exactly where they were.
      //
      // Leading is corrected only where it was actually wrong. Tailwind's
      // default curve LOOSENS from `xs` (1.33) to `lg` (1.56) before
      // tightening again, which is backwards — leading should track size
      // inversely throughout. `lg` and up are re-set; `xs`/`sm`/`base` keep
      // their default leading so no table's row height moves.
      fontSize: {
        xs: ['0.75rem', { lineHeight: '1rem', letterSpacing: '0.01em' }],
        sm: ['0.875rem', { lineHeight: '1.25rem', letterSpacing: '0em' }],
        base: ['1rem', { lineHeight: '1.5rem', letterSpacing: '-0.003em' }],
        lg: ['1.125rem', { lineHeight: '1.5rem', letterSpacing: '-0.008em' }],
        xl: ['1.25rem', { lineHeight: '1.625rem', letterSpacing: '-0.013em' }],
        '2xl': ['1.5rem', { lineHeight: '1.875rem', letterSpacing: '-0.018em' }],
        '3xl': ['1.875rem', { lineHeight: '2.125rem', letterSpacing: '-0.022em' }],
        '4xl': ['2.25rem', { lineHeight: '2.375rem', letterSpacing: '-0.025em' }],
        '5xl': ['3rem', { lineHeight: '1', letterSpacing: '-0.028em' }],
      },
      // §5's four layout containers, as utilities rather than as a table in a
      // document nobody can `grep`. Form (560px) was specified at v1.0 and
      // had never been built, so every entry form in the product was as wide
      // as whatever column it landed in — and §5 is explicit that a form is
      // "never wider; long line lengths make forms feel like paperwork".
      //
      // In `rem`, not `px`, so a reader who has raised their base text size
      // gets a container that grows with the type instead of one that
      // squeezes it (A-10: zoom to 200% without loss of content).
      maxWidth: {
        form: '35rem', // 560px — single-column entry
        reading: '45rem', // 720px — explanations, glossary, confirmations
        report: '73.75rem', // 1180px — statements and tables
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
        // §3.3's other two semantic states. Both are INK only — there is no
        // `-surface` companion, because neither state has a job that needs
        // near-white text sitting on a fill. `--destructive` needed the split
        // because a Delete button exists; "Overdue" and "Reconciled" are a
        // word and a colour, never a filled button.
        //
        // Deliberately NOT brand-coloured (§3.3: "a state is information, not
        // identity"), and `--info` is deliberately absent — §3.3 reserves it
        // and says not to use it until it has a defined meaning.
        warning: 'hsl(var(--warning))',
        success: 'hsl(var(--success))',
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
