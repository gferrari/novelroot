import { describe, expect, it } from "vitest";
import { formatClock, readClockSettings, type ClockSettings } from "./format";

const DATE = new Date("2026-11-27T15:04:05Z");

function settings(patch: Partial<ClockSettings> = {}): ClockSettings {
  return { format: "24", seconds: false, date: false, ...patch };
}

describe("clock formatting", () => {
  it("formats 24-hour time with and without seconds", () => {
    expect(formatClock(DATE, settings(), "UTC")).toEqual({ time: "15:04" });
    expect(formatClock(DATE, settings({ seconds: true }), "UTC")).toEqual({
      time: "15:04",
      seconds: "05",
    });
  });

  it("formats 12-hour time with the day period", () => {
    expect(formatClock(DATE, settings({ format: "12" }), "UTC")).toEqual({
      time: "03:04",
      period: "p. m.",
    });
    expect(
      formatClock(DATE, settings({ format: "12", seconds: true }), "UTC"),
    ).toEqual({
      time: "03:04",
      seconds: "05",
      period: "p. m.",
    });
  });

  it("uses 12 a. m. at midnight", () => {
    expect(
      formatClock(new Date("2026-11-27T00:07:00Z"), settings({ format: "12" }), "UTC"),
    ).toEqual({ time: "12:07", period: "a. m." });
  });

  it("adds the date only when requested", () => {
    expect(formatClock(DATE, settings({ date: true }), "UTC")).toEqual({
      time: "15:04",
      date: "27 nov",
    });
  });

  it("uses the selected UI locale for dates and day periods", () => {
    expect(formatClock(DATE, settings({ format: "12" }), "UTC", "en")).toEqual({
      time: "03:04",
      period: "PM",
    });
    expect(formatClock(DATE, settings({ date: true }), "UTC", "en")).toEqual({
      time: "15:04",
      date: "Nov 27",
    });
    expect(formatClock(DATE, settings({ date: true }), "UTC", "zh-CN")).toEqual({
      time: "15:04",
      date: "11月27日",
    });
  });

  it("resolves settings from stored values with safe fallbacks", () => {
    expect(readClockSettings({})).toEqual({
      format: "24",
      seconds: false,
      date: false,
    });
    expect(
      readClockSettings({ format: "12", seconds: true, date: true }),
    ).toEqual({ format: "12", seconds: true, date: true });
    expect(readClockSettings({ format: "9", seconds: "yes", date: "1" })).toEqual({
      format: "24",
      seconds: false,
      date: false,
    });
  });
});
