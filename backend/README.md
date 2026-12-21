# Retrace local inference

Run these commands from the repository root in a Python virtual environment. The tested environment used Python 3.14 on Ubuntu x86-64 with CPU PyTorch.

```sh
uv pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open [Retrace](http://127.0.0.1:8000/) or the [interactive API docs](http://127.0.0.1:8000/docs). FastAPI serves the frontend and loads the E4 export once at startup. Keep one worker on a small CPU server. Concurrent predictions receive HTTP 503 while the model is busy.

- `GET /api/health` reports the loaded model and readiness.
- `GET /api/model` returns export metadata and, when present locally, mean FIVES test metrics from `training/results/evaluation/arm_means.csv`.
- `POST /api/predict` accepts one multipart field named `image`. Use PNG, JPEG or WebP up to 20 MiB and 24 megapixels.

```sh
curl -F image=@fundus.png http://127.0.0.1:8000/api/predict
```

The response includes the model ID, a binary PNG data URL in `mask`, CPU inference seconds in `inference_time`, and a fraction in `vessel_coverage`. Coverage counts predicted vessel pixels divided by retinal field pixels at model resolution. Measuring accuracy for a new image requires an annotated reference mask.

Retrace corrects EXIF orientation and fits the photo into 2048 × 2048 with black padding. It uses the preprocessing settings in `models/retrace-e4.pt2`, removes padding and restores the mask to the oriented photo dimensions. Evaluation used native FIVES images. Other image sources and resolutions have not been validated.

To check the integration with a local FIVES copy, upload `training/dataset/FIVES/test/images/68_D.png`. Expect 9.75% coverage and compare the downloaded pixels with `training/results/predictions/68_D-E4-mask.png`. The dataset and training notebook are optional for serving predictions.

This local research tool segments vessels only. It does not classify disease.
