import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Toast, ToastAction, ToastClose, ToastProvider, ToastTitle, ToastViewport } from './toast';

function renderToast(children: React.ReactNode) {
  return render(
    <ToastProvider>
      <Toast open>
        <ToastTitle>Payment recorded</ToastTitle>
        {children}
      </Toast>
      <ToastViewport />
    </ToastProvider>,
  );
}

describe('Toast — A-04 and A-08', () => {
  it('gives the action a 44px target', () => {
    renderToast(<ToastAction altText="Undo the payment">Undo</ToastAction>);
    // A toast action is the offer of an undo or a retry, and it is the one
    // control in the app the user has only a few seconds to hit — the last
    // place to ship a 32px target.
    expect(screen.getByRole('button', { name: 'Undo' }).className).toContain('min-h-11');
  });

  it('gives the dismiss cross a 44px target without growing the ink', () => {
    renderToast(<ToastClose aria-label="Dismiss" />);
    const close = screen.getByRole('button', { name: 'Dismiss' });
    // Small paint, full-size target: a dismiss cross should not compete
    // with the toast's own action for attention.
    expect(close.className).toContain('h-11');
    expect(close.className).toContain('w-11');
    expect(close.querySelector('svg')?.getAttribute('class')).toContain('h-4');
  });

  it('does not slide in under prefers-reduced-motion (A-08)', () => {
    const { container } = renderToast(null);
    // A toast sliding in from off-screen is the loudest motion in the app
    // and the one a motion-sensitive reader least wants. It still appears
    // and still announces; it simply arrives in place.
    const toast = container.ownerDocument.querySelector('[data-state="open"]');
    expect(toast?.className).toContain('motion-reduce:animate-none');
  });

  it('fills a destructive toast from the surface token, not the ink one (A-09)', () => {
    render(
      <ToastProvider>
        <Toast open variant="destructive">
          <ToastTitle>Couldn&apos;t record this</ToastTitle>
        </Toast>
        <ToastViewport />
      </ToastProvider>,
    );
    // `--destructive` is sized to be READ on the page; near-white text on it
    // fails A-09. The fill is a separate token for exactly that reason.
    const toast = document.querySelector('[data-state="open"]');
    expect(toast?.className).toContain('bg-destructive-surface');
    expect(toast?.className).toContain('text-destructive-foreground');
  });
});
