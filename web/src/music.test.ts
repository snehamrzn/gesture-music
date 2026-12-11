import { describe, expect, it } from "vitest";
import { chordNotes, classifyAction, degreeOfNote, effectFromAction, gestureForDegree, GestureTrigger, Lesson, melodyNote, pickRoles, rolesLookSwapped, Stabilizer, type DetectedHand } from "./music";
import type { SoundMap } from "./types";

describe("chordNotes", () => {
  it("builds diatonic chords in C major", () => {
    expect(chordNotes(0)).toEqual(["C2", "C3", "E3", "G3"]); // C
    expect(chordNotes(4)).toEqual(["G2", "G3", "B3", "D4"]); // G
    expect(chordNotes(5)).toEqual(["A2", "A3", "C4", "E4"]); // Am
    expect(chordNotes(3)).toEqual(["F2", "F3", "A3", "C4"]); // F
    expect(chordNotes(6)).toEqual(["B2", "B3", "D4", "F4"]); // Bdim
  });
  it("adds a 7th and shifts octaves", () => {
    expect(chordNotes(4, 0, true)).toEqual(["G2", "G3", "B3", "D4", "F4"]);
    expect(chordNotes(0, 1)).toEqual(["C3", "C4", "E4", "G4"]);
    expect(chordNotes(0, -1)).toEqual(["C1", "C2", "E2", "G2"]);
  });
});

describe("classifyAction", () => {
  it("understands the sound map wording", () => {
    expect(classifyAction("Am")).toEqual({ type: "chord", degree: 5 });
    expect(classifyAction("octave up")).toEqual({ type: "octave", delta: 1 });
    expect(classifyAction("octave down")).toEqual({ type: "octave", delta: -1 });
    expect(classifyAction("add 7th")).toEqual({ type: "seventh" });
    expect(classifyAction("reset")).toEqual({ type: "reset" });
    expect(classifyAction("silence")).toEqual({ type: "silence" });
    expect(classifyAction("TBD")).toBeNull();
    expect(classifyAction(undefined)).toBeNull();
  });
});

describe("Stabilizer", () => {
  it("needs several frames in a row, ignores flicker and low confidence", () => {
    const s = new Stabilizer(3, 0.5);
    expect(s.push("fist", 0.9)).toBeNull();
    expect(s.push("fist", 0.9)).toBeNull();
    expect(s.push("fist", 0.9)).toBe("fist");
    expect(s.push("fist", 0.9)).toBeNull(); // holding does not retrigger
    expect(s.push("one", 0.9)).toBeNull();
    expect(s.push("palm", 0.9)).toBeNull();
    expect(s.push("palm", 0.4)).toBeNull(); // low confidence resets the streak
    expect(s.push("palm", 0.9)).toBeNull();
    expect(s.push("palm", 0.9)).toBeNull();
    expect(s.push("palm", 0.9)).toBe("palm");
  });
  it("triggers again after the hand leaves", () => {
    const s = new Stabilizer(2, 0.5);
    s.push("palm", 0.9);
    expect(s.push("palm", 0.9)).toBe("palm");
    s.release();
    s.push("palm", 0.9);
    expect(s.push("palm", 0.9)).toBe("palm");
  });
  it("counts a very confident gesture at once", () => {
    const s = new Stabilizer(3, 0.5, 0.9);
    expect(s.push("palm", 0.95)).toBe("palm");
    expect(s.push("palm", 0.95)).toBeNull();
    expect(s.push("fist", 0.7)).toBeNull();
    expect(s.push("fist", 0.7)).toBeNull();
    expect(s.push("fist", 0.7)).toBe("fist");
    expect(s.push("one", 0.89)).toBeNull(); // just under the instant level
  });
});

describe("melody helpers", () => {
  it("maps notes, degrees and gestures", () => {
    expect(melodyNote(0)).toBe("C4");
    expect(melodyNote(4, 1)).toBe("G5");
    expect(degreeOfNote("a")).toBe(5);
    expect(() => degreeOfNote("H")).toThrow();
    const left = { one: "C", palm: "G", fist: "Am" };
    expect(gestureForDegree(left, 4)).toBe("palm");
    expect(gestureForDegree(left, 5)).toBe("fist");
    expect(gestureForDegree(left, 2)).toBeUndefined();
  });
});

describe("Lesson", () => {
  it("advances on the right note, counts wrong ones and finishes", () => {
    const l = new Lesson(["C", "C", "G"]);
    expect(l.target).toBe(0);
    expect(l.press(4, 10)).toBe("miss");
    expect(l.misses).toBe(1);
    expect(l.index).toBe(0);
    expect(l.press(0, 20)).toBe("hit");
    expect(l.press(0, 30)).toBe("hit");
    expect(l.progress).toBeCloseTo(2 / 3);
    expect(l.press(4, 40)).toBe("done");
    expect(l.done).toBe(true);
    expect(l.target).toBeNull();
    expect([l.startedAt, l.finishedAt]).toEqual([20, 40]);
    expect(l.press(4)).toBe("done");
    l.reset();
    expect([l.index, l.misses, l.startedAt]).toEqual([0, 0, null]);
  });
});

