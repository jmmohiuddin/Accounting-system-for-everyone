import { X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import { disabledControl, focusRing, microFeedback, overlayMotion } from './component-state.js';

/**
 * Popover — the anchored, non-modal overlay primitive (Document 8 §6.3).
 *
 * The learning layer is impossible without it, and it is deliberately NOT a
 * CSS hover tooltip. Rule A-05: no hover-only interaction. A hover tooltip
 * is invisible on a phone and invisible to a keyboard, which are exactly the
 * two people the learning layer exists for. So the trigger is a real
 * `<button>`: tap opens it, Enter/Space opens it, Escape closes it, a tap
 * outside closes it, and hover — where a hover even exists — is an optional
 * *addition* on top (`openOnHover`), never the only way in.
 *
 * ── Why the native Popover API ─────────────────────────────────────────
 *
 * `popover="manual"` + `showPopover()` puts the panel in the browser's top
 * layer, so it paints above every ancestor regardless of `overflow: hidden`
 * or z-index on the way up — without a React portal, and therefore without
 * moving the panel away from its trigger in the DOM. That matters for
 * accessibility: sequential focus follows DOM order, so Tab goes from the
 * trigger straight into the panel with no focus-management code at all.
 *
 * Positioning follows the same progressive line:
 *
 *   1. CSS anchor positioning (`anchor-name` / `position-anchor`) where the
 *      engine has it — the browser keeps the panel glued to the trigger and
 *      flips it near a viewport edge, with no JavaScript in the loop.
 *   2. A measured `position: fixed` fallback everywhere else, recomputed on
 *      scroll and resize.
 *
 * Both paths are exercised by the same component, and neither is required
 * for the popover to *function* — an unpositioned panel is still readable,
 * still dismissible, still keyboard-reachable.
 *
 * ── States (§6.4) ──────────────────────────────────────────────────────
 *
 * `default` · `hover` · `focus-visible` (ring on the trigger) · `active` ·
 * `disabled` (trigger cannot open). `loading` / `error` / `empty` belong to
 * whatever the caller renders *inside* the panel — the primitive carries no
 * data and so has no opinion about it. `read-only` is not applicable: a
 * popover reveals text and never edits anything, so a Viewer gets exactly
 * the same popover an Owner does.
 */

type Phase = 'closed' | 'open' | 'closing';

/** Document 8 §10 — overlay exit. Entry (200ms) is a Tailwind duration. */
const EXIT_MS = 140;
/** Not motion: the grace period for a pointer travelling trigger → panel. */
const HOVER_CLOSE_DELAY_MS = 120;
/** Gap between trigger and panel in the measured fallback. `2` on the
 * spacing scale — the same 8px the design system uses between stacked
 * elements. */
const GAP_PX = 8;
const EDGE_PX = 8;

/** jsdom has no `matchMedia`, and neither does any non-browser render. In
 * that case there is no motion to reduce, so treating it as "reduced" is
 * both true and what makes the close path synchronous under test. */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function supportsAnchorPositioning(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('anchor-name: --nfos-probe')
  );
}

type NativePopover = HTMLElement & {
  showPopover?: () => void;
  hidePopover?: () => void;
};

export interface PopoverProps {
  /** What the reader sees and taps. Rendered inside the trigger `<button>`. */
  trigger: ReactNode;
  /** Accessible name for the panel, and for the trigger when `trigger` is
   * an icon or otherwise not self-describing (A-02). */
  label: string;
  /** The panel's contents. */
  children: ReactNode;
  className?: string;
  triggerClassName?: string;
  /** Override the trigger's accessible name; defaults to `label` only when
   * the trigger content is not text the reader can already read. */
  triggerAriaLabel?: string;
  /** Open on mouse hover and on focus, IN ADDITION to tap and Enter/Space.
   * Never the only way in (A-05). */
  openOnHover?: boolean;
  /** Show an explicit close control inside the panel — worth it on touch,
   * where "tap outside" is discoverable only after you already know it. */
  showCloseButton?: boolean;
  /** Expands an inline text trigger's hit area to 44px tall without
   * disturbing the line it sits in (A-04). */
  inlineHitArea?: boolean;
  disabled?: boolean;
  /** Controlled mode. Omit both for an uncontrolled popover. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Popover({
  trigger,
  label,
  children,
  className,
  triggerClassName,
  triggerAriaLabel,
  openOnHover = false,
  showCloseButton = false,
  inlineHitArea = false,
  disabled = false,
  open,
  onOpenChange,
}: PopoverProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const panelId = `popover-${safeId}`;
  const anchorName = `--nfos-anchor-${safeId}`;

  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;

  const [phase, setPhase] = useState<Phase>(isOpen ? 'open' : 'closed');
  const [fallbackPosition, setFallbackPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
  /**
   * Which side of the trigger the panel ended up on, so the panel can grow
   * OUT of the trigger rather than out of its own middle — see
   * `transformOrigin` below. Only the measured path can know this; the
   * anchor-positioning path hands the flip to the engine and never reports
   * it back, which is why the default has to be right on its own.
   */
  const [placement, setPlacement] = useState<'below' | 'above'>('below');

  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Focus that arrived from a tap or a click, rather than from Tab. See
   * the trigger's `onFocus` below for why the difference matters. */
  const focusFromPointerRef = useRef(false);
  /**
   * "The reader asked for this one." A popover opened by hover closes itself
   * when the pointer leaves; a popover opened by an explicit click or tap
   * stays until it is explicitly dismissed. Without the distinction, a mouse
   * user who hovers a term and then clicks it — the most natural thing to do
   * when you want to read something properly — shuts it, which reads as the
   * product ignoring them.
   */
  const pinnedRef = useRef(false);

