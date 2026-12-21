"""Retrace E4 prediction API for a Hugging Face Gradio Space."""

import base64
import binascii
import os
from io import BytesIO
from pathlib import Path

import spaces  # Initialize ZeroGPU before importing torch.

# isort: split
import gradio as gr
import numpy as np
import torch

ROOT = Path(__file__).resolve().parent
# The Space ZIP places the model and inference module beside app.py.
if (ROOT / "inference.py").is_file() and (ROOT / "retrace-e4.pt2").is_file():
    from inference import MAX_BYTES, InvalidImage, forward, load_model, segment

    MODEL_PATH = ROOT / "retrace-e4.pt2"
else:
    from backend.inference import MAX_BYTES, InvalidImage, forward, load_model, segment

    MODEL_PATH = ROOT.parent / "models" / "retrace-e4.pt2"

MODEL, METADATA = load_model(MODEL_PATH)
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
MODEL.to(DEVICE)
server = gr.Server(title="Retrace")


@server.get("/")
@server.get("/api/health")
def health():
    return {
        "ready": True,
        "model": METADATA["arm"],
        "device": DEVICE,
        "transport": "gradio",
    }


@spaces.GPU(duration=15)
def gpu_forward(tensor: torch.Tensor) -> tuple[np.ndarray, float]:
    return forward(MODEL, tensor)


def decode_image(encoded: str) -> BytesIO:
    if not isinstance(encoded, str) or len(encoded) > 4 * ((MAX_BYTES + 2) // 3):
        raise InvalidImage("Gunakan satu file gambar hingga 20 MB.")
    try:
        data = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidImage("Data gambar tidak valid.") from exc
    if len(data) > MAX_BYTES:
        raise InvalidImage("Ukuran file maksimal 20 MB.")
    return BytesIO(data)


@server.api(name="predict", concurrency_limit=1)
def predict(image: str) -> dict:
    """Segment one base64-encoded PNG, JPEG or WebP without a data URL prefix."""
    try:
        return segment(decode_image(image), gpu_forward, METADATA)
    except InvalidImage as exc:
        raise gr.Error(str(exc), print_exception=False) from exc
    except spaces.zero.ZeroGPUQuotaExceeded as exc:
        raise gr.Error("Kuota GPU habis. Coba lagi nanti.") from exc
    except spaces.zero.ZeroGPUQueueTimeout as exc:
        raise gr.Error("Antrean GPU penuh. Coba lagi sebentar.") from exc


if __name__ == "__main__":
    server.launch(
        server_name="0.0.0.0" if os.getenv("SPACE_ID") else None,
        ssr_mode=False,
        share=False,
        enable_monitoring=False,
    )
