import { describe, expect, it } from "vitest";
import {
  createDefaultPluginState,
  mergePluginState,
  parsePluginState,
  PLUGIN_STORAGE_KEY,
  readPluginState,
  setPluginEnabled,
  setPluginSetting,
  writePluginState,
} from "./pluginState";
import { PLUGINS } from "./registry";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("plugin preferences", () => {
  it("activates and deactivates plugins and persists the result", () => {
    const storage = memoryStorage();
    let state = createDefaultPluginState(PLUGINS);

    state = setPluginEnabled(state, PLUGINS, "clock", false);
    expect(state.enabled.clock).toBe(false);
    writePluginState(storage, state);

    const stored = storage.values.get(PLUGIN_STORAGE_KEY);
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored ?? "")).toEqual({
      enabled: { clock: false, pomodoro: true, quickCapture: true, sync: false },
      settings: {
        clock: { format: "24", seconds: false, date: false },
        pomodoro: { focusMinutes: "25", shortBreakMinutes: "5", longBreakMinutes: "15" },
        quickCapture: { sidebarLimit: "5" },
        sync: {},
      },
    });
    expect(readPluginState(storage, PLUGINS).enabled.clock).toBe(false);

    state = setPluginEnabled(state, PLUGINS, "clock", true);
    writePluginState(storage, state);
    expect(readPluginState(storage, PLUGINS).enabled.clock).toBe(true);
  });

  it("persists valid settings and ignores unknown ids or keys", () => {
    const storage = memoryStorage();
    let state = createDefaultPluginState(PLUGINS);

    state = setPluginSetting(state, PLUGINS, "clock", "seconds", true);
    state = setPluginSetting(state, PLUGINS, "clock", "format", "12");
    state = setPluginSetting(state, PLUGINS, "clock", "format", "13");
    state = setPluginSetting(state, PLUGINS, "ghost", "seconds", true);
    state = setPluginSetting(state, PLUGINS, "clock", "timezone", "UTC");

    expect(state.settings.clock).toEqual({
      format: "12",
      seconds: true,
      date: false,
    });
    expect(state.enabled.clock).toBe(true);

    writePluginState(storage, state);
    expect(readPluginState(storage, PLUGINS).settings.clock).toEqual({
      format: "12",
      seconds: true,
      date: false,
    });
  });

  it("merges corrupt and invalid configuration over the defaults", () => {
    const merged = mergePluginState(
      {
        enabled: { clock: false, ghost: true },
        settings: {
          clock: { format: "13", seconds: "yes", date: true },
          ghost: { seconds: true },
        },
      },
      PLUGINS,
    );

    expect(merged.enabled.clock).toBe(false);
    expect("ghost" in merged.enabled).toBe(false);
    expect(merged.settings.clock).toEqual({
      format: "24",
      seconds: false,
      date: true,
    });
    expect("ghost" in merged.settings).toBe(false);

    const defaults = createDefaultPluginState(PLUGINS);
    expect(mergePluginState("not-an-object", PLUGINS)).toEqual(defaults);
    expect(mergePluginState({ enabled: [], settings: null }, PLUGINS)).toEqual(defaults);
    expect(parsePluginState("{", PLUGINS)).toEqual(defaults);
    expect(parsePluginState(null, PLUGINS)).toEqual(defaults);
  });

  it("keeps working when localStorage is unavailable", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const defaults = createDefaultPluginState(PLUGINS);
    expect(readPluginState(storage, PLUGINS)).toEqual(defaults);
    expect(() => writePluginState(storage, defaults)).not.toThrow();
  });
});