  const setOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [open, onOpenChange],
  );

  const close = useCallback(() => {
    pinnedRef.current = false;
    setOpen(false);
  }, [setOpen]);

  const closeAndRefocus = useCallback(() => {
    close();
    triggerRef.current?.focus();
  }, [close]);

  // Open immediately; on close, hold the panel mounted for the 140ms exit
  // (§10) unless motion is reduced, in which case it simply goes.
  useEffect(() => {
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (isOpen) {
      setPhase('open');
      return;
    }
    setPhase((previous) => {
      if (previous === 'closed') return 'closed';
      return prefersReducedMotion() ? 'closed' : 'closing';
    });
    if (!prefersReducedMotion()) {
      exitTimerRef.current = setTimeout(() => setPhase('closed'), EXIT_MS);
    }
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, [isOpen]);

  useEffect(
    () => () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    },
    [],
  );

  const mounted = phase !== 'closed';
  const anchorSupported = supportsAnchorPositioning();

  // Promote to the top layer through the native API where it exists. The
  // panel stays where it was authored in the DOM either way.
  useLayoutEffect(() => {
    if (!mounted) return;
    const panel = panelRef.current as NativePopover | null;
    if (!panel || typeof panel.showPopover !== 'function') return;
    try {
      panel.showPopover();
    } catch {
      // Already showing, or the attribute was not honoured. Either way the
      // panel is still in the DOM and still readable.
    }
  }, [mounted]);

  // Measured fallback for engines without anchor positioning.
  useLayoutEffect(() => {
    if (!mounted || anchorSupported) return;

    const place = () => {
      const triggerEl = triggerRef.current;
      const panelEl = panelRef.current;
      if (!triggerEl || !panelEl) return;
      const rect = triggerEl.getBoundingClientRect();
      const panelWidth = panelEl.offsetWidth;
      const panelHeight = panelEl.offsetHeight;
      const viewportWidth = window.innerWidth || 0;
      const viewportHeight = window.innerHeight || 0;

      let left = rect.left;
      if (viewportWidth > 0 && left + panelWidth > viewportWidth - EDGE_PX) {
        left = Math.max(EDGE_PX, viewportWidth - EDGE_PX - panelWidth);
      }

      let top = rect.bottom + GAP_PX;
      const overflowsBottom = viewportHeight > 0 && top + panelHeight > viewportHeight - EDGE_PX;
      const fitsAbove = rect.top - GAP_PX - panelHeight > EDGE_PX;
      const flipped = overflowsBottom && fitsAbove;
      if (flipped) top = rect.top - GAP_PX - panelHeight;

      setPlacement(flipped ? 'above' : 'below');
      setFallbackPosition({ top, left });
    };

    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [mounted, anchorSupported]);

  // Light dismiss: a tap anywhere outside, and Escape. Both are ours rather
  // than the browser's `popover="auto"` light-dismiss, so that React state
  // and DOM state can never disagree about whether the panel is open.
  useEffect(() => {
    if (!isOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && wrapperRef.current?.contains(target)) return;
      if (target && panelRef.current?.contains(target)) return;
      close();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeAndRefocus();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, close, closeAndRefocus]);

  const cancelHoverClose = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    cancelHoverClose();
    if (pinnedRef.current) return;
    hoverTimerRef.current = setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY_MS);
  };

  const hoverHandlers = openOnHover
    ? {
        onPointerEnter: (event: ReactPointerEvent) => {
          if (event.pointerType !== 'mouse') return;
          cancelHoverClose();
          setOpen(true);
        },
        onPointerLeave: (event: ReactPointerEvent) => {
          if (event.pointerType !== 'mouse') return;
          scheduleHoverClose();
        },
      }
    : {};

  const triggerStyle = anchorSupported ? ({ anchorName } as unknown as CSSProperties) : undefined;

  /**
   * If something appears from somewhere, it should appear to come FROM
   * there. The panel scales in from 95% (§10), and a scale grows from its
   * transform origin — which defaults to the element's own centre, so the
   * panel was expanding out of its middle and the spatial relationship
   * between the word a reader tapped and the explanation they got was
   * left to them to infer.
   *
   * Anchoring the origin to the corner nearest the trigger makes the panel
   * emerge from the trigger, and — because the exit reverses the same
   * transform — return into it. Enter and exit along one path.
   *
   * `top left` is the correct default rather than a guess: the panel hangs
   * below the trigger and extends to the inline end in both the anchor-
   * positioned and the measured path, so its top-left corner is the one
   * touching the trigger in every case except a flip near the bottom of the
   * viewport.
   */
  const transformOrigin = placement === 'above' ? 'bottom left' : 'top left';

  const panelStyle: CSSProperties = anchorSupported
    ? ({
        positionAnchor: anchorName,
        positionArea: 'block-end span-inline-end',
        positionTryFallbacks: 'flip-block, flip-inline',
        marginBlockStart: `${GAP_PX}px`,
        transformOrigin,
      } as unknown as CSSProperties)
    : {
        top: fallbackPosition ? `${fallbackPosition.top}px` : undefined,
        left: fallbackPosition ? `${fallbackPosition.left}px` : undefined,
        margin: 0,
        transformOrigin,
      };

  return (
    <span
      ref={wrapperRef}
      className="relative inline-block"
      onBlur={(event) => {
        if (!isOpen) return;
        const next = event.relatedTarget as Node | null;
        if (next && wrapperRef.current?.contains(next)) return;
        if (next && panelRef.current?.contains(next)) return;
        close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-expanded={isOpen}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label={triggerAriaLabel}
        style={triggerStyle}
        onPointerDown={() => {
          focusFromPointerRef.current = true;
        }}
        onClick={() => {
          cancelHoverClose();
          focusFromPointerRef.current = false;
          if (isOpen && pinnedRef.current) {
            close();
            return;
          }
          pinnedRef.current = true;
          setOpen(true);
        }}
        // Focus is the keyboard's equivalent of hover, so it opens for the
        // same reason hover does. But a tap ALSO focuses, and if focus
        // opened there too the tap would open on focus and immediately shut
        // again on click — a phone user would tap the word and see nothing.
        // So pointer-driven focus is ignored and the click alone decides.
        onFocus={
          openOnHover
            ? () => {
                if (focusFromPointerRef.current) {
                  focusFromPointerRef.current = false;
                  return;
                }
                setOpen(true);
              }
            : undefined
        }
        className={cn(
          'relative inline-flex items-center gap-1 rounded-sm text-left align-baseline',
          'hover:text-foreground active:opacity-80',
          // The shared §6.4 treatments rather than a second set of class
          // strings that look the same until one of them is edited (G-01).
          microFeedback,
          focusRing,
          disabledControl,
          // A-04: a word inside a sentence cannot be 44px tall without
          // wrecking the line, so the hit area is grown around it instead.
          inlineHitArea &&
            "after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-['']",
          triggerClassName,
        )}
        {...hoverHandlers}
      >
        {trigger}
      </button>

      {mounted && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={label}
          data-state={phase === 'open' ? 'open' : 'closed'}
          // React 18's DOM types predate the attribute; the browser reads it
          // regardless, and engines without popover support ignore it.
          {...({ popover: 'manual' } as Record<string, string>)}
          style={panelStyle}
          className={cn(
            // `border-strong`, not `border`: this edge is the whole boundary
            // of a floating panel and the reader has to find it against the
            // page behind it. A-09 wants >=3:1 for a UI component boundary,
            // and `--border` does not reach it (Document 8 §3.1).
            'fixed z-50 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-strong',
            'bg-popover p-4 text-left text-sm text-popover-foreground shadow-lg',
            // §10 overlay motion — 200ms ease-out in, 140ms ease-in out —
            // taken from the shared string rather than respelled here. Both
            // durations are written there as arbitrary *properties*: with
            // `tailwindcss-animate` installed the short `duration` utility is
            // ambiguous between transition- and animation-duration and can
            // emit neither, which would leave the exit running at a default
            // nobody chose while the class name still claimed otherwise.
            overlayMotion,
            'data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95',
            className,
          )}
          onPointerEnter={openOnHover ? cancelHoverClose : undefined}
          onPointerLeave={openOnHover ? scheduleHoverClose : undefined}
        >
          {children}
          {showCloseButton && (
            <button
              type="button"
              onClick={closeAndRefocus}
              className={cn(
                // 44px (A-04), not the 32px a close control is usually
                // drawn at — the icon inside stays 16px.
                'absolute right-1 top-1 inline-flex h-11 w-11 items-center justify-center rounded-md',
                'text-muted-foreground hover:bg-accent hover:text-foreground',
                microFeedback,
                focusRing,
              )}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">Close</span>
            </button>
          )}
        </div>
      )}
    </span>
  );
}
