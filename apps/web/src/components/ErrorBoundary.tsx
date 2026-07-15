import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Top-level React error boundary. A founder should never see a blank white
 * screen or a raw stack trace — this is the last line of defense on the
 * frontend, matching the backend's global error handler in intent (a
 * consistent, calm failure state instead of an unhandled crash).
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error('Unhandled UI error:', error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6">
          <div className="max-w-md text-center">
            <h1 className="text-lg font-semibold text-foreground">Something went wrong</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This screen hit an unexpected error. Your data is safe — nothing here writes anything
              without an explicit action. Please reload the page.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
