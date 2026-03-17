'use client';

import { useEffect } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Dashboard Error:', error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0a0a1a] text-white p-4 font-sans relative overflow-hidden">
      {/* Background elements */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-red-600/20 blur-[100px] rounded-full -z-10 animate-pulse"></div>
      
      <div className="max-w-md w-full bg-black/40 backdrop-blur-xl border border-red-500/30 p-8 rounded-2xl shadow-[0_0_50px_rgba(220,38,38,0.2)] text-center space-y-6">
        <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto border border-red-500/30">
          <AlertCircle className="w-10 h-10 text-red-500 shadow-red-500/50 drop-shadow-lg" />
        </div>
        
        <div className="space-y-2">
          <h2 className="text-2xl font-black tracking-widest text-red-400 uppercase">System Fault</h2>
          <p className="text-gray-400 text-sm font-mono tracking-wide">
            {error.message || 'An unexpected client-side crash occurred.'}
          </p>
        </div>

        <Button 
          onClick={reset}
          className="w-full bg-red-950/50 hover:bg-red-900/80 border border-red-500/50 text-red-200 transition-all font-bold tracking-widest uppercase h-12"
        >
          <RefreshCw className="w-5 h-5 mr-3" /> Reboot Interface
        </Button>
      </div>
    </div>
  );
}
