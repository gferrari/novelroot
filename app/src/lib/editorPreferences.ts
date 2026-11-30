export type EditorFontMode = "mono" | "proportional";

export const EDITOR_FONT_KEY = "novelroot.editor-font";

export type EdgeFadeStrength = "clear" | "soft" | "faint";
export const EDGE_FADE_KEY = "novelroot.edge-fade";

export type ContentWidth = "stretch" | "full";
export const CONTENT_WIDTH_KEY = "novelroot.content-width";

export type FontScale = 90 | 100 | 110 | 120 | 125;
export const FONT_SCALE_OPTIONS: readonly FontScale[] = [90, 100, 110, 120, 125];
export const FONT_SCALE_KEY = "novelroot.font-scale";

export function readEditorFontMode(storage: Pick<Storage, "getItem">): EditorFontMode {
  try {
    return storage.getItem(EDITOR_FONT_KEY) === "proportional" ? "proportional" : "mono";
  } catch {
    return "mono";
  }
}

export function writeEditorFontMode(
  storage: Pick<Storage, "setItem">,
  mode: EditorFontMode,
): void {
  try {
    storage.setItem(EDITOR_FONT_KEY, mode);
  } catch {
    // Presentation preferences must never block editing.
  }
}

export function readEdgeFadeStrength(storage: Pick<Storage, "getItem">): EdgeFadeStrength {
  try {
    const value = storage.getItem(EDGE_FADE_KEY);
    return value === "clear" || value === "soft" || value === "faint" ? value : "faint";
  } catch {
    return "faint";
  }
}

export function writeEdgeFadeStrength(
  storage: Pick<Storage, "setItem">,
  strength: EdgeFadeStrength,
): void {
  try {
    storage.setItem(EDGE_FADE_KEY, strength);
  } catch {
    // Presentation preferences must never block editing.
  }
}

export function applyEdgeFadeStrength(strength: EdgeFadeStrength): void {
  document.documentElement.dataset.edgeFade = strength;
}

export function readContentWidth(storage: Pick<Storage, "getItem">): ContentWidth {
  try {
    return storage.getItem(CONTENT_WIDTH_KEY) === "full" ? "full" : "stretch";
  } catch {
    return "stretch";
  }
}

export function writeContentWidth(
  storage: Pick<Storage, "setItem">,
  width: ContentWidth,
): void {
  try {
    storage.setItem(CONTENT_WIDTH_KEY, width);
  } catch {
    // Presentation preferences must never block editing.
  }
}

export function applyContentWidth(width: ContentWidth): void {
  document.documentElement.dataset.contentWidth = width;
}

export function readFontScale(storage: Pick<Storage, "getItem">): FontScale {
  try {
    const value = Number(storage.getItem(FONT_SCALE_KEY));
    return FONT_SCALE_OPTIONS.includes(value as FontScale) ? (value as FontScale) : 100;
  } catch {
    return 100;
  }
}

export function writeFontScale(
  storage: Pick<Storage, "setItem">,
  scale: FontScale,
): void {
  try {
    storage.setItem(FONT_SCALE_KEY, String(scale));
  } catch {
    // Presentation preferences must never block editing.
  }
}

export function applyFontScale(scale: FontScale): void {
  document.documentElement.dataset.fontScale = String(scale);
}
