'use client';

import Link from 'next/link';
import FramePlayer from '@/components/FramePlayer';
import { Button } from '@/components/ui/button';

export default function Home() {
  return (
    <main className="relative h-screen w-full overflow-hidden text-white">
      {/* 
        Agent @threejs-animation:
        FramePlayer is mounted as a fixed background. 
        It now auto-plays at 30fps.
      */}
      <div className="absolute inset-0 z-0">
        <FramePlayer />
      </div>
      
      {/* Cyberpunk Scanlines Interlace Overlay */}
      <div className="fixed inset-0 scanlines opacity-30 z-10" />
      
      {/* Sci-Fi Grid Overlay */}
      <div className="fixed inset-0 cyber-grid opacity-30 z-10" />

      {/* 
        Agent @ui-ux-designer:
        Centered Hero container.
        Using 'Cyber-Deepfake' aesthetic with glassmorphism.
      */}
      <div className="absolute inset-0 flex flex-col items-center justify-center p-4 z-20">
        
        {/* Cyberpunk Glow Effect */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -z-10 h-96 w-96 rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -z-10 h-[500px] w-[500px] rounded-full bg-blue-600/10 blur-[150px]" />

        <div className="relative z-10 flex max-w-5xl flex-col items-center gap-8 text-center animate-in fade-in zoom-in-95 duration-1000">
          
          {/* Hero Content */}
          <div className="space-y-6 flex flex-col items-center max-w-3xl">
            <h1 className="font-mono text-6xl font-black tracking-tighter text-white md:text-8xl drop-shadow-[0_0_25px_rgba(255,255,255,0.4)]">
                FACE SWAP
            </h1>
            
            <p className="block text-sm md:text-xl font-bold text-cyan-400 tracking-[0.3em] font-mono uppercase bg-black/40 px-6 py-2 rounded-full border border-cyan-500/30 backdrop-blur-md">
                Real-Time Neural Interface
            </p>

            <div className="bg-black/60 backdrop-blur-md border border-white/10 p-8 rounded-2xl shadow-2xl mt-4">
                <p className="text-gray-300 md:text-lg font-light leading-relaxed mb-4">
                  Welcome to the ultimate Real-Time Face Swap platform. This project leverages advanced artificial intelligence, 
                  powered by InsightFace and ONNX Runtime running seamlessly in your environment. Experience zero-latency identity 
                  transformations using your live webcam with secure, local processing.
                </p>
                <div className="text-xs font-mono text-cyan-500/70 tracking-widest uppercase mb-8">
                  / Secure / Local Processing / Advanced Computer Vision /
                </div>

                <div className="flex justify-center">
                  <Link href="/dashboard" passHref>
                    <div className="group relative inline-block">
                        <div className="absolute -inset-1 rounded-full bg-cyan-500 opacity-40 blur-lg transition duration-500 group-hover:opacity-80 group-hover:blur-xl"></div>
                        <Button 
                        size="lg" 
                        className="relative h-14 w-full md:w-64 rounded-full bg-black border border-cyan-500/50 px-8 text-lg font-bold text-white transition-all hover:bg-cyan-950/80 hover:scale-105 active:scale-95 shadow-[0_0_20px_rgba(6,182,212,0.4)]"
                        >
                        <span className="relative z-10 flex items-center justify-center gap-3 tracking-widest uppercase font-mono">
                            ACCESS SYSTEM
                        </span>
                        </Button>
                    </div>
                  </Link>
                </div>
            </div>
          </div>
        </div>

      </div>
    </main>
  );
}

