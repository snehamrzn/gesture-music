# Gesture Synth

DPS970 final project (Seneca Polytechnic). A webcam app that turns hand gestures into music.

Pipeline: webcam -> MediaPipe hand crop -> our fine-tuned classifier -> sound (Tone.js / Web Audio).

## Models (fine-tuned on the same split)
- `facebook/convnextv2-tiny-1k-224` (baseline)
- `google/vit-base-patch16-224`

## Dataset
[cj-mills/hagrid-sample-30k-384p](https://huggingface.co/datasets/cj-mills/hagrid-sample-30k-384p), a 384p sample of HaGRID, licensed CC BY-SA 4.0.
Load with `load_dataset(..., revision="refs/convert/parquet")`.

## Setup
```
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cd src && python eda.py
```

## Structure
`configs/` settings and sound map, `src/` data/train/eval code, `notebooks/`, `api/` optional FastAPI, `web/` demo, `reports/` metrics, `splits/` saved split indices.

## Credits
- Inspired by Eric Wei's [Gesture Synth](https://github.com/ericwei97-cloud/gesture-synth) (demo: https://gesture-synth-weld.vercel.app/).
- HaGRID: Kapitanov et al., WACV 2024. https://github.com/hukenovs/hagrid. CC BY-SA 4.0 (attribution and share-alike apply).
