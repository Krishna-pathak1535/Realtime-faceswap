'use client';

import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

type Props = {
  children: React.ReactNode;
  title?: string;
};

type State = {
  hasError: boolean;
  message: string;
};

export default class AppErrorBoundary extends React.Component<Props, State> {
  public constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
    this.handleRetry = this.handleRetry.bind(this);
  }

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected client error',
    };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('AppErrorBoundary caught an error:', error, errorInfo);
  }

  private handleRetry(): void {
    this.setState({ hasError: false, message: '' });
  }

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-96 w-full flex-col items-center justify-center rounded-2xl border border-red-500/30 bg-black/50 p-6 text-white backdrop-blur-xl">
          <AlertTriangle className="mb-3 h-10 w-10 text-red-400" />
          <h2 className="text-center text-xl font-bold tracking-wide text-red-300">
            {this.props.title || 'Client Recovery Mode'}
          </h2>
          <p className="mt-2 max-w-xl text-center text-sm text-gray-300">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-5 inline-flex items-center gap-2 rounded-xl border border-red-500/50 bg-red-950/40 px-4 py-2 font-semibold text-red-100 transition hover:bg-red-900/60"
          >
            <RefreshCw className="h-4 w-4" />
            Recover UI
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
