import { describe, expect, it } from "vitest";
import { chordNotes, classifyAction, effectFromAction, pickRoles, rolesLookSwapped, Song, Stabilizer, type DetectedHand } from "./music";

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

describe("Song", () => {
  it("steps through the progression and loops", () => {
    const song = new Song(["one", "palm", "fist", "four"]);
    expect(song.advance("palm")).toBe(false);
    for (const g of ["one", "palm", "fist", "four"]) expect(song.advance(g)).toBe(true);
    expect(song.target).toBe("one");
    expect(song.laps).toBe(1);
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
