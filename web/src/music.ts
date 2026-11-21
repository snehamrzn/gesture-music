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

/** Guided song: a looping list of gestures to show, in order. */
export class Song {
  index = 0;
  laps = 0;
  constructor(readonly progression: string[]) {}
  get target(): string {
    return this.progression[this.index];
  }
  advance(label: string): boolean {
    if (label !== this.target) return false;
    this.index = (this.index + 1) % this.progression.length;
    if (this.index === 0) this.laps++;
    return true;
  }
  reset(): void {
    this.index = 0;
    this.laps = 0;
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
 * - One hand visible, or one-hand mode: the biggest hand is the chord hand and may use every gesture.
 */
export function pickRoles<T extends DetectedHand>(hands: T[], mode: Mode, swap = false): (T & { role: Role })[] {
  if (!hands.length) return [];
  const size = (h: T) => h.box[2] - h.box[0];
  const sorted = [...hands].sort((a, b) => size(b) - size(a)); // biggest first
  if (mode === "one" || sorted.length < 2) return [{ ...sorted[0], role: "chord" }];
  const [a, b] = sorted.slice(0, 2).sort((p, q) => q.cx - p.cx);
  return swap ? [{ ...a, role: "fx" }, { ...b, role: "chord" }] : [{ ...a, role: "chord" }, { ...b, role: "fx" }];
}
