/**
 * Shared state class-strings for the Document 8 §6.3 primitives.
 *
 * Document 8 §6.4 requires every component to ship `default · hover ·
 * focus-visible · active · disabled · loading · error · empty · read-only`.
 * Spelling those out independently in eight component files is how a design
 * system drifts, so the *treatment* for each state lives here once and the
 * components compose it. This file introduces no new colour, spacing value
 * or motion duration — every string below is built from tokens that already
 * exist in `tailwind.config.cjs` / `index.css` and durations that already
 * exist in Document 8 §10 (G-01).
 *
 * ── The distinction this file exists to protect (§6.4) ──────────────────
 *
 * **Read-only is not disabled.** A Viewer sees read-only content: legible,
 * FULL contrast, no interaction affordance. A disabled control is dimmed
 * and says "not right now". Confusing them makes a Viewer feel broken
 * rather than scoped.
 *
 * Concretely, in this codebase:
 *
 * | | disabled | read-only |
 * | --- | --- | --- |
 * | Opacity | `opacity-50` — dimmed | none — full contrast |
 * | Element | still a control (`<button disabled>`) | not a control at all |
 * | ARIA | `aria-disabled="true"` / `disabled` | `aria-readonly="true"` on the container |
 * | Focus | removed from the tab order | the *value* stays reachable where it carries information |
 * | Cursor | `not-allowed` | default — nothing suggests it could be pressed |
 * | Meaning | "you could do this, but not now" | "this is what it is; changing it is not yours to do" |
 *
 * A read-only control is therefore rendered as content, not as a greyed
 * control, which is why these two never share a class string.
 */

/**
 * A-01: every interactive element has a visible focus ring. Copied in shape
 * from `button.tsx` so the ring looks identical everywhere, with an explicit
 * offset colour so the ring reads correctly over `--muted` tracks as well as
 * over the page background.
 */
export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/**
 * §10 micro-feedback — hover and press. 100ms `ease-out`, and nothing at all
 * under `prefers-reduced-motion: reduce` (A-08).
 */
export const microFeedback =
  'transition-colors [transition-duration:100ms] ease-out motion-reduce:transition-none';

/**
 * §10 micro-feedback, on the PRESS.
 *
 * The product had no press state at all: not one `active:` transform in the
 * codebase, so every control in it went from hover straight to whatever
 * happened next. On a phone, where there is no hover, that meant a button
 * gave no acknowledgement whatsoever between the finger landing and the
 * server answering.
 *
 * CSS `:active` fires on pointer-DOWN, which is the point. Feedback that
 * waits for the release is feedback that arrives after the user has already
 * decided the interface is slow, and this is the cheapest large improvement
 * in perceived quality available anywhere in the product — no JavaScript, no
 * library, no state.
 *
 * ── Why 0.97, and why it is not on everything ──────────────────────────
 *
 * 0.97 on a 44px control is about 1.3px of travel: felt, not watched. It
 * reads as the control taking the press rather than as an animation playing.
 * The press-in is 60ms and the release 100ms, because a press should feel
 * caught instantly and let go gently.
 *
 * This is for controls shaped like a BUTTON — something with an edge, that
 * you push. It is deliberately not applied to full-width rows (a command
 * palette result, a sidebar link) or to table cells: scaling a row shifts
 * its neighbours, and scaling a figure cell breaks the tabular grid that
 * N-01 exists to protect, for the duration of the press. A surface you touch
 * responds with its fill; an object you push responds with its size.
 *
 * ── Reduced motion (A-08) ──────────────────────────────────────────────
 *
 * A scale is exactly the kind of movement `prefers-reduced-motion` is about,
 * so it is switched off — and replaced, not simply deleted. Reduced motion
 * means a gentler equivalent, never no feedback: an opacity step is not
 * vestibular and still says "I heard you". Deleting the press state for
 * these readers would leave them with the product as it was this morning.
 */
export const pressResponse =
  'transition-[transform,opacity,color,background-color,border-color] ' +
  '[transition-duration:100ms] ease-out ' +
  'active:scale-[0.97] active:[transition-duration:60ms] ' +
  'motion-reduce:active:scale-100 motion-reduce:active:opacity-80';

/**
 * §10 state change — expand, reveal, a row changing status. 180ms `ease-out`.
 */
export const stateChange =
  'transition-[color,background-color,border-color,box-shadow,opacity] ' +
  '[transition-duration:180ms] ease-out motion-reduce:transition-none';

