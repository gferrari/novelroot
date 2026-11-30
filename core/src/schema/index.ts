import {
  BIBLE_SCHEMA,
  CHARACTER_SCHEMA,
  DOCUMENT_SCHEMA,
  LOCATION_SCHEMA,
  NOTE_SCHEMA,
  SCENE_SCHEMA,
  VOICE_SCHEMA,
} from "./schemas.ts";
import type { EntityKind, EntitySchema } from "./types.ts";
import type { WorkspaceSchemas } from "./workspaceSchemas.ts";

export const ENTITY_KINDS: readonly EntityKind[] = [
  "bible",
  "scene",
  "character",
  "voice",
  "location",
  "note",
  "document",
];

export const SYSTEM_SCHEMAS: Record<EntityKind, EntitySchema> = {
  bible: BIBLE_SCHEMA,
  scene: SCENE_SCHEMA,
  character: CHARACTER_SCHEMA,
  voice: VOICE_SCHEMA,
  location: LOCATION_SCHEMA,
  note: NOTE_SCHEMA,
  document: DOCUMENT_SCHEMA,
};

export function isEntityKind(value: string): value is EntityKind {
  return ENTITY_KINDS.includes(value as EntityKind);
}

export function schemaForKind(
  kind: EntityKind,
  workspaceSchemas?: WorkspaceSchemas,
): EntitySchema {
  if (kind === "document" || kind === "bible") return SYSTEM_SCHEMAS[kind];
  return workspaceSchemas?.[kind] ?? SYSTEM_SCHEMAS[kind];
}
