import { Component, type ErrorInfo, type ReactNode } from 'react';
import './ErrorBoundary.css';

export interface ErrorBoundaryProps {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Keeps one broken page from blanking the whole app. Re-mount it (e.g. with a route key) to reset. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page crashed:', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="error-boundary" role="alert">
        <h1 className="error-boundary__title">This page ran into a problem</h1>
        <p className="error-boundary__text">
          The rest of UnderWatch still works. Try again, or go back to the dashboard.
        </p>
        <pre className="error-boundary__detail">{error.message}</pre>
        <div className="error-boundary__actions">
          <button type="button" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
          <a href="/dashboard">Go to Dashboard</a>
        </div>
      </div>
    );
  }
}
