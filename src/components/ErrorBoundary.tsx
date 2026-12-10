import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import { diagAuth } from '../utils/authDiagnostics';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: string;
  onResetWorkspace?: () => void;
  onSignOut?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    diagAuth('render_error', {
      scope: this.props.scope ?? 'root',
      message: error.message,
      hasComponentStack: Boolean(info.componentStack),
    });
    if (import.meta.env?.DEV) {
      console.error(`[ErrorBoundary:${this.props.scope ?? 'root'}]`, error, info.componentStack);
    }
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onResetWorkspace?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] bg-[var(--bg-main)] text-[var(--text-primary)] flex items-center justify-center p-4 sm:p-6">
        <div className="ciq-card max-w-md w-full p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-base font-bold tracking-tight text-[var(--text-primary)]">
              CounselIQ
            </span>
            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
              RECOVERY
            </span>
          </div>

          <div
            className="p-3.5 rounded-[8px] border text-xs flex items-start gap-2.5"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-1">
              <div className="font-mono font-bold">Unexpected Workspace Error</div>
              <p className="[overflow-wrap:anywhere]">{this.state.errorMessage}</p>
            </div>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Your student records and session state remain protected. Reload the view or return to sign in.
          </p>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={this.handleRecover} className="ciq-btn-primary flex-1">
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Recover Workspace</span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ciq-btn-secondary"
            >
              Reload Page
            </button>
            {this.props.onSignOut && (
              <button
                type="button"
                onClick={this.props.onSignOut}
                className="ciq-btn-secondary"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
