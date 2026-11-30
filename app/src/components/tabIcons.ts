import {
  BookOpen,
  FileCode,
  FileText,
  GitBranch,
  IdCard,
  ListTree,
  Map,
  MapPin,
  Mic,
  PenLine,
  StickyNote,
  Users,
} from "lucide-react";

/**
 * One icon per tab concept so every mode switch uses the same visual language.
 * The values are components, never literal glyphs, and keep lucide's size and
 * currentColor behavior.
 */
export const TAB_ICONS = {
  read: BookOpen,
  edit: PenLine,
  source: FileCode,
  map: Map,
  routes: GitBranch,
  sheet: IdCard,
  voice: Mic,
  documents: FileText,
  notes: StickyNote,
  locations: MapPin,
  sceneKind: ListTree,
  characterKind: Users,
} as const;
