import { describe, expect, it } from "vitest";
import { createDefaultPluginState } from "./pluginState";
import { getPluginDefinition, PLUGINS } from "./registry";

describe("plugin registry", () => {
  it("registers the built-in clock as an enabled topbar widget", () => {
    expect(PLUGINS.map((plugin) => plugin.id)).toEqual(["clock", "pomodoro", "quickCapture", "sync"]);

    const clock = getPluginDefinition("clock");
    expect(clock).toBeDefined();
    expect(clock?.defaultEnabled).toBe(true);
    expect(clock?.widgets).toHaveLength(1);
    expect(clock?.widgets[0].slot).toBe("topbar");
    expect(clock?.widgets[0].priority).toBe(0);
    expect(getPluginDefinition("missing")).toBeUndefined();
  });

  it("registers the Pomodoro as an enabled sidebar widget", () => {
    const pomodoro = getPluginDefinition("pomodoro");
    expect(pomodoro?.defaultEnabled).toBe(true);
    expect(pomodoro?.widgets).toHaveLength(1);
    expect(pomodoro?.widgets[0].slot).toBe("sidebar");
    expect(pomodoro?.widgets[0].priority).toBe(0);
  });

  it("registers Quick Capture as an enabled sidebar widget", () => {
    const quickCapture = getPluginDefinition("quickCapture");
    expect(quickCapture?.defaultEnabled).toBe(true);
    expect(quickCapture?.widgets).toHaveLength(1);
    expect(quickCapture?.widgets[0].slot).toBe("sidebar");
    expect(quickCapture?.widgets[0].priority).toBe(10);
  });

  it("derives safe defaults from the registry", () => {
    const state = createDefaultPluginState(PLUGINS);
    expect(state.enabled.clock).toBe(true);
    expect(state.settings.clock).toEqual({
      format: "24",
      seconds: false,
      date: false,
    });
    expect(state.enabled.pomodoro).toBe(true);
    expect(state.enabled.quickCapture).toBe(true);
    expect(state.settings.quickCapture).toEqual({ sidebarLimit: "5" });
    expect(state.settings.pomodoro).toEqual({
      focusMinutes: "25",
      shortBreakMinutes: "5",
      longBreakMinutes: "15",
    });
  });
});

