import gc
import os
import sys
import threading
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

# Windows DLL Search Path Injection (MUST HAPPEN BEFORE ORT IMPORT)
if sys.platform == "win32":
    _added = 0
    # Search for nvidia binaries in site-packages
    for _path in sys.path:
        if "site-packages" in _path.lower():
            _nvidia_base = os.path.join(_path, "nvidia")
            if os.path.isdir(_nvidia_base):
                for _root, _dirs, _files in os.walk(_nvidia_base):
                    if "bin" in _dirs:
                        _bin_path = os.path.abspath(os.path.join(_root, "bin"))
                        if os.path.isdir(_bin_path):
                            # Method 1: os.add_dll_directory (Modern Python 3.8+)
                            try:
                                if hasattr(os, "add_dll_directory"):
                                    os.add_dll_directory(_bin_path)
                                    _added += 1
                            except Exception: pass
                            
                            # Method 2: os.environ["PATH"] (Legacy/Some ORT versions)
                            if _bin_path not in os.environ["PATH"]:
                                os.environ["PATH"] = _bin_path + os.pathsep + os.environ["PATH"]
                                
    # Also add standard CUDA_PATH if present
    if "CUDA_PATH" in os.environ:
        _cuda_bin = os.path.join(os.environ["CUDA_PATH"], "bin")
        if os.path.isdir(_cuda_bin):
            try:
                if hasattr(os, "add_dll_directory"):
                    os.add_dll_directory(_cuda_bin)
            except Exception: pass
            if _cuda_bin not in os.environ["PATH"]:
                os.environ["PATH"] = _cuda_bin + os.pathsep + os.environ["PATH"]

    if _added > 0:
        print(f"[FaceProcessor] Injected {_added} NVIDIA DLL directories into search path and PATH.")

import cv2
import insightface
import numpy as np
import onnxruntime as ort
from insightface.app import FaceAnalysis
from scipy.spatial import Delaunay


class HardwareError(Exception):
    """Raised when a mid-stream CUDA/GPU error occurs."""
    pass


