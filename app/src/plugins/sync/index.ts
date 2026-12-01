import type { PluginDefinition } from "../types";
import { SyncWidget } from "./SyncWidget";

export const syncPlugin: PluginDefinition = {
  id: "sync",
  name: "Sincronización",
  description:
    "Sube y baja el proyecto por FTP. La configuración vive en el workspace y la contraseña en el llavero del sistema.",
  version: "0.1.0",
  defaultEnabled: true,
  widgets: [
    {
      id: "sync.topbar",
      slot: "topbar",
      component: SyncWidget,
      priority: -1,
    },
  ],
  settings: [],
};
