/** Shape of configs/sound_map.json (the single place that says which gesture does what). */
export interface SoundMap {
  min_confidence: number;
  instrument: string;
  key: string;
  songs: Song[];
  left_hand: Record<string, string>;
  right_hand: Record<string, string>;
  unassigned?: string[];
}

/** One answer from POST /predict (see api/README.md). */
export interface Prediction {
  label: string;
  confidence: number;
  top3: { label: string; confidence: number }[];
}

/** A melody to learn. `notes`, `beats` and `lyrics` line up one entry per note. */
export interface Song {
  id: string;
  title: string;
  credit?: string;
  bpm: number;
  /** How long each chord rings in the Song tab (Tone.js time, e.g. "2n", "1m"). Default "2n". */
  sustain?: string;
  /** Seconds between the notes of a strummed chord; 0 = all at once. Default 0. */
  strum?: number;
  /** Semitones to shift what you hear (the chords are still shown in C). Perfect: -4 = the original key, A flat. */
  transpose?: number;
  /** "arp68": a rolling 6/8 broken-chord pattern that keeps going until the next chord (like the record). */
  pattern?: "arp68";
  notes: string[];
  beats: number[];
  lyrics: string[];
}
