import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Timer } from "lucide-react";
import { useI18n } from "../../i18n/useI18n";
import type { PluginWidgetProps } from "../types";
import {
  durationForMode,
  formatRemaining,
  nextPomodoroMode,
  readPomodoroSettings,
  type PomodoroMode,
} from "./format";

const STORAGE_KEY = "novelroot.plugins.pomodoro.v1";

type TimerState = {
  mode: PomodoroMode;
  remaining: number;
  completedRounds: number;
  running: boolean;
  endAt: number | null;
};

function isMode(value: unknown): value is PomodoroMode {
  return value === "focus" || value === "short" || value === "long";
}

function loadState(settings: ReturnType<typeof readPomodoroSettings>): TimerState {
  const fallback: TimerState = {
    mode: "focus",
    remaining: durationForMode("focus", settings),
    completedRounds: 0,
    running: false,
    endAt: null,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const value = JSON.parse(raw) as Partial<TimerState>;
    if (!isMode(value.mode) || typeof value.remaining !== "number" || !Number.isFinite(value.remaining)) {
      return fallback;
    }
    const completedRounds = typeof value.completedRounds === "number" ? Math.max(0, Math.floor(value.completedRounds)) : 0;
    if (value.running && typeof value.endAt === "number") {
      const remaining = Math.max(0, Math.ceil((value.endAt - Date.now()) / 1000));
      if (remaining > 0) return { ...fallback, ...value, mode: value.mode, remaining, completedRounds, running: true, endAt: value.endAt };
    }
    return {
      ...fallback,
      ...value,
      mode: value.mode,
      remaining: Math.max(0, Math.ceil(value.remaining)),
      completedRounds,
      running: false,
      endAt: null,
    };
  } catch {
    return fallback;
  }
}

export function PomodoroWidget({ settings }: PluginWidgetProps) {
  const { t } = useI18n();
  const config = useMemo(() => readPomodoroSettings(settings), [settings]);
  const previousConfig = useRef(config);
  const [state, setState] = useState<TimerState>(() => loadState(config));

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Timer preferences are optional.
    }
  }, [state]);

  useEffect(() => {
    const previous = previousConfig.current;
    previousConfig.current = config;
    if (
      previous.focusMinutes === config.focusMinutes &&
      previous.shortBreakMinutes === config.shortBreakMinutes &&
      previous.longBreakMinutes === config.longBreakMinutes
    ) return;
    setState((current) =>
      current.running
        ? current
        : { ...current, remaining: durationForMode(current.mode, config) },
    );
  }, [config]);

  useEffect(() => {
    if (!state.running || state.endAt === null) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil(((state.endAt ?? Date.now()) - Date.now()) / 1000));
      setState((current) => {
        if (remaining > 0) return { ...current, remaining };
        const next = nextPomodoroMode(current.mode, current.completedRounds);
        return {
          ...next,
          remaining: durationForMode(next.mode, config),
          running: false,
          endAt: null,
        };
      });
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [config, state.endAt, state.running]);

  const total = durationForMode(state.mode, config);
  const progress = total > 0 ? Math.min(1, Math.max(0, 1 - state.remaining / total)) : 0;
  const visibleRounds = state.completedRounds === 0 ? 0 : ((state.completedRounds - 1) % 4) + 1;
  const modeLabel = state.mode === "focus" ? t.plugins.pomodoro.focus : state.mode === "short" ? t.plugins.pomodoro.shortBreak : t.plugins.pomodoro.longBreak;
  const nextLabel = state.mode === "focus"
    ? state.completedRounds + 1 >= 4
      ? t.plugins.pomodoro.nextLong(config.longBreakMinutes)
      : t.plugins.pomodoro.nextShort(config.shortBreakMinutes)
    : t.plugins.pomodoro.nextFocus;

  const toggle = () => {
    setState((current) => {
      if (current.running) {
        const remaining = current.endAt ? Math.max(0, Math.ceil((current.endAt - Date.now()) / 1000)) : current.remaining;
        return { ...current, remaining, running: false, endAt: null };
      }
      const remaining = current.remaining > 0 ? current.remaining : durationForMode(current.mode, config);
      return { ...current, remaining, running: true, endAt: Date.now() + remaining * 1000 };
    });
  };

  const reset = () => {
    setState((current) => ({
      ...current,
      remaining: durationForMode(current.mode, config),
      running: false,
      endAt: null,
    }));
  };

  return (
    <section className="pomodoro-widget" aria-label={t.plugins.pomodoro.aria}>
      <header className="pomodoro-widget__head">
        <span><Timer size={13} />{modeLabel}</span>
        <span className="pomodoro-widget__dots" aria-label={`${visibleRounds}/4`}>
          {[0, 1, 2, 3].map((index) => (
            <i key={index} className={index < visibleRounds ? "active" : ""} />
          ))}
        </span>
      </header>
      <div className="pomodoro-widget__time">{formatRemaining(state.remaining)}</div>
      <div className="pomodoro-widget__progress" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="pomodoro-widget__next">{nextLabel}</p>
      <div className="pomodoro-widget__actions">
        <button type="button" className="btn btn--primary" onClick={toggle}>
          {state.running ? <Pause size={13} /> : <Play size={13} />}
          {state.running ? t.plugins.pomodoro.pause : state.remaining < total ? t.plugins.pomodoro.resume : t.plugins.pomodoro.start}
        </button>
        <button type="button" className="icon-btn" onClick={reset} title={t.plugins.pomodoro.reset} aria-label={t.plugins.pomodoro.reset}>
          <RotateCcw size={13} />
        </button>
      </div>
    </section>
  );
}
