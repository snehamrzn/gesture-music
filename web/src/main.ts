import "./style.css";
import * as Tone from "tone";
import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";
import {
  CHORD_DEGREE, SCALE, SOLFEGE, GestureTrigger, Lesson, Stabilizer, chordNotes, classifyAction, degreeOfNote, effectFromAction,
  gestureForDegree, melodyNote, pickRoles, rolesLookSwapped, type DetectedHand, type Effect, type Mode, type Role,
  type TriggerState,
} from "./music";
import { gestureIcon } from "./gestures";
import type { Prediction, Song, SoundMap } from "./types";

const MARGIN = 0.25; // same margin as the training crops
const CROP = 256; // training crops were saved at 256x256
const STABLE_FRAMES = 2; // an unsure gesture must be seen this many times in a row
const INSTANT_CONF = 0.9; // a gesture the model is this sure about counts at once
const HAND_GONE_MS = 900; // hand missing this long = released (in Chords the sound stops)
// Song tab: a chord plays only on purpose (see GestureTrigger in music.ts)
const HOLD_MS = 400; // hold the pose this long; the box on your hand fills up meanwhile
const RELEASE_MS = 250; // after a chord, relax (or show another pose) this long before the next one can play
const SONG_LOST_MS = 200; // hand missing this long = lowered (lets you repeat a chord)
const FLASH_MS = 450; // how long the box on your hand shows green (right) or red (wrong)
const TRACK_WINDOW = 9; // how many song chords are shown at once (the last ones fade out)
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const PIANO_URL = "https://tonejs.github.io/audio/salamander/";

/** The three tabs. "learn" is the Song tab. */
type AppMode = "chords" | "notes" | "learn";
/** Friendly names for the HaGRID class labels. */
const GESTURE_NAMES: Record<string, string> = {
  one: "1 finger", two_up: "2 fingers", three: "3 fingers", four: "4 fingers", palm: "open palm", fist: "fist", ok: "OK sign",
  like: "thumbs up", dislike: "thumbs down", rock: "rock on", peace: "peace", stop: "stop", mute: "finger on lips", call: "call me",
  peace_inverted: "peace, flipped", stop_inverted: "stop, flipped", three2: "3 fingers (alt)", two_up_inverted: "2 fingers, flipped",
};
const nice = (g: string) => GESTURE_NAMES[g] ?? g.replace(/_/g, " ");

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const css = getComputedStyle(document.documentElement);
const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
const COLOUR = {
  chord: token("--role-chord", "#0088fe"), fx: token("--role-fx", "#ef7fb0"),
  ok: token("--color-success", "#2f9e64"), miss: token("--color-danger", "#e5484d"), idle: "rgba(120, 132, 146, .95)",
};
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const video = $<HTMLVideoElement>("video");
const overlay = $<HTMLCanvasElement>("overlay");
const octx = overlay.getContext("2d")!;
const cropCanvas = Object.assign(document.createElement("canvas"), { width: CROP, height: CROP });
const cctx = cropCanvas.getContext("2d")!;

/** The few Tone.js methods we use, shared by the piano sampler and the synth fallback. */
interface Player {
  triggerAttack(notes: string[], time?: number, velocity?: number): unknown;
  triggerAttackRelease(notes: string | string[], duration: string | number, time?: number, velocity?: number): unknown;
  releaseAll(time?: number): unknown;
}
type Hand = DetectedHand & { role: Role };

let cfg: SoundMap;
let song: Song;
let lesson: Lesson;
let landmarker: HandLandmarker;
let player: Player | null = null;
let running = false;
let swapped = false; // set when the poses show the left/right guess was wrong
let busy = false;
let appMode: AppMode = "chords";
let hands: Mode = "one"; // the effects hand is off until "2 hands" is switched on at the top
const state = { degree: null as number | null, label: "" };
const roles = {} as Record<Role, { stab: Stabilizer; lastSeen: number; pred: Prediction | null }>;
let trigger = new GestureTrigger(HOLD_MS, RELEASE_MS);
let hold: TriggerState = { phase: "none", label: null, progress: 0 }; // the Song tab's hold on the playing hand
let flash: { ok: boolean; until: number } | null = null; // green/red on the hand box after a chord
let songHandLost = true;
/** The Song tab is always one hand. */
const roleMode = (): Mode => (appMode === "learn" ? "one" : hands);

// ---------- messages: while loading they show on the start screen; after that only problems show ----------
let toastTimer = 0;
function setStatus(text: string, isErr = false) {
  if (!running) {
    $("start-status").textContent = text;
    $("start-status").classList.toggle("err", isErr);
    return;
  }
  if (!isErr) return;
  const t = $("status");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, 5000);
}

