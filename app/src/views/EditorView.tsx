import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  FileText,
  Map as MapIcon,
  PanelRightClose,
  RefreshCw,
  Save,
  Star,
  TriangleAlert,
  Type,
} from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TAB_ICONS } from "../components/tabIcons";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { SceneContextStrip } from "../components/SceneContextStrip";
import { SceneMapView } from "../components/SceneMapView";
import { ScriptBlockEditor } from "../components/ScriptBlockEditor";
import { ScriptMapTree } from "../components/ScriptMapTree";
import { ScriptReader } from "../components/ScriptReader";
import { ScriptSourceEditor } from "../components/ScriptSourceEditor";
import type { FileEditor } from "../hooks/useFileEditor";
import { useBookmarks } from "../hooks/useBookmarks";
import { useCharacterColors } from "../hooks/useCharacterColors";
import { useSceneContext } from "../hooks/useSceneContext";
import { useScriptCatalogs } from "../hooks/useScriptCatalogs";
import { useScriptMapData } from "../hooks/useScriptMapData";
import { useI18n } from "../i18n/useI18n";
import { shouldFlushEditorBlur } from "../lib/editorBlur";
import {
  readEditorFontMode,
  writeEditorFontMode,
  type EditorFontMode,
} from "../lib/editorPreferences";
import { documentTitle } from "../lib/frontmatter";
import {
  firstHeading,
  guardScriptHeadingChange,
  replaceFirstHeading,
} from "../lib/scriptTitle";
import { parseScript } from "../lib/scriptBlocks";
import { buildSceneMap, scriptChoicesFromBlocks } from "../lib/scriptMap";

type EditorMode = "read" | "edit" | "source" | "map";

type EditorViewProps = {
  workspace: string;
  path: string;
  editor: FileEditor;
  mode: EditorMode;
  focusLine?: number | null;
  onModeChange: (mode: EditorMode) => void;
  onBack: () => void;
  onCursor: (line: number, col: number) => void;
  onOpenScript: (sceneId: string) => void;
  onOpenFlow: () => void;
  /** Shown in the top bar instead of the technical script file name. */
  onSceneTitleChange?: (title: string | null) => void;
};

function relativePath(workspace: string, path: string): string {
  return path.startsWith(workspace)
    ? path.slice(workspace.length).replace(/^[\\/]/, "")
    : path;
}

