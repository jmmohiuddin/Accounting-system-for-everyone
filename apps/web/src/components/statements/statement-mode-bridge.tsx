import type { ReactNode } from 'react';
import { useMode } from '@/mode';
import { StatementModeProvider } from './statement-mode.js';

/**
 * The one place the statements touch the mode system.
 *
 * `statement-mode.tsx` deliberately knows nothing about `src/mode/**`: it
 * defines the narrow interface the statements need (a mode, a label for a
 * concept, whether account codes may show) and defaults to Simple, so the
 * whole statement layer is renderable and testable with no mode system at
 * all. This file is the adapter that plugs the real one in, and it is the
 * ONLY file in `components/statements/` that imports from `@/mode` — which
 * is what keeps the dependency one-way and reviewable.
 *
 * M-02 / D4 / RS-08: what crosses this seam is vocabulary and nothing else.
 * The figures are identical in both modes, because they are the same API
 * response rendered the same way; a mode that could change an amount would
 * be a lie rather than a simplification.
 *
 * It must sit inside `<AppModeProvider>` (main.tsx already mounts that
 * above the router), which is why each statement page wraps its own body
 * rather than the app wrapping the routes: a page that mounts this is a
 * page that has opted into mode-aware wording, and nothing else in the app
 * changes behaviour because these screens exist.
 */
export function StatementModeBridge({ children }: { children: ReactNode }) {
  const { mode } = useMode();
  return <StatementModeProvider mode={mode}>{children}</StatementModeProvider>;
}
