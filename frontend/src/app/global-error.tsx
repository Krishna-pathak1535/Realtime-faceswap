'use client';

import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  console.error('Global app error:', error);

  return (
    <html lang="en">
      <body className="m-0 bg-[#05050d] text-white">
        <main className="flex min-h-screen flex-col items-center justify-center p-6">
          <div className="w-full max-w-xl rounded-2xl border border-red-500/30 bg-black/60 p-8 text-center">
            <AlertTriangle className="mx-auto mb-4 h-10 w-10 text-red-400" />
            <h1 className="text-2xl font-bold text-red-300">Critical UI Failure</h1>
            <p className="mt-3 text-sm text-gray-300">
              {error?.message || 'The interface hit an unrecoverable error.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={reset}
                className="rounded-xl border border-red-500/50 bg-red-950/40 px-4 py-2 font-semibold text-red-100 transition hover:bg-red-900/60"
              >
                Retry App
              </button>
              <Link
                href="/"
                className="rounded-xl border border-cyan-500/50 bg-cyan-900/30 px-4 py-2 font-semibold text-cyan-100 transition hover:bg-cyan-900/60"
              >
                Home
              </Link>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