// ---------- animation helpers (transform/opacity only; nothing under reduced motion) ----------
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
function anim(el: Element | null, frames: Keyframe[], opts: KeyframeAnimationOptions) {
  if (!el || reducedMotion.matches) return;
  el.animate(frames, opts);
}
const pop = (el: Element | null) => anim(el, [{ transform: "scale(.86)", opacity: 0.4 }, { transform: "scale(1)", opacity: 1 }], { duration: 260, easing: SPRING });

// ---------- sound ----------
async function makeSound() {
  await Tone.start();
  // limiter stops chords from distorting; a small, short room makes the piano sound less dry
  const limiter = new Tone.Limiter(-3).toDestination();
  const room = new Tone.Reverb({ decay: 1.8, wet: 0.18 }).connect(limiter);
  const out = new Tone.Filter(9000, "lowpass").connect(room);
  Tone.getContext().lookAhead = 0; // Tone waits 100 ms by default before playing; we want it instant
  try {
    const sampler = new Tone.Sampler({
      urls: { A1: "A1.mp3", C2: "C2.mp3", "D#2": "Ds2.mp3", "F#2": "Fs2.mp3", A2: "A2.mp3", C3: "C3.mp3", "D#3": "Ds3.mp3", "F#3": "Fs3.mp3", A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3", A4: "A4.mp3", C5: "C5.mp3" },
      baseUrl: PIANO_URL,
      release: 1.6,
      volume: -8, // headroom: 4 notes at once used to clip and sound harsh
    }).connect(out);
    await Promise.race([Tone.loaded(), new Promise((_, reject) => setTimeout(() => reject(new Error("piano samples timed out")), 15000))]);
    player = sampler as unknown as Player;
  } catch (e) {
    console.warn("Piano samples unavailable, using a synth instead:", e);
    player = new Tone.PolySynth(Tone.Synth, { volume: -10, envelope: { attack: 0.02, release: 1 } }).connect(out) as unknown as Player;
  }
}
// The effects hand never makes sound by itself. It only changes how the playing hand sounds, live,
// and only while its gesture is shown. Any other pose (or no hand) means plain sound.
let fx: Effect = effectFromAction(null);

const chordName = (degree: number) => Object.keys(CHORD_DEGREE).find((k) => CHORD_DEGREE[k] === degree)!;
function fxText() {
  return [fx.octave ? `octave ${fx.octave > 0 ? "up" : "down"}` : "", fx.seventh ? "7th" : "", fx.arpeggio ? "arpeggio" : "", fx.mute ? "muted" : ""].filter(Boolean).join(" · ");
}
function stopSound() {
  stopGroove();
  player?.releaseAll();
  state.degree = null;
  setActiveKey(null);
  setBubble(null);
  showReadout("–", "show a gesture");
}
function playChord() {
  if (state.degree == null || !player) return;
  player.releaseAll();
  const notes = chordNotes(state.degree, fx.octave, fx.seventh);
  if (!fx.mute) {
    if (fx.arpeggio) notes.forEach((n, i) => player!.triggerAttackRelease(n, "4n", Tone.now() + i * 0.13, 0.8));
    else player.triggerAttack(notes, Tone.now(), 0.8);
  }
  setBubble(state.degree);
  showReadout(chordName(state.degree), [nice(state.label), fxText()].filter(Boolean).join(" · "));
}
function playNote(degree: number, velocity = 0.85) {
  if (!player || fx.mute) return;
  player.triggerAttackRelease(melodyNote(degree, appMode === "learn" ? 0 : fx.octave), "2n", Tone.now(), velocity);
}
// ---------- song accompaniment ----------
const GROOVE_LEVEL = 0.1; // loudness of the background pattern, kept low so the chord you play stands out (your chord plays at ~0.65)
let groove: number | undefined; // the running 6/8 pattern, stopped by the next chord
function stopGroove() {
  clearTimeout(groove);
  groove = undefined;
}
const shift = (n: string) => (song?.transpose ? Tone.Frequency(n).transpose(song.transpose).toNote() : n);
/** Voicing for a ballad: low root, then the triad spread around middle C so it rings clearly. */
function balladVoicing(degree: number) {
  const [bass, root, third, fifth] = chordNotes(degree).map((n) => Tone.Frequency(n));
  return {
    bass: shift(bass.toNote()),
    low: shift(root.transpose(0).toNote()),
    fifth: shift(fifth.toNote()),
    top: [root.transpose(12), third.transpose(12)].map((f) => shift(f.toNote())),
  };
}
/** "arp68": one bar of 12/8 = 4 dotted beats x 3 eighth notes; keeps looping until the next chord. */
function playGroove(degree: number, velocity: number) {
  const v = balladVoicing(degree);
  const eighth = beatSecs() / 3;
  // per dotted beat: bass/root, fifth, top note; beat 1 is a bit stronger, the 3rd beat adds the 3rd up high
  const bar = [v.bass, v.fifth, v.top[0], v.low, v.fifth, v.top[1], v.bass, v.fifth, v.top[0], v.low, v.fifth, v.top[1]];
  let i = 0;
  const step = () => {
    if (!player) return;
    const n = bar[i % bar.length];
    const human = 0.9 + Math.random() * 0.1;
    if (i === 0) {
      // YOUR chord: the full chord, clearly louder than anything else
      player.triggerAttackRelease([v.bass, v.low, v.fifth, ...v.top], eighth * 9, Tone.now(), velocity);
    } else {
      // soft background pattern underneath, so you can still hear your chord
      const accent = i % 3 === 0 ? 1 : 0.75;
      player.triggerAttackRelease(n, eighth * 3, Tone.now(), GROOVE_LEVEL * accent * human);
    }
    i++;
    groove = window.setTimeout(step, eighth * 1000);
  };
  step();
}
/** Song tab: strum the chord for this step (no hold, so the next gesture starts clean). */
function strumChord(degree: number, velocity = 0.85) {
  if (!player || fx.mute) return;
  stopGroove();
  player.releaseAll();
  if (song.pattern === "arp68") return playGroove(degree, velocity * 0.8);
  const len = song.sustain ?? "2n";
  const gap = song.strum ?? 0;
  const t = Tone.now();
  chordNotes(degree).map(shift).forEach((n, i) => player!.triggerAttackRelease(n, len, t + i * gap, i === 0 ? velocity * 0.8 : velocity));
}
function setEffect(label: string | null) {
  fx = effectFromAction(label ? classifyAction(cfg.right_hand[label]) : null);
  const action = label ? cfg.right_hand[label] : null;
  document.querySelectorAll<HTMLElement>(".fx-key").forEach((k) => k.classList.toggle("is-active", action != null && k.dataset.action === action));
  if (appMode === "chords" && roles.chord.lastSeen && state.degree != null) playChord(); // re-voice the held chord
}

// ---------- the card and the keys ----------
/** Show the bubble above the key now playing; hide it when nothing plays (it stays where it was, so it fades in place). */
function setBubble(degree: number | null) {
  const b = $("readout");
  if (degree != null) b.style.setProperty("--i", String(degree));
  b.classList.toggle("is-on", degree != null);
}
function showReadout(main: string, sub = "", label = "Playing", miss = false) {
  const el = $("chord");
  const changed = el.textContent !== main;
  el.textContent = main;
  $("chord-info").textContent = sub;
  $("chord-info").classList.toggle("is-miss", miss);
  $("readout-label").textContent = label;
  if (changed) pop(el);
}
function setActiveKey(degree: number | null) {
  document.querySelectorAll<HTMLElement>(".key").forEach((k) => k.classList.toggle("is-active", degree != null && Number(k.dataset.degree) === degree));
}
function renderDock() {
  const chords = appMode !== "notes"; // Chords and Song show chord names on the keys
  $("keys").innerHTML = Object.entries(cfg.left_hand)
    .map(([g, c]) => ({ g, c, d: CHORD_DEGREE[c] }))
    .filter((e) => e.d != null)
    .sort((a, b) => a.d - b.d)
    .map((e) => `<li class="key" data-degree="${e.d}" style="--c:var(--deg-${e.d})">${gestureIcon(e.g, "gi key-icon")}<span class="key-main">${chords ? e.c : SCALE[e.d]}</span><span class="key-gesture">${nice(e.g)}</span></li>`)
    .join("");
  $("dock-title").textContent = {
    chords: "Show a gesture to play a chord",
    notes: "Show a gesture to play a note",
    learn: `Play a song: ${song.title}`,
  }[appMode];
  if (appMode === "learn") updateLesson();
  else { setBubble(null); showReadout("–", "show a gesture"); }
}

/** The effects pad (2 hands): one key per effect in sound_map.json's right_hand, with its gesture(s). */
const FX_LABEL: Record<string, string> = { "octave up": "Octave up", "octave down": "Octave down", "add 7th": "Add 7th", arpeggio: "Arpeggio", silence: "Mute" };
function renderFx() {
  const byAction = new Map<string, string[]>();
  for (const [g, a] of Object.entries(cfg.right_hand)) {
    const t = classifyAction(a)?.type;
    if (!t || t === "reset" || t === "chord") continue; // "reset" = plain sound, which is what any other pose gives anyway
    byAction.set(a, [...(byAction.get(a) ?? []), g]);
  }
  $("fx-keys").innerHTML = [...byAction].map(([a, gs]) =>
    `<li class="fx-key" data-action="${a}" title="${gs.map(nice).join(" or ")}">${gestureIcon(gs[0], "gi fx-icon")}<span class="fx-main">${FX_LABEL[a] ?? a}</span><span class="fx-gesture">${nice(gs[0])}${gs.length > 1 ? ` +${gs.length - 1}` : ""}</span></li>`).join("");
}

// ---------- the Song tab ----------
// The app never plays the song for you. The bar at the bottom shows the next chord and the gesture for it;
// you hold the gesture to play it. Nothing sits over the middle of the picture (your face).
const gestureFor = (degree: number) => gestureForDegree(cfg.left_hand, degree);
function setNext(degree: number | null, hint: string, miss = false) {
  const g = degree == null ? undefined : gestureFor(degree);
  $("next-icon").innerHTML = degree == null ? "★" : gestureIcon(g, "gi next-gi");
  const chord = $("next-chord");
  const text = degree == null ? "Done" : chordName(degree);
  if (chord.textContent !== text) { chord.textContent = text; pop(chord); }
  $("next-label").textContent = degree == null ? "Finished" : "Next";
  $("next-hint").textContent = hint;
  $("next-hint").classList.toggle("is-miss", miss);
  $("next").style.setProperty("--c", degree == null ? "var(--color-primary)" : `var(--deg-${degree})`);
}
function updateLesson() {
  const at = lesson.index;
  // a short window: the chord just played, the current one, and the next few
  const from = Math.max(0, Math.min(at - 1, song.notes.length - TRACK_WINDOW));
  const html = song.notes.slice(from, from + TRACK_WINDOW).map((n, k) => {
    const i = from + k;
    const d = degreeOfNote(n);
    const cls = i < lesson.index ? "is-done" : i === lesson.index ? "is-current" : "";
    return `<li class="tk ${cls}" style="--c:var(--deg-${d})">${gestureIcon(gestureFor(d), "gi tk-icon")}<span class="tk-note">${chordName(d)}</span><span class="tk-lyric">${song.lyrics[i]}</span></li>`;
  }).join("");
  const track = $("track");
  if (track.innerHTML !== html) {
    const moved = track.dataset.from !== undefined && track.dataset.from !== String(from);
    track.innerHTML = html;
    track.dataset.from = String(from);
    if (moved) anim(track, [{ transform: "translateX(36px)", opacity: 0.5 }, { transform: "none", opacity: 1 }], { duration: 240, easing: EASE_OUT });
  }
  $("progress").style.setProperty("--p", String(lesson.progress));
  $("song-count").textContent = `${Math.min(lesson.index + 1, song.notes.length)}/${song.notes.length}`;

  const target = lesson.target;
  if (target == null) return setNext(null, "You played the whole song");
  const g = nice(gestureFor(target) ?? "?");
  const repeat = lesson.index > 0 && lesson.degrees[lesson.index - 1] === target;
  setNext(target, repeat ? `Again · relax, then hold ${g}` : `Hold ${g}`);
}
/** The playing hand held a pose long enough in the Song tab. */
function onSongGesture(label: string, now: number) {
  const action = classifyAction(cfg.left_hand[label]);
  if (action?.type !== "chord") return; // not one of the 7 chord gestures: ignore it, no sound
  const target = lesson.target;
  if (target == null) return;
  const result = lesson.press(action.degree, now);
  if (result === "miss") {
    // wrong chord: no sound, just say so
    flash = { ok: false, until: now + FLASH_MS };
    setNext(target, `That was ${chordName(action.degree)} · hold ${nice(gestureFor(target) ?? "?")}`, true);
    anim($("next"), [0, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 280, easing: "ease-in-out" });
    return;
  }
  flash = { ok: true, until: now + FLASH_MS };
  if (listening) setListen(false);
  countBeats(lesson.index);
  strumChord(action.degree);
  setActiveKey(action.degree);
  updateLesson();
  if (result === "done") {
    setTimeout(stopGroove, (song.beats.at(-1) ?? 4) * beatSecs() * 1000); // let the last chord ring one bar, then stop
    setTimeout(celebrate, 700);
  }
}
// ---------- timing help ----------
// After you play a chord, dots count its beats at the song's tempo. When the last dot
// lights, it is time for the next chord. Silent on purpose: only the piano makes sound. "Listen" plays the whole song for you with the right timing.
let beatTimer: number | undefined;
let listening = false;
const beatSecs = () => 60 / (song?.bpm || 80);
function showBeats(total: number, lit: number) {
  $("beats").innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i < lit ? (i === total - 1 && lit === total ? "now" : "on") : ""}"></i>`).join("");
}
function stopBeats() {
  clearInterval(beatTimer);
  clearTimeout(beatTimer);
  beatTimer = undefined;
  $("beats").innerHTML = "";
}
/** Count the beats of the chord just played (step `i`); `onEnd` runs when it is time for the next one. */
function countBeats(i: number, onEnd?: () => void) {
  stopBeats();
  const total = song.beats[i] ?? 1;
  let n = 1;
  showBeats(total, 1);
  beatTimer = window.setInterval(() => {
    n++;
    if (n > total) {
      stopBeats();
      onEnd?.();
      return;
    }
    showBeats(total, n);
    if (n === total && !listening && lesson.target != null) $("next-hint").textContent = `Get ready · ${nice(gestureFor(lesson.target) ?? "?")}`;
  }, beatSecs() * 1000);
}
function setListen(on: boolean) {
  listening = on;
  $("listen").classList.toggle("is-on", on);
  $("listen").textContent = on ? "■ Stop" : "▶ Listen";
}
/** Play the song for the learner, with the right timing, so they hear when each chord changes. */
function listen() {
  if (listening) { setListen(false); restartSong(); return; }
  if (!player) return;
  restartSong();
  setListen(true);
  const step = () => {
    if (!listening) return;
    const target = lesson.target;
    if (target == null) { setListen(false); stopGroove(); setTimeout(restartSong, 1200); return; }
    const i = lesson.index;
    strumChord(target);
    setActiveKey(target);
    lesson.press(target);
    updateLesson();
    $("next-hint").textContent = "Listening · watch when the chord changes";
    countBeats(i, step);
  };
  // count-in: 4 empty beats ("4, 3, 2, 1") so you know exactly when the first chord, and the singing, starts
  let left = 4;
  const countIn = () => {
    if (!listening) return;
    if (left === 0) { step(); return; }
    showBeats(4, 5 - left);
    $("next-hint").textContent = left === 1 ? "Start singing on the next chord!" : `Get ready · ${left}`;
    left--;
    beatTimer = window.setTimeout(countIn, beatSecs() * 1000);
  };
  countIn();
}

