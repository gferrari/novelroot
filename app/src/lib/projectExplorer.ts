import { invokeCommand } from "./tauriInvoke";
import { isDesktop } from "./tauri";

/** Returns false in the browser preview, where there is no filesystem to reveal. */
export async function revealProject(path: string): Promise<boolean> {
  if (!isDesktop()) return false;
  await invokeCommand<void>("open_project_folder", { path });
  return true;
}
