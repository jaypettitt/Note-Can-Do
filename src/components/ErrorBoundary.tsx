import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Note Can Do ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAFB] px-6 py-12 text-[#111827]">
        <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-sm space-y-4">
          <h1 className="font-display text-lg font-semibold text-[#111827]">
            Something went wrong
          </h1>
          <p className="text-sm text-[#4B5563] leading-relaxed">
            Your local workspace is safely stored in this browser. Reloading
            usually clears this right up.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors"
          >
            Reload Note Can Do
          </button>
        </div>
      </div>
    );
  }
}
