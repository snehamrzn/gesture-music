# Gesture Music: web demo

A small Vite + TypeScript app. It opens the webcam, finds your hands with MediaPipe, sends each hand crop to the model server (`../api`), and plays piano chords with Tone.js.

## Run it (two options)

You always need the model server running first (from the repo root): `uvicorn api.main:app --port 8000` (see `../api/README.md`).

**A. Develop (hot reload).** In a second terminal:
```
cd web
npm install        # first time only
npm run dev        # open http://localhost:5173/
```
Vite forwards `/predict`, `/health` and `/configs` to the server on port 8000.

**B. Use the built page.** Build once, then the model server also serves the page:
```
cd web
npm install && npm run build
# restart the model server, then open http://127.0.0.1:8000/
```

## How the page works
One screen, one job: three tabs on top, one card in the middle that says what is happening, one row of 7 gesture keys at the bottom. Everything else (gesture list, second hand, sound test, credits) is under **?**.

| Tab | What your hand does |
|---|---|
| Chords | Each gesture plays a piano chord in C major. |
| Notes | The same gestures play single notes C D E F G A B. |
| Song | Our demo song, *Twinkle, Twinkle, Little Star*, played as chords. A slim bar at the bottom shows the next chord with a picture of its gesture, so nothing covers your face. **Hold** the gesture until the box on your hand fills up (0.4 s) to play it. The app never plays by itself, a wrong gesture makes no sound, and to play the same chord twice you relax or lower your hand, then show it again. |

The second hand (effects: octave, 7th, arpeggio, mute) is off by default; switch **2 hands** on at the top right. A pad of effect gestures then appears next to the keyboard and lights up the effect that is on.
The box around your hand on the video shows what the model sees, e.g. "fist 92%".

Demo shortcuts: `1` `2` `3` switch tabs, `R` start the song over, `L` listen to the song, `H` help.

Not sure when to change chord? Press **▶ Listen** to hear the song played with the right timing first. When you play a chord yourself, dots count its beats; when the last dot turns red, show the next gesture.
Songs live in `configs/sound_map.json` under `songs` (notes, beats and lyrics line up one per note).

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload (port 5173) |
| `npm run build` | Type-check and build into `dist/` |
| `npm run typecheck` | TypeScript check only |
| `npm test` | Unit tests (Vitest) for the music and gesture logic |

## Where things are
| File | What it is |
|---|---|
| `index.html` | The page structure |
| `src/tokens.css` | Design tokens (colour, type, spacing, radius, shadow, motion) |
| `src/style.css` | Components and page layout, built on the tokens |
| `styleguide.html` | Every component on one page: open http://localhost:5173/styleguide.html |
| `DESIGN.md` | The design system ("Sky & glass") and the rules for using it |
| `src/main.ts` | Camera, MediaPipe, calls to the model server, sound |
| `src/music.ts` | Pure logic: chord notes, gesture stabiliser, the Song tab's hold-and-release trigger, song, which hand is which. Has tests. |
| `src/gestures.ts` | SVG pictures of the 7 chord gestures |
| `src/music.test.ts` | Tests for `music.ts` |
| `src/types.ts` | Types for `sound_map.json` and the `/predict` answer |
| `../configs/sound_map.json` | Which gesture plays what. **Change sounds here, not in the code.** |

## Good first tasks for the team
- Smooth controls like Eric's: volume from the effects hand's height and a filter from its tilt (from MediaPipe's landmarks, no model needed).
- Choose gestures for the unassigned classes (`peace_inverted`, `stop_inverted`, `three2`, `two_up_inverted`) in `sound_map.json`.
- Tune `STABLE_FRAMES` and `INSTANT_CONF` at the top of `src/main.ts` (speed against stray chords).
- Add a second song to `sound_map.json` and a song picker.
- Improve the layout and styling in `src/style.css`.

## Design
The look follows the playful minimalism of aave.com: white canvas, pastel accents (purple for the chord hand, teal for the effects hand), circles, soft rounded corners, gentle motion. Colours follow Aave's public brand palette. We do not use any Aave logo, mascot or fonts (fonts are Hanken Grotesk and Inter).
