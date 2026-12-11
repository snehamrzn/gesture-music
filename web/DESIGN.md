# Design system: "Sky & glass"

The look of the Gesture Music page follows the **Craft web onboarding flow** on Mobbin:
<https://mobbin.com/flows/f557c5ed-daef-4885-be06-ef0d3aa233e1>. The flow has 13 screens:
the marketing hero, the sign-in card, the email-code card, the loading card, the name form and
the "what's new" dialog over the app. We took the *style* from it, not the brand: no Craft logo,
cloud artwork, illustrations or fonts are used. Colours were sampled from the screenshots.

- Tokens: [`src/tokens.css`](src/tokens.css)
- Components: [`src/style.css`](src/style.css)
- Live styleguide: `npm run dev`, then open <http://localhost:5173/styleguide.html>

## What we took from the reference

| In the Craft flow | In our system |
|---|---|
| Sky gradient, light blue at the top fading to near-white | `body` background: `--sky-300` → `--sky-200` → `--sky-100` → `--sky-50` |
| Soft dithered clouds drifting at the edges | `.sky > .cloud`: CSS-only puffs with a dotted halo, slow drift |
| Frosted, translucent cards with a white rim | `.glass`: `--glass-bg`, `--glass-border`, backdrop blur, inner highlight |
| App icon sitting on the top edge of each card | `.dialog > .app-icon` (our own gradient squircle with a music note) |
| Large calm serif headline on the hero | `.display`: Newsreader 400 |
| Small, tight Inter UI text | Inter at 15px body, 22px titles |
| Blue full-width "Continue" button, paler when disabled | `.btn-primary` (`--blue-500`, `--blue-300` disabled) |
| Glassy "Continue with Google" buttons | `.btn-secondary` |
| Floating frosted pill nav, black "Try Craft Free" pill | `.nav.glass`, `.btn-cta` |
| Frosted pill hero CTA | `.btn-hero` |
| Coloured sticky-note doc cards (yellow, pink, green, blue) | `.note`, `.note-pink`, `.note-green`, `.note-lilac`, `.note-blue` |
| Loading card with a thin spinner | `.spinner` |

## Rules

0. **One screen, one job.** The play screen shows only two things: a small pill of tabs in the top-left
   corner, and one keyboard of the 7 gestures at the bottom with a bubble over the key now playing (or,
   in the Song tab, the next chord next to the song). Nothing covers the middle of the picture, where your face is. Anything else goes under Help (`?`). Problems show as a
   short message; normal status does not.
1. **One blue action per view.** `--color-primary` is for the main action only (start, continue,
   the current song step). Everything else is glass or ink.
2. **Glass sits on sky.** Use `.glass` for anything that floats over the background. Do not put
   glass on a white surface; it turns grey.
3. **Serif for content, sans for UI.** Newsreader for the hero, the gesture name and the chord.
   Inter for labels, buttons, fields and body text.
4. **Pastels mean "content", not state.** Sticky notes hold output (the chord now playing).
   Errors use `--color-danger`, not a pastel.
5. **Hand roles have fixed colours.** Chord hand = `--role-chord` (blue), effects hand =
   `--role-fx` (pink). `main.ts` reads these tokens for the boxes on the video, so change them
   in one place.
6. **Shadows are blue-tinted** (`--shadow-*`), never neutral grey.
7. **Radii:** fields and in-card buttons 8px, video 20px, cards and dialogs 28px, nav/tags/marketing
   buttons fully round.
8. **Motion has a job.** Only `transform` and `opacity` are animated. Things that appear use ease-out
   (`--ease-out`), things that move use ease-in-out (`--ease-in-out`), and UI motion stays under 300ms.
   The small overshoot (`--ease-spring`) is only for "you did it" feedback: the bubble pop and the finish dialog.
   Everything stops under `prefers-reduced-motion`.
9. **Each scale degree has a colour** (`--deg-0` … `--deg-6`, C to B). The key's top bar and the song notes
   use it, so the colour you see is the note you hear.

## Motion inventory

Kept deliberately small: every animation answers "did it understand me?" or "where am I?".

| What | Motion |
|---|---|
| Start → play screen | start screen fades out, the tab pill and keyboard rise in |
| Tab switch | the dark thumb slides; the keyboard settles 6px |
| A gesture is recognised | the matching key pops up 10px; the bubble slides over it and the chord pops (small spring) |
| Song: holding a gesture | the box on the hand fills up clockwise (blue if it is the right gesture, grey if not) |
| Song: right chord | the box flashes green, the chord plays, the chord window slides one step, the progress bar grows |
| Song: wrong chord | the box flashes red and the next-chord card shakes once; no sound |
| Help / song finished | panel slides in from the right / dialog pops |

