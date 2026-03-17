'use client';

import { useEffect, useRef, useState } from 'react';
import Webcam from 'react-webcam';
import io, { Socket } from 'socket.io-client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Upload } from 'lucide-react';

export default function LiveSwap() {
  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [fps, setFps] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [templateImage, setTemplateImage] = useState<string | null>(null);

  // Flow control refs
  const isProcessingRef = useRef(false);
  const frameCountRef = useRef(0);
  const fpsIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    // Note: Ensure your backend is running on localhost:8000
    const newSocket = io('http://localhost:8000');
    // Avoid synchronous state update in effect
    setTimeout(() => setSocket(newSocket), 0);

    newSocket.on('connect', () => {
      console.log('Connected to backend');
      setIsStreaming(false);
      isProcessingRef.current = false;
    });

    newSocket.on('connect_error', (err) => {
      console.error('Socket connection error:', err);
      isProcessingRef.current = false;
    });

    newSocket.on('response', (payload: any) => {
      // payload: { image: bytes, processing_time: ms, avg_latency: ms }
      const data = payload.image;
      
      // Release lock
      isProcessingRef.current = false;
      frameCountRef.current += 1;

      if (canvasRef.current) {
         // Create Blob from ArrayBuffer
         const blob = new Blob([data], { type: 'image/jpeg' });
         const url = URL.createObjectURL(blob);
         
         const img = new Image();
         img.onload = () => {
           if (canvasRef.current) {
             const ctx = canvasRef.current.getContext('2d');
             if (ctx) {
                // Ensure canvas size matches
                if (canvasRef.current.width !== img.width) canvasRef.current.width = img.width;
                if (canvasRef.current.height !== img.height) canvasRef.current.height = img.height;
                ctx.drawImage(img, 0, 0);
             }
           }
           URL.revokeObjectURL(url);
           
           // After successful render, trigger next frame if streaming
           if (isStreamingRef.current) {
             sendNextFrame();
           }
         };
         img.onerror = () => {
           URL.revokeObjectURL(url);
           isProcessingRef.current = false;
           
           if (isStreamingRef.current) {
             sendNextFrame();
           }
         };
         img.src = url;
      } else {
        // If no canvas, still release and potentially continue
        if (isStreamingRef.current) {
          sendNextFrame();
        }
      }
    });

    newSocket.on('hardware-error', (data) => {
      console.error('Hardware error reported by backend:', data);
      // Release lock so we can try again or fallback to CPU
      isProcessingRef.current = false;
      if (isStreamingRef.current) {
        sendNextFrame();
      }
    });

    // Valid FPS counter
    fpsIntervalRef.current = setInterval(() => {
        setFps(frameCountRef.current);
        frameCountRef.current = 0;
    }, 1000);

    return () => {
      newSocket.off('connect');
      newSocket.off('connect_error');
      newSocket.off('response');
      newSocket.off('hardware-error');
      newSocket.disconnect();
      if (fpsIntervalRef.current) clearInterval(fpsIntervalRef.current);
    };
  }, []);

  // Use a ref for isStreaming to access it inside socket handlers without re-binding
  const isStreamingRef = useRef(isStreaming);
  useEffect(() => {
    isStreamingRef.current = isStreaming;
    // Strictly backpressure: Trigger the first frame, subsequent ones via 'response'
    if (isStreaming && socket && !isProcessingRef.current) {
        sendNextFrame();
    }
  }, [isStreaming, socket]);

  const sendNextFrame = () => {
    if (isStreamingRef.current && socket && webcamRef.current) {
        if (!isProcessingRef.current) {
            const imageSrc = webcamRef.current.getScreenshot();
            if (imageSrc) {
                isProcessingRef.current = true;
                socket.emit('stream', { image: imageSrc });
                
                // Watchdog to prevent deadlock if response is dropped
                setTimeout(() => {
                    if (isProcessingRef.current && isStreamingRef.current) {
                        console.warn("Frame timeout watchdog triggered. Releasing lock.");
                        isProcessingRef.current = false;
                        sendNextFrame();
                    }
                }, 2000);
            } else {
                // Retry in next frame if screenshot fails
                requestAnimationFrame(sendNextFrame);
            }
        }
    }
  };

  const handleSourceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && socket) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64data = reader.result as string;
        setTemplateImage(base64data);
        socket.emit('set_source_image', { image: base64data });
      };
      reader.readAsDataURL(file);
    }
  };

  if (!mounted) {
    return <div className="w-full flex-1 flex items-center justify-center min-h-[600px] text-cyan-500/50 animate-pulse font-mono tracking-[0.2em] font-bold">INITIALIZING SYSTEM...</div>;
  }

  return (
    <div className="w-full flex flex-col items-center animate-in fade-in duration-500 text-white font-sans">
      <div className="w-full max-w-6xl flex justify-end mb-6">
          <div className="flex gap-4 items-center">
            <div className="px-5 py-2.5 bg-black/40 backdrop-blur-md rounded-xl border border-white/10 shadow-[0_0_15px_rgba(0,0,0,0.5)]">
                <span className="text-cyan-400 font-mono font-bold tracking-widest">{fps} FPS</span>
            </div>
            <Button 
                onClick={() => setIsStreaming(!isStreaming)}
                className={`w-32 h-11 font-bold tracking-widest uppercase transition-all duration-300 rounded-xl overflow-hidden relative group ${
                    isStreaming 
                    ? 'bg-red-500/20 text-red-400 border border-red-500/50 hover:bg-red-500/30' 
                    : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50 hover:bg-cyan-500/40 hover:shadow-[0_0_25px_rgba(6,182,212,0.4)]'
                }`}
            >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]"></div>
                {isStreaming ? 'Stop' : 'Start'}
            </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-6xl mb-8">
        {/* Input Feed */}
        <Card className="bg-black/40 backdrop-blur-xl border-white/10 overflow-hidden relative group shadow-[0_8px_32px_rgba(0,0,0,0.5)] rounded-2xl">
            <CardContent className="p-1 relative">
                <div className="absolute top-4 left-4 z-20 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-md text-xs font-mono font-bold text-cyan-300 border border-cyan-500/30">INPUT</div>
                <div className="relative aspect-video bg-[#0a0a1a] rounded-xl overflow-hidden flex items-center justify-center border border-white/5">
                    <Webcam
                        ref={webcamRef}
                        screenshotFormat="image/jpeg"
                        className="w-full h-full object-cover"
                        videoConstraints={{ width: 640, height: 480 }}
                        mirrored={true}
                    />
                </div>
            </CardContent>
        </Card>

        {/* Output Feed */}
        <Card className="bg-black/40 backdrop-blur-xl border-white/10 overflow-hidden relative shadow-[0_8px_32px_rgba(0,0,0,0.5)] shadow-cyan-900/20 rounded-2xl hover:border-cyan-500/30 transition-colors duration-500">
            <CardContent className="p-1 relative">
                <div className="absolute top-4 left-4 z-20 bg-cyan-900/60 backdrop-blur-md px-3 py-1.5 rounded-md text-xs font-mono font-bold text-cyan-100 border border-cyan-400/50 shadow-[0_0_10px_rgba(6,182,212,0.5)]">OUTPUT</div>
                <div className="relative aspect-video bg-[#0a0a1a] rounded-xl overflow-hidden flex items-center justify-center border border-white/5">
                    <canvas ref={canvasRef} className="w-full h-full object-contain" />
                    {!isStreaming && (
                         <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm">
                            <div className="w-16 h-16 rounded-full border-2 border-cyan-500/30 border-t-cyan-400 animate-spin mb-4"></div>
                            <span className="text-cyan-500/70 font-mono tracking-[0.3em] text-sm font-bold uppercase">
                              SYSTEM IDLE
                            </span>
                         </div>
                    )}
                </div>
            </CardContent>
        </Card>
      </div>

      <div className="w-full max-w-6xl">
        <Card className="bg-black/40 backdrop-blur-xl border-white/10 rounded-2xl shadow-2xl relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-[80px] -z-10 group-hover:bg-cyan-400/20 transition-colors duration-700"></div>
            <CardContent className="p-8">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                    <div className="space-y-2">
                        <h3 className="text-xl font-bold text-white tracking-wide">Target Face Identity</h3>
                        <p className="text-sm font-mono text-cyan-200/60 leading-relaxed max-w-md">Initialize the neural net with a new target embedding. Upload a high quality portrait to project onto the active feed.</p>
                    </div>
                    <div className="relative flex items-center gap-4">
                        {templateImage && (
                            <div className="w-16 h-16 rounded-xl overflow-hidden border-2 border-cyan-500/50 shadow-[0_0_15px_rgba(6,182,212,0.3)] shrink-0 bg-[#0a0a1a]">
                                <img src={templateImage} alt="Template" className="w-full h-full object-cover" />
                            </div>
                        )}
                        <div className="relative">
                            <div className="absolute -inset-1 rounded-xl bg-gradient-to-r from-cyan-500/50 to-blue-500/50 opacity-0 group-hover:opacity-100 blur transition duration-500"></div>
                            <Button className="relative h-12 overflow-hidden bg-black/50 backdrop-blur border border-cyan-500/50 hover:bg-cyan-900/50 text-cyan-50 transition-all rounded-xl font-bold tracking-wider px-6">
                                <Upload className="w-4 h-4 mr-3 text-cyan-400" /> UPLOAD TEMPLATE
                                <label htmlFor="file-upload" className="sr-only">Upload source face</label>
                                <input 
                                    id="file-upload"
                                    type="file" 
                                    accept="image/*" 
                                    onChange={handleSourceUpload}
                                    className="absolute inset-0 opacity-0 cursor-pointer"
                                />
                            </Button>
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>
      </div>
    </div>
  );
}
