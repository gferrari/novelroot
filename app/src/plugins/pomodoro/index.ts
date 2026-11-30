import type { PluginDefinition } from "../types";
import { PomodoroWidget } from "./PomodoroWidget";

export const pomodoroPlugin: PluginDefinition = {
  id: "pomodoro",
  name: "Pomodoro",
  description: "A focus timer in the sidebar. It does not save data to the project.",
  version: "1.0.0",
  defaultEnabled: true,
  widgets: [
    {
      id: "pomodoro.sidebar",
      slot: "sidebar",
      component: PomodoroWidget,
      priority: 0,
    },
  ],
  settings: [
    {
      kind: "select",
      key: "focusMinutes",
      label: "Focus",
      hint: "Length of each work block.",
      defaultValue: "25",
      options: [
        { value: "15", label: "15 min" },
        { value: "25", label: "25 min" },
        { value: "50", label: "50 min" },
      ],
    },
    {
      kind: "select",
      key: "shortBreakMinutes",
      label: "Short break",
      hint: "Length of the break between work blocks.",
      defaultValue: "5",
      options: [
        { value: "5", label: "5 min" },
        { value: "10", label: "10 min" },
        { value: "15", label: "15 min" },
      ],
    },
    {
      kind: "select",
      key: "longBreakMinutes",
      label: "Long break",
      hint: "Length of the break after four work blocks.",
      defaultValue: "15",
      options: [
        { value: "15", label: "15 min" },
        { value: "20", label: "20 min" },
        { value: "30", label: "30 min" },
      ],
    },
  ],
};
