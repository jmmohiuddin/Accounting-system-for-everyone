import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContextValue } from './auth-context.js';

const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }));
vi.mock('./auth-context.js', async () => {
  const actual = await vi.importActual<typeof import('./auth-context.js')>('./auth-context.js');
  return { ...actual, useAuth: useAuthMock };
});

// Import after the mock so ProtectedRoute picks up the mocked useAuth.
const { ProtectedRoute } = await import('./protected-route.js');

function renderAt(path: string, status: AuthContextValue['status']) {
  useAuthMock.mockReturnValue({ status, founder: null, login: vi.fn(), logout: vi.fn() });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<div>Login Page</div>} />
        <Route element={<ProtectedRoute />}>
          <Route path="/journal" element={<div>Journal Page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute', () => {
  it('renders nothing while session status is loading (no redirect flash)', () => {
    const { container } = renderAt('/journal', 'loading');
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('Journal Page')).not.toBeInTheDocument();
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
  });

  it('redirects to /login when unauthenticated', () => {
    renderAt('/journal', 'unauthenticated');
    expect(screen.getByText('Login Page')).toBeInTheDocument();
    expect(screen.queryByText('Journal Page')).not.toBeInTheDocument();
  });

  it('renders the protected content when authenticated', () => {
    renderAt('/journal', 'authenticated');
    expect(screen.getByText('Journal Page')).toBeInTheDocument();
  });
});
