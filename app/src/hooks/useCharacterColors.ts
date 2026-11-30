import { useEffect, useState } from "react";
import { firstHeading, parseFrontMatter } from "../lib/frontmatter";
import {
  buildSpeakerColors,
  normalizeCharacterColor,
  normalizeSpeakerName,
  type SpeakerColorEntry,
} from "../lib/speakerLabels";
import { listDir, readText } from "../lib/tauri";

/** Every character gets a stable colour; optional front-matter `color` wins. */
export function useCharacterColors(workspace: string | null): Readonly<Record<string, string>> {
  const [colors, setColors] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    if (!workspace) {
      setColors({});
      return;
    }
    let cancelled = false;
    void listDir(`${workspace}/cast`)
      .then(async (entries) => {
        const files = entries.filter((entry) => !entry.isDir && entry.name.endsWith(".md"));
        const characters: SpeakerColorEntry[] = [];
        await Promise.all(
          files.map(async (file) => {
            try {
              const doc = await readText(file.path);
              const { data, body } = parseFrontMatter(doc.content);
              const name = String(data.name || firstHeading(body) || file.name.replace(/\.md$/i, ""));
              characters.push({
                key: String(data.id || normalizeSpeakerName(name)),
                name,
                color: normalizeCharacterColor(data.color) ?? undefined,
              });
            } catch {
              // One unreadable character must not remove colours from the others.
            }
          }),
        );
        if (!cancelled) setColors(buildSpeakerColors(characters));
      })
      .catch(() => {
        if (!cancelled) setColors({});
      });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  return colors;
}