/**
 * §10 overlay entry 200ms `ease-out` / exit 140ms `ease-in`, expressed as
 * Radix `data-[state]` animation classes (the shape `dialog.tsx` already
 * uses). Nothing here bounces, scales past 1, or celebrates — §10 is
 * explicit that a routine posting gets no animation at all.
 */
export const overlayMotion =
  'data-[state=open]:animate-in data-[state=closed]:animate-out ' +
  'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 ' +
  'data-[state=open]:[animation-duration:200ms] data-[state=open]:ease-out ' +
  'data-[state=closed]:[animation-duration:140ms] data-[state=closed]:ease-in ' +
  'motion-reduce:animate-none';

/**
 * The disabled treatment — dimmed, unpressable, "not right now". Covers both
 * the native `:disabled` case and the `aria-disabled` case (an element that
 * must stay in the tab order so a screen-reader user can discover *why* it
 * is unavailable).
 */
export const disabledControl =
  'disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed ' +
  'aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-disabled:cursor-not-allowed';

/**
 * A-04: 44×44px minimum touch target, matching `Button`'s own `h-11`. Used
 * as a *minimum* rather than a fixed height so a chip with a long label or a
 * checklist row with a description can grow past it.
 */
export const touchTarget = 'min-h-11 min-w-11';

/**
 * A-04 for a control that must stay visually small.
 *
 * Some controls genuinely should not grow to 44px of ink: a dialog's close
 * cross, a dense in-row table action. A-04 has no exception for them — but
 * A-04 is a rule about the *target*, not about the paint. This lays a
 * transparent, centred 44×44 minimum over the control, so the finger gets a
 * target that meets the rule while the eye still sees a small button.
 *
 * `min-h-full` / `min-w-full` rather than a flat `h-11 w-11` so the overlay
 * never ends up SMALLER than the control it sits on — on a wide button it
 * tracks the button's own box and only the short axis is padded out.
 *
 * The cost is real and worth stating: the overlay extends past the visible
 * edge, so it can swallow a click aimed just outside the control. Use it
 * where the control sits in a corner or in its own row, and prefer simply
 * making the control 44px wherever the layout can afford it.
 */
export const touchTargetOverlay =
  'relative after:absolute after:left-1/2 after:top-1/2 after:h-11 after:min-h-full ' +
  'after:w-11 after:min-w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[""]';

/**
 * §10's in-control busy state. A small spinner, in the control, and — per
 * §10 — never a counting percentage: a number climbing toward its real
 * value is untrustworthy, and worse when the thing being counted is the
 * user's own document. `motion-reduce:animate-none` because a spinner is
 * decoration; the word beside it carries the meaning (A-03/A-08).
 */
export const inControlSpinner = 'h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none';

/**
 * §5 container-query opt-in. Anything that can appear in more than one
 * context (a matrix in the main column and the same matrix in a narrow
 * drawer) sizes itself against its own container, never the viewport.
 *
 * `container-type: inline-size` is written as an arbitrary property rather
 * than via `@tailwindcss/container-queries`, because the plugin is not a
 * dependency and adding one to emit two declarations would be weight without
 * benefit. The matching query variant is `[@container_(min-width:NNrem)]:`.
 */
export const containerQueryRoot = '[container-type:inline-size]';

/** The four states every §6.3 component accepts, spelled once. */
export interface ControlStateProps {
  /** "Not right now" — dimmed, removed from the tab order. NOT for Viewers. */
  disabled?: boolean;
  /**
   * "This is what it is." Full contrast, no interaction affordance. This is
   * the Viewer's state — see the table in this file's header.
   */
  readOnly?: boolean;
  /** Awaiting data. Sets `aria-busy` and suppresses interaction. */
  loading?: boolean;
  /**
   * Plain-language failure text (§11.2: what happened, why, what to do).
   * Rendered inline, associated with the control via `aria-describedby`,
   * never as a toast.
   */
  error?: string;
}

/**
 * Resolves the two mutually exclusive non-interactive modes into one flag for
 * event handlers, while keeping them distinct for rendering. A component that
 * collapses them into a single `inert` boolean has already lost the §6.4
 * distinction, so this returns both facts, not one.
 */
export function resolveInteractivity({ disabled, readOnly, loading }: ControlStateProps) {
  return {
    /** Renders dimmed and signals "not right now". */
    isDisabled: Boolean(disabled),
    /** Renders at full contrast with no affordance. */
    isReadOnly: Boolean(readOnly),
    /** Any reason the control must not respond to input. */
    isInert: Boolean(disabled || readOnly || loading),
  };
}