describe("GestureTrigger", () => {
  /** feed the same pose every 50 ms from `from` to `to`, return the phases seen */
  const feed = (g: GestureTrigger, label: string | null, from: number, to: number, conf = 0.9) => {
    const out: string[] = [];
    for (let t = from; t <= to; t += 50) out.push(g.see(label, conf, t).phase);
    return out;
  };
  it("fires only after the pose is held for holdMs, and only once", () => {
    const g = new GestureTrigger(400, 250);
    const phases = feed(g, "one", 0, 2000);
    expect(phases.slice(0, 8).every((p) => p === "holding")).toBe(true);
    expect(phases[8]).toBe("fired"); // t = 400
    expect(phases.filter((p) => p === "fired")).toHaveLength(1); // held for 2 s: still one chord
  });
  it("a repeated chord needs the hand to let go first", () => {
    const g = new GestureTrigger(400, 250);
    feed(g, "one", 0, 500);
    feed(g, null, 550, 850); // relaxed / unsure for 300 ms
    expect(feed(g, "one", 900, 1300)).toContain("fired");
  });
  it("a short flicker does not count as letting go", () => {
    const g = new GestureTrigger(400, 250);
    feed(g, "one", 0, 500);
    feed(g, "palm", 550, 650); // one misread for 100 ms
    expect(feed(g, "one", 700, 2000)).not.toContain("fired");
  });
  it("switching straight to another pose fires it after the hold", () => {
    const g = new GestureTrigger(400, 250);
    feed(g, "one", 0, 500);
    const next = feed(g, "fist", 550, 1000);
    expect(next.indexOf("fired")).toBe(8); // 400 ms after the switch
  });
  it("lowering the hand releases it, using the time it was last seen", () => {
    const g = new GestureTrigger(400, 250);
    feed(g, "one", 0, 500);
    g.lost(500);
    expect(feed(g, "one", 800, 1200)).toContain("fired");
  });
  it("low confidence is treated as no pose", () => {
    const g = new GestureTrigger(400, 250, 0.5);
    expect(feed(g, "one", 0, 1000, 0.3).every((p) => p === "none")).toBe(true);
  });
});

describe("pickRoles", () => {
  const H = (cx: number, w: number): DetectedHand => ({ box: [cx - w / 2, 100, cx + w / 2, 100 + w], cx });
  it("two hands: larger raw x is the user's left hand (chords)", () => {
    const r = pickRoles([H(100, 80), H(500, 80)], "two");
    expect(r.map((h) => [h.cx, h.role])).toEqual([[500, "chord"], [100, "fx"]]);
  });
  it("swap flips the two hands", () => {
    const r = pickRoles([H(100, 80), H(500, 80)], "two", true);
    expect(r.map((h) => [h.cx, h.role])).toEqual([[500, "fx"], [100, "chord"]]);
  });
  it("one hand visible plays everything as the chord hand", () => {
    expect(pickRoles([H(300, 80)], "two")[0].role).toBe("chord");
    expect(pickRoles([H(300, 80)], "two", true)[0].role).toBe("chord");
  });
  it("one-hand mode uses only the biggest hand", () => {
    const r = pickRoles([H(100, 60), H(500, 120)], "one");
    expect(r.map((h) => [h.cx, h.role])).toEqual([[500, "chord"]]);
  });
  it("no hands, no roles", () => {
    expect(pickRoles([], "two")).toEqual([]);
  });
});

describe("effectFromAction (the effects hand is live and makes no sound itself)", () => {
  it("each effect gesture sets one thing", () => {
    expect(effectFromAction(classifyAction("octave up"))).toEqual({ octave: 1, seventh: false, arpeggio: false, mute: false });
    expect(effectFromAction(classifyAction("octave down"))).toEqual({ octave: -1, seventh: false, arpeggio: false, mute: false });
    expect(effectFromAction(classifyAction("add 7th")).seventh).toBe(true);
    expect(effectFromAction(classifyAction("arpeggio")).arpeggio).toBe(true);
    expect(effectFromAction(classifyAction("silence")).mute).toBe(true);
  });
  it("anything else, or no hand, is plain sound", () => {
    const plain = { octave: 0, seventh: false, arpeggio: false, mute: false };
    expect(effectFromAction(null)).toEqual(plain);
    expect(effectFromAction(classifyAction("reset"))).toEqual(plain);
    expect(effectFromAction(classifyAction("Am"))).toEqual(plain); // a chord gesture on the effects hand does nothing
    expect(effectFromAction(classifyAction("TBD"))).toEqual(plain);
  });
});

describe("rolesLookSwapped", () => {
  const chords = { one: "C", palm: "G", fist: "Am" }, effects = { like: "octave up", rock: "add 7th" };
  it("detects hands the wrong way round", () => {
    expect(rolesLookSwapped("like", 0.9, "one", 0.9, chords, effects, 0.5)).toBe(true);
  });
  it("leaves correct, unsure or ambiguous cases alone", () => {
    expect(rolesLookSwapped("one", 0.9, "like", 0.9, chords, effects, 0.5)).toBe(false); // already right
    expect(rolesLookSwapped("like", 0.4, "one", 0.9, chords, effects, 0.5)).toBe(false); // unsure
    expect(rolesLookSwapped("like", 0.9, "rock", 0.9, chords, effects, 0.5)).toBe(false); // two effect gestures
    expect(rolesLookSwapped("one", 0.9, "palm", 0.9, chords, effects, 0.5)).toBe(false); // two chord gestures
    expect(rolesLookSwapped("call", 0.9, "one", 0.9, chords, effects, 0.5)).toBe(false); // unassigned gesture
  });
});

describe("sound_map.json songs", () => {
  it("every song lines up and every note has a gesture", async () => {
    const cfg = (await import("../../configs/sound_map.json")).default as unknown as SoundMap;
    expect(cfg.songs.length).toBeGreaterThan(0);
    for (const song of cfg.songs) {
      expect(song.beats.length).toBe(song.notes.length);
      expect(song.lyrics.length).toBe(song.notes.length);
      for (const n of song.notes) expect(gestureForDegree(cfg.left_hand, degreeOfNote(n))).toBeTruthy();
    }
  });
});
