import base64
import json
from collections.abc import Callable
from pathlib import Path
from time import perf_counter
from typing import BinaryIO

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps
from scipy.ndimage import binary_fill_holes

MAX_BYTES = 20 * 1024 * 1024
MAX_PIXELS = 24_000_000


class InvalidImage(ValueError):
    pass


def load_model(path: Path):
    cv2.setNumThreads(1)
    torch.set_num_threads(min(2, torch.get_num_threads()))
    extra = {"retrace.json": ""}
    program = torch.export.load(path, extra_files=extra)
    return program.module(), json.loads(extra["retrace.json"])


def read_image(file: BinaryIO):
    try:
        with Image.open(file, formats=("PNG", "JPEG", "WEBP")) as image:
            if image.width * image.height > MAX_PIXELS:
                raise InvalidImage("Resolusi terlalu besar. Maksimal 24 megapiksel.")
            if getattr(image, "is_animated", False):
                raise InvalidImage("Gunakan satu foto, bukan gambar animasi.")
            return ImageOps.exif_transpose(image).convert("RGB")
    except InvalidImage:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise InvalidImage(
            "Gambar tidak bisa dibaca. Gunakan PNG, JPG, atau WebP."
        ) from exc


def fit_image(image: Image.Image, size: tuple[int, int]):
    # Preserve the aspect ratio and remember the unpadded area for the output mask.
    scale = min(size[0] / image.width, size[1] / image.height)
    width, height = (max(1, round(side * scale)) for side in image.size)
    left, top = (size[0] - width) // 2, (size[1] - height) // 2
    canvas = Image.new("RGB", size)
    canvas.paste(image.resize((width, height), Image.Resampling.LANCZOS), (left, top))
    return np.asarray(canvas), (left, top, left + width, top + height)


def retinal_fov(rgb: np.ndarray, dark_max: int):
    dark = cv2.inRange(rgb, (0, 0, 0), (dark_max,) * 3)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(
        cv2.bitwise_not(dark), connectivity=8
    )
    if count == 1:
        raise InvalidImage("Area retina tidak ditemukan. Coba foto fundus lain.")
    largest = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    return binary_fill_holes(labels == largest)


def preprocess(rgb: np.ndarray, metadata: dict):
    config = metadata["preprocessing"]
    fov = retinal_fov(rgb, config["FOV_DARK_MAX"])
    gray = rgb @ np.array(metadata["rgb_to_gray"], dtype=np.float32)
    z_scores = (gray - gray.mean()) / max(float(gray.std()), 1e-6)
    limit = config["Z_SCORE_LIMIT"]
    pixels = np.rint((z_scores.clip(-limit, limit) + limit) * (255 / (2 * limit)))
    clahe = cv2.createCLAHE(
        clipLimit=config["CLAHE_CLIP_LIMIT"],
        tileGridSize=tuple(config["CLAHE_GRID_SIZE"]),
    )
    equalized = clahe.apply(pixels.astype(np.uint8)).astype(np.float32) / 255
    enhanced = equalized ** (1 / config["GAMMA"])
    return torch.from_numpy(enhanced)[None, None], fov


def encode_mask(mask: np.ndarray, box: tuple, size: tuple[int, int]):
    image = Image.fromarray(mask.astype(np.uint8) * 255).crop(box)
    restored = image.resize(size, Image.Resampling.NEAREST)
    ok, png = cv2.imencode(".png", np.asarray(restored))
    if not ok:
        raise RuntimeError("PNG encoding failed")
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


@torch.inference_mode()
def forward(model: torch.nn.Module, tensor: torch.Tensor) -> tuple[np.ndarray, float]:
    started = perf_counter()
    device = next(model.parameters()).device
    probability = model(tensor.to(device)).sigmoid()[0, 0].cpu().numpy()
    return probability, perf_counter() - started


def segment(
    file: BinaryIO,
    infer: Callable[[torch.Tensor], tuple[np.ndarray, float]],
    metadata: dict,
):
    image = read_image(file)
    config = metadata["preprocessing"]
    rgb, box = fit_image(image, tuple(config["NATIVE_SIZE"]))
    tensor, fov = preprocess(rgb, metadata)
    probability, elapsed = infer(tensor)
    if not np.isfinite(probability).all():
        raise RuntimeError("Non-finite model output")
    mask = (probability >= config["THRESHOLD"]) & fov
    return {
        "model": metadata["arm"],
        "mask": encode_mask(mask, box, image.size),
        "vessel_coverage": float(mask.sum() / fov.sum()),
        "inference_time": round(elapsed, 3),
    }
