import csv
from contextlib import asynccontextmanager
from functools import partial
from pathlib import Path
from threading import Lock

from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .inference import MAX_BYTES, InvalidImage, forward, load_model, segment

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "models"
RESULTS = ROOT / "training" / "results"


class Prediction(BaseModel):
    model: str
    mask: str = Field(
        description="Binary PNG data URL in the oriented upload dimensions"
    )
    vessel_coverage: float = Field(
        ge=0,
        le=1,
        description="Vessel fraction of the retinal field at model resolution",
    )
    inference_time: float = Field(ge=0, description="CPU model inference in seconds")


def test_metrics(arm: str):
    path = RESULTS / "evaluation" / "arm_means.csv"
    if not path.is_file():
        return None
    with path.open(newline="") as file:
        row = next(row for row in csv.DictReader(file) if row["arm"] == arm)
    return {
        key: int(value) if key in {"images", "thin_excluded"} else float(value)
        for key, value in row.items()
        if key != "arm"
    }


@asynccontextmanager
async def lifespan(app: FastAPI):
    model, metadata = load_model(MODELS / "retrace-e4.pt2")
    app.state.infer = partial(forward, model)
    app.state.metadata = metadata
    app.state.metrics = test_metrics(metadata["arm"])
    app.state.busy = Lock()
    yield


app = FastAPI(title="Retrace vessel segmentation", lifespan=lifespan)


@app.get("/api/health")
async def health(request: Request):
    return {"status": "ok", "model": request.app.state.metadata["arm"], "ready": True}


@app.get("/api/model")
async def model_info(request: Request):
    state = request.app.state
    return {**state.metadata, "dataset": "FIVES", "test_metrics": state.metrics}


@app.post("/api/predict", response_model=Prediction)
def predict(request: Request, image: UploadFile):
    """Segment a single PNG, JPEG, or WebP fundus photo up to 20 MiB and 24 MP."""
    if image.size is None or image.size > MAX_BYTES:
        raise HTTPException(413, "Ukuran file maksimal 20 MB.")
    state = request.app.state
    # A full-resolution forward pass needs several GB of working memory.
    if not state.busy.acquire(blocking=False):
        raise HTTPException(
            503, "Model sedang memproses foto lain. Coba lagi sebentar."
        )
    try:
        return segment(image.file, state.infer, state.metadata)
    except InvalidImage as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        state.busy.release()


app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True))
