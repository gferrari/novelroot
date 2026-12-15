import type {
  PluginDefinition,
  PluginSettingField,
  PluginSettingValue,
  PluginState,
} from "./types";

export const PLUGIN_STORAGE_KEY = "novelroot.plugins.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function defaultsForPlugin(definition: PluginDefinition): Record<string, PluginSettingValue> {
  const settings: Record<string, PluginSettingValue> = {};
  for (const field of definition.settings ?? []) {
    settings[field.key] =
      field.kind === "number" ? String(field.defaultValue) : field.defaultValue;
  }
  return settings;
}

export function createDefaultPluginState(
  definitions: readonly PluginDefinition[],
): PluginState {
  const enabled: Record<string, boolean> = {};
  const settings: PluginState["settings"] = {};
  for (const definition of definitions) {
    enabled[definition.id] = definition.defaultEnabled;
    settings[definition.id] = defaultsForPlugin(definition);
  }
  return { enabled, settings };
}

function isValidSettingValue(
  field: PluginSettingField,
  value: unknown,
): value is PluginSettingValue {
  if (field.kind === "boolean") return typeof value === "boolean";
  if (field.kind === "number") {
    return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value));
  }
  return (
    typeof value === "string" && field.options.some((option) => option.value === value)
  );
}

/**
 * Merges stored data over the registry defaults. Unknown plugin ids, unknown
 * setting keys and invalid values fall back to the declared defaults instead of
 * being copied into the app.
 */
export function mergePluginState(
  raw: unknown,
  definitions: readonly PluginDefinition[],
): PluginState {
  const state = createDefaultPluginState(definitions);
  if (!isRecord(raw)) return state;

  const storedEnabled = isRecord(raw.enabled) ? raw.enabled : {};
  const storedSettings = isRecord(raw.settings) ? raw.settings : {};

  for (const definition of definitions) {
    const enabled = storedEnabled[definition.id];
    if (typeof enabled === "boolean") {
      state.enabled[definition.id] = enabled;
    }

    const values = storedSettings[definition.id];
    if (!isRecord(values)) continue;
    for (const field of definition.settings ?? []) {
      const value = values[field.key];
      if (isValidSettingValue(field, value)) {
        state.settings[definition.id][field.key] = value;
      }
    }
  }

  return state;
}

export function parsePluginState(
  raw: string | null,
  definitions: readonly PluginDefinition[],
): PluginState {
  if (!raw) return createDefaultPluginState(definitions);
  try {
    return mergePluginState(JSON.parse(raw), definitions);
  } catch {
    return createDefaultPluginState(definitions);
  }
}

export function readPluginState(
  storage: Pick<Storage, "getItem">,
  definitions: readonly PluginDefinition[],
): PluginState {
  try {
    return parsePluginState(storage.getItem(PLUGIN_STORAGE_KEY), definitions);
  } catch {
    return createDefaultPluginState(definitions);
  }
}

export function writePluginState(
  storage: Pick<Storage, "setItem">,
  state: PluginState,
): void {
  try {
    storage.setItem(PLUGIN_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Plugin preferences are optional and must never block the app.
  }
}

export function setPluginEnabled(
  state: PluginState,
  definitions: readonly PluginDefinition[],
  id: string,
  enabled: boolean,
): PluginState {
  if (!definitions.some((definition) => definition.id === id)) return state;
  return {
    ...state,
    enabled: { ...state.enabled, [id]: enabled },
  };
}

export function setPluginSetting(
  state: PluginState,
  definitions: readonly PluginDefinition[],
  pluginId: string,
  key: string,
  value: PluginSettingValue,
): PluginState {
  const definition = definitions.find((entry) => entry.id === pluginId);
  const field = definition?.settings?.find((entry) => entry.key === key);
  if (!definition || !field || !isValidSettingValue(field, value)) return state;
  return {
    ...state,
    settings: {
      ...state.settings,
      [pluginId]: { ...state.settings[pluginId], [key]: value },
    },
  };
}
