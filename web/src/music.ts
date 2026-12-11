// Pure music and gesture logic. No browser APIs here, so it is easy to test.

export const SCALE = ["C", "D", "E", "F", "G", "A", "B"] as const; // C major
export const CHORD_DEGREE: Record<string, number> = { C: 0, Dm: 1, Em: 2, F: 3, G: 4, Am: 5, Bdim: 6 };

/** Notes of a diatonic chord: a bass note plus a triad (or 7th chord) above it. */
export function chordNotes(degree: number, octaveShift = 0, seventh = false): string[] {
  const base = 3 + octaveShift;
  const steps = seventh ? [0, 2, 4, 6] : [0, 2, 4];
  const notes = [`${SCALE[degree]}${base - 1}`];
  for (const s of steps) {
    const pos = degree + s;
    notes.push(`${SCALE[pos % 7]}${base + Math.floor(pos / 7)}`);
  }
  return notes;
}

export type Action =
  | { type: "chord"; degree: number }
  | { type: "octave"; delta: 1 | -1 }
  | { type: "seventh" }
  | { type: "arpeggio" }
  | { type: "reset" }
  | { type: "silence" };

/** Turn a sound_map.json value ("Am", "octave up", "silence"...) into an action. Null for TBD / unknown. */
export function classifyAction(text: string | null | undefined): Action | null {
  if (!text) return null;
  const t = text.trim();
  if (t in CHORD_DEGREE) return { type: "chord", degree: CHORD_DEGREE[t] };
  const l = t.toLowerCase();
  if (l.includes("octave up")) return { type: "octave", delta: 1 };
  if (l.includes("octave down")) return { type: "octave", delta: -1 };
  if (l.includes("reset")) return { type: "reset" };
  if (l.includes("7th")) return { type: "seventh" };
  if (l.includes("arpeggio")) return { type: "arpeggio" };
  if (l.includes("silence") || l.includes("stop") || l.includes("pause")) return { type: "silence" };
  return null;
}

/**
 * What the effects hand is doing to the chord hand's sound right now. It is "live": it holds only while the
 * effects hand shows its gesture, and anything else (another pose, or no hand) means plain sound.
 */
export interface Effect {
  octave: number; // -1 lower, 0 normal, +1 higher
  seventh: boolean;
  arpeggio: boolean;
  mute: boolean;
}
export function effectFromAction(action: Action | null): Effect {
  const fx: Effect = { octave: 0, seventh: false, arpeggio: false, mute: false };
  if (action?.type === "octave") fx.octave = action.delta;
  else if (action?.type === "seventh") fx.seventh = true;
  else if (action?.type === "arpeggio") fx.arpeggio = true;
  else if (action?.type === "silence") fx.mute = true;
  return fx; // "reset", chords, unknown or no action: plain sound
}

/**
 * A gesture counts once it has been seen `needed` times in a row above `minConfidence`,
 * or straight away if the model is very sure (`instant`).
 */
export class Stabilizer {
  candidate: string | null = null;
  streak = 0;
  committed: string | null = null;
  constructor(
    readonly needed = 4,
    readonly minConfidence = 0.5,
    readonly instant = Infinity,
  ) {}

  /** Returns the gesture when it newly counts, otherwise null. */
  push(label: string | null, confidence: number): string | null {
    if (label == null || confidence < this.minConfidence) {
      this.candidate = null;
      this.streak = 0;
      return null;
    }
    if (label === this.candidate) this.streak++;
    else {
      this.candidate = label;
      this.streak = 1;
    }
    if ((this.streak >= this.needed || confidence >= this.instant) && this.candidate !== this.committed) {
      this.committed = this.candidate;
      return this.candidate;
    }
    return null;
  }

  /** Call when the hand leaves the picture, so showing the same gesture again triggers it again. */
  release(): void {
    this.candidate = null;
    this.streak = 0;
    this.committed = null;
  }
}

export const ROMAN = ["I", "ii", "iii", "IV", "V", "vi", "vii°"] as const;
export const SOLFEGE = ["do", "re", "mi", "fa", "sol", "la", "ti"] as const;

/** A single melody note for a scale degree, around middle C (C4). */
export function melodyNote(degree: number, octaveShift = 0): string {
  return `${SCALE[degree]}${4 + octaveShift}`;
}
/** "G" -> 4. Throws on anything that is not a note of C major. */
export function degreeOfNote(note: string): number {
  const i = (SCALE as readonly string[]).indexOf(note.trim().toUpperCase());
  if (i < 0) throw new Error(`"${note}" is not a note of C major`);
  return i;
}
/** The chord-hand gesture that selects this scale degree (the same gestures pick chords and melody notes). */
export function gestureForDegree(leftHand: Record<string, string>, degree: number): string | undefined {
  return Object.keys(leftHand).find((g) => CHORD_DEGREE[leftHand[g]] === degree);
}

