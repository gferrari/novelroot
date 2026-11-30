import type { FileSystemPort } from "../../../core/src/filesystem.ts";
import { archiveFile, listDir, readText, saveText } from "./tauri";

/** Tauri remains the desktop filesystem boundary; core only knows this port. */
export const appFileSystem: FileSystemPort = {
  read: readText,
  list: listDir,
  save: saveText,
  archive: archiveFile,
};
