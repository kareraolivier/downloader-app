import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Shown instead of the default panel; receives the captured error. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render-time failures so one broken panel cannot blank the whole window.
 *
 * Async failures never reach here; those are surfaced as toasts by the stores and
 * React Query.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("VideoVault render error:", error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);

    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="glass-panel max-w-lg p-8 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-danger/15 text-danger">
            <AlertTriangle className="size-6" />
          </div>
          <h2 className="mb-2 text-lg font-semibold">Something went wrong</h2>
          <p className="mb-1 text-sm text-muted-foreground">
            This part of VideoVault failed to render. Your downloads keep running in the background.
          </p>
          <p className="mb-6 break-words font-mono text-xs text-danger/90">{error.message}</p>
          <Button onClick={this.reset} variant="secondary">
            <RotateCcw />
            Try again
          </Button>
        </div>
      </div>
    );
  }
}
