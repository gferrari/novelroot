export type EntityKind = "bible" | "scene" | "character" | "voice" | "location" | "note" | "document";

export type FolderId =
  | "bible"
  | "structure"
  | "script"
  | "cast"
  | "style"
  | "locations"
  | "media"
  | "documents"
  | "notes";

export type FieldType = "text" | "textarea" | "number" | "select" | "ref" | "readonly";
export type SectionType = "text" | "list";
export type ListStyle = "unordered" | "ordered";

export type SelectOption = {
  value: string;
  label: string;
  /** Optional semantic tone, used for movement colours. */
  tone?: string;
  /** What this option means, shown as a hint in menus and structure rows. */
  description?: string;
};

export type FieldSpec = {
  key: string;
  label: string;
  type: FieldType;
  help?: string;
  placeholder?: string;
  options?: readonly SelectOption[];
  ref?: FolderId;
  required?: boolean;
  wide?: boolean;
  rows?: number;
  /** Written and preserved in the file, but not shown in this form. */
  hidden?: boolean;
  /** Generated or migration-only: shown as read-only, never edited. */
  derived?: boolean;
  /** Remove the front-matter line when this optional field is cleared. */
  removeWhenEmpty?: boolean;
};

export type SectionSpec = {
  key: string;
  heading: string;
  label: string;
  type: SectionType;
  listStyle?: ListStyle;
  help?: string;
  placeholder?: string;
  /** Project-specific section, visually separated from the system schema. */
  custom?: boolean;
  rows?: number;
};

export type LayoutItem =
  | { type: "field"; key: string }
  | { type: "row"; keys: string[]; variant?: string }
  | { type: "section"; key: string };

export type EntitySchema = {
  kind: EntityKind;
  folder: FolderId;
  label: string;
  singular: string;
  /** Front-matter key used for the visible title. */
  titleKey: string;
  /** Whether the `# Heading` is derived from the title field on save. */
  syncTitle?: boolean;
  fields: readonly FieldSpec[];
  sections: readonly SectionSpec[];
  /** Explicit order of fields, compact rows and sections. */
  layout?: readonly LayoutItem[];
};

export type EntityValue = string | string[];
export type EntityValues = Record<string, EntityValue>;
export type RefOptions = Partial<Record<FolderId, SelectOption[]>>;
