import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PolicySettingDto } from '@nfos/shared';
import { BusinessSettingsPage } from './business-settings-page.js';

const { listPoliciesMock, updatePolicyMock, getCapitalisationGuidanceMock } = vi.hoisted(() => ({
  listPoliciesMock: vi.fn(),
  updatePolicyMock: vi.fn(),
  getCapitalisationGuidanceMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    policiesApi: {
      listPolicies: listPoliciesMock,
      updatePolicy: updatePolicyMock,
      getCapitalisationGuidance: getCapitalisationGuidanceMock,
    },
  };
});

function setting(overrides: Partial<PolicySettingDto> = {}): PolicySettingDto {
  return {
    key: 'reconciliation_date_tolerance_days',
    kind: 'INTEGER',
    label: 'How many days apart a bank line and your record may be',
    help: 'A payment you recorded on Sunday can reach the bank on Tuesday.',
    effect: 'Changes which bank statement lines match your records automatically.',
    value: 3,
    defaultValue: 3,
    customised: false,
    updatedAt: null,
    ...overrides,
  };
}

function renderPage() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <BusinessSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('BusinessSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listPoliciesMock.mockResolvedValue({ settings: [setting()] });
  });

  it('renders a setting the founder can actually change (FR-03, FR-04)', async () => {
    // This screen is the first write path the Policy table has ever had.
    // Before it, `PolicyRepository` was findAll + findByKey, so "set
    // materiality and capitalization thresholds" was not un-surfaced — it
    // was impossible.
    renderPage();

    expect(
      await screen.findByLabelText('How many days apart a bank line and your record may be'),
    ).toHaveValue('3');
  });

  it('says what each setting changes, beside what it is', async () => {
    // A settings screen earns trust by naming the consequence. A founder
    // who edits a number and cannot tell whether anything happened will not
    // edit another one.
    renderPage();

    expect(
      await screen.findByText(
        'Changes which bank statement lines match your records automatically.',
      ),
    ).toBeInTheDocument();
  });

  it('renders only what the server sent, and never invents a control', async () => {
    // Six of the eight seeded policies are read by nothing and the server
    // withholds them. A screen that padded the list from its own hard-coded
    // set would put those controls back and promise behaviour the product
    // does not have.
    listPoliciesMock.mockResolvedValue({ settings: [] });
    renderPage();

    await waitFor(() => expect(listPoliciesMock).toHaveBeenCalled());
    // The capitalise-or-expense preview keeps its own field — it asks the
    // server a question rather than editing a setting. What must be absent
    // is any Save control, because there is nothing here to save.
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('cannot save until something is changed', async () => {
    renderPage();

    await screen.findByLabelText('How many days apart a bank line and your record may be');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('sends a whole-number setting as a number', async () => {
    // Architecture §31 governs the wire format per kind: an integer setting
    // crosses as a JSON number.
    updatePolicyMock.mockResolvedValue(setting({ value: 7, customised: true }));
    const user = userEvent.setup();
    renderPage();

    const field = await screen.findByLabelText(
      'How many days apart a bank line and your record may be',
    );
    await user.clear(field);
    await user.type(field, '7');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(updatePolicyMock).toHaveBeenCalledWith('reconciliation_date_tolerance_days', 7),
    );
  });

  it('sends a money setting as a string, never a number', async () => {
    // Implementation rule 3. A JSON number is an IEEE-754 double, and a
    // threshold that quietly loses precision is one nobody can audit. The
    // server refuses a number; this proves the screen never sends one.
    listPoliciesMock.mockResolvedValue({
      settings: [
        setting({
          key: 'asset_capitalization_threshold',
          kind: 'MONEY',
          label: 'Treat a purchase this size or larger as equipment',
          value: '50000.00',
          defaultValue: '50000.00',
        }),
      ],
    });
    updatePolicyMock.mockResolvedValue(setting({ value: '75000.00' }));
    const user = userEvent.setup();
    renderPage();

    const field = await screen.findByLabelText('Treat a purchase this size or larger as equipment');
    await user.clear(field);
    await user.type(field, '75000.00');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(updatePolicyMock).toHaveBeenCalledWith('asset_capitalization_threshold', '75000.00'),
    );
  });

  it('shows the server’s own rejection message rather than a generic one', async () => {
    // The validators are written for a founder to read — "must be a whole
    // number of days", not "expected number, received string". Replacing
    // that here would throw away the useful half.
    const { ApiError } = await vi.importActual<typeof import('@/api')>('@/api');
    updatePolicyMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'The matching tolerance must be between 0 and 30 days',
            requestId: 'req-1',
          },
        },
        422,
      ),
    );
    const user = userEvent.setup();
    renderPage();

    const field = await screen.findByLabelText(
      'How many days apart a bank line and your record may be',
    );
    await user.clear(field);
    await user.type(field, '99');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('The matching tolerance must be between 0 and 30 days'),
    ).toBeInTheDocument();
  });

  it('distinguishes never changed from changed back to the default', async () => {
    // Two different facts, and the server already tells them apart.
    listPoliciesMock.mockResolvedValue({
      settings: [setting({ updatedAt: '2026-08-17T00:00:00.000Z', customised: false })],
    });
    renderPage();

    expect(
      await screen.findByText('Saved, and it matches the figure this product ships with.'),
    ).toBeInTheDocument();
  });

  it('asks the server what a purchase would be advised as, and never decides itself (FR-111)', async () => {
    // Principle A6. The comparison, the verdict and the sentence are all
    // composed server-side, through the same endpoint a purchase screen
    // will call — so the advice here and the advice there cannot disagree.
    getCapitalisationGuidanceMock.mockResolvedValue({
      amount: '60000.00',
      threshold: '50000.00',
      recommendation: 'EQUIPMENT_REGISTER',
      reason: 'This is at or above the size you set for equipment.',
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(await screen.findByLabelText('Amount'), '60000.00');

    await waitFor(() => expect(getCapitalisationGuidanceMock).toHaveBeenCalledWith('60000.00'));
    expect(await screen.findByText(/record this in the equipment register/)).toBeInTheDocument();
    expect(
      screen.getByText('This is at or above the size you set for equipment.'),
    ).toBeInTheDocument();
  });

  it('asks for no advice at all until an amount is a real amount', async () => {
    // An empty preview box making a request per keystroke would be a cost
    // with nothing to show for it, and a half-typed figure has no answer.
    renderPage();

    await screen.findByLabelText('Amount');

    expect(getCapitalisationGuidanceMock).not.toHaveBeenCalled();
  });
});
