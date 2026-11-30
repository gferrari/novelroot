import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/useI18n";
import type { PluginWidgetProps } from "../types";
import { formatClock, readClockSettings } from "./format";

export function ClockWidget({ settings }: PluginWidgetProps) {
  const { locale } = useI18n();
  const clock = readClockSettings(settings);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    setNow(new Date());
    const interval = window.setInterval(
      () => setNow(new Date()),
      clock.seconds ? 1000 : 30000,
    );
    return () => window.clearInterval(interval);
  }, [clock.seconds]);

  const display = formatClock(now, clock, undefined, locale);
  const fullDate = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: "full",
        timeStyle: "medium",
      }).format(now),
    [now, locale],
  );

  return (
    <time className="clock-widget" dateTime={now.toISOString()} title={fullDate}>
      {display.date && <span className="clock-widget__date">{display.date}</span>}
      <span className="clock-widget__time">
        {display.time}
        {display.seconds && (
          <span className="clock-widget__seconds">:{display.seconds}</span>
        )}
        {display.period && (
          <span className="clock-widget__period">{display.period}</span>
        )}
      </span>
    </time>
  );
}
