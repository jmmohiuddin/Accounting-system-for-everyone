import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from './app-shell.js';

const { useAuthMock, useThemeMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/auth', async () => {
  const actual = await vi.importActual<typeof import('@/auth')>('@/auth');
  return { ...actual, useAuth: useAuthMock };
});
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function renderShell() {
  useAuthMock.mockReturnValue({
    founder: { id: 'f1', name: 'Abul Bashar Maruf' },
    logout: vi.fn(),
  });
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<div>Dashboard Page</div>} />
          <Route path="settings" element={<div>Settings Page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('AppShell', () => {
  it('renders a "Settings" nav link pointing at /settings, not the old /founders path', () => {
    renderShell();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByRole('link', { name: 'Founders' })).not.toBeInTheDocument();
  });

  it('renders every other expected nav destination', () => {
    renderShell();
    const expected = [
      ['Dashboard', '/'],
      ['Journal', '/journal'],
      ['Timeline', '/timeline'],
      ['Money Accounts', '/money-accounts'],
      ['Chart of Accounts', '/chart-of-accounts'],
      ['Reports', '/reports'],
      ['Tags', '/tags'],
    ];
    for (const [label, href] of expected) {
      expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
  });
});