/** Switch the Song tab to another song from sound_map.json. */
function selectSong(i: number, refresh = true) {
  song = cfg.songs[i];
  const pick = $<HTMLSelectElement>("song-title");
  pick.value = String(i);
  pick.title = song.credit ? `${song.title} · ${song.credit}` : song.title;
  lesson = new Lesson(song.notes);
  if (refresh) { setListen(false); restartSong(); }
}
function restartSong() {
  stopBeats();
  stopGroove();
  lesson.reset();
  trigger.reset();
  hold = { phase: "none", label: null, progress: 0 };
  flash = null;
  updateLesson();
}

function celebrate() {
  const secs = Math.round(((lesson.finishedAt ?? 0) - (lesson.startedAt ?? 0)) / 1000);
  $("celebrate-text").textContent = `${song.title}, all ${song.notes.length} notes.`;
  $("stat-time").textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  $("stat-notes").textContent = String(song.notes.length);
  $("stat-acc").textContent = `${Math.round((100 * song.notes.length) / (song.notes.length + lesson.misses))}%`;
  $<HTMLDialogElement>("celebrate").showModal();
}

// ---------- a gesture was recognised ----------
function onGesture(label: string, role: Role) {
  if (role === "fx") return setEffect(label);
  if (appMode === "learn") return; // the Song tab uses GestureTrigger instead (see loop)
  const action = classifyAction(cfg.left_hand[label]);
  const degree = action?.type === "chord" ? action.degree : null;

  if (degree == null) {
    // a pose that is not one of the 7 keys: a rest
    stopSound();
    return;
  }
  if (appMode === "chords") {
    state.degree = degree;
    state.label = label;
    playChord();
    setActiveKey(degree);
  } else if (appMode === "notes") {
    state.degree = degree;
    playNote(degree);
    setBubble(degree);
    showReadout(SCALE[degree], [nice(label), SOLFEGE[degree], fxText()].filter(Boolean).join(" · "));
    setActiveKey(degree);
  }
}

