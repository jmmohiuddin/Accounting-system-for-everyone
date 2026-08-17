import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './app-routes.js';
import { AuthProvider } from './auth/index.js';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LearningModeBridge } from './components/learning/index.js';
import { Toaster } from './components/ui/toaster.js';
import { AppModeProvider } from './mode/index.js';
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
 *
 * `AppModeProvider` (Document 8 §2) sits inside `AuthProvider` because the
 * mode preference is per-user within a business (M-01) and therefore needs
 * the founder id to pick its storage key. It sits *outside* everything that
 * renders, because mode is presentation state that any screen may read. It
 * carries no data and no rights of its own (M-02, M-07).
 *
 * `LearningModeBridge` (Document 8 §14) is the learning layer's one adapter
 * onto the mode system: it reads the active mode and the §13.2 dictionary and
 * publishes them on the learning context. It sits inside `AppModeProvider`
 * because it reads mode, and outside the router's screens because any screen
 * may carry a term tooltip. Like the mode provider it carries no data of its
 * own — remove it and every explanation falls back to Simple wording rather
 * than disappearing.
 */
createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <AppModeProvider>
              <LearningModeBridge>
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
              </LearningModeBridge>
            </AppModeProvider>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
