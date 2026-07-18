import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './app-routes.js';
import { AuthProvider } from './auth/index.js';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toaster } from './components/ui/toaster.js';
import { ConfirmProvider, NotificationProvider, ThemeProvider } from './providers/index.js';
import { queryClient } from './query/query-client.js';
import { RealtimeProvider } from './realtime/index.js';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in index.html');
}

/**
 * Provider order matches the Phase 1E architecture stack exactly: React ->
 * Router -> Authentication Context -> (API SDK is not a provider — it's
 * configured imperatively by AuthProvider) -> TanStack Query -> Event
 * Listener (Realtime). Everything else (Theme/Toast/Notification/Confirm)
 * is orthogonal UI infrastructure, nested wherever convenient since
 * nothing else depends on their position.
 */
createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <QueryClientProvider client={queryClient}>
              <RealtimeProvider>
                <NotificationProvider>
                  <ConfirmProvider>
                    <AppRoutes />
                    <Toaster />
                  </ConfirmProvider>
                </NotificationProvider>
              </RealtimeProvider>
            </QueryClientProvider>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
