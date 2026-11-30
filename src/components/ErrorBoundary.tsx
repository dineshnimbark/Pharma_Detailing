import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && parsed.error && parsed.operationType) {
        readable = `Firebase ${parsed.operationType} error${
          parsed.path ? ` on ${parsed.path}` : ''
        }: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#f7f9fb] px-6 text-center">
          <div className="max-w-lg rounded-2xl border border-[#e2e8f0] bg-white p-8">
            <h1 className="font-display text-xl font-bold text-[#93000a]">
              Application Notice
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#404944]">
              {this.state.message}
            </p>
            <p className="mt-2 text-xs text-[#64748b]">
              Your local offline detailing library remains safely stored on this device.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="mt-6 min-h-[48px] rounded-lg bg-[#064e3b] px-6 text-sm font-semibold text-white hover:bg-[#003527]"
            >
              Return to Offline Library
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
