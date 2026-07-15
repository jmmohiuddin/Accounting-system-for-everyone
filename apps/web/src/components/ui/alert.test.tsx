import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Alert, AlertDescription, AlertTitle } from './alert';

describe('Alert', () => {
  it('renders as an ARIA alert role with title and description', () => {
    render(
      <Alert variant="destructive">
        <AlertTitle>Reconciliation gap</AlertTitle>
        <AlertDescription>
          2 transactions in your bank statement are still unmatched.
        </AlertDescription>
      </Alert>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Reconciliation gap')).toBeInTheDocument();
  });
});
