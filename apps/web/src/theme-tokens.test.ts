import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The design tokens live in code as the single source of truth (G-06), so
 * the contrast claims made about them belong in code as well. Document 8's
 * §3.1 records measured ratios rather than adjectives precisely because
 * "looks fine" is how `--border` came to be 1.23:1 against the page for a
 * year — and an eyeballed colour cannot be reviewed, only argued about.
 *
 * A-09: text ≥ 4.5:1, UI component boundary ≥ 3:1, in BOTH themes.
 */

// Read as text rather than imported: the assertion is about what the token
// file DECLARES, and a bundled stylesheet has already resolved the
// var() indirection this file is partly checking.
const cssPath = ['src/index.css', 'apps/web/src/index.css']
  .map((candidate) => resolve(process.cwd(), candidate))
  .find(existsSync);
if (!cssPath) throw new Error('index.css not found from ' + process.cwd());
const css = readFileSync(cssPath, 'utf8');

/** WCAG 2.1 relative luminance, from an `H S% L%` token triple. */
function luminance([h, s, l]: [number, number, number]): number {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) =>
    light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const [r, g, b] = [channel(0), channel(8), channel(4)].map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [la, lb] = [luminance(a), luminance(b)];
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Reads a token out of `index.css` — light from `:root`, dark from `.dark`. */
function token(name: string, theme: 'light' | 'dark'): [number, number, number] {
  const blockStart = theme === 'light' ? css.indexOf(':root {') : css.indexOf('.dark {');
  const block = css.slice(blockStart, css.indexOf('\n  }', blockStart));
  const match = block.match(new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`));
  if (!match) throw new Error(`--${name} not found in the ${theme} block`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

describe('theme tokens — A-09 contrast, measured rather than eyeballed', () => {
  it.each(['light', 'dark'] as const)(
    'reads error text against the page at 4.5:1 or better (%s)',
    (theme) => {
      // The dark value was 0 63% 31% — 2.00:1 against a 4%-lightness page,
      // which is to say dark-mode error text was, in practice, unreadable.
      // It is the one string in the product whose entire job is to be read,
      // and C-03 calls a failed integrity check the one place in the
      // product where alarm is proportionate.
      const ratio = contrast(token('destructive', theme), token('background', theme));
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['light', 'dark'] as const)('reads error text against a card too (%s)', (theme) => {
    expect(contrast(token('destructive', theme), token('card', theme))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps near-white text legible on the destructive FILL', () => {
    // Why the fill is a separate token at all: in dark mode the two
    // requirements are provably disjoint. Readable-as-text needs a relative
    // luminance of at least ~0.186; white-text-on-it needs at most ~0.172.
    // No single value satisfies both, which is why one token serving both
    // jobs always failed one of them.
    const surface = token('destructive-surface', 'light');
    expect(contrast(token('destructive-foreground', 'light'), surface)).toBeGreaterThanOrEqual(4.5);
    // …and the fill's own edge still reads as a control in both themes.
    expect(contrast(surface, token('background', 'light'))).toBeGreaterThanOrEqual(3);
    expect(contrast(surface, token('background', 'dark'))).toBeGreaterThanOrEqual(3);
    expect(contrast(surface, token('card', 'light'))).toBeGreaterThanOrEqual(3);
    expect(contrast(surface, token('card', 'dark'))).toBeGreaterThanOrEqual(3);
  });

  it('is a single fill value across both themes, like the brand accent', () => {
    // `--destructive-surface` is deliberately not redefined in `.dark`.
    const darkBlock = css.slice(css.indexOf('.dark {'));
    expect(darkBlock).not.toContain('--destructive-surface:');
  });

  it.each(['light', 'dark'] as const)(
    'gives a field edge the 3:1 a UI component needs (%s)',
    (theme) => {
      // `--input` is the edge of a field, and the edge of a field IS the
      // control — there is nothing else to see. Pointed at `--border` it
      // measured 1.23:1 in light and 1.31:1 in dark, which is the exact
      // failure `--border-strong` was introduced to fix, on every text
      // input, select, textarea and outline button in the app.
      expect(css).toContain('--input: var(--border-strong)');
      const edge = token('border-strong', theme);
      expect(contrast(edge, token('background', theme))).toBeGreaterThanOrEqual(3);
      expect(contrast(edge, token('card', theme))).toBeGreaterThanOrEqual(3);
    },
  );

  it('leaves --border alone, because a row separator is not a control', () => {
    // The two cases were sharing one token, so one of them was always
    // failing. `--border` is correct for a decorative rule between table
    // rows and stays where it is; the fix is that controls stopped using
    // it.
    expect(contrast(token('border', 'light'), token('background', 'light'))).toBeLessThan(3);
  });

  it('keeps the brand accent identical in both themes (§3.2/C-05)', () => {
    expect(token('brand-accent', 'light')).toEqual(token('brand-accent', 'dark'));
  });
});

describe('index.css — the reduced-motion floor (A-08)', () => {
  it('honours prefers-reduced-motion globally, not only where a variant was typed', () => {
    // The per-component `motion-reduce:` variants are the primary
    // mechanism and stay. This is the floor underneath them: A-08 is a
    // promise about the whole product, and a promise kept only where
    // somebody remembered to type a variant is not a promise. A new
    // component that forgets one is still honest for a reader who asked for
    // less motion.
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toContain('animation-duration: 0.01ms !important');
    expect(css).toContain('transition-duration: 0.01ms !important');
  });

  it('does not zero the durations outright, so exit animations still complete', () => {
    // 0.01ms rather than 0, and iteration-count 1 rather than none: it keeps
    // `animationend` / `transitionend` firing. Radix waits for an exit
    // animation before unmounting, and a dialog that never hears the event
    // never leaves the screen.
    expect(css).not.toContain('animation-duration: 0 !important');
    expect(css).toContain('animation-iteration-count: 1 !important');
  });
});
