import { describe, expect, it } from "vitest";
import {
  durationForMode,
  formatRemaining,
  nextPomodoroMode,
  readPomodoroSettings,
} from "./format";

describe("Pomodoro", () => {
  it("reads safe durations from plugin settings", () => {
    expect(readPomodoroSettings({ focusMinutes: "50", shortBreakMinutes: "10", longBreakMinutes: "30" }))
      .toEqual({ focusMinutes: 50, shortBreakMinutes: 10, longBreakMinutes: 30 });
    expect(readPomodoroSettings({ focusMinutes: "bad" }))
      .toEqual({ focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15 });
  });

  it("formats and calculates each mode", () => {
    const settings = { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15 };
    expect(durationForMode("focus", settings)).toBe(1500);
    expect(durationForMode("short", settings)).toBe(300);
    expect(durationForMode("long", settings)).toBe(900);
    expect(formatRemaining(1500)).toBe("25:00");
    expect(formatRemaining(61)).toBe("01:01");
    expect(formatRemaining(-1)).toBe("00:00");
  });

  it("alternates short breaks and a long break after four rounds", () => {
    expect(nextPomodoroMode("focus", 0)).toEqual({ mode: "short", completedRounds: 1 });
    expect(nextPomodoroMode("focus", 2)).toEqual({ mode: "short", completedRounds: 3 });
    expect(nextPomodoroMode("focus", 3)).toEqual({ mode: "long", completedRounds: 4 });
    expect(nextPomodoroMode("short", 4)).toEqual({ mode: "focus", completedRounds: 4 });
  });
});
