"""Phase 2: print labels/counts, check no_gesture, image size, propose and save the split."""
from collections import Counter
from data import load_all, label_names, make_split

ds = load_all()
names = label_names(ds)
counts = Counter(ds["label"])
print(f"{len(ds)} images, {len(names)} labels")
for i, n in enumerate(names):
    print(f"{n:20s} {counts[i]}")
print("no_gesture present:", "no_gesture" in names)
print("example image size:", ds[0]["image"].size)
s = make_split(ds)
print({k: len(v) for k, v in s.items() if k != "seed"}, "saved to splits/")