// ---------- tabs and settings ----------
function setMode(m: AppMode) {
  if (m === appMode) return;
  appMode = m;
  document.body.dataset.mode = m;
  [...document.querySelectorAll<HTMLButtonElement>("#modes [role=tab]")].forEach((t, i) => {
    const on = t.dataset.mode === m;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    if (on) $("modes").style.setProperty("--i", String(i));
  });
  stopGroove();
  player?.releaseAll();
  if (listening) { setListen(false); restartSong(); }
  state.degree = null;
  setEffect(null);
  for (const r of Object.values(roles)) r.stab.release();
  trigger.reset();
  hold = { phase: "none", label: null, progress: 0 };
  flash = null;
  renderDock();
  anim($("dock"), [{ opacity: 0.6, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE_OUT });
}
function setHands(h: Mode) {
  hands = h;
  document.body.dataset.hands = h;
  [...document.querySelectorAll<HTMLButtonElement>("#hands [role=radio]")].forEach((o, i) => {
    const on = o.dataset.hands === h;
    o.setAttribute("aria-checked", String(on));
    o.tabIndex = on ? 0 : -1;
    if (on) $("hands").style.setProperty("--i", String(i));
  });
  if (cfg) {
    setEffect(null);
    for (const r of Object.values(roles)) r.stab.release();
  }
}
/** Arrow keys move between the options of a segmented control (tabs or radios). */
function arrowNav(group: HTMLElement, pick: (el: HTMLButtonElement) => void) {
  group.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const items = [...group.querySelectorAll<HTMLButtonElement>("button")];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = items[(i + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length];
    next.focus();
    pick(next);
    e.preventDefault();
  });
}

