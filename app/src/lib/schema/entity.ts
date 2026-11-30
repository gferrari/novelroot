import {
  archiveEntityFile as archiveEntityWithFileSystem,
  listEntities as listEntitiesWithFileSystem,
  loadEntity as loadEntityWithFileSystem,
  saveEntity as saveEntityWithFileSystem,
  type EntitySummary,
  type LoadedEntity,
  type SaveEntityResult,
} from "../../../../core/src/entity.ts";
import { createEntityContent } from "../../../../core/src/document.ts";
import type { FileDoc } from "../../../../core/src/filesystem.ts";
import type { EntitySchema, EntityValues } from "../../../../core/src/schema/types.ts";
import { appFileSystem } from "../filesystem";
import { writeNewText } from "../tauri";

export type { EntitySummary, LoadedEntity, SaveEntityResult } from "../../../../core/src/entity.ts";

export function loadEntity(path: string, schema: EntitySchema): Promise<LoadedEntity> {
  return loadEntityWithFileSystem(appFileSystem, path, schema);
}

export function listEntities(folderPath: string, schema: EntitySchema): Promise<EntitySummary[]> {
  return listEntitiesWithFileSystem(appFileSystem, folderPath, schema);
}

export function saveEntity(
  loaded: LoadedEntity,
  schema: EntitySchema,
  values: EntityValues,
  force = false,
): Promise<SaveEntityResult> {
  return saveEntityWithFileSystem(appFileSystem, loaded, schema, values, force);
}

export function createEntityFile(
  path: string,
  schema: EntitySchema,
  values: EntityValues,
  id: string,
  title?: string,
): Promise<FileDoc> {
  return writeNewText(path, createEntityContent(schema, values, id, title));
}

export function createDocumentFile(
  path: string,
  schema: EntitySchema,
  title: string,
  id: string,
): Promise<FileDoc> {
  return createEntityFile(path, schema, { title, body: "" }, id, title);
}

export function archiveEntityFile(path: string, workspace: string): Promise<string> {
  return archiveEntityWithFileSystem(appFileSystem, path, workspace);
}
