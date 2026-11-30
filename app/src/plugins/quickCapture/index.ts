import type { PluginDefinition } from "../types";
import { QuickCaptureWidget } from "./QuickCaptureWidget";

export const quickCapturePlugin: PluginDefinition = {
  id: "quickCapture",
  name: "Quick Capture",
  description: "Short notes saved to notes/quick-capture.md in the active project.",
  version: "1.0.0",
  defaultEnabled: true,
  widgets: [
    {
      id: "quickCapture.sidebar",
      slot: "sidebar",
      component: QuickCaptureWidget,
      priority: 10,
    },
  ],
};