// ---------- finding hands, cropping, and the boxes on the video ----------
function handBox(lms: { x: number; y: number }[]): DetectedHand | null {
  const vw = video.videoWidth, vh = video.videoHeight;
  const xs = lms.map((p) => p.x * vw), ys = lms.map((p) => p.y * vh);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = Math.max(x1 - x0, y1 - y0) * (1 + 2 * MARGIN), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const box = [Math.max(0, cx - side / 2), Math.max(0, cy - side / 2), Math.min(vw, cx + side / 2), Math.min(vh, cy + side / 2)].map(Math.floor) as DetectedHand["box"];
  return box[2] - box[0] >= 8 && box[3] - box[1] >= 8 ? { box, cx } : null;
}
function assignRoles(res: HandLandmarkerResult): Hand[] {
  const found = res.landmarks.map(handBox).filter((h): h is DetectedHand => h !== null);
  return pickRoles(found, roleMode(), swapped);
}
async function classify(list: Hand[]): Promise<Prediction[]> {
  const form = new FormData();
  for (const h of list) {
    const [x0, y0, x1, y1] = h.box;
    cctx.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, CROP, CROP); // raw frame, like the training photos
    const blob = await new Promise<Blob>((res) => cropCanvas.toBlob((b) => res(b!), "image/jpeg", 0.95));
    form.append("files", blob, "crop.jpg");
  }
  const r = await fetch("/predict", { method: "POST", body: form });
  if (!r.ok) throw new Error(`API error ${r.status}`);
  return ((await r.json()) as { results: Prediction[] }).results;
}
/** A rounded box around each hand with a label like "fist 92%": what the model sees. */
function drawBoxes(list: Hand[]) {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  const now = performance.now();
  for (const h of list) {
    const [x0, y0, x1, y1] = h.box;
    const w = x1 - x0, ht = y1 - y0, r = Math.min(24, w / 6);
    const song = appMode === "learn" && h.role === "chord";
    let colour = COLOUR[h.role];
    if (song) {
      // the hold: a faint box that fills up (clockwise) while the pose is held, then green (right) or red (wrong)
      const f = flash && now < flash.until ? flash : null;
      const a = hold.label ? classifyAction(cfg.left_hand[hold.label]) : null;
      const onTarget = a?.type === "chord" && a.degree === lesson.target;
      colour = f ? (f.ok ? COLOUR.ok : COLOUR.miss) : onTarget ? COLOUR.chord : COLOUR.idle;
      octx.lineWidth = 4;
      octx.strokeStyle = "rgba(255, 255, 255, .55)";
      octx.beginPath();
      octx.roundRect(x0, y0, w, ht, r);
      octx.stroke();
      const progress = f ? 1 : hold.phase === "holding" ? hold.progress : hold.phase === "locked" ? hold.progress : 0;
      if (progress > 0) {
        const perimeter = 2 * (w + ht);
        octx.lineWidth = 8;
        octx.strokeStyle = colour;
        octx.setLineDash([perimeter * progress, perimeter]);
        octx.beginPath();
        octx.roundRect(x0, y0, w, ht, r);
        octx.stroke();
        octx.setLineDash([]);
      }
    } else {
      octx.lineWidth = 4;
      octx.strokeStyle = colour;
      octx.beginPath();
      octx.roundRect(x0, y0, w, ht, r);
      octx.stroke();
    }
    const p = roles[h.role].pred;
    const songText = () => {
      const a = p ? classifyAction(cfg.left_hand[p.label]) : null;
      return p ? (a?.type === "chord" ? `${chordName(a.degree)} · ${nice(p.label)}` : nice(p.label)) : "…";
    };
    const text = song ? songText() : [h.role === "fx" ? "effect" : "", p ? `${nice(p.label)} ${Math.round(p.confidence * 100)}%` : "…"].filter(Boolean).join(" · ");
    octx.font = "600 22px Inter, system-ui";
    const tw = octx.measureText(text).width;
    octx.save();
    octx.translate(x1, y0 - 12);
    octx.scale(-1, 1); // the video is mirrored for the user, so flip the label back to read correctly
    octx.fillStyle = colour;
    octx.beginPath();
    octx.roundRect(-8, -25, tw + 28, 34, 17);
    octx.fill();
    octx.fillStyle = "#fff";
    octx.fillText(text, 6, 0);
    octx.restore();
  }
}

