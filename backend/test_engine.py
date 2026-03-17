import numpy as np
import pytest

from engine import FaceProcessor


# --------------------------------------------------------------------------- #
#  Existing tests (preserved)
# --------------------------------------------------------------------------- #


def test_initialization_no_model():
    """Test that FaceProcessor initializes gracefully without a model."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    assert processor.swapper is None


def test_process_frame_no_source():
    """Test processing without a source face returns original frame."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    frame = np.zeros((480, 640, 3), dtype=np.uint8)
    processed_frame, exec_time = processor.process_frame(frame, None)

    assert np.array_equal(frame, processed_frame)
    assert exec_time == 0


def test_no_face_detected():
    """Handle frames where no face is detected without crashing."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    frame = np.zeros((480, 640, 3), dtype=np.uint8)
    mock_source = {"embedding": np.zeros(512)}
    processed_frame, exec_time = processor.process_frame(frame, mock_source)

    assert np.array_equal(frame, processed_frame)
    assert exec_time >= 0


# --------------------------------------------------------------------------- #
#  GPU provider validation
# --------------------------------------------------------------------------- #


def test_gpu_flag_reflects_providers():
    """is_gpu should be False when use_cuda=False."""
    processor = FaceProcessor(model_path="non_existent_model.onnx", use_cuda=False)
    assert processor.is_gpu is False
    assert "CPUExecutionProvider" in processor.providers


# --------------------------------------------------------------------------- #
#  Smart-Switch det_size
# --------------------------------------------------------------------------- #


def test_det_size_cpu_fallback():
    """CPU mode should use det_size (320, 320)."""
    processor = FaceProcessor(model_path="non_existent_model.onnx", use_cuda=False)
    assert processor.det_size == (320, 320)


def test_det_size_attribute_exists():
    """det_size is always a 2-tuple after init."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    assert isinstance(processor.det_size, tuple)
    assert len(processor.det_size) == 2


# --------------------------------------------------------------------------- #
#  Expression warp (face-region-only)
# --------------------------------------------------------------------------- #


def test_warp_face_region_identity():
    """When src and dst landmarks match, output should be structurally valid."""
    img = np.random.randint(0, 255, (480, 640, 3), dtype=np.uint8)
    # Place landmarks well inside the image.
    pts = np.array(
        [[250 + (i % 10) * 8, 200 + (i // 10) * 6] for i in range(106)],
        dtype=np.float32,
    )
    bbox = (240, 190, 340, 270)
    result = FaceProcessor._warp_face_region(img, pts, pts, bbox)

    assert result.shape == img.shape
    assert result.dtype == img.dtype
    # Pixels well outside the padded bbox (bbox padded by ~10%) must be exact.
    # The padded bbox extends roughly to y=170..290, so y<150 is safe.
    assert np.array_equal(result[:150, :], img[:150, :])


# --------------------------------------------------------------------------- #
#  Blend fallback
# --------------------------------------------------------------------------- #


class _FakeFace:
    def __init__(self, bbox):
        self.bbox = bbox


def test_alpha_blend_produces_valid_output():
    """Alpha blend should produce uint8 image with blended face region."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    original = np.zeros((480, 640, 3), dtype=np.uint8)
    swapped = np.full((480, 640, 3), 200, dtype=np.uint8)
    face = _FakeFace(bbox=[200, 150, 440, 350])
    result = processor._alpha_blend(original, swapped, face)

    assert result.shape == original.shape
    assert result.dtype == np.uint8
    assert not np.array_equal(result, original)


def test_blend_ema_default():
    """Initial state should prefer seamlessClone."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    assert processor._blend_ema_ms == 0.0
    assert processor._use_alpha_blend is False


# --------------------------------------------------------------------------- #
#  Buffer pool — ghosting prevention
# --------------------------------------------------------------------------- #


def test_buffer_acquire_is_zeroed():
    """Acquired buffers must be zeroed to prevent ghosting."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")

    # Acquire, fill with data, release.
    buf = processor.acquire_buffer((480, 640, 3))
    buf[:] = 255
    processor.release_buffer(buf)

    # Re-acquire — should be zeroed despite reuse.
    buf2 = processor.acquire_buffer((480, 640, 3))
    assert np.all(buf2 == 0), "Reused buffer was not zeroed — ghosting risk"


def test_cleanup_resets_source_landmarks():
    """cleanup() must clear cached source landmarks."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    processor._source_landmarks_106 = np.zeros((106, 2))
    processor.cleanup()
    assert processor._source_landmarks_106 is None


# --------------------------------------------------------------------------- #
#  Resizing & Pipeline Sync
# --------------------------------------------------------------------------- #


def test_process_frame_resizing():
    """Verify that process_frame handles resizing correctly."""
    processor = FaceProcessor(model_path="non_existent_model.onnx")
    # Det size is (320, 320) for CPU fallback
    frame = np.zeros((480, 640, 3), dtype=np.uint8)
    mock_source = {"embedding": np.zeros(512)}
    
    # This will trigger the resize logic inside process_frame
    processed_frame, exec_time = processor.process_frame(frame, mock_source)
    
    # The output should still be the original scale (480, 640), but resized internally
    assert processed_frame.shape == frame.shape
