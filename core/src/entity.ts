import {
  buildValues,
  parseEntity,
  serializeEntity,
  valuesSignature,
} from "./document.ts";
import type { FileDoc, FileSystemPort, SaveOutcome } from "./filesystem.ts";
import type { EntitySchema, EntityValues } from "./schema/types.ts";

export type LoadedEntity = {
  doc: FileDoc;
  values: EntityValues;
  signature: string;
};

export type EntitySummary = {
  path: string;
  id: string;
  title: string;
  values: EntityValues;
  mtimeMs: number;
};

export type SaveEntityResult = {
  outcome: SaveOutcome;
  content: string;
  values: EntityValues;
};

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
}

export async function loadEntity(
  fs: FileSystemPort,
  path: string,
  schema: EntitySchema,
): Promise<LoadedEntity> {
  const doc = await fs.read(path);
  return entityFromDocument(doc, schema);
}

export function entityFromDocument(doc: FileDoc, schema: EntitySchema): LoadedEntity {
  const parsed = parseEntity(doc.content);
  const id = parsed.frontMatter.find((entry) => entry.key === "id")?.value || fileName(doc.path);
  const values = buildValues(parsed, schema, id);
  return { doc, values, signature: valuesSignature(values) };
}

export async function listEntities(
  fs: FileSystemPort,
  folderPath: string,
  schema: EntitySchema,
): Promise<EntitySummary[]> {
  const entries = await fs.list(folderPath);
  const markdown = entries.filter((entry) => !entry.isDir && entry.name.endsWith(".md"));

  const summaries = await Promise.all(
    markdown.map(async (entry) => {
      const fallbackId = entry.name.replace(/\.md$/i, "");
      try {
        const loaded = await loadEntity(fs, entry.path, schema);
        const id = String(loaded.values.id || fallbackId);
        const title = String(loaded.values[schema.titleKey] || fallbackId);
        return {
          path: entry.path,
          id,
          title,
          values: loaded.values,
          mtimeMs: loaded.doc.mtimeMs,
        };
      } catch {
        return {
          path: entry.path,
          id: fallbackId,
          title: fallbackId,
          values: { id: fallbackId },
          mtimeMs: entry.mtimeMs,
        };
      }
    }),
  );

  return summaries.sort((a, b) =>
    a.title.localeCompare(b.title, "es", { numeric: true, sensitivity: "base" }),
  );
}

export function prepareEntitySave(
  loaded: LoadedEntity,
  schema: EntitySchema,
  values: EntityValues,
): { content: string; changed: boolean } {
  const content = serializeEntity(parseEntity(loaded.doc.content), schema, values);
  return { content, changed: content !== loaded.doc.content };
}

export async function saveEntity(
  fs: FileSystemPort,
  loaded: LoadedEntity,
  schema: EntitySchema,
  values: EntityValues,
  force = false,
): Promise<SaveEntityResult> {
  const prepared = prepareEntitySave(loaded, schema, values);
  if (!prepared.changed) {
    return {
      outcome: { kind: "saved", mtimeMs: loaded.doc.mtimeMs, backup: null },
      content: prepared.content,
      values,
    };
  }
  const outcome = await fs.save(
    loaded.doc.path,
    prepared.content,
    force ? null : loaded.doc.mtimeMs,
  );
  return { outcome, content: prepared.content, values };
}

export async function archiveEntityFile(
  fs: FileSystemPort,
  path: string,
  workspace: string,
): Promise<string> {
  return fs.archive(path, workspace);
}
