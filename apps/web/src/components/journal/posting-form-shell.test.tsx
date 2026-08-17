import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LearningProvider, type AppMode } from '@/components/learning';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import { findTier1Violations } from '@/mode';
import { PostingFormShell } from './posting-form-shell.js';

/**
 * The Action Form Shell (§6.3) is what makes a posting form a *guided* form
 * rather than a card with inputs in it. These tests pin the three things that
 * distinguish it, and the one thing it must keep refusing to do.
 */

function renderShell(node: ReactNode, mode: AppMode = 'simple') {
  return render(
    <LearningProvider mode={mode}>
      <MemoryRouter>{node}</MemoryRouter>
    </LearningProvider>,
  );
}

const BASE = {
  title: 'Record an Expense',
  description: 'Money leaving a Money Location for a business cost.',
  isSubmitting: false,
  onSubmit: () => {},
  onCancel: () => {},
};

describe('PostingFormShell', () => {
  beforeEach(() => {
    // The first-run slot is "shown once, ever" — a fresh store per test.
    installLocalStorageStub();
  });

  it('renders neither slot when the caller supplies neither', () => {
    renderShell(
      <PostingFormShell {...BASE}>
        <input aria-label="Amount" />
      </PostingFormShell>,
    );

    // V-01b: absent from the DOM, not hidden. A dropzone nobody asked for is
    // still a control a screen reader announces and a keyboard user tabs into.
    expect(screen.queryByRole('heading', { name: /Attach/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Got it' })).not.toBeInTheDocument();
  });

  /**
   * §14 / D5 / FR-183: the explanation appears where the thing is happening,
   * inline, once. It is above the fields because it explains what the reader
   * is about to do — underneath them it would be a footnote to a decision
   * already made.
   */
  it('renders the first-run explanation in its slot, above the fields', () => {
    const { container } = renderShell(
      <PostingFormShell {...BASE} firstRunNote="first-bill-recorded">
        <input aria-label="Amount" />
      </PostingFormShell>,
    );

    const note = screen.getByText('The cost counts now, the payment comes later');
    const amount = screen.getByLabelText('Amount');
    expect(note.compareDocumentPosition(amount) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container).toBeTruthy();
  });

  it('never shows the same first-run explanation twice', () => {
    const first = renderShell(
      <PostingFormShell {...BASE} firstRunNote="first-bill-recorded">
        <input aria-label="Amount" />
      </PostingFormShell>,
    );
    expect(screen.getByText('The cost counts now, the payment comes later')).toBeInTheDocument();
    first.unmount();

    renderShell(
      <PostingFormShell {...BASE} firstRunNote="first-bill-recorded">
        <input aria-label="Amount" />
      </PostingFormShell>,
    );
    expect(screen.queryByText('The cost counts now, the payment comes later')).toBeNull();
  });

  /**
   * §6.3 / §15 / UX-09: proof is attached at the moment of capture, standing
   * in a shop, which is why the camera path is a visible button rather than
   * something buried in a file picker — and why none of the three paths is
   * hover-only (A-05).
   */
  it('renders the proof slot with a keyboard-reachable file path and a camera path', async () => {
    const onFilesSelected = vi.fn();
    const user = userEvent.setup();
    renderShell(
      <PostingFormShell {...BASE} proof={{ onFilesSelected }}>
        <input aria-label="Amount" />
      </PostingFormShell>,
    );

    expect(screen.getByRole('heading', { name: 'Attach the receipt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Choose a file/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Take a photo/ })).toBeInTheDocument();

    const file = new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Attach the receipt — choose a file'), file);
    expect(onFilesSelected).toHaveBeenCalledWith([file]);
  });

  it('stops the proof slot accepting files while the entry is being submitted', () => {
    renderShell(
      <PostingFormShell {...BASE} isSubmitting proof={{ onFilesSelected: vi.fn() }}>
        <input aria-label="Amount" />
      </PostingFormShell>,
    );

    // A file arriving mid-post has nothing to attach itself to yet.
    expect(screen.getByRole('button', { name: /Choose a file/ })).toBeDisabled();
  });

  /**
   * F-11 — the rule the whole Record flow rests on. The shell renders the
   * backend's sentence and nothing of its own, so the client and the engine
   * cannot drift apart on what is allowed.
   */
  it("renders the backend's own rejection, inline and never as a toast (F-04, F-11)", async () => {
    const { ApiError } = await import('@/api');
    renderShell(
      <PostingFormShell
        {...BASE}
        error={
          new ApiError(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'That would leave City Bank ৳ 2,300 short.',
                requestId: 'r1',
              },
            },
            400,
          )
        }
      >
        <input aria-label="Amount" />
      </PostingFormShell>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('That would leave City Bank ৳ 2,300 short.');
  });

  /**
   * V-01. "Post" is a Tier 1 term and this is the most-pressed button in the
   * product, so a fixed "Post entry" would break the rule on every posting
   * screen at once. §13.3: two whole labels, never one with a word swapped.
   */
  it('writes its submit button in the reader’s own vocabulary', () => {
    const simple = renderShell(
      <PostingFormShell {...BASE}>
        <input aria-label="Amount" />
      </PostingFormShell>,
    );
    expect(screen.getByRole('button', { name: 'Record this' })).toBeInTheDocument();
    expect(findTier1Violations(simple.container)).toEqual([]);
    simple.unmount();

    renderShell(
      <PostingFormShell {...BASE}>
        <input aria-label="Amount" />
      </PostingFormShell>,
      'accounting',
    );
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeInTheDocument();
  });

  it('says it is busy in the same vocabulary, and disables both actions', () => {
    renderShell(
      <PostingFormShell {...BASE} isSubmitting>
        <input aria-label="Amount" />
      </PostingFormShell>,
    );

    expect(screen.getByRole('button', { name: 'Recording…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});
