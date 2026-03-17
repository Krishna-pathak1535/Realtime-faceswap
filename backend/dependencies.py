from engine import FaceProcessor

# Create a singleton instance to be shared across modules
# This prevents loading the heavy ONNX models twice into memory
face_processor = FaceProcessor()
