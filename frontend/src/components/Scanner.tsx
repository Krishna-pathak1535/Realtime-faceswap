'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { Mesh } from 'three';

function ScanBar() {
  const mesh = useRef<Mesh>(null);
  
  useFrame((state) => {
    if (mesh.current) {
        // Move up and down
        mesh.current.position.y = Math.sin(state.clock.elapsedTime * 2) * 2;
    }
  });

  return (
    <mesh ref={mesh} position={[0, 0, 0]} rotation={[0, 0, 0]}>
      <boxGeometry args={[6, 0.1, 0.1]} />
      <meshBasicMaterial color="#00ff00" transparent opacity={0.5} />
    </mesh>
  );
}

export default function Scanner() {
  return (
    <div className="absolute inset-0 w-full h-full pointer-events-none opacity-50">
      <Canvas camera={{ position: [0, 0, 5] }}>
        <ScanBar />
      </Canvas>
    </div>
  );
}
