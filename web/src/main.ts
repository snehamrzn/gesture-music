import "./style.css";
import * as Tone from "tone";
import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { CHORD_DEGREE, Song, Stabilizer, chordNotes, classifyAction, effectFromAction, pickRoles, rolesLookSwapped, type DetectedHand, type Effect, type Mode, type Role } from "./music";
import type { Prediction, SoundMap } from "./types";

const MARGIN = 0.25; // same margin as the training crops
const CROP = 256; // training crops were saved at 256x256
const STABLE_FRAMES = 2; // an unsure gesture must be seen this many times in a row
const INSTANT_CONF = 0.9; // a gesture the model is this sure about counts at once
const HAND_GONE_MS = 900; // hand missing this long = released (chord hand: the sound stops)
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const PIANO_URL = "https://tonejs.github.io/audio/salamander/";
const COLOUR: Record<Role, string> = { chord: "#9896ff", fx: "#39beb7" };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>("video");
const overlay = $<HTMLCanvasElement>("overlay");
const octx = overlay.getContext("2d")!;
const cropCanvas = Object.assign(document.createElement("canvas"), { width: CROP, height: CROP });
const cctx = cropCanvas.getContext("2d")!;

/** The few Tone.js methods we use, shared by the piano sampler and the synth fallback. */
interface Player {
  triggerAttack(notes: string[], time?: number, velocity?: number): unknown;
  triggerAttackRelease(notes: string | string[], duration: string, time?: number, velocity?: number): unknown;
  releaseAll(time?: number): unknown;
}
type Hand = DetectedHand & { role: Role };

let cfg: SoundMap;
let landmarker: HandLandmarker;
let player: Player | null = null;
let song: Song;
let detector = "?";
let running = false;
let swapped = false; // set when the poses show the left/right guess was wrong
let busy = false;
const state = { degree: null as number | null, notes: [] as string[] };
const roles = {} as Record<Role, { stab: Stabilizer; lastSeen: number }>;
const rtts: number[] = [];
const perf = { frames: 0, t0: performance.now(), fps: 0, sentAt: 0 };
const mode = () => $<HTMLSelectElement>("mode").value as Mode;

function setStatus(text: string, isErr = false) {
  $("status").textContent = text;
  $("status").classList.toggle("err", isErr);
}

