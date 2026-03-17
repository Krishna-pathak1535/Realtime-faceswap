'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default function AppRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Route error boundary:', error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#060612] p-6 text-white">
      <div className="w-full max-w-lg rounded-2xl border border-red-500/30 bg-black/50 p-8 text-center backdrop-blur-xl">
        <AlertTriangle className="mx-auto mb-4 h-10 w-10 text-red-400" />
        <h1 className="text-2xl font-bold tracking-wide text-red-300">Client Error Detected</h1>
        <p className="mt-3 text-sm text-gray-300">
          {error?.message || 'A client-side exception occurred.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-xl border border-red-500/50 bg-red-950/40 px-4 py-2 font-semibold text-red-100 transition hover:bg-red-900/60"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </button>
          <Link
            href="/dashboard"
            className="rounded-xl border border-cyan-500/50 bg-cyan-900/30 px-4 py-2 font-semibold text-cyan-100 transition hover:bg-cyan-900/60"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
