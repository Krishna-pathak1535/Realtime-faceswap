'use client';

import { useEffect, useRef, useState } from 'react';
import Webcam from 'react-webcam';
import io, { Socket } from 'socket.io-client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Upload } from 'lucide-react';
import AppErrorBoundary from '@/components/AppErrorBoundary';

export default function LivePage() {
  return (
    <AppErrorBoundary title="Live Page Recovery Mode">
      <LivePageContent />
    </AppErrorBoundary>
  );
}

function LivePageContent() {
  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [fps, setFps] = useState(0);

  // Flow control refs
  const isProcessingRef = useRef(false);
  const frameCountRef = useRef(0);
  const fpsIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Note: Ensure your backend is running on localhost:8000
    const newSocket = io('http://localhost:8000');
    // Avoid synchronous state update in effect
    setTimeout(() => setSocket(newSocket), 0);

    newSocket.on('connect', () => {
      console.log('Connected to backend');
      setIsStreaming(false);
      isProcessingRef.current = false;
    });

    newSocket.on('processed_frame', (data: ArrayBuffer) => {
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
             URL.revokeObjectURL(url);
           }
         };
         img.src = url;
      }
    });

    // Valid FPS counter
    fpsIntervalRef.current = setInterval(() => {
        setFps(frameCountRef.current);
        frameCountRef.current = 0;
    }, 1000);

    return () => {
      newSocket.disconnect();
      if(fpsIntervalRef.current) clearInterval(fpsIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    let animationFrameId: number;

    const captureAndSend = () => {
       if (isStreaming && socket && webcamRef.current) {
            // Flow Control: Only send if clear to process
            if (!isProcessingRef.current) {
                const imageSrc = webcamRef.current.getScreenshot();
                if (imageSrc) {
                     isProcessingRef.current = true;
                     socket.emit('stream', { image: imageSrc });
                }
            }
       }
       animationFrameId = requestAnimationFrame(captureAndSend);
    };

    if (isStreaming) {
        isProcessingRef.current = false; // Reset on stream start
        captureAndSend();
    } else {
        if(animationFrameId!) cancelAnimationFrame(animationFrameId);
    }

    return () => {
        if(animationFrameId) cancelAnimationFrame(animationFrameId);
    };
  }, [isStreaming, socket]);

  const handleSourceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && socket) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64data = reader.result;
        socket.emit('set_source_image', { image: base64data as string });
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center bg-black text-white p-8">
    <div className="w-full flex flex-col items-center animate-in fade-in duration-500">
      <h1 className="text-3xl font-bold mb-6 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-600">
          Live Camera Swap
      </h1>

      <div className="w-full max-w-6xl flex justify-end mb-4">
          <div className="flex gap-4 items-center">
            <div className="px-4 py-2 bg-gray-900 rounded border border-gray-800">
                <span className="text-green-400 font-bold">{fps} FPS</span>
            </div>
            <Button 
                onClick={() => setIsStreaming(!isStreaming)}
                className={`w-32 ${isStreaming ? 'bg-red-600 hover:bg-red-700' : 'bg-cyan-600 hover:bg-cyan-700'}`}
            >
                {isStreaming ? 'Stop' : 'Start'}
            </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-6xl mb-8">
        {/* Input Feed */}
        <Card className="bg-gray-900 border-gray-800 overflow-hidden relative group shadow-2xl">
            <CardContent className="p-0 relative">
                <div className="absolute top-2 left-2 z-20 bg-black/50 px-2 rounded text-xs text-gray-400">INPUT</div>
                <div className="relative aspect-video bg-black">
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
        <Card className="bg-gray-900 border-gray-800 overflow-hidden relative shadow-2xl shadow-cyan-900/20">
            <CardContent className="p-0 relative">
                <div className="absolute top-2 left-2 z-20 bg-black/50 px-2 rounded text-xs text-gray-400">OUTPUT</div>
                <div className="relative aspect-video bg-black flex items-center justify-center">
                    <canvas ref={canvasRef} className="w-full h-full object-contain" />
                    {!isStreaming && (
                         <div className="absolute inset-0 flex items-center justify-center text-gray-600 font-mono bg-black/80">
                            STREAM PAUSED
                         </div>
                    )}
                </div>
            </CardContent>
        </Card>
      </div>

      <div className="w-full max-w-6xl">
        <Card className="bg-gray-900 border-gray-800">
            <CardContent className="p-6">
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-semibold text-gray-300">Face Gallery</h3>
                        <p className="text-sm text-gray-500">Upload a face image to swap onto your live feed immediately.</p>
                    </div>
                    <div className="relative group">
                        <Button variant="outline" className="relative overflow-hidden bg-gray-800 border-gray-700 hover:bg-gray-700 text-gray-300 group-hover:border-blue-500 transition-all">
                            <Upload className="w-4 h-4 mr-2" /> Upload Face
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
            </CardContent>
        </Card>
      </div>
    </div>
    </main>
  );
}
