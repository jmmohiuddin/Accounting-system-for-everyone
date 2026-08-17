import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Label } from '@/components/ui/label.js';
import { ControlMessage } from '@/components/ui/control-message.js';

/**
 * One labelled field in a posting form.
 *
 * ── A-11: the association is programmatic, not visual ────────────────────
 *
 * A message sitting under a control is only an error message for people who
 * can see where it sits. A screen-reader user tabbing into the third of six
 * selects hears "Category, combo box" and nothing else, because the browser
 * has no idea the red sentence two elements later belongs to it. A-11 is
 * explicit that form errors are associated with their field programmatically,
 * and this component is the one place in the Record flow where that can be
 * arranged once for every field rather than sixty times by hand.
 *
 * So the field owns the ids and puts them on the control:
 *
 * - `hint`  → `<p id="{id}-hint">`, referenced by `aria-describedby`. It had
 *             no id at all before, so it was decoration to assistive tech.
 * - `error` → `ControlMessage` (`role="alert"`, and a WORD beside the icon so
 *             colour never carries the meaning — A-03), referenced by
 *             `aria-describedby`, plus `aria-invalid` on the control itself.
 *
 * The error is listed **before** the hint in `aria-describedby` because what
 * went wrong is more urgent than how the field works.
 *
 * ── Why it clones the child ─────────────────────────────────────────────
 *
 * The alternative is to thread `aria-describedby` and `aria-invalid` through
 * every call site, which is the same sixty edits A-11 keeps failing on. The
 * control is always a single element here (an `Input`, a `Textarea`, or one
 * of the journal `*Select`s, all of which forward these two attributes to
 * their real DOM node). Anything else — a fragment, several children — is
 * left untouched rather than guessed at, and simply renders as before.
 *
 * F-11 still holds: nothing here decides that a field is wrong. The caller
 * passes `error` only when the backend said so.
 */

/** The two attributes `FormField` sets on whatever control it wraps. */
interface AssociableControlProps {
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

export interface FormFieldProps {
  id: string;
  label: string;
  /** Below the field, `text-xs`, muted (F-03). An example, never an order. */
  hint?: string;
  /**
   * The backend's plain-language reason this field was rejected (F-04, F-11).
   * Rendered inline and in `--destructive`, never as a toast.
   */
  error?: string;
  children: ReactNode;
}

export function FormField({ id, label, hint, error, children }: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const only = Children.count(children) === 1 ? Children.only(children) : null;
  const control =
    only && isValidElement<AssociableControlProps>(only)
      ? cloneElement(only as ReactElement<AssociableControlProps>, {
          // A control that already describes itself keeps that description;
          // this appends rather than replaces.
          'aria-describedby':
            [describedBy, only.props['aria-describedby']].filter(Boolean).join(' ') || undefined,
          'aria-invalid': error ? true : only.props['aria-invalid'],
        })
      : children;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {control}
      {error && (
        <ControlMessage id={errorId!} tone="error">
          {error}
        </ControlMessage>
      )}
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
