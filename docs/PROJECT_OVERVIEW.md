# Gesture Music: project overview

DPS970 final project (Seneca Polytechnic). Group: Kelly Narine, Sneha Maharjan, Eleana Mita.

This page explains what we built, how we trained the model, what the results are, and how the pieces fit together. 

---

## Links

| What | Where |
|---|---|
| **Trained model the demo uses** (ConvNeXt V2-tiny) | https://huggingface.co/smrzn/gesture-music-convnextv2-tiny |
| Comparison model (ViT-base) | https://huggingface.co/smrzn/gesture-music-vit-base |
| Training data (HaGRID sample) | https://huggingface.co/datasets/cj-mills/hagrid-sample-30k-384p |
| Inspiration: Eric Wei's Gesture Synth | https://github.com/ericwei97-cloud/gesture-synth |

Both model pages have a model card (what it is, how it was trained, results, limits, license) and an `eval/` folder with the confusion matrix, per-class results and the exact data split.

## 1. What we are building

A webcam app that turns hand gestures into piano chords. You hold a pose (fist, peace sign, open palm...) in front of the camera, and the pose decides which chord plays. There are three modes: chords, single notes, and "Learn a song", which shows which gesture to make next so you can play Twinkle, Twinkle, Little Star.

The idea is inspired by Eric Wei's [Gesture Synth](https://github.com/ericwei97-cloud/gesture-synth). His app recognises gestures with hand-written rules (for example, "3 fingers up = chord III"). **Our difference: the gesture is recognised by a neural network that we fine-tuned ourselves.** That model is the AI part of the project.

## 2. How it works (the pipeline)

```
Webcam -> MediaPipe finds the hand -> crop the hand -> our model names the gesture -> chord plays
```

| Step | What happens | Who made it |
|---|---|---|
| 1. Webcam | The browser captures video | Browser |
| 2. Find the hand | MediaPipe Hand Landmarker locates the hand (21 points) | Google (we just use it) |
| 3. Crop | We cut a square around the hand with 25% extra margin | Our code |
| 4. Name the gesture | The crop is sent to a Python server that runs our fine-tuned model and returns e.g. `fist, 97% sure` | **Our model** |
| 5. Filter | A gesture only counts if the model is at least 50% sure and it appears 4 times in a row | Our code |
| 6. Sound | The gesture is looked up in `configs/sound_map.json` and Tone.js plays the piano chord | Our config + Tone.js |

## 3. The AI part, explained simply

### Pretrained model vs fine-tuning
Training a vision model from nothing needs millions of images and days of computing. Instead we use **transfer learning**:

1. Meta (Facebook) published ConvNeXt V2-tiny, already trained on **ImageNet** (1.3 million photos, 1,000 everyday categories such as dogs and cars). It already understands edges, shapes and textures, but it has never heard of "peace sign".
2. We **keep** that general visual knowledge, **replace the last layer** with 18 outputs (one per gesture), and **train it further** on gesture photos. This is called **fine-tuning**.

So: we did not train from scratch, but the final model file is ours. It exists only because of our training runs.

### What we trained and compared
| | ConvNeXt V2-tiny | ViT-base |
|---|---|---|
| Starting weights | `facebook/convnextv2-tiny-1k-224` | `google/vit-base-patch16-224` |
| Size | 27.9 million parameters, 112 MB | 85.8 million parameters, 343 MB |
| Role | Baseline, trained first | Larger model for comparison |

Both were trained with the same data split, the same seed and the same augmentation, so the comparison is fair.

## 4. The data

