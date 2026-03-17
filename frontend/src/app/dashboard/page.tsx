'use client';

import { Home } from 'lucide-react';
import Link from 'next/link';
import LiveSwap from '@/components/LiveSwap';
import AppErrorBoundary from '@/components/AppErrorBoundary';

export default function DashboardPage() {
  return (
    <main className="relative flex min-h-screen flex-col items-center text-white p-4 md:p-8 z-0 overflow-hidden">
      {/* Dynamic Colorful Background */}
      <div className="fixed inset-0 -z-30 bg-[#060612]" />
      
      <div className="fixed inset-0 -z-20 overflow-hidden pointer-events-none opacity-60">
        <div className="absolute -top-[20%] -left-[10%] w-[50%] h-[50%] rounded-full bg-cyan-600/30 blur-[120px] animate-pulse" />
        <div className="absolute top-[20%] -right-[10%] w-[40%] h-[60%] rounded-full bg-blue-700/20 blur-[130px] animate-pulse delay-700" />
        <div className="absolute -bottom-[20%] left-[20%] w-[60%] h-[50%] rounded-full bg-purple-600/20 blur-[120px] animate-pulse delay-1000" />
      </div>

      <div className="fixed inset-0 -z-10 bg-[url('/grid.svg')] bg-center opacity-30 [mask-image:linear-gradient(180deg,white,rgba(255,255,255,0))]" />

      {/* Cyberpunk Scanlines */}
      <div className="fixed inset-0 -z-10 scanlines opacity-20" />

      {/* Top Navigation Bar */}
      <div className="z-10 w-full max-w-7xl items-center justify-between font-mono text-sm lg:flex mb-8 border-b border-white/10 pb-4">
        <div className="flex items-center gap-4">
            <Link href="/" className="group">
                <div className="flex items-center gap-2 text-cyan-200/50 hover:text-cyan-400 transition-colors">
                    <Home className="w-5 h-5" />
                    <span className="hidden md:inline font-bold tracking-wider">HOME</span>
                </div>
            </Link>
            <div className="h-6 w-px bg-white/10" />
            <h1 className="text-2xl font-black bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 via-blue-400 to-purple-500 tracking-widest drop-shadow-[0_0_15px_rgba(6,182,212,0.5)]">
            CONTROL CENTER
            </h1>
        </div>
      </div>

      <div className="w-full max-w-7xl animate-in fade-in slide-in-from-bottom-4 duration-500 relative z-10">
        <AppErrorBoundary title="Live Feed Recovery Mode">
          <LiveSwap />
        </AppErrorBoundary>
      </div>
    </main>
  );
}
