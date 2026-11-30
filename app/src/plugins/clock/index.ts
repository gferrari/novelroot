import type { PluginDefinition } from "../types";
import { ClockWidget } from "./ClockWidget";

export const clockPlugin: PluginDefinition = {
  id: "clock",
  name: "Clock",
  description: "Shows local time in the top bar. It does not save anything to the project.",
  version: "1.0.0",
  defaultEnabled: true,
  widgets: [
    {
      id: "clock.topbar",
      slot: "topbar",
      component: ClockWidget,
      priority: 0,
    },
  ],
  settings: [
    {
      kind: "select",
      key: "format",
      label: "Format",
      hint: "Choose between 24-hour and 12-hour time.",
      defaultValue: "24",
      options: [
        { value: "24", label: "24-hour" },
        { value: "12", label: "12-hour" },
      ],
    },
    {
      kind: "boolean",
      key: "seconds",
      label: "Seconds",
      hint: "Show seconds and update the clock every second.",
      defaultValue: false,
    },
    {
      kind: "boolean",
      key: "date",
      label: "Date",
      hint: "Show the day and month next to the time.",
      defaultValue: false,
    },
  ],
};
