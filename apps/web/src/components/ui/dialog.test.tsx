import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './dialog';

describe('Dialog — accessibility of the shell itself', () => {
  function open() {
    return render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lock this period?</DialogTitle>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );
  }

  it('gives the close cross a 44px target while keeping 16px of ink (A-04)', () => {
    open();
    const close = screen.getByRole('button', { name: 'Close' });

    // A 44px X would read as a second primary action in the corner of every
    // dialog in the product, so the ink stays small — but A-04 is a rule
    // about the target, and 16px of target is a control a thumb misses.
    expect(close.className).toContain('h-11');
    expect(close.className).toContain('w-11');
    expect(close.querySelector('svg')?.getAttribute('class')).toContain('h-4');
  });

  it('honours prefers-reduced-motion on the overlay and the panel (A-08)', () => {
    open();
    // The dialog still opens, still traps focus and still closes on Escape.
    // It simply arrives rather than growing and fading into place — §10 is
    // explicit that everything must remain fully usable with no motion.
    const panel = screen.getByRole('dialog');
    expect(panel.className).toContain('motion-reduce:animate-none');
  });
});
