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

  it.each(['warning', 'success'] as const)(
    "reads §3.3's other semantic states against page and card (%s)",
    (name) => {
      // These two are why `badge.tsx` shipped `bg-emerald-600` and
      // `alert.tsx` shipped four hand-picked ambers: §3.3 named the tokens
      // and the token file never defined them, so C-02 ("Overdue is
      // --warning") could not be obeyed and the screens filled the hole from
      // the raw Tailwind palette. That is a G-01 failure caused by an
      // omission, which is the kind a contrast test cannot catch — so this
      // one asserts the tokens EXIST as well as what they measure.
      for (const theme of ['light', 'dark'] as const) {
        expect(contrast(token(name, theme), token('background', theme))).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(contrast(token(name, theme), token('card', theme))).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('never lets a warning out-shout a failed integrity check (C-03)', () => {
    // Amber and green on a near-black page are naturally more luminous than
    // red, so left unadjusted the dark-mode warning would read as LOUDER
    // than the one state C-03 calls "the one place in the product where
    // alarm is proportionate". Salience order is a design decision and it
    // belongs in a test, because the next person to nudge a lightness value
    // will not know it was one.
    for (const theme of ['light', 'dark'] as const) {
      const alarm = contrast(token('destructive', theme), token('background', theme));
      for (const quieter of ['warning', 'success'] as const) {
        expect(contrast(token(quieter, theme), token('background', theme))).toBeLessThanOrEqual(
          alarm,
        );
      }
    }
  });

  it('leaves --info undefined, because §3.3 reserves it (G-01)', () => {
    // "Reserved, currently unused. Do not use until it has a defined
    // meaning." Adding it for symmetry would be inventing a meaning in a
    // stylesheet, and the next screen would find a use for it.
    expect(css).not.toContain('--info:');
  });
});

describe('index.css — the material, and the two settings it makes real', () => {
  it('has exactly one translucent surface, and it is chrome', () => {
    // Translucency composites over whatever scrolls beneath, so its real
    // contrast is against the WORST content that can pass under it:
    // --foreground measures 9.36:1 light / 7.87:1 dark there, and
    // --muted-foreground measures 2.57:1. The rule that falls out is
    // "only --foreground-weight text may sit directly on a material", and
    // the cheapest way to keep it true is to have one material.
    // Matched on the blur RADIUS, not on the property: the `@supports not`
    // feature query names `backdrop-filter: blur(1px)` twice as a probe and
    // establishes no material at all.
    const materials = css.match(/backdrop-filter:\s*blur\(14px\)/g) ?? [];
    // One declaration plus its -webkit- twin.
    expect(materials).toHaveLength(2);
    expect(css).toContain('.material-chrome');
  });

  it('drops the blur for a reader who asked for less transparency (A-09/§14)', () => {
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\)/);
    // Solid, and the divider the material replaced comes back — with the
    // surface opaque it is the only carrier of the boundary left.
    const block = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce)'));
    expect(block.slice(0, 500)).toContain('backdrop-filter: none');
    expect(block.slice(0, 500)).toContain('border-bottom: 1px solid hsl(var(--border))');
  });

  it('falls back to an opaque bar where the engine has no backdrop-filter', () => {
    // A 72%-opacity wash with text scrolling legibly through it is the one
    // outcome A-09 forbids, so the fallback is the opaque bar the product
    // already shipped rather than the translucency minus the blur.
    expect(css).toMatch(/@supports not \(\(backdrop-filter/);
  });

  it('moves real values for prefers-contrast: more, rather than adding an outline', () => {
    expect(css).toMatch(/@media \(prefers-contrast: more\)/);
    const block = css.slice(css.indexOf('@media (prefers-contrast: more)'));
    // --border is the one token whose correct value genuinely differs by
    // reader: decoration at the default, and the only structure a low-vision
    // reader has in a table of forty figures.
    const moreLight = block.match(/:root \{([\s\S]*?)\}/)?.[1] ?? '';
    const moreDark = block.match(/\.dark \{([\s\S]*?)\}/)?.[1] ?? '';
    for (const [scope, theme] of [
      [moreLight, 'light'],
      [moreDark, 'dark'],
    ] as const) {
      const read = (name: string): [number, number, number] => {
        const m = scope.match(new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`));
        if (!m) throw new Error(`--${name} missing from the ${theme} prefers-contrast block`);
        return [Number(m[1]), Number(m[2]), Number(m[3])];
      };
      // A row separator that was 1.23:1 becomes findable, and muted text
      // clears AAA (7:1) rather than merely AA.
      expect(contrast(read('border'), token('background', theme))).toBeGreaterThanOrEqual(3);
      expect(contrast(read('muted-foreground'), token('background', theme))).toBeGreaterThanOrEqual(
        7,
      );
      // The default values, for comparison: 1.23:1 / 1.31:1 and 5.39:1 /
      // 6.94:1. This is not a rounding adjustment.
      expect(contrast(read('border'), token('background', theme))).toBeGreaterThan(
        contrast(token('border', theme), token('background', theme)),
      );
    }
  });

  it('deletes the ~300ms tap delay without touching pinch zoom (A-10)', () => {
    // The cheapest latency in the product is the one nobody put there: a
    // mobile browser holding every tap while it waits to find out whether a
    // second one is coming. `manipulation` says there is no double-tap
    // gesture here — scoped to controls, so double-tap-to-zoom still works
    // on the CONTENT, which in a statement is exactly what someone would
    // double-tap.
    expect(css).toContain('touch-action: manipulation');
    expect(css).not.toMatch(/\*\s*\{[^}]*touch-action/);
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
