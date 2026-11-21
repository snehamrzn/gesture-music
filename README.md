# Gesture Music

DPS970 final project (Seneca Polytechnic). A webcam app that turns hand gestures into music.

Pipeline: webcam -> MediaPipe hand crop -> our fine-tuned classifier -> sound (Tone.js / Web Audio).

**New here? Read [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md)** for a plain-language explanation of everything we did, the results, and how to run it.

## Models (fine-tuned on the same split, published on Hugging Face)
| Model | Test macro F1 | Link |
|---|---|---|
| ConvNeXt V2-tiny (used in the demo) | 0.9056 | https://huggingface.co/smrzn/gesture-music-convnextv2-tiny |
| ViT-base | 0.9067 | https://huggingface.co/smrzn/gesture-music-vit-base |

Download the demo model with `python huggingface/download_model.py`. Model files are not stored in this git repo (too large).

## Dataset
[cj-mills/hagrid-sample-30k-384p](https://huggingface.co/datasets/cj-mills/hagrid-sample-30k-384p), a 384p sample of HaGRID, licensed CC BY-SA 4.0.
Load with `load_dataset(..., revision="refs/convert/parquet")`.

## Run the demo
```
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python huggingface/download_model.py        # trained model from Hugging Face
uvicorn api.main:app --port 8000            # model server

# in a second terminal: the web page (Vite + TypeScript)
cd web && npm install && npm run dev        # open http://localhost:5173/
```
Details: [web/README.md](web/README.md), [api/README.md](api/README.md).

## Structure
`configs/` settings and sound map, `notebooks/` data, training and evaluation (run on Kaggle), `api/` FastAPI model server, `web/` Vite + TypeScript demo, `huggingface/` model cards and upload/download scripts, `reports/` metrics, `splits/` saved split indices, `docs/` project overview, `src/` early data scripts.

## Credits
- Inspired by Eric Wei's [Gesture Synth](https://github.com/ericwei97-cloud/gesture-synth) (demo: https://gesture-synth-weld.vercel.app/).
- HaGRID: Kapitanov et al., WACV 2024. https://github.com/hukenovs/hagrid. CC BY-SA 4.0 (attribution and share-alike apply).