// ---------- sound ----------
async function makeSound() {
  await Tone.start();
  Tone.getContext().lookAhead = 0; // Tone waits 100 ms by default before playing; we want it instant
  try {
    const sampler = new Tone.Sampler({
      urls: { A1: "A1.mp3", C2: "C2.mp3", "D#2": "Ds2.mp3", "F#2": "Fs2.mp3", A2: "A2.mp3", C3: "C3.mp3", "D#3": "Ds3.mp3", "F#3": "Fs3.mp3", A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3", A4: "A4.mp3" },
      baseUrl: PIANO_URL,
      release: 1.2,
    }).toDestination();
    await Promise.race([Tone.loaded(), new Promise((_, reject) => setTimeout(() => reject(new Error("piano samples timed out")), 15000))]);
    player = sampler as unknown as Player;
  } catch (e) {
    console.warn("Piano samples unavailable, using a synth instead:", e);
    player = new Tone.PolySynth(Tone.Synth, { envelope: { attack: 0.02, release: 1 } }).toDestination() as unknown as Player;
    setStatus("Piano samples could not load; using a simple synth.", true);
  }
}
// The effects hand never makes sound by itself. It only changes how the chord hand's chord sounds, live,
// and only while its gesture is shown. Any other pose (or no hand) means plain sound.
let fx: Effect = effectFromAction(null);

function stopSound() {
  player?.releaseAll();
  state.notes = [];
  showChord(" · silent");
}
function playChord() {
  if (state.degree == null || !player) return;
  player.releaseAll();
  state.notes = chordNotes(state.degree, fx.octave, fx.seventh);
  if (fx.mute) return showChord(" · muted by the effects hand");
  if (fx.arpeggio) state.notes.forEach((n, i) => player!.triggerAttackRelease(n, "4n", Tone.now() + i * 0.13, 0.8));
  else player.triggerAttack(state.notes, Tone.now(), 0.8);
  showChord();
}
function setEffect(label: string | null) {
  fx = effectFromAction(label ? classifyAction(cfg.right_hand[label]) : null);
  if (roles.chord.lastSeen && state.degree != null) playChord(); // re-voice the chord the chord hand is holding
  else showChord();
}
function showChord(extra = "") {
  const name = Object.keys(CHORD_DEGREE).find((k) => CHORD_DEGREE[k] === state.degree);
  $("chord").textContent = state.notes.length && name ? name : "-";
  $("chord-info").textContent = `octave ${fx.octave >= 0 ? "+" : ""}${fx.octave} · ${fx.seventh ? "7th chord" : "triad"}${fx.arpeggio ? " · arpeggio" : ""}${extra}`;
}

// ---------- which hand does what ----------
function onGesture(label: string, role: Role) {
  if (role === "fx") {
    setEffect(label);
    setStatus(`Effects hand: ${label} -> ${cfg.right_hand[label] ?? "plain sound (no effect assigned)"}`);
    return;
  }
  const mapped = cfg.left_hand[label];
  setStatus(`Chord hand: ${label} -> ${mapped ?? "(nothing assigned)"} · audio ${Tone.getContext().state} · ${Math.round(performance.now() - perf.sentAt)} ms from sending the frame`);
  if ($<HTMLInputElement>("song-toggle").checked && song.advance(label)) renderSong(`Nice: ${label}`);
  const action = classifyAction(mapped);
  if (action?.type === "chord") {
    state.degree = action.degree;
    playChord();
  } else {
    // The chord hand shows a pose that is not a chord: a rest. Stop the sound so no old chord keeps hanging on.
    state.degree = null;
    stopSound();
    setStatus(cfg.right_hand[label]
      ? `"${label}" is an effects gesture: show it with your right hand while the left hand holds a chord.`
      : `"${label}" has no chord assigned. Check the guide.`, true);
  }
}

// ---------- song panel and guide ----------
function renderSong(msg = "") {
  $("song-steps").innerHTML = song.progression.map((g, i) => `<li class="${i === song.index ? "target" : ""}">${g}</li>`).join("");
  $("song-msg").textContent = msg || (song.laps ? `Laps completed: ${song.laps}` : "Show the highlighted gesture with your chord hand.");
}
function renderGuide() {
  const li = ([g, a]: [string, string]) => `<li><span>${g}</span><span>${a}</span></li>`;
  $("guide-chord").innerHTML = Object.entries(cfg.left_hand).map(li).join("");
  $("guide-fx").innerHTML = Object.entries(cfg.right_hand).map(li).join("");
}
function renderTitles() {
  const two = mode() === "two";
  $("title-chord").textContent = two ? "Chord hand (usually left)" : "Hand: chords";
  $("title-fx").textContent = two ? "Effects hand (usually right, no sound itself)" : "(effects off in one-hand mode)";
}

// ---------- finding hands and cropping ----------
function handBox(lms: { x: number; y: number }[]): DetectedHand | null {
  const vw = video.videoWidth, vh = video.videoHeight;
  const xs = lms.map((p) => p.x * vw), ys = lms.map((p) => p.y * vh);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = Math.max(x1 - x0, y1 - y0) * (1 + 2 * MARGIN), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const box = [Math.max(0, cx - side / 2), Math.max(0, cy - side / 2), Math.min(vw, cx + side / 2), Math.min(vh, cy + side / 2)].map(Math.floor) as DetectedHand["box"];
  return box[2] - box[0] >= 8 && box[3] - box[1] >= 8 ? { box, cx } : null;
}
function assignRoles(res: HandLandmarkerResult): Hand[] {
  const hands = res.landmarks.map(handBox).filter((h): h is DetectedHand => h !== null);
  return pickRoles(hands, mode(), swapped);
}
async function classify(hands: Hand[]): Promise<Prediction[]> {
  const form = new FormData();
  for (const h of hands) {
    const [x0, y0, x1, y1] = h.box;
    cctx.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, CROP, CROP); // raw frame, like the training photos
    const blob = await new Promise<Blob>((res) => cropCanvas.toBlob((b) => res(b!), "image/jpeg", 0.95));
    form.append("files", blob, "crop.jpg");
  }
  const t0 = performance.now();
  const r = await fetch("/predict", { method: "POST", body: form });
  if (!r.ok) throw new Error(`API error ${r.status}`);
  const out = ((await r.json()) as { results: Prediction[] }).results;
  rtts.push(performance.now() - t0);
  if (rtts.length > 20) rtts.shift();
  return out;
}
function drawBoxes(hands: Hand[]) {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  for (const h of hands) {
    const [x0, y0, x1, y1] = h.box;
    octx.lineWidth = 4;
    octx.strokeStyle = COLOUR[h.role];
    octx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    octx.font = "600 22px Inter, system-ui";
    octx.fillStyle = COLOUR[h.role];
    octx.save();
    octx.translate(x1, y0 - 8);
    octx.scale(-1, 1); // the video is mirrored for the user, so flip the text back to read correctly
    octx.fillText(mode() === "two" ? (h.role === "chord" ? "CHORD" : "EFFECT") : "HAND", 0, 0);
    octx.restore();
  }
}
/** What a pose does on this hand, in plain words, so you can see why something plays or not. */
function meaning(role: Role, label: string): string {
  if (role === "chord") return cfg.left_hand[label] ? `plays ${cfg.left_hand[label]}` : cfg.right_hand[label] ? "effects gesture, not a chord (rest)" : "no chord (rest)";
  return cfg.right_hand[label] ? `effect: ${cfg.right_hand[label]}` : cfg.left_hand[label] ? "chord gesture, no effect" : "no effect (plain sound)";
}
function showHand(role: Role, p: Prediction) {
  const ok = p.confidence >= cfg.min_confidence;
  const pct = Math.round(p.confidence * 100);
  $(`g-${role}`).textContent = ok ? p.label : `${p.label}?`;
  $(`ring-${role}`).style.setProperty("--p", String(pct));
  $(`pct-${role}`).textContent = `${pct}%`;
  $(`ct-${role}`).textContent = (ok ? `→ ${meaning(role, p.label)}` : "too low, ignored") + "  ·  top 3: " + p.top3.map((t) => `${t.label} ${Math.round(t.confidence * 100)}%`).join(", ");
}
function hideHand(role: Role) {
  $(`g-${role}`).textContent = "-";
  $(`ring-${role}`).style.setProperty("--p", "0");
  $(`pct-${role}`).textContent = "-";
  $(`ct-${role}`).textContent = "no hand";
}
function showSpeed() {
  const avg = rtts.length ? rtts.reduce((a, b) => a + b, 0) / rtts.length : 0;
  $("speed").textContent = `${perf.fps} fps (${detector}) · ${avg.toFixed(0)} ms model`;
}