## Tokens at a glance

| Group | Tokens |
|---|---|
| Sky | `--sky-50 #f3f9fc`, `--sky-100 #e8f3f7`, `--sky-200 #bee2f2`, `--sky-300 #9ed4ee` |
| Action | `--blue-500 #0088fe`, `--blue-600 #0072d6` (hover), `--blue-300 #92c5fc` (disabled) |
| Ink | `--ink-900 #0b0d12`, `--ink-800 #26333b`, `--ink-600 #4c5a64`, `--ink-400 #7d8b95` |
| Notes | yellow `#fff4c4`, pink `#fde6f0`, green `#e6f4ea`, lilac `#ecebff`, blue `#e1f0fb` (with stronger edge colours) |
| Type | `--font-display` Newsreader, `--font-ui` Inter; `--text-display`, `--text-title` 22px, `--text-body` 15px, `--text-sm` 13px, `--text-xs` 12px |
| Space | 4px grid: `--space-1` … `--space-12` |
| Radius | `--radius-sm 8`, `--radius-md 12`, `--radius-lg 20`, `--radius-xl 28`, `--radius-pill` |
| Motion | `--ease-out`, `--ease-spring`, `--dur-fast 140ms`, `--dur-base 220ms`, `--dur-slow 420ms` |

## Components

| Class | Use |
|---|---|
| `.glass` | Translucent surface. Combine with `.card`, `.dialog` or `.nav`. |
| `.card`, `.card-title` | Panel with 24px padding and 28px corners. |
| `.dialog` | Centered glass card with an `.app-icon` on the top edge (start screen). |
| `.note` (+ colour modifier) | Sticky-note card for output. |
| `.btn` + `.btn-primary` / `.btn-secondary` / `.btn-cta` / `.btn-hero`, `.btn-block` | Buttons. |
| `select`, `.input`, `.check`, `.field` | Form controls on glass. |
| `.tag`, `.steps li` | Pills; `.steps li.target` is the current song step. |
| `.hand`, `.hand--fx`, `.ring` | Per-hand confidence ring, coloured by role. |
| `.spinner` | Loading state. |
| `.seg` (+ `.seg-thumb`, `--n`, `--i`) | Segmented control: equal-width options, the dark thumb slides with `transform`. Used for modes (tabs) and hands (radios). |
| `.hud`, `.stage`, `.scrim`, `.topbar` | The instrument: full-screen mirrored camera, a soft scrim, one small pill in the top-left corner (logo + the three tabs with icons), help in the top-right, and one keyboard or song bar at the bottom. The middle stays clear for your face. |
| `.piano`, `.keys`, `.key` | Chords and Notes: the 7 gestures joined like piano keys, each leading with a big gesture picture and its scale-degree colour along the bottom edge. The key you play pops up 10px with a coloured ring. On phones the gesture names hide (the picture says it). |
| `.bubble` | Sits above the key now playing: dark, with "Playing" and the chord in large serif. Hidden when nothing plays. |
| `.hands-switch`, `.hand-tag`, `.fxpad`, `.fx-key` | "1 hand / 2 hands" switch in the top-right (hidden in the Song tab). With 2 hands, a tag sits over each pad ("Left hand · plays" in `--role-chord`, "Right hand · changes the sound" in `--role-fx`) and the effects pad appears next to the keyboard: one pink pad per effect in `sound_map.json` `right_hand`, lit while that gesture is shown. |
| `.songbar`, `.next` | Song tab only: one slim bar at the very bottom (the keyboard is hidden), so the middle of the picture stays clear. Left: the next chord, big, with its gesture picture and a hint. |
| `.track`, `.tk`, `.progress` | Song tab: the chord just played, the current one and the next five, each with its gesture picture and lyric. |
| `.gi` | Gesture pictogram (`src/gestures.ts`), coloured with `currentColor`. |
| `.toast` | Problems only (e.g. model server unreachable). Hides itself after 5 s. |
| `.sheet` | Help panel (native `<dialog>`): tabs explained, gesture list, second-hand switch, sound test, credits. |
| `.celebrate` | Song-finished dialog with time, notes and accuracy. |
| `.k`, `.muted`, `.display`, `.lede` | Text styles. |
