export const THEME_IDS = [
  "system",
  "slate",
  "paper",
  "forest",
  "sand",
  "tinta",
  "terracota",
  "medianoche",
  "oro",
  "cobalto",
  "papel",
  "carbon",
  "oxido",
  "ink",
  "github",
  "lamplight",
  "ocean",
  "novel-glass",
  "neo-glass",
  "obsidiana",
  "espresso",
  "espresso-light",
] as const;

export type ThemeId = (typeof THEME_IDS)[number];
export type ResolvedTheme = Exclude<ThemeId, "system">;

/**
 * Three representative colours per theme: background, surface and accent.
 * They are used only for the swatch in the theme picker.
 */
export const THEME_SWATCH: Record<ResolvedTheme, readonly [string, string, string]> = {
  slate: ["#0b0d10", "#14181e", "#5eead4"],
  paper: ["#fbfaf7", "#f4f1ea", "#b45309"],
  forest: ["#0b1410", "#14241b", "#7bd88f"],
  sand: ["#f6f1e7", "#efe7d7", "#2f6f4e"],
  tinta: ["#171311", "#241c18", "#e07a5f"],
  terracota: ["#f7f1e8", "#ede2d4", "#a44a3f"],
  medianoche: ["#0d1424", "#17223a", "#d6b36a"],
  oro: ["#f3f0e8", "#e6e0d2", "#806018"],
  cobalto: ["#0b1220", "#131e33", "#6c8cff"],
  papel: ["#f5f7fb", "#e7ecf5", "#3157c8"],
  carbon: ["#121212", "#1c1c1c", "#d97745"],
  oxido: ["#f5f3ef", "#e9e5de", "#9a4a2a"],
  ink: ["#000000", "#0e0e0e", "#a3e635"],
  github: ["#0d1117", "#161b22", "#2f81f7"],
  lamplight: ["#160f08", "#26180d", "#ffad4d"],
  ocean: ["#071a24", "#0e2c3b", "#38bdf8"],
  "novel-glass": ["#060810", "#151b2c", "#a78bfa"],
  "neo-glass": ["#03080d", "#07151e", "#5eead4"],
  obsidiana: ["#0a0c11", "#141821", "#a8c7fa"],
  espresso: ["#1e1612", "#2a2018", "#e09052"],
  "espresso-light": ["#f1e4d3", "#e9dbc8", "#964b18"],
};

export function isDarkTheme(theme: ResolvedTheme): boolean {
  return !["paper", "sand", "terracota", "oro", "papel", "oxido", "espresso-light"].includes(theme);
}
