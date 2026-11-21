# Gesture classifier API

Serves the fine-tuned ConvNeXt V2-tiny (`checkpoints/convnext/best`). The model file is not in git: get it with `python huggingface/download_model.py` (published at https://huggingface.co/smrzn/gesture-music-convnextv2-tiny).

## Run (from the repo root)
```
source .venv/bin/activate
pip install -r requirements.txt
uvicorn api.main:app --host 127.0.0.1 --port 8000
```
Options (environment variables): `GESTURE_MODEL_DIR` to use another checkpoint, `GESTURE_DEVICE` to force `cpu`, `mps`, or `cuda` (default: best available).

## Endpoints
- `GET /health` returns the model, device and label list.
- `POST /predict` takes 1 to 4 image files in the multipart field `files`. Each should be a **square crop around the hand with about 25% margin** (like the training crops). Returns:
```json
{"results": [{"label": "fist", "confidence": 0.97,
              "top3": [{"label": "fist", "confidence": 0.97}, ...]}],
 "latency_ms": 18.0, "device": "mps"}
```
The crops are classified in one batch, so two hands cost little more than one.

Try it: `curl -F "files=@crop.jpg" http://127.0.0.1:8000/predict`

## Using the result
Ignore predictions below `min_confidence` (0.5, set in `configs/sound_map.json`) and require the same label for several frames before changing the sound.

## Measured on a MacBook (Apple GPU, model time only)
1 crop 18 ms, 2 crops 30 ms.
Smoke test on 180 held-out test photos cropped with MediaPipe: 85.6% correct overall; with confidence >= 0.5, 87% of predictions are kept and 98.1% of those are correct (small sample).
