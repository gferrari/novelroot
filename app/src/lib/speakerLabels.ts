export type SpeakerLabel = {
  name: string;
  from: number;
  to: number;
};

export type SpeakerColorEntry = {
  key: string;
  name: string;
  color?: unknown;
};

const SPEAKER_LABEL = /^[ \t]*(?:[-*+][ \t]+)?\*\*([^*\r\n]+:)\*\*/;

export function normalizeSpeakerName(name: string): string {
  return name
    .trim()
    .replace(/^\*\*|\*\*$/g, "")
    .replace(/:$/, "")
    .trim()
    .toLocaleLowerCase("es");
}

export function speakerLabelAt(line: string): SpeakerLabel | null {
  const match = SPEAKER_LABEL.exec(line);
  if (!match) return null;
  const label = match[1];
  const from = match[0].indexOf("**") + 2;
  return {
    name: normalizeSpeakerName(label),
    from,
    to: from + label.length,
  };
}

function hashName(name: string): number {
  let hash = 0;
  const normalized = normalizeSpeakerName(name);
  for (let index = 0; index < normalized.length; index += 1) {
    hash = (hash * 31 + normalized.charCodeAt(index)) & 0xffff;
  }
  return hash;
}

/** Stable across launches; no colour assignment is written into the project. */
export function speakerHue(name: string): number {
  return hashName(name) % 360;
}

export function speakerColor(name: string): string {
  return `hsl(${speakerHue(name)} 65% var(--speaker-lightness))`;
}

/** Only hex colours cross into inline CSS; everything else uses the generated hue. */
export function normalizeCharacterColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const color = value.trim();
  return /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color) ? color : null;
}

/** Assigns every known character a distinct, stable-looking hue by default. */
export function buildSpeakerColors(entries: readonly SpeakerColorEntry[]): Record<string, string> {
  const colors: Record<string, string> = {};
  const used = new Set<number>();
  const sorted = entries.slice().sort((a, b) => a.key.localeCompare(b.key));
  for (const entry of sorted) {
    const explicit = normalizeCharacterColor(entry.color);
    let color = explicit;
    if (!color) {
      let hue = speakerHue(entry.key || entry.name);
      let step = 0;
      while (used.has(Number(hue.toFixed(3))) && step < 360) {
        hue = (hue + 137.508) % 360;
        step += 1;
      }
      hue = Number(hue.toFixed(3));
      used.add(hue);
      color = `hsl(${hue} 65% var(--speaker-lightness))`;
    }
    colors[normalizeSpeakerName(entry.name)] = color;
  }
  return colors;
}
