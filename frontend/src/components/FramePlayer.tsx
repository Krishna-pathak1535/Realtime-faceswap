'use client';

import React, { useEffect, useRef, useState } from 'react';

const FRAME_COUNT = 240;
const TARGET_FPS = 60;

export default function FramePlayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<HTMLImageElement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [progress, setProgress] = useState(0);

  // Preload images
  useEffect(() => {
    let isMounted = true;
    const loadedImages = new Array<HTMLImageElement>(FRAME_COUNT);
    let loadedCount = 0;

    const loadImages = async () => {
      const promises = Array.from({ length: FRAME_COUNT }).map((_, i) => {
        return new Promise<HTMLImageElement>((resolve) => {
          const img = new Image();
          const frameNum = i + 1;
          img.src = `/frames/frame ${frameNum}.png`;
          
          img.onload = () => {
            if (isMounted) {
              loadedImages[i] = img;
              loadedCount++;
              // Throttle progress updates to reduce render churn during preload.
              if (loadedCount % 4 === 0 || loadedCount === FRAME_COUNT) {
                setProgress(Math.round((loadedCount / FRAME_COUNT) * 100));
              }
            }
            resolve(img);
          };
          
          img.onerror = () => {
            console.warn(`[FramePlayer] Failed to load: /frames/frame ${frameNum}.png`);
            resolve(img);
          };
        });
      });

      try {
        await Promise.all(promises);
        if (isMounted) {
          const validImages = loadedImages.filter(Boolean);
          setImages(validImages);
          setIsLoading(false);
        }
      } catch (err) {
        console.error("Error loading frames", err);
      }
    };

    loadImages();

    return () => {
      isMounted = false;
    };
  }, []);

  // requestAnimationFrame-based render loop for smooth animation.
  useEffect(() => {
    if (isLoading || images.length === 0) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let lastTime = 0;
    const frameInterval = 1000 / TARGET_FPS;
    let frameIndex = 0;
    let logicalWidth = 0;
    let logicalHeight = 0;

    const render = (time: number) => {
      const deltaTime = time - lastTime;

      if (deltaTime >= frameInterval) {
        lastTime = time;

        frameIndex = (frameIndex + 1) % images.length;
            const img = images[frameIndex];

        if (img && img.width > 0 && img.height > 0) {
          const w = logicalWidth;
          const h = logicalHeight;
          const imgRatio = img.width / img.height;
          const canvasRatio = w / h;
                
          let drawW = w;
          let drawH = h;
          let offsetX = 0;
          let offsetY = 0;
                
                if (canvasRatio > imgRatio) {
                    drawW = w;
                    drawH = w / imgRatio;
                    offsetX = 0;
                    offsetY = (h - drawH) / 2;
                } else {
                    drawH = h;
                    drawW = h * imgRatio;
                    offsetX = (w - drawW) / 2;
                    offsetY = 0;
                }

                ctx.clearRect(0, 0, logicalWidth, logicalHeight);
                ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
            }
        }
        animationFrameId = requestAnimationFrame(render);
    };

    // Scale the backing store for crisp rendering on high-DPI displays.
    const updateSize = () => {
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      logicalWidth = window.innerWidth;
      logicalHeight = window.innerHeight;
      canvas.width = Math.floor(logicalWidth * dpr);
      canvas.height = Math.floor(logicalHeight * dpr);
      canvas.style.width = `${logicalWidth}px`;
      canvas.style.height = `${logicalHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    
    window.addEventListener('resize', updateSize);
    updateSize();

    animationFrameId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', updateSize);
      cancelAnimationFrame(animationFrameId);
    };
  }, [isLoading, images]);

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black text-white">
        <div className="mb-4 text-2xl font-bold tracking-widest text-[#00f0ff]">
          INITIALIZING SYSTEM...
        </div>
        <progress
          className="h-2 w-64 overflow-hidden rounded-full"
          value={progress}
          max={100}
        />
        <div className="mt-2 font-mono text-sm text-gray-400">
          Caching Assets: {progress}%
        </div>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 z-0 h-full w-full object-cover brightness-75 contrast-125"
    />
  );
}
