"""Download the trained model from Hugging Face into checkpoints/ so the demo can run.

    python huggingface/download_model.py            # the ConvNeXt V2-tiny model the demo uses (112 MB)
    python huggingface/download_model.py --vit      # the ViT-base model too (343 MB), for the comparison
"""
import argparse
from pathlib import Path

from huggingface_hub import snapshot_download

ROOT = Path(__file__).resolve().parent.parent
REPOS = {"convnext": "smrzn/gesture-music-convnextv2-tiny", "vit": "smrzn/gesture-music-vit-base"}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--vit", action="store_true", help="also download the ViT-base model")
args = ap.parse_args()

for key in ["convnext"] + (["vit"] if args.vit else []):
    dest = ROOT / "checkpoints" / key / "best"
    snapshot_download(REPOS[key], local_dir=dest, allow_patterns=["model.safetensors", "config.json", "preprocessor_config.json"])
    print(f"{REPOS[key]} -> {dest.relative_to(ROOT)}")
