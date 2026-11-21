"""Gesture classifier service.

Run from the repo root:
    uvicorn api.main:app --host 127.0.0.1 --port 8000

POST /predict   multipart form, one or more image files in the field "files"
                (each a hand crop: a square around the hand with ~25% margin).
                Returns a label + confidence for each crop, classified in one batch.
GET  /health    model name, device, label list.

The built demo page (web/dist) is served at / and configs/ at /configs: open http://127.0.0.1:8000/
For development use `npm run dev` in web/ (http://localhost:5173/), which forwards API calls here.
"""
import io
import os
import time
from pathlib import Path

import torch
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from torchvision import transforms as T
from transformers import AutoImageProcessor, AutoModelForImageClassification

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = Path(os.environ.get("GESTURE_MODEL_DIR", ROOT / "checkpoints" / "convnext" / "best"))
MAX_CROPS = 4
MAX_BYTES = 5 * 1024 * 1024

device = os.environ.get("GESTURE_DEVICE") or ("cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu"))
processor = AutoImageProcessor.from_pretrained(MODEL_DIR)
model = AutoModelForImageClassification.from_pretrained(MODEL_DIR).to(device).eval()
labels = [model.config.id2label[i] for i in range(model.config.num_labels)]

# Same preprocessing as training/evaluation: crops were saved at 256x256, then resized to 224 and normalised.
transform = T.Compose([
    T.Resize((224, 224)),
    T.ToTensor(),
    T.Normalize(mean=processor.image_mean, std=processor.image_std),
])


def prepare(img: Image.Image) -> torch.Tensor:
    return transform(img.convert("RGB").resize((256, 256)))


@torch.inference_mode()
def classify(batch: torch.Tensor):
    probs = model(pixel_values=batch.to(device)).logits.softmax(-1).cpu()
    out = []
    for p in probs:
        top = p.topk(3)
        out.append({
            "label": labels[int(top.indices[0])],
            "confidence": round(float(top.values[0]), 4),
            "top3": [{"label": labels[int(i)], "confidence": round(float(v), 4)} for v, i in zip(top.values, top.indices)],
        })
    return out


# warm-up for every batch size we accept, so the first real request is not slow
for _n in range(1, MAX_CROPS + 1):
    classify(torch.zeros(_n, 3, 224, 224))

app = FastAPI(title="Gesture Music classifier")
# Development: the demo page runs on another local port. Tighten this if you ever deploy it.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/health")
def health():
    return {"status": "ok", "model": str(MODEL_DIR.relative_to(ROOT)) if MODEL_DIR.is_relative_to(ROOT) else str(MODEL_DIR),
            "device": device, "labels": labels}


@app.post("/predict")
async def predict(files: list[UploadFile] = File(...)):
    if not 1 <= len(files) <= MAX_CROPS:
        raise HTTPException(400, f"Send between 1 and {MAX_CROPS} crops.")
    tensors = []
    for f in files:
        data = await f.read()
        if len(data) > MAX_BYTES:
            raise HTTPException(413, f"{f.filename}: image is larger than {MAX_BYTES // 1024 // 1024} MB.")
        try:
            tensors.append(prepare(Image.open(io.BytesIO(data))))
        except (UnidentifiedImageError, OSError):
            raise HTTPException(400, f"{f.filename}: not a valid image.")
    t0 = time.perf_counter()
    results = classify(torch.stack(tensors))
    return {"results": results, "latency_ms": round((time.perf_counter() - t0) * 1000, 1), "device": device}


class NoCacheStatic(StaticFiles):
    """Always revalidate, so edits to the page and config show up without a hard refresh."""
    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Serve the built demo page (web/dist, made by `npm run build` in web/) and the shared config.
# Mounted last so the API routes above take priority.
app.mount("/configs", NoCacheStatic(directory=ROOT / "configs"), name="configs")
WEB_DIST = ROOT / "web" / "dist"
if WEB_DIST.is_dir():
    app.mount("/", NoCacheStatic(directory=WEB_DIST, html=True), name="web")
else:
    from fastapi.responses import HTMLResponse

    @app.get("/", response_class=HTMLResponse)
    def not_built():
        return ("<h1>Gesture Music: the demo page is not built yet</h1>"
                "<p>Run <code>cd web &amp;&amp; npm install &amp;&amp; npm run build</code>, then restart this server. "
                "Or run <code>npm run dev</code> in <code>web/</code> and open http://localhost:5173/</p>")
