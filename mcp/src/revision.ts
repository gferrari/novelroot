import { createHash } from "node:crypto";

/** Stable short content revision, suitable for conditional reads and writes. */
export function revisionOf(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex").slice(0, 12);
}

export function projectRevision(entries: readonly { path: string; revision: string }[]): string {
  const hash = createHash("sha256");
  for (const entry of [...entries].sort((a, b) => a.path.localeCompare(b.path))) {
    hash.update(`${entry.path}\0${entry.revision}\n`);
  }
  return hash.digest("hex").slice(0, 12);
}
