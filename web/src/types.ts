/** Shape of configs/sound_map.json (the single place that says which gesture does what). */
export interface SoundMap {
  min_confidence: number;
  instrument: string;
  key: string;
  song: { title: string; progression: string[] };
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
