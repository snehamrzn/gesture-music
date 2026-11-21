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
| `src/style.css` | All styling (design tokens at the top) |
| `src/main.ts` | Camera, MediaPipe, calls to the model server, sound |
| `src/music.ts` | Pure logic: chord notes, gesture stabiliser, song, which hand is which. Has tests. |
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
