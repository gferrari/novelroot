import type { ActivityActor, ActivityEntry } from "../../core/src/activity.ts";
import { createEntityContent, sceneIdFromTitle, slugify, uniqueId } from "../../core/src/document.ts";
import {
  entityFromDocument,
  listEntities,
  prepareEntitySave,
  saveEntity as saveEntityWithCore,
  type EntitySummary,
} from "../../core/src/entity.ts";
import type { DirEntry, FileDoc } from "../../core/src/filesystem.ts";
import { normalizePath, parseWorkspaceRelativePath } from "../../core/src/paths.ts";
import {
  searchProject,
  parseProjectSearch,
  validateEntityValues,
  validateProject,
  type ProjectValidationReport,
} from "../../core/src/project.ts";
import {
  runtimeDerivedFromConfig,
  simulateScript,
  type RuntimeDerived,
  type RuntimeState,
} from "../../core/src/runtime.ts";
import { parseScript } from "../../core/src/scriptBlocks.ts";
import {
  buildMatrixIndex,
  contextPacketMarkdown,
  filterMatrixDialogue,
  filterMatrixScenes,
  matrixSceneValues,
  parseMatrixScript,
  speakerAliasesFromConfig,
  type MatrixCheck,
  type MatrixBlockRef,
  type MatrixDialogueFilters,
  type MatrixIndex,
  type MatrixMediaInput,
  type MatrixSceneFilters,
  type MatrixSceneInput,
  type MatrixScriptInput,
} from "../../core/src/matrices.ts";
import { parseMediaIndex } from "../../core/src/media.ts";
import type { FlowSceneRef } from "../../core/src/scriptFlow.ts";
import { parseScriptForReading } from "../../core/src/scriptReader.ts";
import { firstHeading, replaceFirstHeading } from "../../core/src/scriptTitle.ts";
import { ENTITY_KINDS, schemaForKind } from "../../core/src/schema/index.ts";
import { parseWorkspaceConfig, workspaceSchemasFromConfig, type WorkspaceSchemas } from "../../core/src/schema/workspaceSchemas.ts";
import type { EntityKind, EntityValues } from "../../core/src/schema/types.ts";
import { WORKSPACE_CONFIG_PATHS, WORKSPACE_META_DIRS } from "../../core/src/workspacePaths.ts";
import { latestActivityForFile, readActivity, recordActivity } from "./activity.ts";
import { isNotFound, NodeWorkspaceFileSystem } from "./filesystem.ts";
import { MatrixCache } from "./matrixCache.ts";
import { projectRevision, revisionOf } from "./revision.ts";

export type EntityLocator = {
  type: EntityKind;
  id?: string;
  path?: string;
};

export type EntityDetail = "meta" | "fields" | "full";
export type ScriptMode = "outline" | "range" | "full";

type CachedDoc = {
  revision: string;
  doc: FileDoc;
};

function nonEmptyFields(values: EntityValues, keys: readonly string[]): EntityValues {
  return Object.fromEntries(
    keys
      .filter((key) => {
        const value = values[key];
        return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== "";
      })
      .map((key) => [key, values[key]]),
  );
}