export type PressResult = "hit" | "miss" | "done";
/** Guided melody: the player shows the gesture for each note in order. Wrong notes are counted, never skipped. */
export class Lesson {
  index = 0;
  misses = 0;
  startedAt: number | null = null;
  finishedAt: number | null = null;
  readonly degrees: number[];
  constructor(readonly notes: string[]) {
    if (!notes.length) throw new Error("A lesson needs at least one note");
    this.degrees = notes.map(degreeOfNote);
  }
  get done(): boolean {
    return this.index >= this.degrees.length;
  }
  /** Scale degree to play next, or null when the song is finished. */
  get target(): number | null {
    return this.done ? null : this.degrees[this.index];
  }
  get progress(): number {
    return this.index / this.degrees.length;
  }
  press(degree: number, now = 0): PressResult {
    if (this.done) return "done";
    if (degree !== this.target) {
      this.misses++;
      return "miss";
    }
    this.startedAt ??= now;
    this.index++;
    if (!this.done) return "hit";
    this.finishedAt = now;
    return "done";
  }
  reset(): void {
    this.index = 0;
    this.misses = 0;
    this.startedAt = this.finishedAt = null;
  }
}

/**
 * Song tab: a chord plays only on purpose. A pose must be held for `holdMs` before it fires, and after it fires
 * nothing fires again until the hand "lets go": no pose (hand lowered or out of view) or a different pose for at
 * least `releaseMs`. So a hand that just appears, a relaxed hand, or a pose held a long time never plays by itself,
 * and a repeated chord (C C) is played by showing the pose, relaxing, and showing it again.
 */
export type TriggerPhase = "none" | "holding" | "fired" | "locked";
export interface TriggerState {
  phase: TriggerPhase;
  label: string | null;
  /** 0..1, how far the hold is (1 once fired / while locked on the same pose) */
  progress: number;
}
export class GestureTrigger {
  private current: string | null = null; // the pose seen now (null = no hand or not sure)
  private since = 0; // when `current` started
  private locked: string | null = null; // the pose that last fired; must be let go before anything fires again
  constructor(
    readonly holdMs = 400,
    readonly releaseMs = 250,
    readonly minConfidence = 0.5,
  ) {}

  private track(label: string | null, now: number) {
    // the pose that was showing has been different from the fired one long enough: unlocked
    if (this.locked !== null && this.current !== this.locked && now - this.since >= this.releaseMs) this.locked = null;
    if (label !== this.current) {
      this.current = label;
      this.since = now;
    }
  }

  /** The hand is gone. `at` is when it was last seen. */
  lost(at: number): TriggerState {
    this.track(null, at);
    return { phase: "none", label: null, progress: 0 };
  }

  /** The model's answer for the playing hand at time `now`. */
  see(label: string | null, confidence: number, now: number): TriggerState {
    const l = label != null && confidence >= this.minConfidence ? label : null;
    this.track(l, now);
    if (l === null) return { phase: "none", label: null, progress: 0 };
    if (this.locked !== null) return { phase: "locked", label: l, progress: l === this.locked ? 1 : 0 };
    const progress = Math.min(1, (now - this.since) / this.holdMs);
    if (progress < 1) return { phase: "holding", label: l, progress };
    this.locked = l;
    return { phase: "fired", label: l, progress: 1 };
  }

  reset(): void {
    this.current = this.locked = null;
    this.since = 0;
  }
}

export type Mode = "one" | "two";
export type Role = "chord" | "fx";
export interface DetectedHand {
  /** [x0, y0, x1, y1] of the crop in video pixels */
  box: [number, number, number, number];
  /** x position of the hand in the RAW (unmirrored) video frame */
  cx: number;
}

/**
 * Decide which detected hand plays which role.
 * - Two hands visible (two-hand mode): the hand on the LEFT of the user's mirrored screen picks chords,
 *   the other adds effects. In the raw frame the user's left hand has the larger x.
 * - One hand visible, or one-hand mode: the biggest hand is the chord hand (the effects hand never plays sound by itself).
 */
export function pickRoles<T extends DetectedHand>(hands: T[], mode: Mode, swap = false): (T & { role: Role })[] {
  if (!hands.length) return [];
  const size = (h: T) => h.box[2] - h.box[0];
  const sorted = [...hands].sort((a, b) => size(b) - size(a)); // biggest first
  if (mode === "one" || sorted.length < 2) return [{ ...sorted[0], role: "chord" }];
  const [a, b] = sorted.slice(0, 2).sort((p, q) => q.cx - p.cx);
  return swap ? [{ ...a, role: "fx" }, { ...b, role: "chord" }] : [{ ...a, role: "chord" }, { ...b, role: "fx" }];
}

/**
 * Two hands are in view and the hand currently treated as the chord hand shows an effects-only gesture while the
 * other shows a chord-only gesture: the roles are the wrong way round (the left/right guess was wrong), so swap them.
 * `chordGestures` and `fxGestures` are the gesture names that mean something on each hand.
 */
export function rolesLookSwapped(
  chordHandLabel: string, chordHandConf: number,
  fxHandLabel: string, fxHandConf: number,
  chordGestures: Record<string, unknown>, fxGestures: Record<string, unknown>, minConfidence: number,
): boolean {
  if (chordHandConf < minConfidence || fxHandConf < minConfidence) return false;
  const onlyFx = (l: string) => l in fxGestures && !(l in chordGestures);
  const onlyChord = (l: string) => l in chordGestures && !(l in fxGestures);
  return onlyFx(chordHandLabel) && onlyChord(fxHandLabel);
}