function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  if (video.readyState < 2) return;
  const now = performance.now();
  const found = assignRoles(landmarker.detectForVideo(video, now));
  drawBoxes(found);
  for (const h of found) roles[h.role].lastSeen = now;
  for (const role of ["chord", "fx"] as Role[]) {
    const r = roles[role];
    if (r.lastSeen && now - r.lastSeen > HAND_GONE_MS) {
      r.lastSeen = 0;
      r.pred = null;
      r.stab.release();
      if (role === "fx") setEffect(null); // effects hand gone: back to plain sound
      else if (appMode === "chords") stopSound();
      else if (appMode === "notes") { setActiveKey(null); setBubble(null); showReadout("–", "show a gesture"); }
      else setActiveKey(null);
    }
  }
  // Song tab: the playing hand went away (lowered) -> that counts as letting go of the pose
  if (appMode === "learn") {
    if (found.some((h) => h.role === "chord")) songHandLost = false;
    else if (!songHandLost && roles.chord.lastSeen && now - roles.chord.lastSeen > SONG_LOST_MS) {
      songHandLost = true;
      hold = trigger.lost(roles.chord.lastSeen);
    }
  }
  if (!found.length || busy) return;
  busy = true;
  classify(found)
    .then((results) => {
      // Two hands, but the poses show the left/right guess was wrong (effects gesture on the playing hand, chord gesture on the
      // effects hand): swap the roles from now on. The chord and effect gestures never overlap, so this is unambiguous.
      if (roleMode() === "two" && found.length === 2) {
        const ci = found.findIndex((h) => h.role === "chord"), fi = 1 - ci;
        if (rolesLookSwapped(results[ci].label, results[ci].confidence, results[fi].label, results[fi].confidence, cfg.left_hand, cfg.right_hand, cfg.min_confidence)) {
          swapped = !swapped;
          found[ci].role = "fx";
          found[fi].role = "chord";
          for (const r of Object.values(roles)) r.stab.release();
        }
      }
      const t = performance.now();
      found.forEach((h, i) => {
        const p = results[i];
        roles[h.role].pred = p;
        const stab = roles[h.role].stab;
        if (h.role === "chord" && appMode === "learn") {
          // Song: only a pose held on purpose plays, once; see GestureTrigger
          hold = trigger.see(p.label, p.confidence, t);
          if (hold.phase === "fired" && hold.label) onSongGesture(hold.label, t);
          return;
        }
        const committed = stab.push(p.label, p.confidence);
        if (committed) return onGesture(committed, h.role);
      });
    })
    .catch((e: Error) => setStatus(`Cannot reach the model server: ${e.message}`, true))
    .finally(() => { busy = false; });
}

