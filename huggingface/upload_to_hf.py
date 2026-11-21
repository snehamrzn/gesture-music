"""Upload the trained models and their model cards to the Hugging Face Hub.

Run from the repo root. Your token goes in the HF_TOKEN environment variable (never in the repo):

    HF_TOKEN=hf_xxx python huggingface/upload_to_hf.py --public
    python huggingface/upload_to_hf.py --dry-run          # stage the files and list them, upload nothing

Needs the model files in checkpoints/convnext/best and checkpoints/vit/best (they are not in git).
Each model repo gets: the model (model.safetensors, config.json, preprocessor_config.json),
README.md (the model card from huggingface/cards/), and eval/ (confusion matrix, per-class results,
metrics, training log and curves, and the exact train/val/test split).
"""
import argparse
import os
import shutil
import sys
import tempfile
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parent.parent
MODELS = {
    "convnext": {"repo": "gesture-music-convnextv2-tiny", "card": "convnext.md"},
    "vit": {"repo": "gesture-music-vit-base", "card": "vit.md"},
}
MODEL_FILES = ["model.safetensors", "config.json", "preprocessor_config.json"]


def stage(key: str, namespace: str, out: Path) -> None:
    """Copy everything one model repo needs into `out`."""
    src = ROOT / "checkpoints" / key / "best"
    for name in MODEL_FILES:
        if not (src / name).is_file():
            sys.exit(f"Missing {src / name}. Put the trained model there first (see docs/PROJECT_OVERVIEW.md).")
        shutil.copy2(src / name, out / name)
    card = (ROOT / "huggingface" / "cards" / MODELS[key]["card"]).read_text()
    card = card.replace("{REPO_ID}", f"{namespace}/{MODELS[key]['repo']}").replace("{NAMESPACE}", namespace)
    (out / "README.md").write_text(card)
    ev = out / "eval"
    ev.mkdir()
    extras = [f"confusion_{key}.png", f"per_class_{key}.csv", f"{key}_val_metrics.json", f"{key}_log.csv", f"{key}_curves.png", "eval_comparison.csv"]
    for name in extras:
        if (ROOT / "reports" / name).is_file():
            shutil.copy2(ROOT / "reports" / name, ev / name)
    shutil.copy2(ROOT / "splits" / "split_found_seed42.json", ev / "split_found_seed42.json")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    vis = ap.add_mutually_exclusive_group()
    vis.add_argument("--public", action="store_true", help="make the repos public (anyone can download)")
    vis.add_argument("--private", action="store_true", help="make the repos private (default)")
    ap.add_argument("--namespace", help="user or organisation to upload to (default: the token's user)")
    ap.add_argument("--only", choices=list(MODELS), help="upload just one model")
    ap.add_argument("--dry-run", action="store_true", help="stage the files and list them, upload nothing")
    args = ap.parse_args()

    token = os.environ.get("HF_TOKEN")
    api = HfApi(token=token)
    if args.dry_run:
        namespace = args.namespace or "<your-namespace>"
    else:
        if not token:
            sys.exit("Set HF_TOKEN (a Hugging Face access token with write access).")
        namespace = args.namespace or api.whoami()["name"]

    for key in ([args.only] if args.only else list(MODELS)):
        repo_id = f"{namespace}/{MODELS[key]['repo']}"
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            stage(key, namespace, out)
            files = sorted(str(p.relative_to(out)) for p in out.rglob("*") if p.is_file())
            if args.dry_run:
                print(f"[dry run] {repo_id}: " + ", ".join(files))
                continue
            api.create_repo(repo_id, repo_type="model", private=not args.public, exist_ok=True)
            api.upload_folder(folder_path=str(out), repo_id=repo_id, repo_type="model", commit_message="Upload fine-tuned gesture model, model card and evaluation")
            print(f"Uploaded: https://huggingface.co/{repo_id}  ({'public' if args.public else 'private'})")


if __name__ == "__main__":
    main()
