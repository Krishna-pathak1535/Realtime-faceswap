'use client';

import Link from 'next/link';

export default function UploadPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-black p-8 text-white">
      <div className="w-full max-w-2xl rounded-2xl border border-cyan-500/30 bg-black/50 p-8 text-center backdrop-blur-xl">
        <h1 className="mb-4 text-3xl font-bold text-cyan-300">Webcam Mode Only</h1>
        <p className="mb-6 text-gray-300">
          Video file upload has been removed from this build. Use live camera face swap from the dashboard.
        </p>
        <Link
          href="/dashboard"
          className="inline-flex rounded-xl border border-cyan-500/50 bg-cyan-900/30 px-5 py-2 font-semibold text-cyan-100 transition hover:bg-cyan-900/60"
        >
          Open Dashboard
        </Link>
      </div>
    </main>
  );
}