function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  if (video.readyState < 2) return;
  const now = performance.now();
  perf.frames++;
  if (now - perf.t0 >= 1000) {
    perf.fps = Math.round((perf.frames * 1000) / (now - perf.t0));
    perf.frames = 0;
    perf.t0 = now;
    showSpeed();
  }
  const hands = assignRoles(landmarker.detectForVideo(video, now));
  drawBoxes(hands);
  for (const h of hands) roles[h.role].lastSeen = now;
  for (const role of ["chord", "fx"] as Role[]) {
    const r = roles[role];
    if (r.lastSeen && now - r.lastSeen > HAND_GONE_MS) {
      r.lastSeen = 0;
      r.stab.release();
      hideHand(role);
      if (role === "chord") stopSound();
      else setEffect(null); // effects hand gone: back to plain sound
    }
  }
  if (!hands.length || busy) return;
  busy = true;
  perf.sentAt = now;
  classify(hands)
    .then((results) => {
      // Two hands, but the poses show the left/right guess was wrong (effects gesture on the chord hand, chord gesture on the
      // effects hand): swap the roles from now on. The chord and effect gestures never overlap, so this is unambiguous.
      if (mode() === "two" && hands.length === 2) {
        const ci = hands.findIndex((h) => h.role === "chord"), fi = 1 - ci;
        if (rolesLookSwapped(results[ci].label, results[ci].confidence, results[fi].label, results[fi].confidence, cfg.left_hand, cfg.right_hand, cfg.min_confidence)) {
          swapped = !swapped;
          hands[ci].role = "fx";
          hands[fi].role = "chord";
          for (const r of Object.values(roles)) r.stab.release();
        }
      }
      hands.forEach((h, i) => {
        showHand(h.role, results[i]);
        const committed = roles[h.role].stab.push(results[i].label, results[i].confidence);
        if (committed) onGesture(committed, h.role);
      });
    })
    .catch((e: Error) => setStatus(`Cannot reach the model server: ${e.message}`, true))
    .finally(() => { busy = false; });
}