// ---------- start ----------
async function start() {
  $<HTMLButtonElement>("start").disabled = true;
  try {
    setStatus("Loading…");
    cfg = (await (await fetch("/configs/sound_map.json", { cache: "no-store" })).json()) as SoundMap;
    if (!cfg.left_hand || !cfg.right_hand || !cfg.songs?.length) throw new Error("sound_map.json is missing left_hand / right_hand / songs.");
    for (const role of ["chord", "fx"] as Role[]) roles[role] = { stab: new Stabilizer(STABLE_FRAMES, cfg.min_confidence ?? 0.5, INSTANT_CONF), lastSeen: 0, pred: null };
    trigger = new GestureTrigger(HOLD_MS, RELEASE_MS, cfg.min_confidence ?? 0.5);
    const pick = $<HTMLSelectElement>("song-title");
    pick.innerHTML = cfg.songs.map((s, i) => `<option value="${i}">${i + 1}. ${s.title}</option>`).join("");
    pick.addEventListener("change", () => selectSong(Number(pick.value)));
    selectSong(0, false);
    const row = (g: string, v: string) => `<li><span class="guide-g">${gestureIcon(g, "gi guide-icon")}${nice(g)}</span><span>${v}</span></li>`;
    $("guide-chord").innerHTML = Object.entries(cfg.left_hand)
      .map(([g, c]) => row(g, CHORD_DEGREE[c] == null ? c : `chord ${c} · note ${SCALE[CHORD_DEGREE[c]]}`)).join("");
    $("guide-fx").innerHTML = Object.entries(cfg.right_hand).map(([g, a]) => row(g, a)).join("");
    renderFx();

    setStatus("Checking the model server…");
    await (await fetch("/health", { cache: "no-store" })).json();
    setStatus("Loading the piano…");
    await makeSound();
    setStatus("Loading the hand detector…");
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: MODEL_URL, delegate }, runningMode: "VIDEO", numHands: 2, minHandDetectionConfidence: 0.5 });
    try { landmarker = await make("GPU"); }
    catch (e) { console.warn("GPU hand detector unavailable, using CPU:", e); landmarker = await make("CPU"); }

    setStatus("Starting the camera…");
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false });
    await video.play();
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;

    running = true;
    document.body.classList.replace("is-idle", "is-live");
    $("hud").inert = false;
    $("intro").inert = true;
    renderDock(); // the tab can't change before this: the controls are inert until the camera runs
    loop();
  } catch (e) {
    console.error(e);
    const err = e as Error;
    setStatus(err.name === "NotAllowedError" ? "Camera permission was denied. Allow the camera and reload." : `Could not start: ${err.message}`, true);
    $<HTMLButtonElement>("start").disabled = false;
  }
}