export function EditorView({
  workspace,
  path,
  editor,
  mode,
  focusLine = null,
  onModeChange,
  onBack,
  onCursor,
  onOpenScript,
  onOpenFlow,
  onSceneTitleChange,
}: EditorViewProps) {
  const { t } = useI18n();
  const { isScript, scenePath, scene } = useSceneContext(path);
  const characterColors = useCharacterColors(isScript ? workspace : null);
  const catalogs = useScriptCatalogs(workspace, isScript && mode === "edit");
  const mapEnabled = isScript && (mode === "edit" || mode === "map");
  const mapData = useScriptMapData(workspace, mapEnabled, mode === "map");
  const [sideMapOpen, setSideMapOpen] = useState(true);
  const sceneId = scenePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
  const mapScene = useMemo(
    () =>
      isScript && scene.loaded
        ? {
            id: String(scene.values.id || sceneId),
            title: String(scene.values.title || scene.values.id || sceneId),
            chapter: String(scene.values.chapter ?? ""),
            route: String(scene.values.route ?? ""),
            time: String(scene.values.time ?? ""),
            hasScript: true,
          }
        : null,
    [
      isScript,
      scene.loaded,
      scene.values.chapter,
      scene.values.id,
      scene.values.route,
      scene.values.time,
      scene.values.title,
      sceneId,
    ],
  );
  const sceneMap = useMemo(() => {
    if (!mapScene) return null;
    const choices = scriptChoicesFromBlocks(parseScript(editor.content).blocks);
    return buildSceneMap(mapScene, choices, mapData.scenes);
  }, [editor.content, mapData.scenes, mapScene]);
  const [fontMode, setFontMode] = useState<EditorFontMode>(() =>
    readEditorFontMode(localStorage),
  );
  const [headingBlocked, setHeadingBlocked] = useState(false);
  const lastContent = useRef(editor.content);
  lastContent.current = editor.content;

  useEffect(() => setHeadingBlocked(false), [path]);

  const displayPath = relativePath(workspace, editor.doc?.path ?? path);
  const fallback = displayPath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "—";
  const sceneTitle = scene.loaded
    ? String(scene.values.title || scene.values.id || "").trim()
    : "";
  useEffect(() => {
    if (!onSceneTitleChange) return;
    onSceneTitleChange(isScript && sceneTitle ? sceneTitle : null);
    return () => onSceneTitleChange(null);
  }, [isScript, onSceneTitleChange, sceneTitle]);
  const title = isScript && sceneTitle
    ? sceneTitle
    : editor.doc
      ? documentTitle(editor.content, fallback)
      : fallback;
  const bookmarks = useBookmarks(workspace);
  const pinned = bookmarks.has(displayPath);
  const editorReadOnly = isScript && mode === "read";
  const hideEditorTitle = isScript && (mode === "read" || mode === "map");
  const headingMismatch = Boolean(
    isScript && sceneTitle && firstHeading(editor.content) !== sceneTitle,
  );
  const sceneUnavailable = isScript && !scene.loading && !scene.loaded;

  const changeContent = useCallback(
    (value: string) => {
      const previous = lastContent.current;
      lastContent.current = value;
      if (!isScript || !sceneTitle) {
        editor.setContent(value);
        return;
      }
      const guarded = guardScriptHeadingChange(previous, value, sceneTitle);
      if (guarded.blocked) setHeadingBlocked(true);
      editor.setContent(guarded.content);
    },
    [editor, isScript, sceneTitle],
  );

  const restoreHeading = async () => {
    if (!sceneTitle) return;
    editor.setContent(replaceFirstHeading(editor.content, sceneTitle));
    setHeadingBlocked(false);
    await editor.save();
  };

  const toggleFont = () => {
    const next = fontMode === "mono" ? "proportional" : "mono";
    setFontMode(next);
    writeEditorFontMode(localStorage, next);
  };

  const failed = editor.state === "error" || editor.state === "conflict";
  const pillClass = failed ? "pill--error" : editor.dirty ? "pill--dirty" : "pill--saved";
  const pillLabel =
    isScript && mode === "read"
      ? t.editor.readMode
      : editor.state === "conflict"
        ? t.status.conflict
        : editor.state === "error"
          ? t.status.error
          : editor.dirty
            ? t.status.dirty
            : t.status.saved;

  return (
    <div
      className="editor"
      onBlur={(event) => {
        if (shouldFlushEditorBlur(event.currentTarget, event.relatedTarget)) {
          void editor.flush();
        }
      }}
    >
      <div className="editor__head">
        <button type="button" className="btn btn--ghost" onClick={onBack}>
          <ArrowLeft />
          {isScript ? t.editor.backToScripts : t.editor.back}
        </button>

        {hideEditorTitle ? (
          <div className="editor__titles editor__titles--empty" />
        ) : (
          <div className="editor__titles">
            <div className="editor__title">{title}</div>
            <div
              className="editor__path"
              title={isScript ? t.editor.titleFromScene : editor.doc?.path ?? path}
            >
              {displayPath}
              {isScript && <span className="editor__derived"> · {t.editor.titleFromScene}</span>}
            </div>
          </div>
        )}

        <div className="editor__actions">
          {isScript && (
            <SegmentedTabs
              label={t.editor.modeLabel}
              tabs={[
                {
                  id: "read",
                  label: t.editor.readMode,
                  icon: TAB_ICONS.read,
                  active: mode === "read",
                  onSelect: () => onModeChange("read"),
                },
                {
                  id: "edit",
                  label: t.editor.editMode,
                  icon: TAB_ICONS.edit,
                  active: mode === "edit",
                  onSelect: () => onModeChange("edit"),
                },
                {
                  id: "source",
                  label: t.editor.sourceMode,
                  icon: TAB_ICONS.source,
                  active: mode === "source",
                  onSelect: () => onModeChange("source"),
                },
                {
                  id: "map",
                  label: t.editor.mapMode,
                  icon: TAB_ICONS.map,
                  active: mode === "map",
                  onSelect: () => onModeChange("map"),
                },
              ]}
            />
          )}
          <span className={`pill ${pillClass}`}>{pillLabel}</span>
          <button
            type="button"
            className="btn btn--ghost"
            aria-pressed={pinned}
            title={pinned ? t.bookmarks.unpin : t.bookmarks.pin}
            onClick={() =>
              bookmarks.toggle({
                path: displayPath,
                label: title,
                kind: isScript ? "script" : "file",
              })}
          >
            <Star size={14} fill={pinned ? "currentColor" : "none"} />
          </button>
          {(!isScript || mode !== "read" && mode !== "map") && (
            <>
              {!isScript && (
                <button
                  type="button"
                  className="btn btn--ghost editor__font-toggle"
                  aria-pressed={fontMode === "proportional"}
                  title={fontMode === "mono" ? t.editor.useProportional : t.editor.useMono}
                  onClick={toggleFont}
                >
                  <Type />
                  {fontMode === "mono" ? t.editor.useProportional : t.editor.useMono}
                </button>
              )}
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void editor.save()}
                disabled={!editor.dirty || editor.state === "saving"}
                title={!editor.dirty ? t.editor.saveDisabled : undefined}
              >
                <Save />
                {editor.state === "saving" ? t.editor.saving : t.editor.save}
                <kbd className="btn__kbd">Ctrl S</kbd>
              </button>
            </>
          )}
        </div>
      </div>

      {isScript && (mode === "edit" || mode === "source") && (headingBlocked || headingMismatch || sceneUnavailable) && (
        <div className="editor__banner editor__banner--conflict" role="alert">
          <TriangleAlert size={14} />
          <div className="editor__banner-text">
            <strong>
              {sceneUnavailable ? t.editor.sceneUnavailableTitle : t.editor.headingBlockedTitle}
            </strong>
            <span>
              {sceneUnavailable ? t.editor.sceneUnavailableBody : t.editor.headingBlockedBody}
            </span>
          </div>
          {sceneTitle && (
            <button type="button" className="btn" onClick={restoreHeading}>
              {t.editor.restoreHeading}
            </button>
          )}
        </div>
      )}

      {editor.state === "conflict" && (
        <div className="editor__banner editor__banner--conflict" role="alert">
          <TriangleAlert size={14} />
          <div className="editor__banner-text">
            <strong>{t.editor.conflictTitle}</strong>
            <span>{t.editor.conflictBody}</span>
          </div>
          <button type="button" className="btn" onClick={() => void editor.reload()}>
            <RefreshCw />
            {t.editor.reload}
          </button>
          {!editorReadOnly && (
            <button type="button" className="btn" onClick={() => void editor.save(true)}>
              {t.editor.overwrite}
            </button>
          )}
        </div>
      )}

      {editor.state === "error" && (
        <div className="editor__banner editor__banner--error" role="alert">
          <TriangleAlert size={14} />
          <div className="editor__banner-text">
            <strong>{t.editor.errorTitle}</strong>
            <span>{editor.error}</span>
          </div>
          <button type="button" className="btn" onClick={() => void editor.reload()}>
            <RefreshCw />
            {t.editor.retry}
          </button>
        </div>
      )}

      {isScript && (mode === "edit" || mode === "source") && scenePath && (
        <SceneContextStrip key={scenePath} workspace={workspace} scenePath={scenePath} scene={scene} />
      )}

      <div className="editor__body">
        {editor.loading || (isScript && scene.loading) ? (
          <div className="editor__loading">{t.editor.loading}</div>
        ) : editor.doc && !sceneUnavailable ? (
          isScript && mode === "read" && scenePath ? (
            <ScriptReader
              workspace={workspace}
              scenePath={scenePath}
              scene={scene}
              content={editor.content}
              characterColors={characterColors}
              onOpenScript={onOpenScript}
            />
          ) : isScript && mode === "edit" && scenePath ? (
            <div
              className={`script-workbench${sideMapOpen ? "" : " script-workbench--closed"}`}
            >
              <div className="script-workbench__main">
                <ScriptBlockEditor
                  workspace={workspace}
                  content={editor.content}
                  onChange={changeContent}
                  characterColors={characterColors}
                  catalogs={catalogs}
                />
              </div>
              {sideMapOpen ? (
                <aside className="script-map-side">
                  <div className="script-map-side__head">
                    <div>
                      <h2>{t.map.sideTitle}</h2>
                      <p>{t.map.sideHint}</p>
                    </div>
                    <button
                      type="button"
                      className="block__icon"
                      title={t.map.hideSide}
                      aria-label={t.map.hideSide}
                      onClick={() => setSideMapOpen(false)}
                    >
                      <PanelRightClose size={15} />
                    </button>
                  </div>
                  {mapData.loading ? (
                    <div className="scene-context__loading">{t.editor.loading}</div>
                  ) : (
                    <ScriptMapTree
                      map={sceneMap}
                      variant="compact"
                      onOpenFull={() => onModeChange("map")}
                      onOpenScript={onOpenScript}
                    />
                  )}
                </aside>
              ) : (
                <button
                  type="button"
                  className="script-map-rail"
                  title={t.map.showSide}
                  aria-label={t.map.showSide}
                  onClick={() => setSideMapOpen(true)}
                >
                  <MapIcon size={14} />
                  <span>{t.map.title}</span>
                </button>
              )}
            </div>
          ) : isScript && mode === "source" ? (
            <ScriptSourceEditor
              value={editor.content}
              onChange={changeContent}
              onCursor={onCursor}
              characterColors={characterColors}
              fontMode={fontMode}
              onToggleFont={toggleFont}
              revealLine={focusLine}
            />
          ) : isScript && mode === "map" ? (
            <div className="editor-map">
              <div className="editor-map__body">
                <SceneMapView
                  scenes={mapData.scenes}
                  scripts={mapData.scripts}
                  loading={mapData.loading}
                  error={mapData.error}
                  selectedSceneId={mapScene?.id ?? sceneId}
                  onSelectScene={() => undefined}
                  onOpenScript={onOpenScript}
                  onOpenFlow={onOpenFlow}
                  showSceneSelector={false}
                />
              </div>
            </div>
          ) : (
            <MarkdownEditor
              key={editor.doc.path}
              value={editor.content}
              onChange={changeContent}
              onCursor={onCursor}
              characterColors={characterColors}
              fontMode={fontMode}
            />
          )
        ) : (
          <EmptyState
            icon={FileText}
            title={sceneUnavailable ? t.editor.sceneUnavailableTitle : t.editor.missingTitle}
            body={sceneUnavailable ? t.editor.sceneUnavailableBody : t.editor.missingBody}
          />
        )}
      </div>
    </div>
  );
}