class FaceProcessor:
    """
    Handles face detection, swapping, expression warping, and adaptive
    blending using InsightFace and ONNX Runtime.
    """

    # ------------------------------------------------------------------ #
    #  Initialisation
    # ------------------------------------------------------------------ #

    def __init__(self, model_path: Optional[str] = None, use_cuda: bool = True):
        self.use_cuda = use_cuda
        self.model_path = model_path

        # Active providers resolved during runtime initialization.
        self.providers: List[str] = ["CPUExecutionProvider"]
        self.is_gpu: bool = False
        self.det_size: Tuple[int, int] = (320, 320)

        # Object pool for reusable frame buffers keyed by (shape, dtype).
        self.pool_lock = threading.Lock()
        self.max_pool_per_shape = 6
        self.frame_pool: Dict[Tuple[Tuple[int, ...], str], list] = {}

        # Adaptive blending state  (Latency Audit)
        self._blend_ema_ms: float = 0.0
        self._use_alpha_blend: bool = False
        self._BLEND_THRESHOLD_MS: float = 30.0
        self._BLEND_EMA_ALPHA: float = 0.3

        # Cached source landmarks for expression warping (set via get_face).
        self._source_landmarks_106: Optional[np.ndarray] = None

        import warnings
        warnings.filterwarnings("ignore", category=FutureWarning)

        self.app: Optional[FaceAnalysis] = None
        self.swapper: Optional[Any] = None
        self._initialize_models()


    # ------------------------------------------------------------------ #
    #  Model / Provider helpers
    # ------------------------------------------------------------------ #

    def _resolve_model_path(self) -> str:
        if self.model_path:
            return self.model_path
        base_dir = os.path.dirname(os.path.abspath(__file__))
        return os.path.join(base_dir, "models", "inswapper_128.onnx")

    def _available_providers(self) -> List[str]:
        try:
            providers = ort.get_available_providers()
            return providers if providers else ["CPUExecutionProvider"]
        except Exception as exc:
            print(f"Warning: unable to query ONNX providers: {exc}")
            return ["CPUExecutionProvider"]

    def _provider_sequences(self) -> List[List[str]]:
        available = set(self._available_providers())
        candidates: List[str] = []

        if self.use_cuda and "CUDAExecutionProvider" in available:
            candidates.append("CUDAExecutionProvider")

        enable_dml = os.getenv("ENABLE_DML_PROVIDER", "0") == "1"
        if enable_dml and "DmlExecutionProvider" in available:
            candidates.append("DmlExecutionProvider")

        if "CPUExecutionProvider" in available:
            candidates.append("CPUExecutionProvider")
        if not candidates:
            candidates = ["CPUExecutionProvider"]

        sequences: List[List[str]] = []
        if candidates[0] != "CPUExecutionProvider":
            sequences.append(candidates)
            for provider in candidates:
                if provider != "CPUExecutionProvider":
                    sequences.append([provider, "CPUExecutionProvider"])
        sequences.append(["CPUExecutionProvider"])

        deduped: List[List[str]] = []
        seen: set = set()
        for seq in sequences:
            key = tuple(seq)
            if key not in seen:
                seen.add(key)
                deduped.append(seq)
        return deduped

    def _build_session_options(self) -> ort.SessionOptions:
        """Build optimized ONNX session options for maximum GPU throughput."""
        opts = ort.SessionOptions()
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        opts.enable_mem_pattern = True
        opts.enable_cpu_mem_arena = True
        # Reduce inter/intra parallelism overhead on GPU path.
        if self.is_gpu:
            opts.intra_op_num_threads = 1
            opts.inter_op_num_threads = 1
        return opts

    def _initialize_models(self) -> None:
        """(Re)initialize heavy model objects with robust provider fallback."""
        if self.app is not None:
            return

        model_path = self._resolve_model_path()
        last_error: Optional[Exception] = None

        for provider_seq in self._provider_sequences():
            try:
                has_gpu = any(p != "CPUExecutionProvider" for p in provider_seq)
                
                # Sync: Auto-switch det_size based on hardware capabilities and declare early
                det_size = (640, 640) if has_gpu else (320, 320)
                
                if has_gpu:
                    print(f"[SYSTEM] High-speed {provider_seq[0]} detected. Using 640x640 detection.")
                else:
                    print("[SYSTEM] CPU fallback mode. Using 320x320 for real-time speed.")

                app = FaceAnalysis(name="buffalo_l", providers=provider_seq)
                app.prepare(ctx_id=0 if has_gpu else -1, det_size=det_size)

                swapper = None
                if os.path.exists(model_path):
                    swapper = insightface.model_zoo.get_model(
                        model_path,
                        providers=provider_seq,
                    )
                
                self.app = app
                self.swapper = swapper
                self.providers = provider_seq
                self.is_gpu = has_gpu
                self.det_size = det_size

                # ----- Synchronous Health Check -----
                if has_gpu:
                    try:
                        print("Running GPU Health Check (Dummy Inference)...")
                        dummy_img = np.zeros((640, 640, 3), dtype=np.uint8)
                        _ = self.app.get(dummy_img)
                        print("✅ GPU Health Check Passed.")
                    except Exception as hexc:
                        print(f"❌ GPU Health Check Failed: {hexc}. Forcing CPU fallback.")
                        raise hexc

                print(
                    f"FaceProcessor initialized | providers: {provider_seq} "
                    f"| det_size: {det_size} | GPU: {has_gpu}"
                )
                return
            except Exception as exc:
                last_error = exc
                error_text = str(exc)
                if "126" in error_text or "DLL" in error_text or has_gpu:
                    print(f"[SYSTEM] CUDA initialization failed: {exc}. Fallback to CPU mode.")
                else:
                    print(f"Provider initialization failed for {provider_seq}: {exc}")

        self.app = None
        self.swapper = None
        self.providers = ["CPUExecutionProvider"]
        self.is_gpu = False
        self.det_size = (320, 320)

        if last_error is not None:
            print(f"Error: failed to initialize face processor: {last_error}")

        if self.use_cuda:
            msg = (
                "\n\033[1;33m========================================\n"
                "  WARNING: CUDA WAS REQUESTED BUT IS NOT AVAILABLE\n"
                "  The backend will run on CPU (significantly slower)\n"
                "  Run `python check_gpu.py` for diagnostics.\n"
                "========================================\033[0m\n"
            )
            print(msg, file=sys.stderr)

    # ------------------------------------------------------------------ #
    #  Buffer pool
    # ------------------------------------------------------------------ #

    def acquire_buffer(
        self,
        shape: Sequence[int],
        dtype: np.dtype[Any] = np.uint8,
    ) -> np.ndarray:
        """Return a reusable frame buffer, zeroed to prevent ghosting."""
        key = (tuple(shape), np.dtype(dtype).str)
        with self.pool_lock:
            bucket = self.frame_pool.get(key)
            if bucket:
                buf = bucket.pop()
                buf.fill(0)  # Prevent ghosting from previous frames
                return buf
        return np.zeros(shape, dtype=dtype)

    def release_buffer(self, buffer: Optional[np.ndarray]) -> None:
        if buffer is None:
            return
        key = (tuple(buffer.shape), buffer.dtype.str)
        with self.pool_lock:
            bucket = self.frame_pool.setdefault(key, [])
            if len(bucket) < self.max_pool_per_shape:
                bucket.append(buffer)

    def cleanup(self) -> None:
        """Explicitly release model references, pooled buffers, and cached state."""
        self.app = None
        self.swapper = None
        self._source_landmarks_106 = None
        with self.pool_lock:
            self.frame_pool.clear()
        gc.collect()

    # ------------------------------------------------------------------ #
    #  Expression Fidelity: face-region-only landmark warp
    # ------------------------------------------------------------------ #

    @staticmethod
    def _extract_landmarks_106(face: Any) -> Optional[np.ndarray]:
        """Extract 2D-106 landmarks from a face object (buffalo_l model)."""
        lmk = getattr(face, "landmark_2d_106", None)
        if lmk is not None and len(lmk) >= 106:
            return np.array(lmk[:106], dtype=np.float32)
        return None

    @staticmethod
    def _warp_face_region(
        frame: np.ndarray,
        src_lmk: np.ndarray,
        dst_lmk: np.ndarray,
        bbox: Tuple[int, int, int, int],
    ) -> np.ndarray:
        """Apply piecewise-affine warp ONLY within the face bounding box.

        Uses Delaunay triangulation computed once on the source landmark
        positions, then maps each triangle to the corresponding destination
        triangle.  This avoids corrupting pixels outside the face region.

        Args:
            frame:    The full image to warp from.
            src_lmk:  Source (swapped) landmarks (N, 2) in frame coordinates.
            dst_lmk:  Destination (target expression) landmarks (N, 2).
            bbox:     (x1, y1, x2, y2) bounding box of the face region.
        """
        x1, y1, x2, y2 = bbox
        # Pad bbox slightly for smoother edges.
        h, w = frame.shape[:2]
        pad = int(max(x2 - x1, y2 - y1) * 0.1)
        x1 = max(x1 - pad, 0)
        y1 = max(y1 - pad, 0)
        x2 = min(x2 + pad, w)
        y2 = min(y2 + pad, h)
        rw, rh = x2 - x1, y2 - y1
        if rw <= 0 or rh <= 0:
            return frame

        # Shift landmarks into local bbox coordinates.
        offset = np.array([x1, y1], dtype=np.float32)
        src_local = src_lmk - offset
        dst_local = dst_lmk - offset

        # Clamp to bbox.
        src_local[:, 0] = np.clip(src_local[:, 0], 0, rw - 1)
        src_local[:, 1] = np.clip(src_local[:, 1], 0, rh - 1)
        dst_local[:, 0] = np.clip(dst_local[:, 0], 0, rw - 1)
        dst_local[:, 1] = np.clip(dst_local[:, 1], 0, rh - 1)

        # Remove corner anchoring. Corner anchors cause the skin to stretch 
        # unnaturally to the bounding box if the face moves, creating "paper plane"
        # artifacts. We only want to triangulate the actual face landmarks.
        src_pts = src_local
        dst_pts = dst_local

        # Triangulate on the SOURCE points (computed once per source upload).
        try:
            tri = Delaunay(src_pts)
        except Exception:
            return frame  # degenerate geometry, skip warp

        # Extract the face region crop from the frame.
        crop = frame[y1:y2, x1:x2].copy()
        out = crop.copy()

        for simplex in tri.simplices:
            s_tri = src_pts[simplex].astype(np.float32)
            d_tri = dst_pts[simplex].astype(np.float32)

            # Bounding rect in destination space.
            r = cv2.boundingRect(d_tri.astype(np.int32))
            
            # Avoid degenerate (empty/flat) triangles
            if r[2] <= 1 or r[3] <= 1:
                continue

            # Check if all points are collinear
            area = 0.5 * abs(
                d_tri[0, 0] * (d_tri[1, 1] - d_tri[2, 1]) +
                d_tri[1, 0] * (d_tri[2, 1] - d_tri[0, 1]) +
                d_tri[2, 0] * (d_tri[0, 1] - d_tri[1, 1])
            )
            if area < 1.0:
                continue

            d_tri_rect = d_tri - np.array([r[0], r[1]], dtype=np.float32)

            # Affine: destination-local -> source for pixel sampling.
            warp_mat = cv2.getAffineTransform(
                d_tri_rect[:3].astype(np.float32),
                s_tri[:3].astype(np.float32),
            )
            patch = cv2.warpAffine(
                crop, warp_mat, (r[2], r[3]),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REPLICATE,
            )

            mask = np.zeros((r[3], r[2]), dtype=np.uint8)
            cv2.fillConvexPoly(mask, d_tri_rect.astype(np.int32), 255)

            roi = out[r[1]: r[1] + r[3], r[0]: r[0] + r[2]]
            m = mask > 0
            roi[m] = patch[m]

        # Write warped region back.
        result = frame.copy()
        result[y1:y2, x1:x2] = out
        return result

    def _apply_expression_warp(
        self,
        frame: np.ndarray,
        target_face: Any,
        source_face: Any,
    ) -> np.ndarray:
        """Warp the swapped face region to match the target's expression.

        Uses landmarks already present on target_face (live detection) and
        source_face (template upload).  NO second detection pass required.
        """
        target_lmk = self._extract_landmarks_106(target_face)
        source_lmk = self._extract_landmarks_106(source_face)

        if target_lmk is None or source_lmk is None:
            return frame
        if len(target_lmk) != len(source_lmk):
            return frame

        bbox = getattr(target_face, "bbox", None)
        if bbox is None:
            return frame

        x1, y1, x2, y2 = [int(v) for v in bbox]

        try:
            return self._warp_face_region(
                frame,
                src_lmk=source_lmk,
                dst_lmk=target_lmk,
                bbox=(x1, y1, x2, y2),
            )
        except Exception as exc:
            print(f"Expression warp failed (safe fallback): {exc}")
            return frame

    # ------------------------------------------------------------------ #
    #  Adaptive blending (seamlessClone vs. feathered alpha)
    # ------------------------------------------------------------------ #

    def _create_feathered_mask(
        self, face: Any, shape: Tuple[int, ...],
    ) -> np.ndarray:
        """Create a soft elliptical mask centred on *face* for alpha blending."""
        h, w = shape[:2]
        mask = np.zeros((h, w), dtype=np.float32)
        bbox = getattr(face, "bbox", None)
        if bbox is None:
            return mask

        x1, y1, x2, y2 = [int(v) for v in bbox]
        cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
        rw = max((x2 - x1) // 2, 1)
        rh = max((y2 - y1) // 2, 1)

        cv2.ellipse(mask, (cx, cy), (rw, rh), 0, 0, 360, 1.0, -1)
        ksize = max(rw, rh) // 2
        ksize = ksize + 1 if ksize % 2 == 0 else ksize
        ksize = max(ksize, 3)
        mask = cv2.GaussianBlur(mask, (ksize, ksize), 0)
        return mask

    def _blend_face(
        self,
        original: np.ndarray,
        swapped: np.ndarray,
        face: Any,
    ) -> np.ndarray:
        """Blend swapped face onto original.

        Primary:  cv2.seamlessClone  (Poisson, high quality)
        Fallback: feathered alpha     (if Poisson EMA > 30 ms)
        """
        if self._use_alpha_blend:
            return self._alpha_blend(original, swapped, face)

        t0 = time.time()
        try:
            bbox = getattr(face, "bbox", None)
            if bbox is None:
                return swapped

            x1, y1, x2, y2 = [int(v) for v in bbox]
            cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
            h, w = original.shape[:2]
            mask = np.zeros((h, w), dtype=np.uint8)
            rw = max((x2 - x1) // 2, 1)
            rh = max((y2 - y1) // 2, 1)
            cv2.ellipse(mask, (cx, cy), (rw, rh), 0, 0, 360, 255, -1)

            result = cv2.seamlessClone(
                swapped, original, mask, (cx, cy), cv2.NORMAL_CLONE
            )
        except Exception:
            result = swapped

        elapsed_ms = (time.time() - t0) * 1000
        if self._blend_ema_ms == 0:
            self._blend_ema_ms = elapsed_ms
        else:
            self._blend_ema_ms = (
                self._BLEND_EMA_ALPHA * elapsed_ms
                + (1 - self._BLEND_EMA_ALPHA) * self._blend_ema_ms
            )

        if self._blend_ema_ms > self._BLEND_THRESHOLD_MS:
            print(
                f"[Latency] Blend EMA {self._blend_ema_ms:.1f}ms > "
                f"{self._BLEND_THRESHOLD_MS}ms -- switching to alpha blend"
            )
            self._use_alpha_blend = True

        return result

    def _alpha_blend(
        self,
        original: np.ndarray,
        swapped: np.ndarray,
        face: Any,
    ) -> np.ndarray:
        """Feathered alpha blend (fast fallback)."""
        mask = self._create_feathered_mask(face, original.shape)
        mask_3ch = mask[:, :, np.newaxis]
        blended = (
            swapped.astype(np.float32) * mask_3ch
            + original.astype(np.float32) * (1.0 - mask_3ch)
        )
        return blended.astype(np.uint8)

    # ------------------------------------------------------------------ #
    #  Face detection / processing
    # ------------------------------------------------------------------ #

    def get_face(self, image_data: np.ndarray) -> Optional[Any]:
        """Detect the first face and cache its 106-point landmarks."""
        self._initialize_models()
        if self.app is None:
            return None
        try:
            faces = self.app.get(image_data)
            if faces:
                face = faces[0]
                # Cache source landmarks for expression warping.
                self._source_landmarks_106 = self._extract_landmarks_106(face)
                return face
            return None
        except Exception as exc:
            print(f"Error detecting source face: {exc}")
            return None

    def process_frame(
        self,
        target_frame: np.ndarray,
        source_face: Optional[Any],
    ) -> Tuple[np.ndarray, float]:
        """Swap source face onto targets, warp expression, blend adaptively.

        Pipeline (single detection pass):
          1. Detect target faces                          (~15-20 ms GPU)
          2. Swap via inswapper with paste_back=False      (~8 ms GPU)
          3. Region-only expression warp using EXISTING lmk (~3 ms)
          4. Adaptive blend (seamlessClone / alpha)         (~5-30 ms)

        No second detection pass is performed.
        """
        self._initialize_models()

        if self.app is None or self.swapper is None or source_face is None:
            return target_frame, 0

        start_time = time.time()

        # ----- Step 1: Explicit Resizing & Single face detection -----
        try:
            # Sync: Resize incoming frames to (640, 640) for consistent detection
            h, w = target_frame.shape[:2]
            if h != self.det_size[1] or w != self.det_size[0]:
                detection_frame = cv2.resize(target_frame, self.det_size)
            else:
                detection_frame = target_frame

            try:
                target_faces = self.app.get(detection_frame)
            except Exception as exc:
                exc_str = str(exc).lower()
                if "cuda" in exc_str or "invalid handle" in exc_str or "failed" in exc_str:
                    print(f"CUDA Error during detection: {exc}. Hot-switching to CPU.")
                    self.is_gpu = False
                    self.det_size = (320, 320)
                    try:
                        self.app = FaceAnalysis(name="buffalo_l", providers=["CPUExecutionProvider"])
                        self.app.prepare(ctx_id=-1, det_size=self.det_size)
                        target_faces = self.app.get(detection_frame)
                    except Exception as fallback_exc:
                        raise HardwareError(f"Critical detection failure: {fallback_exc}")
                else:
                    raise exc

            # Map detection back to original frame scale if resized
            if h != self.det_size[1] or w != self.det_size[0]:
                scale_x = w / self.det_size[0]
                scale_y = h / self.det_size[1]
                for face in target_faces:
                    face.bbox = face.bbox * [scale_x, scale_y, scale_x, scale_y]
                    if hasattr(face, 'landmark_2d_106') and face.landmark_2d_106 is not None:
                        face.landmark_2d_106 = face.landmark_2d_106 * [scale_x, scale_y]

        except Exception as exc:
            print(f"Error detecting faces in frame: {exc}")
            return target_frame, 0

        if not target_faces:
            return target_frame, (time.time() - start_time) * 1000

        # Acquire a CLEAN buffer (zeroed to prevent ghosting).
        res = self.acquire_buffer(target_frame.shape, target_frame.dtype)
        np.copyto(res, target_frame)

        try:
            for face in target_faces:
                # ----- Step 2: Face swap (inswapper handles paste-back) -----
                # The model *inherently* preserves the live face's expressions, so
                # we don't need a secondary 2D warp (which causes the "paper plane" glitches).
                try:
                    res = self.swapper.get(res, face, source_face, paste_back=True)
                except Exception as exc:
                    exc_str = str(exc).lower()
                    if "cuda" in exc_str or "invalid handle" in exc_str or "failed" in exc_str:
                        print(f"CRITICAL: GPU Watchdog triggered during swap: {exc}")
                        raise HardwareError(f"GPU failure: {exc}")
                    else:
                        raise exc

        except HardwareError:
            self.release_buffer(res)
            raise
        except Exception as exc:
            self.release_buffer(res)
            print(f"Error during face swap: {exc}")
            return target_frame, 0

        execution_time = (time.time() - start_time) * 1000
        return res, execution_time
