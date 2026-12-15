---
title: Retrace
emoji: 👁️
colorFrom: green
colorTo: blue
sdk: gradio
sdk_version: 6.33.0
python_version: "3.12"
app_file: app.py
pinned: false
tags:
  - image-segmentation
  - pytorch
  - zerogpu
---

# Retrace E4 API

Retrace segments retinal blood vessels in fundus photographs. Use only public or
de-identified examples you have permission to upload. Images are processed on
the Space. This university demo is for research only and cannot diagnose disease.

## API

- `GET /` and `GET /api/health` return the model name, device and readiness.
- `POST /gradio_api/call/predict` accepts `{"data":["BASE64_IMAGE_BYTES"]}`.
  Encode one PNG, JPEG or WebP without a data URL prefix. Limits are 20 MiB
  and 24 megapixels. The response contains an `event_id`.
- `GET /gradio_api/call/predict/{event_id}` streams server-sent events. Read
  the first item in the `complete` event's JSON array for the binary PNG data
  URL in `mask`, `model`, `inference_time` in seconds and `vessel_coverage`
  as a fraction of the retinal field. Handle the `error` event on failure.

The Space runs queued inference on ZeroGPU. Availability depends on quota.
Use the Space's direct HTTPS origin for all three requests from Vercel.

## Model

E4 combines a U-Net, BiFPN and attention gates. It was trained with BCE, Dice
and clDice losses. The saved checkpoint scored mean Dice 0.8018 and thin-vessel
centerline recall 0.3979 on 199 held-out FIVES images. Eleven images had Dice
below 0.50. Other cameras, datasets and resolutions have not been validated.
