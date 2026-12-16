import React, { lazy } from 'react';

export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  retries = 2,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  });
}

interface PanelErrorBoundaryProps {
  resetKey: string;
  children: React.ReactNode;
}

interface PanelErrorBoundaryState {
  error: Error | null;
}

export class PanelErrorBoundary extends React.Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
  public override state: PanelErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): PanelErrorBoundaryState {
    return { error };
  }

  public override componentDidUpdate(prevProps: PanelErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  public override render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="panel-chrome p-6 border-2 border-red-500/40 bg-[var(--surface)] space-y-3 font-mono text-xs"
        >
          <div className="font-bold text-red-400">Workbench module failed to load</div>
          <div className="text-[var(--ink-muted)] break-all">{this.state.error.message}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              Retry Module
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 border border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const PanelLoadingFallback: React.FC = () => (
  <div className="panel-chrome p-6 font-mono text-xs text-[var(--ink-muted)]" role="status">
    Loading workbench module...
  </div>
);
