from fastapi import FastAPI
from contextlib import asynccontextmanager
import base64
import gc
import os
from collections import deque
from typing import Any, Dict, Optional, Set

import cv2
import numpy as np
import socketio
import uvicorn
from fastapi.middleware.cors import CORSMiddleware

from dependencies import face_processor
from engine import HardwareError

ENABLE_THERMAL_GUARD = os.getenv("ENABLE_THERMAL_GUARD", "0") == "1"

# Initialize Face Processor shared instance
# Ensure 'models/inswapper_128.onnx' exists
# You can download it from InsightFace or similar sources
source_faces: Dict[str, Any] = {}
latest_source_face: Optional[Any] = None

# Per-client stream state for thermal guard and lifecycle control.
client_states: Dict[str, Dict[str, Any]] = {}
connected_clients: Set[str] = set()


def _new_client_state() -> Dict[str, Any]:
    return {
        "frame_count": 0,
        "latency_ms": deque(maxlen=60),
        "skip_every_second": False,
        "last_processed_frame": None,
    }

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Pre-load heavy ONNX models during startup to prevent socket hangs
    print("[SYSTEM] Pre-loading models during startup...")
    face_processor._initialize_models()
    yield
    # Cleanup on shutdown
    face_processor.cleanup()

# Create Socket.IO server
# Handle binary data, no ping timeout tweaks needed for now
sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins='*')
app = FastAPI(lifespan=lifespan)

# Add CORS middleware for HTTP routes
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Wrap FastAPI app with Socket.IO
app_sio = socketio.ASGIApp(sio, app)

@app.get("/")
async def root():
    """Health check endpoint."""
    return {"message": "Real-Time Face Swap Backend Running"}

@sio.event
async def connect(sid: str, environ: Dict[str, Any]) -> None:
    """Handle client connection."""
    connected_clients.add(sid)
    client_states[sid] = _new_client_state()
    print("Client connected:", sid)

@sio.event
async def disconnect(sid: str) -> None:
    """Handle client disconnection and cleanup."""
    # Clear client-local tracking state.
    client_states.pop(sid, None)
    source_faces.pop(sid, None)
    connected_clients.discard(sid)

    # If nobody is connected, explicitly release heavy resources.
    if not connected_clients:
        global latest_source_face
        latest_source_face = None
        face_processor.cleanup()

    # Force immediate cleanup to avoid dangling tensors/process objects.
    gc.collect()
    print("Client disconnected:", sid)

@sio.event
async def set_source_image(sid: str, data: Dict[str, Any]) -> None:
    """
    Receive source image from client to extract face embedding.
    
    Args:
        sid (str): Session ID.
        data (dict): {'image': 'base64_string'} or bytes if upgraded later.
    """
    try:
        global latest_source_face
        # data['image'] should be base64 string
        img_data = base64.b64decode(data['image'].split(',')[1])
        nparr = np.frombuffer(img_data, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        
        # Detect face
        face = face_processor.get_face(img)
        if face:
            source_faces[sid] = face
            latest_source_face = face
            await sio.emit('source_set', {'status': 'success'}, to=sid)
            print("Source face set successfully")
        else:
            await sio.emit('source_set', {'status': 'error', 'message': 'No face detected'}, to=sid)
    except Exception as e:
        print(f"Error setting source face: {e}")
        await sio.emit('source_set', {'status': 'error', 'message': str(e)}, to=sid)

@sio.event
async def stream(sid: str, data: Any) -> None:
    """
    Process incoming video frame.
    
    Args:
        sid (str): Session ID.
        data (bytes): Raw JPEG/binary image data.
    """
    state = client_states.setdefault(sid, _new_client_state())
    
    # 2. Socket Throttling: Implement a processing lock
    if state.get("is_processing", False):
        return
        
    state["is_processing"] = True
    state["frame_count"] += 1
    source_face = source_faces.get(sid) or latest_source_face
    
    if source_face is None:
        # If no source face set, return original frame or error
        # Use 'response' event name for consistency
        await sio.emit('response', data, to=sid)
        state["is_processing"] = False
        if state["frame_count"] % 500 == 0:
            gc.collect()
        return

    try:
        pooled_frame: Optional[np.ndarray] = None
        processed_frame: Optional[np.ndarray] = None
        frame: Optional[np.ndarray] = None

        # Check if data is bytes (binary) or dict (legacy/base64)
        if isinstance(data, dict) and 'image' in data:
             # Fallback for base64 clients
             img_data = base64.b64decode(data['image'].split(',')[1])
             nparr = np.frombuffer(img_data, np.uint8)
        else:
             # Binary path
             nparr = np.frombuffer(data, np.uint8)

        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        
        if frame is None:
            state["is_processing"] = False
            return

        # Copy decoded frame into a reusable pooled buffer.
        pooled_frame = face_processor.acquire_buffer(frame.shape, frame.dtype)
        np.copyto(pooled_frame, frame)

        # §3 – Smart-Switch: on CPU, always skip every 2nd frame to stay smooth.
        # On GPU, frame skipping only activates via the optional thermal guard.
        cpu_skip = (not face_processor.is_gpu) and (state["frame_count"] % 2 == 0)
        thermal_skip = (
            ENABLE_THERMAL_GUARD
            and state["skip_every_second"]
            and state["frame_count"] % 2 == 0
        )

        if cpu_skip or thermal_skip:
            cached = state.get("last_processed_frame")
            if cached is not None:
                await sio.emit('response', {
                    'image': cached,
                    'processing_time': 0,
                    'is_skipped': True
                }, to=sid)
            else:
                await sio.emit('response', {
                    'image': data if isinstance(data, (bytes, bytearray)) else nparr.tobytes(),
                    'processing_time': 0,
                    'is_skipped': True
                }, to=sid)
            
            state["is_processing"] = False
            return

        # Process frame
        processed_frame, exec_time = face_processor.process_frame(pooled_frame, source_face)
        state["latency_ms"].append(exec_time)

        avg_latency = sum(state["latency_ms"]) / len(state["latency_ms"])
        state["skip_every_second"] = ENABLE_THERMAL_GUARD and avg_latency > 40.0

        # Encode back to JPEG binary
        encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), 80]
        _, buffer = cv2.imencode('.jpg', processed_frame, encode_param)
        encoded_bytes = buffer.tobytes()
        state["last_processed_frame"] = encoded_bytes
        
        # Emit with performance telemetry for frontend FPS display
        await sio.emit('response', {
            'image': encoded_bytes,
            'processing_time': exec_time,
            'avg_latency': avg_latency
        }, to=sid)

        if state["frame_count"] % 200 == 0:
            gc.collect()
            
    except HardwareError as e:
        print(f"Hardware Error: {e}")
        await sio.emit('hardware-error', {'message': str(e)}, to=sid)
    except Exception as e:
        print(f"Error processing frame: {e}")
    finally:
        # Release processing lock
        state["is_processing"] = False
        # Return frame buffers to pool even when processing errors occur.
        if 'pooled_frame' in locals() and pooled_frame is not None:
            face_processor.release_buffer(pooled_frame)
        if (
            'processed_frame' in locals()
            and processed_frame is not None
            and processed_frame is not pooled_frame
        ):
            face_processor.release_buffer(processed_frame)

if __name__ == "__main__":
    uvicorn.run(app_sio, host="0.0.0.0", port=8000)
