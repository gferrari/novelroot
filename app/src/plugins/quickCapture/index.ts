import type { PluginDefinition } from "../types";
import { QuickCaptureWidget } from "./QuickCaptureWidget";

export const quickCapturePlugin: PluginDefinition = {
  id: "quickCapture",
  name: "Quick Capture",
  description: "Short notes saved to notes/quick-capture.md in the active project.",
  version: "1.0.0",
  defaultEnabled: true,
  settings: [
    {
      kind: "number",
      key: "sidebarLimit",
      label: "Notes shown in the sidebar",
      defaultValue: 5,
      min: 1,
      max: 10,
    },
  ],
  widgets: [
    {
      id: "quickCapture.sidebar",
      slot: "sidebar",
      component: QuickCaptureWidget,
      priority: 10,
    },
  ],
};
