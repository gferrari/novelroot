import { clockPlugin } from "./clock";
import { pomodoroPlugin } from "./pomodoro";
import { quickCapturePlugin } from "./quickCapture";
import { syncPlugin } from "./sync";
import type { PluginDefinition } from "./types";

/**
 * Built-in plugins only. The registry is static: NovelRoot does not load
 * external JavaScript, evaluate plugin code or read plugins from a workspace.
 */
export const PLUGINS: readonly PluginDefinition[] = [clockPlugin, pomodoroPlugin, quickCapturePlugin, syncPlugin];

export function getPluginDefinition(id: string): PluginDefinition | undefined {
  return PLUGINS.find((plugin) => plugin.id === id);
}

