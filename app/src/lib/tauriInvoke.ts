import { invoke } from "@tauri-apps/api/core";
import { normalizeBackendError } from "./backendError";

/** Single normalization point for structured Rust errors and legacy strings. */
export async function invokeCommand<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (reason) {
    throw normalizeBackendError(reason);
  }
}
