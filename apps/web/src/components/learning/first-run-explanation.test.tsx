import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { findTier1Violations } from '@/mode';
import { FirstRunExplanation } from './first-run-explanation.js';
import { LearningProvider } from './learning-context.js';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';

const TITLE = 'You have recorded a sale that has not been paid yet';

function renderNote(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('FirstRunExplanation', () => {
  beforeEach(() => {
    // A fresh store per test. `src/test/setup.ts` installs one for the whole
    // file; "shown once, never twice" needs one that has not already seen
    // the previous test's note.
    installLocalStorageStub();
  });

  it('shows once, and not a second time (FR-183)', () => {
    const first = renderNote(<FirstRunExplanation note="first-sale-on-terms" />);
    expect(screen.getByText(TITLE)).toBeInTheDocument();

    // The reader has now met the concept. Navigating away and coming back to
    // the same screen must not explain it again — §14: explain once, then
    // get out of the way.
    first.unmount();

    renderNote(<FirstRunExplanation note="first-sale-on-terms" />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('stays gone after it is dismissed', async () => {
    const user = userEvent.setup();
    const first = renderNote(<FirstRunExplanation note="first-sale-on-terms" />);

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByText(TITLE)).toBeNull();

    first.unmount();
    renderNote(<FirstRunExplanation note="first-sale-on-terms" />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('is remembered per reader, not per browser', () => {
    const first = renderNote(
      <LearningProvider mode="simple" scopeId="founder-a">
        <FirstRunExplanation note="first-sale-on-terms" />
      </LearningProvider>,
    );
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    first.unmount();

    // The other founder, same laptop, has not learned anything yet.
    renderNote(
      <LearningProvider mode="simple" scopeId="founder-b">
        <FirstRunExplanation note="first-sale-on-terms" />
      </LearningProvider>,
    );
    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it('does not block: it is a panel in the page, not a dialog over it', () => {
    renderNote(<FirstRunExplanation note="first-sale-on-terms" />);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stays findable in the glossary after it is gone', () => {
    renderNote(<FirstRunExplanation note="first-equipment-purchase" />);

    expect(screen.getByRole('link', { name: 'Read this again in the glossary' })).toHaveAttribute(
      'href',
      '/glossary?term=depreciation',
    );
  });

  it('carries no Tier 1 vocabulary (V-01)', () => {
    const { container } = renderNote(<FirstRunExplanation note="first-advance-received" />);

    expect(findTier1Violations(container)).toEqual([]);
  });

  it('renders nothing for a note that does not exist', () => {
    const { container } = renderNote(<FirstRunExplanation note="no-such-note" />);

    expect(container).toBeEmptyDOMElement();
  });
});