- **Dataset:** [`cj-mills/hagrid-sample-30k-384p`](https://huggingface.co/datasets/cj-mills/hagrid-sample-30k-384p), a 384-pixel sample of HaGRID (Kapitanov et al., WACV 2024). License CC BY-SA 4.0.
- **Size:** 31,833 photos, **18 gesture classes**, well balanced (1,732 to 1,855 photos per class). There is no `no_gesture` class in this sample.
- **Classes:** call, dislike, fist, four, like, mute, ok, one, palm, peace, peace_inverted, rock, stop, stop_inverted, three, three2, two_up, two_up_inverted.
- **A problem we found:** the dataset only has `image` and `label` (no bounding boxes), and the photos are **full-frame pictures of a person in a room**, with the hand small in the picture. Our live demo feeds the model a **tight crop of the hand**. Training on room photos and testing on crops would work badly.
- **Our fix:** we ran MediaPipe on every training photo and saved a 256x256 crop around the hand, the same way the live demo does it (notebook `02_crop_hands`). MediaPipe found a hand in **90.0%** of photos (28,663 of 31,833; per class between 84% for `dislike` and 96% for `three2`). Photos where it found no hand were dropped, for both models. That matches real use, because the demo also only works when MediaPipe sees a hand.
- **Split:** stratified 70/15/15 (train/validation/test) with seed 42, saved in `splits/` so every model uses the same images. After dropping photos with no hand: **20,066 train, 4,324 validation, 4,273 test**.

| Split | What it is for |
|---|---|
| Train | The model learns from these |
| Validation | We use it during training to pick the best epoch and decide when to stop |
| Test | Never touched until the end. The honest final score. |

## 5. How the training was done

Run on Kaggle's free GPU (notebook `03_train`).

- Images resized to 224x224 with standard ImageNet normalisation.
- **No horizontal flipping.** A mirror image would turn `peace_inverted` into something that looks like `peace`, and break the left/right-sensitive labels.
- Light augmentation: small random crops, rotation up to 10 degrees, and brightness/colour changes (to cope with different lighting).
- Mixed precision (fp16) for speed, learning rate 5e-5 (ConvNeXt) and 3e-5 (ViT), cosine schedule, up to 10 epochs.
- **Early stopping:** training stops if validation macro F1 has not improved for 3 epochs, and we keep the **best epoch** (chosen by validation macro F1, not plain accuracy).
- ConvNeXt: the best epoch was epoch 3, and it stopped after epoch 6 (about 35 minutes). It starts to overfit after epoch 3: training loss keeps falling while validation loss rises.

## 6. Results

### Validation (used while training)
| | Accuracy | Macro F1 |
|---|---|---|
| ConvNeXt V2-tiny | 0.908 | 0.910 |
| ViT-base | 0.913 | 0.913 |

### Test set (the honest numbers), notebook `04_eval_compare`
| | ConvNeXt V2-tiny | ViT-base |
|---|---|---|
| Accuracy | 0.9040 | 0.9066 |
| Macro precision | 0.9114 | 0.9083 |
| Macro recall | 0.9038 | 0.9063 |
| **Macro F1** | **0.9056** | **0.9067** |
| Speed on a GPU (Tesla T4) | 7.8 ms per image | 15.1 ms |
| Speed on a Kaggle CPU | 124 ms | 206 ms |
| File size | 112 MB | 343 MB |

**Which model is in the demo: ConvNeXt V2-tiny.** The two are statistically tied (macro F1 differs by 0.0011), and ConvNeXt is 3x smaller and about twice as fast. Our written rule was: pick the better macro F1 unless it is clearly slower, and if the scores are close, prefer the smaller, faster model.

### Which gestures get confused
- ConvNeXt often answers `one` for `like`, `dislike`, `three`, `two_up` (thumbs and multi-finger poses read as a pointing finger).
- `three` and `four` get mixed up, as expected.
- ViT's main mix-ups are `peace_inverted` as `two_up`, and `palm` as `stop`.
- Full confusion matrices are in `reports/confusion_convnext.png` and `reports/confusion_vit.png`.

For our song gestures (ConvNeXt): `fist` and `palm` are very reliable, but `one` (precision 0.72) and `four` (0.77) are the weak ones.

### Confidence filter (important for the demo)
When the model is wrong, it is usually unsure. On 180 held-out test photos, cropped with MediaPipe and sent through the API, ignoring answers below 50% confidence kept 87% of predictions and **98.1% of those were correct** (overall accuracy on that small sample was 85.6%, and the margin of error is about 2.6 points). So the demo ignores low-confidence answers.

## 7. Sound design

- One instrument: **piano**, key of C major (Salamander Grand Piano samples through Tone.js, with a synth fallback).
- `configs/sound_map.json` is the single place that says which gesture does what. Edit it, not the code.
- **Two hands side by side, like Eric's app:** the **left hand is the chord hand** (it is the only one that makes sound) and the **right hand is the effects hand**. The effects hand **never makes sound by itself**: it only changes how the chord hand's chord comes out, **live, while its gesture is shown**. Show another pose, or take the hand away, and the chord goes back to its plain sound. Each hand's crop goes to the model, and both crops are classified in one request.

| Left hand (chords) | Chord |
|---|---|
| one, two_up, three, four, palm, fist, ok | C, Dm, Em, F, G, Am, Bdim |

| Right hand (effects, only while shown) | What it does to the chord |
|---|---|
| like / dislike | One octave higher / lower |
| rock | Turns it into a 7th chord |
| peace | Plays the notes one after another (arpeggio) |
| stop, mute | Mutes it while shown |
| call | Plain sound (same as showing nothing) |

- Not assigned yet: `peace_inverted`, `stop_inverted`, `three2`, `two_up_inverted`.
- Example: left hand `palm` plays **G**; right hand shows `like` and the same chord sounds **an octave higher**; right hand drops away and it is plain G again; left hand `fist` changes to **Am**.
- If the chord hand shows a pose that is not a chord, that is a **rest** and the sound stops, so no old chord hangs on. If only **one hand** is in view it is always the chord hand (effects need the second hand).
- A **mode switch** offers "one hand: chords only".
- **Left and right fix themselves:** the page first guesses by screen position (the hand on the left of the mirrored picture is the chord hand). Chord gestures and effect gestures never overlap, so if the chord hand shows an effect gesture while the other hand shows a chord gesture, the page swaps the two. Either hand can therefore be the chord hand.
- **Learn a song:** *Twinkle, Twinkle, Little Star* (traditional, public domain), 42 notes. The same chord-hand gestures that pick chords play single melody notes (C D E F G A B = 1 finger, 2 fingers, 3 fingers, 4 fingers, open palm, fist, OK sign). It is played as chords: a bar at the bottom shows the next chord and a picture of its gesture. A chord plays only when you hold its gesture for 0.4 s, and only once; to repeat it you relax your hand and show it again. The app never plays the song by itself, and wrong gestures are silent. There are also free-play **Chords** and **Notes** modes.
- Two hands needed **no retraining**: the model names a gesture and does not care which hand it sees. Which hand is which is first guessed from where the hands are on screen, then corrected from the poses (see above).

## 8. What is in the repo

```
configs/        sound_map.json (gesture -> sound, confidence threshold, song), training settings
notebooks/      01_eda, 02_crop_hands, 03_train, 04_eval_compare   (run on Kaggle, in this order)
api/            FastAPI server that runs the model (see api/README.md)
web/            the demo page: Vite + TypeScript app (see web/README.md)
huggingface/    model cards and the scripts that upload / download the models on Hugging Face
reports/        metrics, training curves, confusion matrices, per-class results
splits/         the saved train/validation/test indices (do not regenerate!)
checkpoints/    trained models. NOT in git (too big): download them from Hugging Face, see below.
src/            early data-loading scripts (the Kaggle notebooks are the real pipeline)
docs/           this file
```

### The model file is not in git, it is on Hugging Face
`model.safetensors` is 111 MB and GitHub rejects files over 100 MB, so the trained models live on Hugging Face instead. After cloning the repo and setting up Python (section 9), download the one the demo uses:
```
python huggingface/download_model.py          # ConvNeXt V2-tiny, 112 MB, into checkpoints/convnext/best/
python huggingface/download_model.py --vit    # also the ViT-base comparison model (343 MB)
```
(`huggingface/upload_to_hf.py` is the script that published them.)

## 9. How to run the demo

You need Python 3.10+ and Node.js 20+.

```
git clone <repo> && cd <repo>
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python huggingface/download_model.py          # the trained model, from Hugging Face

# 1) the model server (leave it running)
uvicorn api.main:app --port 8000

# 2) the web page, in a second terminal
cd web && npm install
npm run dev                                   # open http://localhost:5173/   (hot reload, for developing)
# or, to let the model server show the page itself:
npm run build                                 # then restart uvicorn and open http://127.0.0.1:8000/
```
Open the page in Chrome, click **Start camera and sound**, and allow the camera. It needs internet the first time (hand detector and piano samples). More detail: `web/README.md` and `api/README.md`.

## 10. Honest limits (for the report)

- **Dataset vs webcam.** HaGRID photos differ from a laptop webcam (lighting, background, camera). Expect live accuracy to be lower than the test score.
- **The test score assumes a hand was found.** About 10% of photos had no detected hand and were excluded, so 90% is accuracy *when MediaPipe finds the hand*, not end to end.
- **Bias.** Accuracy may vary with lighting, background and skin tone. We have not measured this yet and should test with several people.
- **Similar gestures get confused** (`three`/`four`, `one` as a catch-all, `palm`/`stop`).
- **Speed numbers** were measured on Kaggle. On a MacBook (Apple GPU) the model takes about 18 ms per crop, 30 ms for two crops.
- **Class prototype**, not a production instrument.

## 11. Status and what is left

Done: proposal, dataset check, hand cropping, both models trained and compared, evaluation, API, models published on Hugging Face, web demo ported to Vite + TypeScript.
Built, but needs its first live test with a camera: the web demo (two-hand mode, song mode, piano).

Still to do:
1. Test the demo live (several people, rooms, lighting). Record failures, measure FPS, run a short user test with classmates.
2. Tune the song gestures if `one` or `four` misfire.
3. Share the model with all teammates (Hugging Face private repo or Drive).
4. Slides (ready by 10 Dec), backup screen recording, rehearse on the presentation laptop.
5. Final report, about 10 pages, due **12 Dec**. The model, data and results sections can be written now from this file.

Key dates: slides 10 Dec, presentation **11 Dec**, report **12 Dec**.

## 12. Glossary

- **Fine-tuning / transfer learning:** start from a model trained on a big general dataset and train it a bit more on our task.
- **Epoch:** one full pass over the training photos.
- **Validation set:** photos used while training to choose the best epoch.
- **Test set:** photos kept hidden until the end, for the honest final score.
- **Overfitting:** the model memorises the training photos and gets worse on new ones (training loss keeps falling, validation loss rises).
- **Accuracy:** share of photos classified correctly.
- **Precision / recall:** precision is "when it says X, how often is it right"; recall is "of all real X, how many did it find". **Macro** means averaged over the 18 gestures equally.
- **F1:** a single score combining precision and recall.
- **Confusion matrix:** a table showing which gestures get mistaken for which.
- **Latency / FPS:** how long one prediction takes / how many predictions per second.
- **Confidence:** how sure the model is, from 0 to 1.
- **Checkpoint:** a saved copy of the trained model.
- **MediaPipe:** Google's tool that finds hands in images.

## 13. Credits and licenses

- Inspired by Eric Wei's Gesture Synth: https://github.com/ericwei97-cloud/gesture-synth
- HaGRID: Kapitanov et al., "HaGRID: HAnd Gesture Recognition Image Dataset", WACV 2024, pp. 4572-4581. https://github.com/hukenovs/hagrid, https://arxiv.org/abs/2206.08219. CC BY-SA 4.0 (attribution and share-alike apply).
- Hugging Face sample: `cj-mills/hagrid-sample-30k-384p`.
- Models: ConvNeXt V2 (Meta), ViT (Google), via Hugging Face.
- MediaPipe Hand Landmarker (Google). Tone.js. Salamander Grand Piano samples (Alexander Holm, CC BY 3.0).
