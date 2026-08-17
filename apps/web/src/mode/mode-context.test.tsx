import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BUSINESS_ID, ModeProvider, modeStorageKey, useMode } from './mode-context.js';
import { installLocalStorageStub } from './test-local-storage.js';
import { ModeSwitch } from './mode-switch.js';

function ModeReadout() {
  const { mode, isSimple, isAccounting } = useMode();
  return (
    <div>
      <span data-testid="mode">{mode}</span>
      <span data-testid="flags">{`${isSimple}/${isAccounting}`}</span>
    </div>
  );
}

beforeEach(() => {
  installLocalStorageStub();
});

describe('ModeProvider', () => {
  it('defaults to Simple — §2.3: staying in Simple permanently is a success, not an incomplete adoption', () => {
    render(
      <ModeProvider userId="owner-1">
        <ModeReadout />
      </ModeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent('SIMPLE');
    expect(screen.getByTestId('flags')).toHaveTextContent('true/false');
  });

  it('M-06: persists the choice to localStorage, keyed by business and user', async () => {
    const user = userEvent.setup();
    render(
      <ModeProvider userId="owner-1" businessId="biz-a">
        <ModeSwitch />
      </ModeProvider>,
    );

    await user.click(screen.getByRole('radio', { name: 'Accounting' }));

    expect(localStorage.getItem(modeStorageKey('biz-a', 'owner-1'))).toBe('ACCOUNTING');
  });

  it('M-06: reads the stored mode back for the same business and user', () => {
    localStorage.setItem(modeStorageKey('biz-a', 'owner-1'), 'ACCOUNTING');
    render(
      <ModeProvider userId="owner-1" businessId="biz-a">
        <ModeReadout />
      </ModeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent('ACCOUNTING');
  });

  it('M-01: mode is per-user within a business — the bookkeeper and the owner can differ in the same books', async () => {
    const user = userEvent.setup();

    // The bookkeeper switches to Accounting in business "biz-a".
    const bookkeeper = render(
      <ModeProvider userId="bookkeeper-1" businessId="biz-a">
        <ModeSwitch />
        <ModeReadout />
      </ModeProvider>,
    );
    await user.click(screen.getByRole('radio', { name: 'Accounting' }));
    expect(screen.getByTestId('mode')).toHaveTextContent('ACCOUNTING');
    bookkeeper.unmount();

    // The owner opens the SAME books and is still in Simple mode. If mode
    // were a per-business setting, this would read ACCOUNTING.
    render(
      <ModeProvider userId="owner-1" businessId="biz-a">
        <ModeReadout />
      </ModeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent('SIMPLE');
  });

  it('M-06: mode is per business — the same user in different books keeps separate preferences', async () => {
    const user = userEvent.setup();

    const first = render(
      <ModeProvider userId="owner-1" businessId="biz-a">
        <ModeSwitch />
      </ModeProvider>,
    );
    await user.click(screen.getByRole('radio', { name: 'Accounting' }));
    first.unmount();

    render(
      <ModeProvider userId="owner-1" businessId="biz-b">
        <ModeReadout />
      </ModeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent('SIMPLE');
  });

  it('re-reads storage when the signed-in user arrives after session restore', async () => {
    localStorage.setItem(modeStorageKey(DEFAULT_BUSINESS_ID, 'owner-1'), 'ACCOUNTING');

    function SigningIn() {
      const [userId, setUserId] = useState<string | null>(null);
      return (
        <ModeProvider userId={userId}>
          <button type="button" onClick={() => setUserId('owner-1')}>
            finish sign-in
          </button>
          <ModeReadout />
        </ModeProvider>
      );
    }

    const user = userEvent.setup();
    render(<SigningIn />);
    expect(screen.getByTestId('mode')).toHaveTextContent('SIMPLE');

    await user.click(screen.getByRole('button', { name: 'finish sign-in' }));
    expect(screen.getByTestId('mode')).toHaveTextContent('ACCOUNTING');
  });

  it('survives localStorage being unavailable rather than crashing the app', async () => {
    // Private browsing, a full quota, a locked-down webview — all real, and
    // none of them a reason for the app to fail to render.
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const getItem = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    const user = userEvent.setup();
    render(
      <ModeProvider userId="owner-1">
        <ModeSwitch />
        <ModeReadout />
      </ModeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent('SIMPLE');
    await user.click(screen.getByRole('radio', { name: 'Accounting' }));
    expect(screen.getByTestId('mode')).toHaveTextContent('ACCOUNTING');

    setItem.mockRestore();
    getItem.mockRestore();
  });

  it('useMode() outside a provider is a loud error, not a silent Simple-mode default', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<ModeReadout />)).toThrow(/must be called within a <ModeProvider>/);
    consoleError.mockRestore();
  });
});

/**
 * M-07 — **permissions are independent of mode.**
 *
 * "A Viewer in Accounting mode still cannot post. A bookkeeper in Simple mode
 * still can. Conflating the two would make the mode switch a security
 * surface, which it must never be."
 *
 * These are the assertions that keep that true as the product grows. They
 * are not decorative: the failure they guard against is somebody, some day,
 * finding it convenient to hang `canPost` off the mode context because it is
 * already threaded through every screen.
 */
describe('M-07 — mode is not a permission', () => {
  /** Stands in for whatever gates a write. Its only input is the caller's
   * rights; mode is not one of them. */
  function RecordButton({ canPost }: { canPost: boolean }) {
    const { mode } = useMode();
    return (
      <div>
        <span data-testid="mode">{mode}</span>
        {canPost ? <button type="button">Record</button> : null}
      </div>
    );
  }

  it('a Viewer who switches to Accounting mode still cannot post', async () => {
    const user = userEvent.setup();
    render(
      <ModeProvider userId="viewer-1">
        <ModeSwitch />
        <RecordButton canPost={false} />
      </ModeProvider>,
    );

    expect(screen.queryByRole('button', { name: 'Record' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Accounting' }));

    // The mode really did change — this is not passing because nothing happened.
    expect(screen.getByTestId('mode')).toHaveTextContent('ACCOUNTING');
    // And the write affordance is still absent.
    expect(screen.queryByRole('button', { name: 'Record' })).not.toBeInTheDocument();
  });

  it('a bookkeeper who switches to Simple mode can still post', async () => {
    const user = userEvent.setup();
    localStorage.setItem(modeStorageKey(DEFAULT_BUSINESS_ID, 'bookkeeper-1'), 'ACCOUNTING');
    render(
      <ModeProvider userId="bookkeeper-1">
        <ModeSwitch />
        <RecordButton canPost />
      </ModeProvider>,
    );

    expect(screen.getByRole('button', { name: 'Record' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Simple' }));

    expect(screen.getByTestId('mode')).toHaveTextContent('SIMPLE');
    expect(screen.getByRole('button', { name: 'Record' })).toBeInTheDocument();
  });

  it('the mode context exposes no authorization surface at all', async () => {
    const seen: Record<string, unknown>[] = [];
    function Capture() {
      const value = useMode();
      seen.push(value as unknown as Record<string, unknown>);
      return <ModeSwitch />;
    }

    const user = userEvent.setup();
    render(
      <ModeProvider userId="owner-1">
        <Capture />
      </ModeProvider>,
    );
    await user.click(screen.getByRole('radio', { name: 'Accounting' }));

    // Presentation only (M-02): four keys, none of which answers "may I?".
    expect(Object.keys(seen[0]!).sort()).toEqual(['isAccounting', 'isSimple', 'mode', 'setMode']);
    for (const value of seen) {
      for (const key of Object.keys(value)) {
        expect(key).not.toMatch(/role|permission|can|allow|scope|grant|token/i);
      }
    }
  });
});