// ---------- start ----------
async function start() {
  $<HTMLButtonElement>("start").disabled = true;
  try {
    setStatus("Loading settings...");
    cfg = (await (await fetch("/configs/sound_map.json", { cache: "no-store" })).json()) as SoundMap;
    if (!cfg.left_hand || !cfg.right_hand || !cfg.song) throw new Error("sound_map.json is missing left_hand / right_hand / song.");
    for (const role of ["chord", "fx"] as Role[]) roles[role] = { stab: new Stabilizer(STABLE_FRAMES, cfg.min_confidence ?? 0.5, INSTANT_CONF), lastSeen: 0 };
    song = new Song(cfg.song.progression);
    $("song-title").textContent = cfg.song.title;
    renderGuide(); renderSong(); renderTitles();

    setStatus("Checking the model server...");
    const health = (await (await fetch("/health", { cache: "no-store" })).json()) as { device: string };
    setStatus("Loading piano...");
    await makeSound();

    setStatus("Loading hand detector...");
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: MODEL_URL, delegate }, runningMode: "VIDEO", numHands: 2, minHandDetectionConfidence: 0.5 });
    try { landmarker = await make("GPU"); detector = "GPU"; }
    catch (e) { console.warn("GPU hand detector unavailable, using CPU:", e); landmarker = await make("CPU"); detector = "CPU"; }

    setStatus("Starting camera...");
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
    await video.play();
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
    $("start-card").classList.add("hidden");
    setStatus(`Ready. Model on ${health.device}. Left hand picks the chord; right hand changes how it sounds (it makes no sound itself).`);
    running = true;
    loop();
  } catch (e) {
    console.error(e);
    const err = e as Error;
    setStatus(err.name === "NotAllowedError" ? "Camera permission was denied. Allow the camera and reload." : `Could not start: ${err.message}`, true);
    $<HTMLButtonElement>("start").disabled = false;
  }
}

$("start").addEventListener("click", start);
$("song-toggle").addEventListener("change", () => { song?.reset(); if (song) renderSong(); });
$("mode").addEventListener("change", () => { if (cfg) { renderTitles(); setEffect(null); } for (const r of Object.values(roles)) r.stab.release(); });
$("test-sound").addEventListener("click", async () => {
  try {
    await Tone.start();
    if (!player) await makeSound();
    player!.triggerAttackRelease(["C2", "C3", "E3", "G3"], "2n", Tone.now(), 0.9);
    setStatus(`Test chord sent. Audio is ${Tone.getContext().state}. If you hear nothing: check the Mac volume, that this tab isn't muted, and the output device.`);
  } catch (e) {
    setStatus(`Audio problem: ${(e as Error).message}`, true);
  }
});
