// Simple hand pictograms for the chord and effect gestures, drawn as SVG so they look the same everywhere (emoji don't:
// there is no emoji for HaGRID's "three" or "two_up", and emoji differ per OS).
// A right hand, palm facing you, thumb on the left. Shapes are filled with currentColor; a thin stroke in
// --icon-gap (the card colour) separates overlapping fingers.

type Finger = "index" | "middle" | "ring" | "pinky";
interface Pose {
  up: Finger[];
  thumb: "out" | "across" | "ok" | "up" | "side";
  spread?: boolean; // raised fingers in a V (peace)
  flip?: boolean; // upside down (thumbs down)
  lips?: boolean; // finger on lips (mute)
}

const POSES: Record<string, Pose> = {
  one: { up: ["index"], thumb: "across" },
  two_up: { up: ["index", "middle"], thumb: "across" },
  three: { up: ["index", "middle", "ring"], thumb: "across" },
  four: { up: ["index", "middle", "ring", "pinky"], thumb: "across" },
  palm: { up: ["index", "middle", "ring", "pinky"], thumb: "out" },
  fist: { up: [], thumb: "across" },
  ok: { up: ["middle", "ring", "pinky"], thumb: "ok" },
  // effects hand
  like: { up: [], thumb: "up" },
  dislike: { up: [], thumb: "up", flip: true },
  rock: { up: ["index", "pinky"], thumb: "across" },
  peace: { up: ["index", "middle"], thumb: "across", spread: true },
  stop: { up: ["index", "middle", "ring", "pinky"], thumb: "side" },
  mute: { up: ["index"], thumb: "across", lips: true },
  call: { up: ["pinky"], thumb: "out" },
};
const SPREAD: Partial<Record<Finger, number>> = { index: -14, middle: 10 };

// x, width and top (when raised) of each finger in a 64 x 64 box
const FINGERS: Record<Finger, { x: number; w: number; top: number }> = {
  index: { x: 17, w: 7.5, top: 9 },
  middle: { x: 25, w: 7.5, top: 5 },
  ring: { x: 33, w: 7.5, top: 8 },
  pinky: { x: 41, w: 6.5, top: 15 },
};

const shape = (inner: string) => `<g fill="currentColor" stroke="var(--icon-gap, #fff)" stroke-width="1.6" paint-order="stroke">${inner}</g>`;

function draw(p: Pose): string {
  const parts: string[] = [];
  for (const f of Object.keys(FINGERS) as Finger[]) {
    if (p.thumb === "ok" && f === "index") continue; // the index finger is part of the OK ring
    const { x, w, top } = FINGERS[f];
    const y = p.up.includes(f) ? top : 25; // folded fingers show as short knuckles
    const tilt = p.spread && p.up.includes(f) ? SPREAD[f] : undefined;
    const turn = tilt ? ` transform="rotate(${tilt} ${x + w / 2} 38)"` : "";
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${40 - y}" rx="${w / 2}"${turn}/>`);
  }
  if (p.thumb === "out") parts.push(`<rect x="12" y="26" width="7.5" height="27" rx="3.75" transform="rotate(-32 16 50)"/>`); // under the palm, so it joins it
  parts.push(`<rect x="15" y="30" width="34" height="29" rx="10"/>`); // palm
  if (p.thumb === "up") parts.push(`<rect x="6" y="6" width="10.5" height="38" rx="5.25" transform="rotate(-8 11 40)"/>`); // a fat thumb, well left of the fist
  if (p.thumb === "side") parts.push(`<rect x="10" y="30" width="7.5" height="22" rx="3.75" transform="rotate(-14 14 50)"/>`);
  if (p.thumb === "across") parts.push(`<rect x="13" y="38" width="24" height="7.5" rx="3.75" transform="rotate(-12 13 42)"/>`);
  let ring = "";
  if (p.thumb === "ok") ring = `<circle cx="17" cy="25" r="8" fill="none" stroke="currentColor" stroke-width="6.5"/>`;
  if (p.lips) ring += `<path d="M9 22c4-3.5 8-3.5 12-1.5 4-2 8-2 12 1.5-4 4.5-8 6-12 6s-8-1.5-12-6Z" fill="var(--icon-gap, #fff)" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>`;
  const art = shape(parts.join("")) + ring;
  return p.flip ? `<g transform="rotate(180 32 32)">${art}</g>` : art;
}

/** An inline SVG for a gesture, or "" if we have no picture for it. */
export function gestureIcon(gesture: string | undefined, cls = "gi"): string {
  const p = gesture ? POSES[gesture] : undefined;
  return p ? `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">${draw(p)}</svg>` : "";
}
