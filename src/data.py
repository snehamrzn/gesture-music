"""Load the HaGRID sample, strip label prefix, make a saved stratified 70/15/15 split."""
import json
from pathlib import Path

import numpy as np
from datasets import load_dataset, concatenate_datasets
from sklearn.model_selection import train_test_split

DATASET = "cj-mills/hagrid-sample-30k-384p"
SEED = 42
SPLIT_DIR = Path(__file__).resolve().parent.parent / "splits"


def load_all():
    """Plain zip load fails, so use the parquet revision."""
    ds = load_dataset(DATASET, revision="refs/convert/parquet")
    return concatenate_datasets([ds[k] for k in ds.keys()])


def clean_label(name: str) -> str:
    return name[len("train_val_"):] if name.startswith("train_val_") else name


def label_names(ds):
    feat = ds.features["label"]
    return [clean_label(n) for n in feat.names]


def make_split(ds, seed=SEED, save=True):
    labels = np.array(ds["label"])
    idx = np.arange(len(labels))
    train, rest = train_test_split(idx, test_size=0.30, stratify=labels, random_state=seed)
    val, test = train_test_split(rest, test_size=0.50, stratify=labels[rest], random_state=seed)
    split = {"seed": seed, "train": train.tolist(), "val": val.tolist(), "test": test.tolist()}
    if save:
        SPLIT_DIR.mkdir(exist_ok=True)
        (SPLIT_DIR / "split_seed%d.json" % seed).write_text(json.dumps(split))
    return split


def load_split(seed=SEED):
    return json.loads((SPLIT_DIR / f"split_seed{seed}.json").read_text())
