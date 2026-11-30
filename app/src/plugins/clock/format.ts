import type { Locale } from "../../i18n/context";
import type { PluginSettingValues } from "../types";

export type ClockFormat = "24" | "12";

export type ClockSettings = {
  format: ClockFormat;
  seconds: boolean;
  date: boolean;
};

export type ClockDisplay = {
  time: string;
  seconds?: string;
  period?: string;
  date?: string;
};

export const DEFAULT_CLOCK_SETTINGS: ClockSettings = {
  format: "24",
  seconds: false,
  date: false,
};

export function readClockSettings(
  settings: Readonly<PluginSettingValues>,
): ClockSettings {
  return {
    format: settings.format === "12" ? "12" : DEFAULT_CLOCK_SETTINGS.format,
    seconds:
      typeof settings.seconds === "boolean"
        ? settings.seconds
        : DEFAULT_CLOCK_SETTINGS.seconds,
    date:
      typeof settings.date === "boolean" ? settings.date : DEFAULT_CLOCK_SETTINGS.date,
  };
}

function timeZoneOption(timeZone: string | undefined): { timeZone?: string } {
  return timeZone ? { timeZone } : {};
}

/**
 * Produces the accessible time in parts so the top bar can hide seconds or the
 * date with CSS on narrow windows without changing the saved preference.
 */
export function formatClock(
  date: Date,
  settings: ClockSettings,
  timeZone?: string,
  locale: Locale = "es",
): ClockDisplay {
  const timeFormatter = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    ...(settings.seconds ? { second: "2-digit" } : {}),
    hour12: settings.format === "12",
    ...timeZoneOption(timeZone),
  });
  const parts = timeFormatter.formatToParts(date);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;

  const time = `${part("hour") ?? ""}:${part("minute") ?? ""}`;
  const seconds = settings.seconds ? part("second") : undefined;
  const period = settings.format === "12" ? part("dayPeriod") : undefined;
  const dateLabel = settings.date
    ? new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        ...timeZoneOption(timeZone),
      }).format(date)
    : undefined;

  return {
    time,
    ...(seconds ? { seconds } : {}),
    ...(period ? { period } : {}),
    ...(dateLabel ? { date: dateLabel } : {}),
  };
}