function compactIssues(issues: ProjectValidationReport["issues"]) {
  return issues.map(({ severity, code, path, key, value, block, message }) => ({
    severity,
    code,
    path,
    ...(key ? { key } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(block !== undefined ? { block } : {}),
    message,
  }));
}

function trimBlockRef(ref: MatrixBlockRef | null, limit: number): MatrixBlockRef | null {
  if (!ref) return null;
  if (limit <= 0) return { ...ref, text: "" };
  const text = ref.text.length > limit ? `${ref.text.slice(0, Math.max(0, limit - 1))}…` : ref.text;
  return { ...ref, text };
}

function activityMetadata(entry: ActivityEntry | null, mtimeMs: number) {
  return {
    activity: entry
      ? {
          at: entry.at,
          actor: entry.actor,
          action: entry.action,
          mtime: entry.mtime ?? 0,
        }
      : null,
    activityStale:
      entry?.mtime !== undefined ? mtimeMs > entry.mtime : false,
  };
}

export type ValidationScope = {
  type?: EntityKind;
  id?: string;
  path?: string;
  /** Scene chapter, for validating one chapter and its scripts. */
  chapter?: string;
};

type ValidationSelection = {
  paths: Set<string>;
  entityCount: number;
  scriptCount: number;
};

function entityKindForPath(path: string, schemas: WorkspaceSchemas): EntityKind | null {
  const folder = normalizePath(path).split("/")[0];
  return ENTITY_KINDS.find(
    (kind) => schemaForKind(kind, schemas).folder === folder,
  ) ?? null;
}

/**
 * Selects the reported scope without shrinking the whole project: the full
 * document set still resolves references, duplicates and script targets, but
 * only issues inside the selected paths are returned.
 */
function selectValidationScope(
  entities: readonly FileDoc[],
  scripts: readonly FileDoc[],
  schemas: WorkspaceSchemas,
  scope: ValidationScope,
): ValidationSelection | null {
  if (!scope.type && !scope.id && !scope.path && !scope.chapter) return null;

  const entityRecords = entities.flatMap((doc) => {
    const kind = entityKindForPath(doc.path, schemas);
    if (!kind) return [];
    const loaded = entityFromDocument(doc, schemaForKind(kind, schemas));
    const fallback = doc.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
    return [{
      doc,
      kind,
      id: String(loaded.values.id || fallback),
      chapter: String(loaded.values.chapter ?? "").trim(),
    }];
  });
  const scriptRecords = scripts.map((doc) => ({
    doc,
    path: normalizePath(doc.path),
    id: doc.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "",
  }));

  let selectedEntities = entityRecords;
  let selectedScripts = scriptRecords;

  if (scope.path) {
    const target = normalizePath(scope.path).toLowerCase();
    const pathEntities = entityRecords.filter(
      (record) => normalizePath(record.doc.path).toLowerCase() === target,
    );
    const pathScripts = scriptRecords.filter(
      (record) => record.path.toLowerCase() === target,
    );
    for (const scene of pathEntities.filter((record) => record.kind === "scene")) {
      const script = scriptRecords.find(
        (record) => record.id === scene.id,
      );
      if (script && !pathScripts.includes(script)) pathScripts.push(script);
    }
    selectedEntities = pathEntities;
    selectedScripts = pathScripts;
  }

  if (scope.type) {
    selectedEntities = selectedEntities.filter((record) => record.kind === scope.type);
    if (scope.type === "scene") {
      const sceneIds = new Set(selectedEntities.map((record) => record.id));
      selectedScripts = selectedScripts.filter((record) => sceneIds.has(record.id));
    } else {
      selectedScripts = [];
    }
  }

  if (scope.id) {
    selectedEntities = selectedEntities.filter((record) => record.id === scope.id);
    selectedScripts = selectedScripts.filter((record) => record.id === scope.id);
  }

  if (scope.chapter) {
    const chapter = scope.chapter.trim();
    const sceneIds = new Set(
      entityRecords
        .filter((record) => record.kind === "scene" && record.chapter === chapter)
        .map((record) => record.id),
    );
    selectedEntities = selectedEntities.filter(
      (record) => record.kind === "scene" && record.chapter === chapter,
    );
    selectedScripts = selectedScripts.filter((record) => sceneIds.has(record.id));
  }

  return {
    paths: new Set([
      ...selectedEntities.map((record) => normalizePath(record.doc.path).toLowerCase()),
      ...selectedScripts.map((record) => record.path.toLowerCase()),
    ]),
    entityCount: selectedEntities.length,
    scriptCount: selectedScripts.length,
  };
}

export class WorkspaceService {
  private readonly fs: NodeWorkspaceFileSystem;
  private readonly cache = new Map<string, CachedDoc>();

  constructor(fs: NodeWorkspaceFileSystem) {
    this.fs = fs;
  }

  async config(): Promise<unknown> {
    for (const configPath of WORKSPACE_CONFIG_PATHS) {
      try {
        const doc = await this.fs.read(await this.fs.resolve(configPath));
        return parseWorkspaceConfig(doc.content);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    return {};
  }

  async schemas(): Promise<WorkspaceSchemas> {
    return workspaceSchemasFromConfig(await this.config());
  }

  async derived(): Promise<Record<string, RuntimeDerived>> {
    const config = await this.config();
    const value = config && typeof config === "object"
      ? (config as { derived?: unknown }).derived
      : undefined;
    return runtimeDerivedFromConfig(value);
  }

  async listWorkspace(options: {
    type?: EntityKind;
    includeItems?: boolean;
    ifNoneMatch?: string;
  } = {}): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const kinds = options.type ? [options.type] : [...ENTITY_KINDS];
    const counts = {} as Record<EntityKind, number> & { scripts: number };
    const items: { type: EntityKind; id: string; title: string; path: string; chapter: string }[] = [];
    const revisionEntries: { path: string; revision: string }[] = [];

    for (const kind of kinds) {
      const schema = schemaForKind(kind, schemas);
      const folder = await this.fs.resolve(schema.folder);
      let entries: DirEntry[] = [];
      try {
        entries = await this.fs.list(folder);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
      const markdown = entries.filter((entry) => !entry.isDir && entry.name.endsWith(".md"));
      counts[kind] = markdown.length;
      for (const entry of markdown) {
        const doc = await this.readCached(entry.path);
        revisionEntries.push({ path: this.fs.relative(entry.path), revision: revisionOf(doc.content) });
        if (options.includeItems === false) continue;
        const loaded = entityFromDocument(doc, schema);
        items.push({
          type: kind,
          id: String(loaded.values.id || entry.name.replace(/\.md$/i, "")),
          title: String(loaded.values[schema.titleKey] || loaded.values.id || entry.name.replace(/\.md$/i, "")),
          path: this.fs.relative(entry.path),
          chapter: kind === "scene" ? String(loaded.values.chapter ?? "").trim() : "",
        });
      }
    }

    const scriptFolder = await this.fs.resolve("script");
    let scriptEntries: DirEntry[];
    try {
      scriptEntries = await this.fs.list(scriptFolder);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      scriptEntries = [];
    }
    const scripts = scriptEntries.filter((entry) => !entry.isDir && entry.name.endsWith(".md"));
    counts.scripts = scripts.length;
    for (const entry of scripts) {
      revisionEntries.push({
        path: this.fs.relative(entry.path),
        revision: revisionOf((await this.readCached(entry.path)).content),
      });
    }

    const revision = projectRevision(revisionEntries);
    if (options.ifNoneMatch === revision) return { notModified: true, revision };
    const sorted = items.sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
    const folders = Object.fromEntries(
      kinds.map((kind) => [kind, `${schemaForKind(kind, schemas).folder}/`]),
    );
    if (kinds.includes("scene")) folders.script = "script/";
    const chapterNumber = (value: string) => {
      const trimmed = value.trim();
      if (!trimmed) return Number.POSITIVE_INFINITY;
      const number = Number(trimmed);
      return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
    };
    const sceneOrder = sorted
      .filter((item) => item.type === "scene")
      .sort(
        (a, b) =>
          chapterNumber(a.chapter) - chapterNumber(b.chapter) ||
          a.title.localeCompare(b.title, "es", { numeric: true, sensitivity: "base" }) ||
          a.id.localeCompare(b.id),
      )
      .map((item) => item.id);
    const scriptIds = scripts
      .map((entry) => entry.name.replace(/\.md$/i, ""))
      .sort((a, b) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" }));
    return {
      counts,
      revision,
      ...(options.includeItems === false
        ? {}
        : {
            folders,
            columns: ["type", "id", "title", "path"],
            items: sorted.map((item) => [item.type, item.id, item.title, item.path]),
            ...(kinds.includes("scene")
              ? { sceneOrder, scripts: scriptIds }
              : {}),
          }),
    };
  }

  async readEntity(
    locator: EntityLocator,
    options: {
      detail?: EntityDetail;
      fields?: string[];
      includeContent?: boolean;
      ifNoneMatch?: string;
    } = {},
  ): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const schema = schemaForKind(locator.type, schemas);
    const { absolutePath, relativePath } = await this.resolveEntity(locator, schemas);
    const doc = await this.readCached(absolutePath);
    const revision = revisionOf(doc.content);
    if (options.ifNoneMatch === revision) return { notModified: true, revision };

    const loaded = entityFromDocument(doc, schema);
    const id = String(loaded.values.id || absolutePath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") || "");
    const activity = await latestActivityForFile(this.fs, relativePath);
    const base = {
      type: locator.type,
      id,
      title: String(loaded.values[schema.titleKey] || id),
      path: relativePath,
      revision,
      mtime: doc.mtimeMs,
      ...activityMetadata(activity, doc.mtimeMs),
    };
    const detail = options.detail ?? "meta";
    if (detail === "meta") {
      return {
        ...base,
        fieldKeys: schema.fields.filter((field) => !field.derived).map((field) => field.key),
        sectionKeys: schema.sections.map((section) => section.key),
      };
    }
    const keys = options.fields?.length
      ? options.fields
      : [...schema.fields.map((field) => field.key), ...schema.sections.map((section) => section.key)];
    return {
      ...base,
      fields: nonEmptyFields(loaded.values, keys),
      ...(options.includeContent ? { content: doc.content } : {}),
    };
  }

  async readScript(
    locator: { sceneId?: string; path?: string },
    options: {
      mode?: ScriptMode;
      startLine?: number;
      endLine?: number;
      maxChars?: number;
      includeBlocks?: boolean;
      ifNoneMatch?: string;
    } = {},
  ): Promise<Record<string, unknown>> {
    const relativePath = await this.resolveScriptPath(locator);
    const absolutePath = await this.fs.resolve(relativePath);
    const doc = await this.readCached(absolutePath);
    const revision = revisionOf(doc.content);
    if (options.ifNoneMatch === revision) return { notModified: true, revision };

    const schemas = await this.schemas();
    const sceneRelative = relativePath.replace(/^script\//i, "structure/");
    let scene: Record<string, unknown> | null = null;
    try {
      const sceneDoc = await this.readCached(await this.fs.resolve(sceneRelative));
      const loaded = entityFromDocument(sceneDoc, schemaForKind("scene", schemas));
      scene = {
        id: String(loaded.values.id || ""),
        title: String(loaded.values.title || ""),
        flow: String(loaded.values.flow || "story"),
        checkpoint: String(loaded.values.checkpoint || "").toLowerCase() === "true",
        terminal: String(loaded.values.terminal || "").toLowerCase() === "true",
        cluster: String(loaded.values.cluster || ""),
        location: String(loaded.values.location || ""),
        locationDetail: String(loaded.values.locationDetail || ""),
        time: String(loaded.values.time || ""),
        summary: String(loaded.values.summary || ""),
      };
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    const title = scene ? String(scene.title || "") || firstHeading(doc.content) : firstHeading(doc.content);
    const mode = options.mode ?? "outline";
    const lines = doc.content.replace(/\r\n?/g, "\n").split("\n");
    const activity = await latestActivityForFile(this.fs, relativePath);
    const base = {
      sceneId: relativePath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "",
      title,
      path: relativePath,
      revision,
      mtime: doc.mtimeMs,
      ...activityMetadata(activity, doc.mtimeMs),
      totalLines: lines.length,
      scene,
    };
    if (mode === "outline") {
      const blocks = parseScriptForReading(doc.content);
      const parsed = parseScript(doc.content);
      const counts: Record<string, number> = {};
      const choices: {
        text: string;
        target?: string;
        flag?: string;
        condition?: string;
        unless?: string;
        block?: number;
      }[] = [];
      const jumps: { target?: string; condition?: string; unless?: string; block?: number }[] = [];
      const sets: { variable: string; operator: string; value: string; block?: number }[] = [];
      for (const block of blocks) {
        counts[block.type] = (counts[block.type] ?? 0) + 1;
      }
      parsed.blocks.forEach((block, blockIndex) => {
        if (block.type === "choice") {
          for (const option of block.options) {
            choices.push({
              text: option.text,
              ...(option.target ? { target: option.target } : {}),
              ...(option.flag ? { flag: option.flag } : {}),
              ...(option.condition ? { condition: option.condition } : {}),
              ...(option.unless ? { unless: option.unless } : {}),
              block: blockIndex,
            });
          }
        } else if (block.type === "jump") {
          jumps.push({
            ...(block.target ? { target: block.target } : {}),
            ...(block.condition ? { condition: block.condition } : {}),
            ...(block.unless ? { unless: block.unless } : {}),
            block: blockIndex,
          });
        } else if (block.type === "set") {
          sets.push({
            variable: block.variable,
            operator: block.operator,
            value: block.value,
            block: blockIndex,
          });
        }
      });
      return { ...base, blockCounts: counts, choices, jumps, sets };
    }
    if (mode === "full") {
      return {
        ...base,
        content: doc.content,
        ...(options.includeBlocks ? { blocks: parseScriptForReading(doc.content) } : {}),
      };
    }

    const start = Math.max(1, Math.trunc(options.startLine ?? 1));
    const requestedEnd = Math.max(start, Math.trunc(options.endLine ?? lines.length));
    const maxChars = Math.max(200, Math.min(20_000, Math.trunc(options.maxChars ?? 8_000)));
    const selected: string[] = [];
    let chars = 0;
    let end = start - 1;
    for (let line = start; line <= requestedEnd && line <= lines.length; line += 1) {
      const text = lines[line - 1];
      if (selected.length > 0 && chars + text.length + 1 > maxChars) break;
      selected.push(text);
      chars += text.length + 1;
      end = line;
    }
    return {
      ...base,
      startLine: start,
      endLine: end,
      truncated: end < Math.min(requestedEnd, lines.length),
      content: selected.join("\n"),
    };
  }

  async search(query: string, limit = 20): Promise<Record<string, unknown>> {
    const documents = await this.markdownDocuments();
    const parsed = parseProjectSearch(query);
    const matches = searchProject(documents, query, limit);
    return {
      query: parsed,
      matches,
      count: matches.length,
      truncated: matches.length >= limit,
    };
  }

  async recentActivity(options: {
    since?: string;
    actor?: ActivityActor;
    limit?: number;
  } = {}): Promise<Record<string, unknown>> {
    const since = options.since;
    const sinceMs = since === undefined ? null : Date.parse(since);
    if (since !== undefined && !Number.isFinite(sinceMs)) {
      throw new Error("since debe ser una fecha ISO 8601 válida.");
    }
    const limit = Math.max(1, Math.min(200, Math.trunc(options.limit ?? 50)));
    const entries = await readActivity(this.fs);
    const filtered = entries
      .map((entry, index) => ({ entry, index, time: Date.parse(entry.at) }))
      .filter(({ entry, time }) => {
        if (options.actor && entry.actor !== options.actor) return false;
        if (sinceMs !== null && time < sinceMs) return false;
        return true;
      })
      .sort((a, b) => b.time - a.time || b.index - a.index)
      .slice(0, limit)
      .map(({ entry }) => ({
        path: entry.path,
        at: entry.at,
        actor: entry.actor,
        action: entry.action,
        mtime: entry.mtime ?? 0,
      }));
    return { entries: filtered, count: filtered.length };
  }

  async simulate(input: {
    startScene?: string;
    choices?: readonly (number | string)[];
    state?: RuntimeState;
    maxSteps?: number;
  } = {}): Promise<Record<string, unknown>> {
    const [schemas, documents, derived] = await Promise.all([
      this.schemas(),
      this.markdownDocuments(),
      this.derived(),
    ]);
    const scriptFolder = schemaForKind("scene", schemas).folder.replace(/structure$/, "script");
    const scripts = documents
      .filter((doc) => normalizePath(doc.path).split("/")[0] === scriptFolder)
      .map((doc) => ({
        sceneId: doc.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "",
        path: normalizePath(doc.path),
        content: doc.content,
      }));
    const sceneSchema = schemaForKind("scene", schemas);
    const scenes: FlowSceneRef[] = documents
      .filter((doc) => normalizePath(doc.path).split("/")[0] === sceneSchema.folder)
      .map((doc) => {
        const loaded = entityFromDocument(doc, sceneSchema);
        const flow = String(loaded.values.flow ?? "").trim();
        return {
          id: String(loaded.values.id || (doc.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "")),
          title: String(loaded.values.title || loaded.values.id || ""),
          chapter: String(loaded.values.chapter ?? ""),
          ...(flow === "story" || flow === "branch" || flow === "system" ? { flow } : {}),
          terminal: String(loaded.values.terminal ?? "").toLowerCase() === "true",
        };
      });
    const result = simulateScript({
      scripts,
      scenes,
      startScene: input.startScene,
      choices: input.choices,
      state: input.state,
      derived,
      maxSteps: input.maxSteps,
    });
    const issues = result.issues.slice(0, 20).map((issue) => ({
      severity: issue.severity,
      code: issue.code,
      ...(issue.sceneId ? { sceneId: issue.sceneId } : {}),
      ...(issue.path ? { path: issue.path } : {}),
      ...(issue.block !== undefined ? { block: issue.block } : {}),
      ...(issue.key ? { key: issue.key } : {}),
      ...(issue.value !== undefined ? { value: issue.value } : {}),
      message: issue.message,
    }));
    const trace = result.trace.slice(-100);
    return {
      status: result.status,
      sceneId: result.sceneId,
      blockIndex: result.blockIndex,
      state: result.state,
      derived: result.derived,
      ...(result.visibleOptions ? { visibleOptions: result.visibleOptions } : {}),
      ...(result.error ? { error: result.error } : {}),
      trace,
      traceTruncated: result.trace.length > trace.length,
      issues,
      issuesTruncated: result.issues.length > issues.length,
    };
  }

  /**
   * Matrices are derived on every read from Markdown. Only the script parse is
   * cached, keyed by file revision, in the disposable workspace metadata dir.
   */
  private async matrixData(): Promise<{ index: MatrixIndex; revision: string }> {
    const schemas = await this.schemas();
    const config = await this.config();
    const speakerAliases = speakerAliasesFromConfig(
      config && typeof config === "object" && !Array.isArray(config)
        ? (config as { speakerAliases?: unknown }).speakerAliases
        : undefined,
    );
    const documents = await this.markdownDocuments();
    const folderOf = (doc: FileDoc) => normalizePath(doc.path).split("/")[0];
    const idOf = (docPath: string) =>
      docPath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
    const sceneSchema = schemaForKind("scene", schemas);
    const scriptFolder = sceneSchema.folder.replace(/structure$/, "script");
    const revisionEntries: { path: string; revision: string }[] = [];
    const remember = (relativePath: string, content: string) => {
      revisionEntries.push({ path: relativePath, revision: revisionOf(content) });
    };

    const scenes: MatrixSceneInput[] = [];
    for (const doc of documents.filter((entry) => folderOf(entry) === sceneSchema.folder)) {
      remember(doc.path, doc.content);
      const loaded = entityFromDocument(doc, sceneSchema);
      const id = String(loaded.values.id || idOf(doc.path));
      scenes.push({
        id,
        path: normalizePath(doc.path),
        revision: revisionOf(doc.content),
        values: matrixSceneValues(loaded.values, id),
      });
    }

    const characterSchema = schemaForKind("character", schemas);
    const cast = documents
      .filter((entry) => folderOf(entry) === characterSchema.folder)
      .map((doc) => {
        remember(doc.path, doc.content);
        const loaded = entityFromDocument(doc, characterSchema);
        const id = String(loaded.values.id || idOf(doc.path));
        return { id, name: String(loaded.values.name || id) };
      });

    const noteSchema = schemaForKind("note", schemas);
    const notes = documents
      .filter((entry) => folderOf(entry) === noteSchema.folder)
      .map((doc) => {
        remember(doc.path, doc.content);
        const loaded = entityFromDocument(doc, noteSchema);
        const id = String(loaded.values.id || idOf(doc.path));
        return {
          id,
          title: String(loaded.values.title || id),
          target: String(loaded.values.target ?? ""),
          status: String(loaded.values.status ?? "open"),
          anchorLine: loaded.values.anchorLine as number | string | undefined,
          anchorText: String(loaded.values.anchorText ?? ""),
          body: String(loaded.values.body ?? ""),
        };
      });

    const locationSchema = schemaForKind("location", schemas);
    const locations = documents
      .filter((entry) => folderOf(entry) === locationSchema.folder)
      .map((doc) => {
        remember(doc.path, doc.content);
        const loaded = entityFromDocument(doc, locationSchema);
        const id = String(loaded.values.id || idOf(doc.path));
        return { id, name: String(loaded.values.name || id) };
      });

    const cache = await MatrixCache.open(this.fs.root, {
      persist: process.env.NOVELROOT_MATRIX_CACHE !== "off",
    });
    const seen = new Set<string>();
    const scripts: MatrixScriptInput[] = [];
    for (const doc of documents.filter((entry) => folderOf(entry) === scriptFolder)) {
      remember(doc.path, doc.content);
      const relative = normalizePath(doc.path);
      const revision = revisionOf(doc.content);
      const sceneId = idOf(relative);
      let parsed = cache.get(relative, revision);
      if (!parsed) {
        parsed = parseMatrixScript({ sceneId, path: relative, content: doc.content });
        cache.set(relative, {
          revision,
          mtimeMs: doc.mtimeMs,
          size: doc.size,
          parse: parsed,
        });
      }
      seen.add(relative);
      scripts.push({ sceneId, path: relative, content: doc.content, revision, parsed });
    }
    cache.prune(seen);
    await cache.flush();

    let media: MatrixMediaInput[] | undefined;
    try {
      const doc = await this.readCached(await this.fs.resolve("media/index.json"));
      remember("media/index.json", doc.content);
      media = parseMediaIndex(doc.content).assets.map((asset) => ({
        id: asset.id,
        kind: asset.kind,
      }));
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }

    const index = buildMatrixIndex({ scenes, scripts, cast, notes, locations, media, speakerAliases });
    return { index, revision: projectRevision(revisionEntries) };
  }

  async getSceneMatrix(
    filters: MatrixSceneFilters = {},
    options: { fields?: string[] } = {},
  ): Promise<Record<string, unknown>> {
    const { index, revision } = await this.matrixData();
    const scenes = filterMatrixScenes(index, filters);
    const filtered = Boolean(filters.chapter || filters.location || filters.character);
    const sceneIds = new Set(scenes.map((scene) => scene.id));
    const checks: MatrixCheck[] = filtered
      ? index.checks.filter((check) => !check.sceneId || sceneIds.has(check.sceneId))
      : index.checks;
    const fields = [...new Set((options.fields ?? []).map((field) => field.trim()).filter(Boolean))];
    const known = new Set<string>(index.scenes.flatMap((scene) => Object.keys(scene)));
    const unknownFields = fields.filter((field) => !known.has(field)).sort();
    const projected = fields.length === 0
      ? scenes
      : scenes.map((scene) => {
          const output: Record<string, unknown> = { id: scene.id };
          for (const field of fields) {
            if (known.has(field)) output[field] = (scene as unknown as Record<string, unknown>)[field];
          }
          return output;
        });
    return {
      revision,
      count: projected.length,
      scenes: projected,
      ...(fields.length > 0 ? { fields } : {}),
      ...(unknownFields.length > 0 ? { unknownFields } : {}),
      checkCount: checks.length,
      checks,
    };
  }

  async listDialogueRows(
    filters: MatrixDialogueFilters,
    options: { limit?: number; offset?: number; contextChars?: number } = {},
  ): Promise<Record<string, unknown>> {
    const { index, revision } = await this.matrixData();
    const all = filterMatrixDialogue(index, filters);
    const limit = Math.max(1, Math.min(500, Math.trunc(options.limit ?? 100)));
    const offset = Math.max(0, Math.trunc(options.offset ?? 0));
    const contextChars = Math.max(0, Math.min(2000, Math.trunc(options.contextChars ?? 240)));
    const rows = all.slice(offset, offset + limit).map((row) => ({
      ...row,
      previous: trimBlockRef(row.previous, contextChars),
      next: trimBlockRef(row.next, contextChars),
    }));
    const speakers = new Map<string, { speaker: string; count: number; characterIds: string[]; match: string }>();
    for (const row of all) {
      const current = speakers.get(row.speaker) ?? {
        speaker: row.speaker,
        count: 0,
        characterIds: row.characterIds,
        match: row.speakerMatch,
      };
      current.count += 1;
      speakers.set(row.speaker, current);
    }
    return {
      revision,
      characterId: filters.characterId,
      count: rows.length,
      total: all.length,
      offset,
      limit,
      contextChars,
      truncated: offset + rows.length < all.length,
      rows,
      speakers: [...speakers.values()].sort(
        (a, b) => b.count - a.count || a.speaker.localeCompare(b.speaker),
      ),
      ambiguousSpeakers: [...speakers.values()].filter((entry) => entry.match === "ambiguous"),
      unmatchedNotes: (() => {
        const matched = new Set(all.flatMap((row) => row.notes.map((note) => note.id)));
        const chapterScenes = new Set(
          index.scenes
            .filter((scene) => !filters.chapter || scene.chapter === filters.chapter)
            .map((scene) => scene.id),
        );
        return index.notes
          .filter((note) =>
            note.sceneId !== null &&
            (!filters.sceneId || note.sceneId === filters.sceneId) &&
            (!filters.chapter || chapterScenes.has(note.sceneId)) &&
            !matched.has(note.id))
          .map((note) => ({
            ...note,
            reason: "No cruza una intervención del personaje pedido.",
          }));
      })(),
    };
  }

  async getStateLedger(variable: string): Promise<Record<string, unknown>> {
    const name = variable.trim();
    const { index, revision } = await this.matrixData();
    const ledger = index.ledgers[name];
    if (!ledger) {
      return {
        revision,
        variable: name,
        tracked: false,
        reason: `La variable «${name}» no aparece en ningún [set] del workspace.`,
        availableVariables: index.variables,
        scenes: [],
        warnings: [],
      };
    }
    return { revision, ...ledger, availableVariables: index.variables };
  }

  async exportContextPacket(
    chapters?: string[],
    maxChars = 120_000,
  ): Promise<Record<string, unknown>> {
    const { index, revision } = await this.matrixData();
    const schemas = await this.schemas();
    const documents = await this.markdownDocuments();
    const bibleSections: Record<string, string> = {};
    const voices: { characterId: string; title: string; sections: Record<string, string> }[] = [];
    const dialogueDocuments: { id: string; title: string; body: string }[] = [];

    for (const doc of documents) {
      const folder = normalizePath(doc.path).split("/")[0];
      if (folder === schemaForKind("bible", schemas).folder) {
        const loaded = entityFromDocument(doc, schemaForKind("bible", schemas));
        for (const [key, value] of Object.entries(loaded.values)) {
          if (key === "id" || key === "type" || key === "title") continue;
          if (typeof value === "string" && value.trim()) bibleSections[key] = value;
        }
      } else if (folder === schemaForKind("voice", schemas).folder) {
        const loaded = entityFromDocument(doc, schemaForKind("voice", schemas));
        const characterId = String(loaded.values.character || "");
        const sections = Object.fromEntries(
          Object.entries(loaded.values)
            .filter(([key, value]) =>
              key !== "id" && key !== "type" && key !== "character" &&
              typeof value === "string" && value.trim())
            .map(([key, value]) => [key, String(value)]),
        );
        voices.push({ characterId, title: characterId, sections });
      } else if (folder === schemaForKind("document", schemas).folder) {
        const loaded = entityFromDocument(doc, schemaForKind("document", schemas));
        const id = String(loaded.values.id || "");
        const title = String(loaded.values.title || id);
        const body = String(loaded.values.body || "");
        if (/dialog/i.test(id) || /di[áa]logo/i.test(title)) {
          dialogueDocuments.push({ id, title, body });
        }
      }
    }

    const full = contextPacketMarkdown(index, {
      chapters,
      bibleSections,
      voices,
      documents: dialogueDocuments,
    });
    const limit = Math.max(1_000, Math.min(400_000, Math.trunc(maxChars)));
    const truncated = full.length > limit;
    const markdown = truncated
      ? `${full.slice(0, Math.max(0, limit - 32)).trimEnd()}\n\n… (packet truncated)`
      : full;
    return {
      revision,
      chapters: chapters ?? [],
      format: "markdown",
      chars: markdown.length,
      maxChars: limit,
      truncated,
      markdown,
    };
  }

  async validate(scope: ValidationScope = {}): Promise<Record<string, unknown>> {
    const [schemas, documents, derived] = await Promise.all([
      this.schemas(),
      this.markdownDocuments(),
      this.derived(),
    ]);
    const entityFolders = new Set<string>(ENTITY_KINDS.map((kind) => schemaForKind(kind, schemas).folder));
    const entities = documents.filter((doc) => entityFolders.has(normalizePath(doc.path).split("/")[0]));
    const scripts = documents.filter((doc) => normalizePath(doc.path).split("/")[0] === "script");
    const report = validateProject(entities, schemas, scripts, derived);
    const selection = selectValidationScope(entities, scripts, schemas, scope);
    const issues = selection
      ? report.issues.filter((issue) =>
          selection.paths.has(normalizePath(issue.path).toLowerCase()))
      : report.issues;
    return {
      valid: !issues.some((issue) => issue.severity === "error"),
      checkedEntities: selection ? selection.entityCount : report.checkedEntities,
      checkedScripts: selection ? selection.scriptCount : report.checkedScripts,
      issues: compactIssues(issues),
    };
  }

  async projectContext(sections?: string[], ifNoneMatch?: string): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const schema = schemaForKind("bible", schemas);
    let absolutePath: string;
    try {
      absolutePath = await this.fs.resolve("bible/biblia.md");
      await this.fs.metadata(absolutePath);
    } catch (error) {
      if (isNotFound(error)) {
        return { exists: false, availableSections: schema.sections.map((section) => section.key), sections: {} };
      }
      throw error;
    }
    const doc = await this.readCached(absolutePath);
    const revision = revisionOf(doc.content);
    if (ifNoneMatch === revision) return { notModified: true, revision };
    const loaded = entityFromDocument(doc, schema);
    const availableSections = schema.sections.map((section) => section.key);
    const selected = sections?.length ? sections : ["synopsis", "summary"];
    return {
      revision,
      title: String(loaded.values.title || "Biblia"),
      availableSections,
      sections: nonEmptyFields(loaded.values, selected),
    };
  }

  async styleContext(characterId: string, sceneId?: string, ifNoneMatch?: string): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const character = await this.resolveEntity({ type: "character", id: characterId }, schemas);
    const characterDoc = await this.readCached(character.absolutePath);
    const characterLoaded = entityFromDocument(characterDoc, schemaForKind("character", schemas));
    const characterFields = nonEmptyFields(characterLoaded.values, ["name", "role", "age", "status"]);

    let voice: Record<string, unknown> | null = null;
    let voiceContent = "";
    const voiceFolder = await this.fs.resolve("style");
    let voiceEntries: DirEntry[] = [];
    try {
      voiceEntries = await this.fs.list(voiceFolder);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    for (const entry of voiceEntries.filter((item) => !item.isDir && item.name.endsWith(".md"))) {
      const voiceDoc = await this.readCached(entry.path);
      const loaded = entityFromDocument(voiceDoc, schemaForKind("voice", schemas));
      if (String(loaded.values.character || "") !== characterId) continue;
      voiceContent = voiceDoc.content;
      voice = {
        path: this.fs.relative(entry.path),
        revision: revisionOf(voiceDoc.content),
        fields: nonEmptyFields(loaded.values, schemaForKind("voice", schemas).sections.map((section) => section.key)),
      };
      break;
    }

    let scene: Record<string, unknown> | null = null;
    if (sceneId) {
      scene = await this.readEntity({ type: "scene", id: sceneId }, { detail: "fields", fields: ["title", "summary", "location", "locationDetail", "time"] });
    }
    const revision = revisionOf(`${characterDoc.content}\0${voiceContent}\0${String(scene?.revision ?? "")}`);
    if (ifNoneMatch === revision) return { notModified: true, revision };
    return {
      revision,
      character: { id: characterId, fields: characterFields },
      voice,
      scene,
      missingVoice: voice === null,
    };
  }

  async saveEntity(
    locator: EntityLocator,
    input: EntityValues,
    expectedMtimeMs: number | null | undefined,
    overwrite: boolean,
    ifMatch?: string,
    dryRun = false,
  ): Promise<Record<string, unknown>> {
    if (!overwrite && !ifMatch && expectedMtimeMs == null) {
      return { kind: "error", code: "revisionRequired", message: "Leé primero: pasá ifMatch o expectedMtimeMs. overwrite: true es un escape explícito y peligroso." };
    }
    const schemas = await this.schemas();
    const schema = schemaForKind(locator.type, schemas);
    const { absolutePath, relativePath } = await this.resolveEntity(locator, schemas);
    const loaded = entityFromDocument(await this.readCached(absolutePath), schema);
    const currentRevision = revisionOf(loaded.doc.content);
    if (!overwrite) {
      if (ifMatch && ifMatch !== currentRevision) {
        return { kind: "conflict", type: locator.type, id: String(loaded.values.id), revision: currentRevision };
      }
      if (!ifMatch && loaded.doc.mtimeMs !== expectedMtimeMs) {
        return { kind: "conflict", type: locator.type, id: String(loaded.values.id), revision: currentRevision, currentMtimeMs: loaded.doc.mtimeMs };
      }
    }
    if (input.id !== undefined && input.id !== loaded.values.id) {
      return { kind: "error", code: "immutableId", message: "El id de la entidad no se puede cambiar." };
    }
    if (input.type !== undefined && input.type !== loaded.values.type) {
      return { kind: "error", code: "immutableType", message: "El tipo de la entidad no se puede cambiar." };
    }
    const changed = Object.keys(input).filter((key) => JSON.stringify(input[key]) !== JSON.stringify(loaded.values[key]));
    if (changed.length === 0) return { kind: "unchanged", revision: currentRevision };
    const values = { ...loaded.values, ...input };
    const errors = validateEntityValues(schema, values, relativePath).filter((issue) => issue.severity === "error");
    if (errors.length > 0) {
      return {
        kind: "error",
        code: "invalidEntity",
        issues: errors.map(({ code, key, message }) => ({ code, ...(key ? { key } : {}), message })),
      };
    }
    if (dryRun) {
      const prepared = prepareEntitySave(loaded, schema, values);
      return { kind: "dryRun", revision: revisionOf(prepared.content), changed };
    }
    const result = await saveEntityWithCore(this.fs, loaded, schema, values, overwrite);
    this.cache.delete(absolutePath);
    if (result.outcome.kind === "conflict") {
      const fresh = await this.fs.read(absolutePath);
      return { kind: "conflict", type: locator.type, id: String(loaded.values.id), revision: revisionOf(fresh.content), currentMtimeMs: result.outcome.currentMtimeMs };
    }
    await recordActivity(this.fs, relativePath, "agent", "save", result.outcome.mtimeMs);
    const backup = result.outcome.backup;
    return {
      kind: "saved",
      type: locator.type,
      id: String(result.values.id || loaded.values.id),
      revision: revisionOf(result.content),
      changed,
      ...(backup
        ? {
            backup: WORKSPACE_META_DIRS.some((directory) => backup.startsWith(`${directory}/`))
              ? backup
              : this.fs.relative(backup),
          }
        : {}),
    };
  }

  async createEntity(
    type: EntityKind,
    input: EntityValues,
    requestedId?: string,
    titleOverride?: string,
  ): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const schema = schemaForKind(type, schemas);
    const existing = await this.existingIds(type, schemas);
    const defaults: EntityValues = type === "character"
      ? { status: "principal" }
      : type === "location"
        ? { kind: "exterior" }
        : type === "note"
          ? { status: "open", created: new Date().toISOString().slice(0, 10) }
          : type === "scene"
            ? { time: "Noche", deaths: "0" }
            : {};
    const values = { ...defaults, ...input };
    const title = String(titleOverride ?? values[schema.titleKey] ?? "").trim();
    if (type === "document" && !title) {
      return { kind: "error", code: "titleRequired", message: "El documento necesita title." };
    }
    let seed = requestedId?.trim();
    if (seed) this.assertSafeId(seed);
    if (!seed) {
      if (type === "scene") seed = sceneIdFromTitle(title);
      else if (type === "voice") seed = String(values.character || title);
      else seed = slugify(title);
    }
    const id = uniqueId(seed, existing);
    this.assertSafeId(id);

    const errors = validateEntityValues(schema, values, `${schema.folder}/${id}.md`).filter((issue) => issue.severity === "error");
    if (errors.length > 0) {
      return {
        kind: "error",
        code: "invalidEntity",
        issues: errors.map(({ code, key, message }) => ({ code, ...(key ? { key } : {}), message })),
      };
    }

    let resolvedTitle = title;
    if (type === "voice") {
      const characterId = String(values.character || "");
      const characters = await this.loadEntities("character", schemas);
      const character = characters.find((entry) => String(entry.values.id) === characterId);
      if (!character) return { kind: "error", code: "missingCharacter", message: `No existe character ${characterId}.` };
      resolvedTitle = String(character.values.name || characterId);
    }

    const content = createEntityContent(schema, values, id, resolvedTitle || id);
    const relativePath = `${schema.folder}/${id}.md`;
    const created = await this.fs.create(await this.fs.resolve(relativePath), content);
    if (created.kind === "exists") return { kind: "error", code: "alreadyExists", message: `Ya existe ${relativePath}.` };
    await recordActivity(this.fs, relativePath, "agent", "create", created.mtimeMs);
    const response: Record<string, unknown> = {
      kind: "created",
      type,
      id,
      path: relativePath,
      revision: revisionOf(content),
    };

    if (type === "scene") {
      const scriptPath = `script/${id}.md`;
      const scriptContent = `# ${resolvedTitle || title || id}\n\nBorrador.\n`;
      const script = await this.fs.create(await this.fs.resolve(scriptPath), scriptContent);
      if (script.kind === "created") {
        await recordActivity(this.fs, scriptPath, "agent", "create", script.mtimeMs);
      }
      response.script = script.kind === "created"
        ? { path: scriptPath, revision: revisionOf(scriptContent), created: true }
        : { path: scriptPath, created: false };
    }
    return response;
  }

  async createScript(sceneId: string): Promise<Record<string, unknown>> {
    this.assertSafeId(sceneId);
    const schemas = await this.schemas();
    const { absolutePath } = await this.resolveEntity({ type: "scene", id: sceneId }, schemas);
    const scene = entityFromDocument(
      await this.readCached(absolutePath),
      schemaForKind("scene", schemas),
    );
    const title = String(scene.values.title || sceneId);
    const scriptPath = `script/${sceneId}.md`;
    const content = `# ${title}\n\nBorrador.\n`;
    const created = await this.fs.create(await this.fs.resolve(scriptPath), content);
    if (created.kind === "exists") {
      return { kind: "error", code: "alreadyExists", message: `Ya existe ${scriptPath}.` };
    }
    await recordActivity(this.fs, scriptPath, "agent", "create", created.mtimeMs);
    return { kind: "created", sceneId, path: scriptPath, revision: revisionOf(content) };
  }

  async editMarkdown(
    locator: { kind: "script" | "document"; sceneId?: string; documentId?: string; path?: string },
    edit: {
      op: "append" | "replace_text" | "replace_lines" | "full";
      text?: string;
      oldText?: string;
      startLine?: number;
      endLine?: number;
    },
    expectedMtimeMs: number | null | undefined,
    overwrite: boolean,
    ifMatch?: string,
    dryRun = false,
  ): Promise<Record<string, unknown>> {
    if (!overwrite && !ifMatch && expectedMtimeMs == null) {
      return { kind: "error", code: "revisionRequired", message: "Leé primero: pasá ifMatch o expectedMtimeMs. overwrite: true es un escape explícito y peligroso." };
    }
    const relativePath = locator.kind === "script"
      ? await this.resolveScriptPath(locator)
      : await this.resolveDocumentPath(locator);
    const absolutePath = await this.fs.resolve(relativePath);
    const doc = await this.readCached(absolutePath);
    const revision = revisionOf(doc.content);
    if (!overwrite) {
      if (ifMatch && ifMatch !== revision) return { kind: "conflict", path: relativePath, revision };
      if (!ifMatch && doc.mtimeMs !== expectedMtimeMs) {
        return { kind: "conflict", path: relativePath, revision, currentMtimeMs: doc.mtimeMs };
      }
    }

    const original = doc.content.replace(/\r\n?/g, "\n");
    const eol = doc.content.includes("\r\n") ? "\r\n" : "\n";
    let next = original;
    if (edit.op === "append") {
      if (!edit.text?.trim()) return { kind: "error", code: "emptyText", message: "Pasá text para agregar." };
      next = `${original.replace(/\n+$/, "")}\n\n${edit.text.trim()}\n`;
    } else if (edit.op === "replace_text") {
      if (!edit.oldText || edit.text === undefined) {
        return { kind: "error", code: "missingPatch", message: "Pasá oldText y text." };
      }
      const occurrences = original.split(edit.oldText).length - 1;
      if (occurrences !== 1) {
        return { kind: "error", code: occurrences === 0 ? "textNotFound" : "textNotUnique", message: `oldText aparece ${occurrences} veces; se requiere exactamente una.` };
      }
      const replacement = edit.text;
      next = original.replace(edit.oldText, () => replacement);
    } else if (edit.op === "replace_lines") {
      if (edit.text === undefined || !edit.startLine || !edit.endLine || edit.endLine < edit.startLine) {
        return { kind: "error", code: "missingPatch", message: "Pasá startLine, endLine y text." };
      }
      const lines = original.split("\n");
      if (edit.startLine > lines.length || edit.endLine > lines.length) {
        return { kind: "error", code: "lineOutOfRange", message: `El archivo tiene ${lines.length} líneas.` };
      }
      const replacement = edit.text.replace(/\n+$/, "").split("\n");
      lines.splice(edit.startLine - 1, edit.endLine - edit.startLine + 1, ...replacement);
      next = `${lines.join("\n").replace(/\n+$/, "")}\n`;
    } else {
      if (edit.text === undefined) return { kind: "error", code: "missingPatch", message: "Pasá text para reemplazo completo." };
      next = `${edit.text.replace(/\n+$/, "")}\n`;
    }

    if (locator.kind === "script") {
      const schemas = await this.schemas();
      const scenePath = relativePath.replace(/^script\//i, "structure/");
      try {
        const scene = entityFromDocument(await this.readCached(await this.fs.resolve(scenePath)), schemaForKind("scene", schemas));
        next = replaceFirstHeading(next, String(scene.values.title || firstHeading(next) || ""));
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    if (eol === "\r\n") next = next.replace(/\n/g, "\r\n");
    if (next === doc.content) return { kind: "unchanged", path: relativePath, revision };
    if (dryRun) {
      return {
        kind: "dryRun",
        path: relativePath,
        revision: revisionOf(next),
        beforeLines: original.split("\n").length,
        afterLines: next.replace(/\r\n/g, "\n").split("\n").length,
      };
    }

    const outcome = await this.fs.save(absolutePath, next, overwrite ? null : doc.mtimeMs);
    this.cache.delete(absolutePath);
    if (outcome.kind === "conflict") {
      return { kind: "conflict", path: relativePath, currentMtimeMs: outcome.currentMtimeMs };
    }
    await recordActivity(this.fs, relativePath, "agent", "edit", outcome.mtimeMs);
    const beforeLines = original.split("\n").length;
    const afterLines = next.replace(/\r\n/g, "\n").split("\n").length;
    return {
      kind: "saved",
      path: relativePath,
      revision: revisionOf(next),
      beforeLines,
      afterLines,
    };
  }

  async restoreArchive(type: EntityKind, archivedPath: string): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const schema = schemaForKind(type, schemas);
    const parsed = parseWorkspaceRelativePath(archivedPath);
    if (parsed.segments[0] !== "_archivo" || parsed.segments.length < 4 || parsed.segments[2] !== schema.folder) {
      return { kind: "error", code: "invalidArchive", message: `El archivo no corresponde a ${schema.folder}/.` };
    }
    const relativePath = parsed.segments.slice(2).join("/");
    const result = await this.fs.restore(
      await this.fs.resolve(archivedPath),
      await this.fs.resolve(relativePath),
    );
    if (result.kind === "exists") {
      return { kind: "error", code: "alreadyExists", message: `Ya existe ${relativePath}.` };
    }
    const restored = await this.fs.metadata(await this.fs.resolve(relativePath));
    await recordActivity(this.fs, relativePath, "agent", "create", restored.mtimeMs);

    // A scene is sheet + script: restoring the sheet also brings its script
    // back (same archive stamp first, then any other _archivo stamp).
    let script: { from: string; to: string } | null = null;
    if (type === "scene") {
      const fileName = relativePath.split("/").pop() ?? "";
      const scriptRelativePath = `script/${fileName}`;
      const scriptPresent = await this.pathExists(scriptRelativePath);
      if (!scriptPresent) {
        const archivedScript = await this.findArchivedScript(archivedPath);
        if (archivedScript) {
          const scriptResult = await this.fs.restore(
            await this.fs.resolve(archivedScript),
            await this.fs.resolve(scriptRelativePath),
          );
          if (scriptResult.kind === "exists") {
            return { kind: "error", code: "alreadyExists", message: `Ya existe ${scriptRelativePath}.` };
          }
          const restoredScript = await this.fs.metadata(await this.fs.resolve(scriptRelativePath));
          await recordActivity(this.fs, scriptRelativePath, "agent", "create", restoredScript.mtimeMs);
          script = { from: archivedScript, to: scriptRelativePath };
        }
      }
    }
    return {
      kind: "restored",
      type,
      path: relativePath,
      ...(script ? { script } : {}),
    };
  }

  async archiveEntity(locator: EntityLocator): Promise<Record<string, unknown>> {
    const schemas = await this.schemas();
    const { absolutePath, relativePath } = await this.resolveEntity(locator, schemas);
    const schema = schemaForKind(locator.type, schemas);
    const loaded = entityFromDocument(await this.readCached(absolutePath), schema);
    const destination = await this.fs.archive(absolutePath, this.fs.root);
    this.cache.delete(absolutePath);
    await recordActivity(this.fs, relativePath, "agent", "archive", loaded.doc.mtimeMs);

    // A scene is sheet + script: archive both or the script stays orphaned.
    let script: { from: string; to: string } | null = null;
    if (locator.type === "scene") {
      const fileName = relativePath.split("/").pop() ?? "";
      const scriptRelativePath = `script/${fileName}`;
      const scriptAbsolute = await this.fs.resolve(scriptRelativePath);
      let scriptMtimeMs: number | null = null;
      try {
        scriptMtimeMs = (await this.fs.metadata(scriptAbsolute)).mtimeMs;
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
      if (scriptMtimeMs !== null) {
        const scriptDestination = await this.fs.archive(scriptAbsolute, this.fs.root);
        this.cache.delete(scriptAbsolute);
        await recordActivity(this.fs, scriptRelativePath, "agent", "archive", scriptMtimeMs);
        script = { from: this.fs.relative(scriptDestination), to: scriptRelativePath };
      }
    }
    return {
      kind: "archived",
      type: locator.type,
      id: String(loaded.values.id),
      to: this.fs.relative(destination),
      ...(script ? { script } : {}),
    };
  }

  private async pathExists(relativePath: string): Promise<boolean> {
    try {
      await this.fs.metadata(await this.fs.resolve(relativePath));
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  /** Archived script paired with a scene sheet: same stamp first, then newest stamp. */
  private async findArchivedScript(archivedScenePath: string): Promise<string | null> {
    const segments = parseWorkspaceRelativePath(archivedScenePath).segments;
    const stamp = segments[1] ?? "";
    const fileName = segments.slice(3).join("/");
    if (!fileName) return null;
    const sameStamp = `_archivo/${stamp}/script/${fileName}`;
    if (await this.pathExists(sameStamp)) return sameStamp;
    let stamps: DirEntry[] = [];
    try {
      stamps = await this.fs.list(await this.fs.resolve("_archivo"));
    } catch (error) {
      if (!isNotFound(error)) throw error;
      return null;
    }
    const ordered = stamps
      .filter((entry) => entry.isDir)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const entry of ordered) {
      const candidate = `_archivo/${entry.name}/script/${fileName}`;
      if (candidate === sameStamp) continue;
      if (await this.pathExists(candidate)) return candidate;
    }
    return null;
  }

  private assertSafeId(id: string): void {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) {
      throw new Error("El id sólo admite letras, números, _ y -; no puede contener rutas.");
    }
  }

  private async loadEntities(kind: EntityKind, schemas: WorkspaceSchemas): Promise<EntitySummary[]> {
    const schema = schemaForKind(kind, schemas);
    try {
      return await listEntities(this.fs, await this.fs.resolve(schema.folder), schema);
    } catch (error) {
      if (isNotFound(error)) return [];
      throw error;
    }
  }

  private async existingIds(kind: EntityKind, schemas: WorkspaceSchemas): Promise<string[]> {
    const entities = await this.loadEntities(kind, schemas);
    return entities.map((entry) => entry.id);
  }

  private async resolveEntity(
    locator: EntityLocator,
    schemas: WorkspaceSchemas,
  ): Promise<{ absolutePath: string; relativePath: string }> {
    const schema = schemaForKind(locator.type, schemas);
    if (locator.path) {
      const absolutePath = await this.entityPath(locator.type, locator.path, schemas);
      return { absolutePath, relativePath: locator.path };
    }
    if (!locator.id) throw new Error("Pasá id o path.");
    const folder = await this.fs.resolve(schema.folder);
    let entries: DirEntry[] = [];
    try {
      entries = await this.fs.list(folder);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    for (const entry of entries.filter((item) => !item.isDir && item.name.endsWith(".md"))) {
      const doc = await this.readCached(entry.path);
      const loaded = entityFromDocument(doc, schema);
      const id = String(loaded.values.id || entry.name.replace(/\.md$/i, ""));
      if (id === locator.id) {
        return { absolutePath: entry.path, relativePath: this.fs.relative(entry.path) };
      }
    }
    throw new Error(`No existe ${locator.type} con id ${locator.id}.`);
  }

  private async resolveScriptPath(locator: { sceneId?: string; path?: string }): Promise<string> {
    const relativePath = locator.path ?? (locator.sceneId ? `script/${locator.sceneId}.md` : "");
    if (!relativePath) throw new Error("Pasá sceneId o path.");
    const parsed = parseWorkspaceRelativePath(relativePath);
    if (parsed.segments[0] !== "script" || !relativePath.toLowerCase().endsWith(".md")) {
      throw new Error("El guion debe estar dentro de script/.");
    }
    return parsed.path;
  }

  private async resolveDocumentPath(locator: { documentId?: string; path?: string }): Promise<string> {
    const relativePath = locator.path ?? (locator.documentId ? `documents/${locator.documentId}.md` : "");
    if (!relativePath) throw new Error("Pasá documentId o path.");
    const parsed = parseWorkspaceRelativePath(relativePath);
    if (parsed.segments[0] !== "documents" || !relativePath.toLowerCase().endsWith(".md")) {
      throw new Error("El documento debe estar dentro de documents/.");
    }
    return parsed.path;
  }

  private async entityPath(kind: EntityKind, relativePath: string, schemas?: WorkspaceSchemas): Promise<string> {
    const schema = schemaForKind(kind, schemas ?? await this.schemas());
    const parsed = parseWorkspaceRelativePath(relativePath);
    if (parsed.segments[0] !== schema.folder || !relativePath.toLowerCase().endsWith(".md")) {
      throw new Error(`El tipo ${kind} requiere un archivo .md dentro de ${schema.folder}/.`);
    }
    return this.fs.resolve(relativePath);
  }

  private async readCached(absolutePath: string): Promise<FileDoc> {
    // Metadata alone cannot identify content: external tools can preserve mtime
    // and size. Validate the cached projection against the actual bytes.
    const doc = await this.fs.read(absolutePath);
    const revision = revisionOf(doc.content);
    const cached = this.cache.get(absolutePath);
    if (
      cached &&
      cached.revision === revision &&
      cached.doc.mtimeMs === doc.mtimeMs &&
      cached.doc.size === doc.size
    ) {
      return cached.doc;
    }
    this.cache.set(absolutePath, { revision, doc });
    return doc;
  }

  private async markdownDocuments(): Promise<FileDoc[]> {
    const output: FileDoc[] = [];
    const visit = async (directory: string): Promise<void> => {
      const entries = await this.fs.list(directory);
      for (const entry of entries) {
        if (entry.isDir) {
          if (
            entry.name !== "_archivo"
            && entry.name !== "media"
            && !WORKSPACE_META_DIRS.some((directory) => directory.toLowerCase() === entry.name.toLowerCase())
          ) {
            await visit(entry.path);
          }
        } else if (entry.name.endsWith(".md")) {
          const doc = await this.readCached(entry.path);
          output.push({ ...doc, path: this.fs.relative(doc.path) });
        }
      }
    };
    await visit(this.fs.root);
    return output.sort((a, b) => a.path.localeCompare(b.path));
  }
}