// ---------- wiring ----------
$("start").addEventListener("click", start);
document.querySelectorAll<HTMLButtonElement>("#modes [role=tab]").forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode as AppMode)));
document.querySelectorAll<HTMLButtonElement>("#hands [role=radio]").forEach((o) => o.addEventListener("click", () => setHands(o.dataset.hands as Mode)));
arrowNav($("modes"), (b) => setMode(b.dataset.mode as AppMode));
arrowNav($("hands"), (b) => setHands(b.dataset.hands as Mode));

const guide = $<HTMLDialogElement>("guide");
$("open-guide").addEventListener("click", () => guide.showModal());
guide.addEventListener("click", (e) => {
  if (e.target === guide || (e.target as HTMLElement).closest("[data-close]")) guide.close();
});
const done = $<HTMLDialogElement>("celebrate");
$("again").addEventListener("click", () => { restartSong(); done.close(); });
$("free-play").addEventListener("click", () => { done.close(); restartSong(); setMode("chords"); });
$("restart").addEventListener("click", () => { setListen(false); restartSong(); });
$("listen").addEventListener("click", listen);

// demo shortcuts: 1 2 3 switch tabs, R start the song over, H help
addEventListener("keydown", (e) => {
  if (!running || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (k === "1") setMode("chords");
  else if (k === "2") setMode("notes");
  else if (k === "3") setMode("learn");
  else if (k === "h" || k === "?") guide.showModal();
  else if (appMode === "learn" && k === "r") $("restart").click();
  else if (appMode === "learn" && k === "l") $("listen").click();
});

$("test-sound").addEventListener("click", async () => {
  try {
    await Tone.start();
    if (!player) await makeSound();
    player!.triggerAttackRelease(["C2", "C3", "E3", "G3"], "2n", Tone.now(), 0.9);
    $("sound-msg").textContent = `Sent. Audio is ${Tone.getContext().state}. If you hear nothing, check the volume and that this tab isn't muted.`;
  } catch (e) {
    $("sound-msg").textContent = `Audio problem: ${(e as Error).message}`;
  }
});
