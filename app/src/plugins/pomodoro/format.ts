export type PomodoroMode = "focus" | "short" | "long";

export type PomodoroSettings = {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
};

export function readPomodoroSettings(values: Readonly<Record<string, boolean | string>>): PomodoroSettings {
  const read = (key: string, fallback: number) => {
    const value = Number(values[key]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    focusMinutes: read("focusMinutes", 25),
    shortBreakMinutes: read("shortBreakMinutes", 5),
    longBreakMinutes: read("longBreakMinutes", 15),
  };
}

export function durationForMode(mode: PomodoroMode, settings: PomodoroSettings): number {
  if (mode === "focus") return settings.focusMinutes * 60;
  if (mode === "short") return settings.shortBreakMinutes * 60;
  return settings.longBreakMinutes * 60;
}

export function formatRemaining(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  return `${String(minutes).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function nextPomodoroMode(
  mode: PomodoroMode,
  completedRounds: number,
): { mode: PomodoroMode; completedRounds: number } {
  if (mode !== "focus") return { mode: "focus", completedRounds };
  const rounds = completedRounds + 1;
  return { mode: rounds % 4 === 0 ? "long" : "short", completedRounds: rounds };
}
