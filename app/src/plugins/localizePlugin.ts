import type { Dictionary } from "../i18n/es";
import type { PluginDefinition, PluginSettingField } from "./types";

function clockField(field: PluginSettingField, t: Dictionary): PluginSettingField {
  const copy = t.plugins.clock.settings;
  if (field.key === "format" && field.kind === "select") {
    return {
      ...field,
      label: copy.format,
      hint: copy.formatHint,
      options: field.options.map((option) => ({
        ...option,
        label: option.value === "12" ? copy.format12 : copy.format24,
      })),
    };
  }
  if (field.key === "seconds") return { ...field, label: copy.seconds, hint: copy.secondsHint };
  return { ...field, label: copy.date, hint: copy.dateHint };
}

function pomodoroField(field: PluginSettingField, t: Dictionary): PluginSettingField {
  const copy = t.plugins.pomodoro.settings;
  const labels = {
    focusMinutes: [copy.focusMinutes, copy.focusHint],
    shortBreakMinutes: [copy.shortBreakMinutes, copy.shortBreakHint],
    longBreakMinutes: [copy.longBreakMinutes, copy.longBreakHint],
  } as const;
  const [label, hint] = labels[field.key as keyof typeof labels] ?? [field.label, field.hint];
  return {
    ...field,
    label,
    ...(hint ? { hint } : {}),
    ...(field.kind === "select"
      ? {
          options: field.options.map((option) => ({
            ...option,
            label: t.plugins.pomodoro.settings.minutes(Number(option.value)),
          })),
        }
      : {}),
  };
}

export function localizePlugin(plugin: PluginDefinition, t: Dictionary): PluginDefinition {
  if (plugin.id === "clock") {
    return {
      ...plugin,
      name: t.plugins.clock.name,
      description: t.plugins.clock.description,
      settings: plugin.settings?.map((field) => clockField(field, t)),
    };
  }
  if (plugin.id === "pomodoro") {
    return {
      ...plugin,
      name: t.plugins.pomodoro.name,
      description: t.plugins.pomodoro.description,
      settings: plugin.settings?.map((field) => pomodoroField(field, t)),
    };
  }
  if (plugin.id === "sync") {
    return {
      ...plugin,
      name: t.plugins.sync.name,
      description: t.plugins.sync.description,
    };
  }
  if (plugin.id === "quickCapture") {
    return {
      ...plugin,
      name: t.plugins.quickCapture.name,
      description: t.plugins.quickCapture.description,
      settings: plugin.settings?.map((field) => ({
        ...field,
        label: t.plugins.quickCapture.settings.sidebarLimit,
        hint: t.plugins.quickCapture.settings.sidebarLimitHint,
      })),
    };
  }
  return plugin;
}

