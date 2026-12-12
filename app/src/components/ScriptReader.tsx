import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  GitBranch,
  Image,
  Pause,
  Play,
  Sparkles,
  Check,
  Loader2,
  Pencil,
  StickyNote,
  Trash2,
  TriangleAlert,
  Volume2,
  X,
} from "lucide-react";
import { useConfirm } from "./ConfirmProvider";
import { resolveMediaReference, type MediaAsset } from "../../../core/src/media.ts";
import type { EntityEditor } from "../hooks/useEntity";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { useI18n } from "../i18n/useI18n";
import { parseScriptForReading, type ScriptReaderBlock } from "../lib/scriptReader";
import {
  anchorLineForExcerpt,
  capAnchoredExcerpt,
  findAnchorMatches,
  noteTitleFromBody,
  readingNotesForScript,
  selectionTextWithoutSpeakers,
  type AnchorItem,
  type ReadingNote,
} from "../lib/scriptAnchors";
import { scriptNeighbors, scriptReadingOrder, type ScriptReadingItem } from "../lib/scriptList";
import { listDir, readMediaAsset } from "../lib/tauri";
import {
  ttsAudioUrl,
  ttsConfigLoad,
  ttsConfigSave,
  ttsGenerateScene,
  ttsReadScene,
  ttsSceneIndex,
  ttsSceneMatches,
  ttsSeconds,
  ttsSegmentsFromBlocks,
  ttsStatus,
  type TtsAudio,
  type TtsConfig,
  type TtsIndexEntry,
} from "../lib/tts";
import { normalizeSpeakerName, speakerColor } from "../lib/speakerLabels";
import { slugify, uniqueId } from "../lib/schema/document";
import {
  archiveEntityFile,
  createEntityFile,
  listEntities,
  loadEntity,
  saveEntity,
  type EntitySummary,
} from "../lib/schema/entity";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { SceneContextStrip } from "./SceneContextStrip";
import { HoverPreview, type HoverPreviewContent } from "./HoverPreview";
import { MediaAssetPreview } from "./MediaAssetPreview";

type ScriptReaderProps = {
  workspace: string;
  scenePath: string;
  scene: EntityEditor;
  content: string;
  characterColors: Readonly<Record<string, string>>;
  onOpenScript?: (sceneId: string) => void;
};

function StageIcon({ type }: { type: "sound" | "transition" | "effect" }) {
  if (type === "sound") return <Volume2 size={13} />;
  if (type === "effect") return <Sparkles size={13} />;
  return <ArrowRight size={13} />;
}

function ScriptSound({ workspace, asset }: { workspace: string; asset: MediaAsset }) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSource(null);
    setPlaying(false);
    setFailed(false);
    void readMediaAsset(workspace, asset.file)
      .then((data) => {
        if (!cancelled) setSource(`data:${data.mime};base64,${data.dataBase64}`);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      audioRef.current?.pause();
    };
  }, [asset.file, workspace]);

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio || !source) return;
    if (playing) {
      audio.pause();
      return;
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
      setFailed(true);
    }
  };

  const label = playing ? t.editor.pauseSound : t.editor.playSound;
  return (
    <span className="script-reader__sound">
      <audio
        ref={audioRef}
        src={source ?? undefined}
        preload="auto"
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <button
        type="button"
        className="script-reader__sound-button"
        onClick={() => void toggle()}
        disabled={!source || failed}
        aria-label={label}
        title={failed ? t.media.previewError : label}
      >
        {playing ? <Pause size={12} /> : <Play size={12} />}
      </button>
      {!source && !failed && <small>{t.media.previewLoading}</small>}
      {failed && <small>{t.media.previewError}</small>}
    </span>
  );
}

export function ScriptReader({
  workspace,
  scenePath,
  scene,
  content,
  characterColors,
  onOpenScript,
}: ScriptReaderProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const {
    scene: sceneSchema,
    note: noteSchema,
    character: characterSchema,
  } = useWorkspaceSchemas();
  const mediaLibrary = useMediaLibrary(workspace);
  const [targetLabels, setTargetLabels] = useState<
    Readonly<Record<string, { title: string; chapter: string; summary: string }>>
  >({});
  const [readingOrder, setReadingOrder] = useState<ScriptReadingItem[]>([]);
  const readerRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const [noteSummaries, setNoteSummaries] = useState<EntitySummary[]>([]);
  const [pending, setPending] = useState<{
    excerpt: string;
    line: number;
    x: number;
    y: number;
  } | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [openNote, setOpenNote] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const [editingOpenNote, setEditingOpenNote] = useState(false);
  const [openNoteDraft, setOpenNoteDraft] = useState("");
  const [openNoteBusy, setOpenNoteBusy] = useState(false);
  const [openNoteError, setOpenNoteError] = useState<string | null>(null);
  const confirm = useConfirm();
  const [characterIdByName, setCharacterIdByName] = useState<Record<string, string>>({});
  const [characters, setCharacters] = useState<{ id: string; title: string }[]>([]);
  const [ttsConfig, setTtsConfig] = useState<TtsConfig | null>(null);
  const [ttsReady, setTtsReady] = useState(false);
  const [ttsEntry, setTtsEntry] = useState<TtsIndexEntry | null>(null);
  const [ttsAudio, setTtsAudio] = useState<TtsAudio | null>(null);
  const [ttsBusy, setTtsBusy] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsStale, setTtsStale] = useState(false);

  // Anterior/Siguiente swaps the scene without remounting: restart at the top
  // and drop any selection/sticky belonging to the previous scene.
  useEffect(() => {
    readerRef.current?.scrollTo({ top: 0 });
    setPending(null);
    setOpenNote(null);
    setEditingOpenNote(false);
    setOpenNoteError(null);
    setComposerOpen(false);
    setDraft("");
    setNoteError(null);
  }, [scenePath]);
  const blocks = useMemo(() => parseScriptForReading(content), [content]);
  const sceneTitle =
    String(scene.values.title || scene.values.id || "").trim() || t.editor.readTitleFallback;
  const readingSubtitle = [
    String(scene.values.route || "").trim(),
    String(scene.values.time || "").trim(),
    String(scene.values.location || "").trim(),
  ]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      listEntities(`${workspace}/structure`, sceneSchema),
      listDir(`${workspace}/script`).catch(() => []),
      listEntities(`${workspace}/cast`, characterSchema).catch(() => []),
    ])
      .then(([scenes, entries, characters]) => {
        if (cancelled) return;
        setCharacterIdByName(
          Object.fromEntries(
            characters.map((entry) => [normalizeSpeakerName(entry.title), entry.id]),
          ),
        );
        setCharacters(characters.map((entry) => ({ id: entry.id, title: entry.title })));
        setTargetLabels(Object.fromEntries(scenes.map((entry) => [entry.id, {
          title: entry.title,
          chapter: String(entry.values.chapter ?? ""),
          summary: String(entry.values.summary ?? ""),
        }])));
        const scriptIds = entries
          .filter((entry) => !entry.isDir && entry.name.endsWith(".md"))
          .map((entry) => entry.name.replace(/\.md$/i, ""));
        setReadingOrder(
          scriptReadingOrder(
            scenes.map((entry) => ({
              id: entry.id,
              title: entry.title,
              chapter: String(entry.values.chapter ?? ""),
            })),
            scriptIds,
            locale,
          ),
        );
      })
      .catch(() => {
        if (cancelled) return;
        setTargetLabels({});
        setReadingOrder([]);
        setCharacterIdByName({});
      });
    return () => {
      cancelled = true;
    };
  }, [characterSchema, locale, sceneSchema, workspace]);

  const currentSceneId =
    scenePath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
  const neighbors = scriptNeighbors(readingOrder, currentSceneId);
  const scriptRelativePath = `script/${currentSceneId}.md`;
  const sceneAliases = ttsConfig?.sceneSpeakerAliases?.[currentSceneId] ?? {};

  // Character ids plus this scene's aliases ("???" -> Lyra réplica), so a
  // hidden speaker keeps their real voice.
  const speakerMap = useMemo(() => {
    const merged: Record<string, string> = { ...characterIdByName };
    const aliases = ttsConfig?.sceneSpeakerAliases?.[currentSceneId] ?? {};
    for (const [label, characterId] of Object.entries(aliases)) {
      merged[normalizeSpeakerName(label)] = characterId;
    }
    // One declared mystery character resolves every "???" on its own; with
    // several, the per-scene picker below decides.
    const incognito = ttsConfig?.incognitoCharacters ?? [];
    if (incognito.length === 1) {
      for (const block of blocks) {
        if (block.type !== "dialogue") continue;
        const key = normalizeSpeakerName(block.speaker);
        if (block.speaker.trim() && key.startsWith("???") && !merged[key]) {
          merged[key] = incognito[0];
        }
      }
    }
    return merged;
  }, [blocks, characterIdByName, currentSceneId, ttsConfig]);

  const unresolvedSpeakers = useMemo(() => {
    const names = new Set<string>();
    for (const block of blocks) {
      if (block.type !== "dialogue") continue;
      const name = block.speaker.trim();
      if (name && !speakerMap[normalizeSpeakerName(name)]) names.add(name);
    }
    return [...names];
  }, [blocks, speakerMap]);

  useEffect(() => {
    let cancelled = false;
    void listEntities(`${workspace}/notes`, noteSchema)
      .then((summaries) => {
        if (!cancelled) setNoteSummaries(summaries);
      })
      .catch(() => {
        if (!cancelled) setNoteSummaries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [noteSchema, workspace]);

  const readingNotes = useMemo(
    () => readingNotesForScript(noteSummaries, scriptRelativePath),
    [noteSummaries, scriptRelativePath],
  );

  // The note list can change outside this reader (Notes view, another window,
  // an agent). Keep the sticky honest instead of showing an archived note.
  useEffect(() => {
    const reload = () => {
      void listEntities(`${workspace}/notes`, noteSchema)
        .then((summaries) => setNoteSummaries(summaries))
        .catch(() => undefined);
    };
    window.addEventListener("novelroot:workspace-changed", reload);
    return () => window.removeEventListener("novelroot:workspace-changed", reload);
  }, [noteSchema, workspace]);

  const openNoteNote = openNote
    ? readingNotes.find((note) => note.id === openNote.id) ?? null
    : null;

  useEffect(() => {
    if (openNote && !openNoteNote) setOpenNote(null);
  }, [openNote, openNoteNote]);

  const anchorItems = useMemo<AnchorItem[]>(
    () =>
      blocks.flatMap((block, index) => {
        if (block.type === "narration" || block.type === "dialogue" || block.type === "unknown") {
          return [{ key: `${block.type}:${index}`, text: block.text }];
        }
        if (block.type === "choice") {
          return [
            { key: `choice:${index}`, text: block.text },
            ...block.options.map((option, optionIndex) => ({
              key: `option:${index}:${optionIndex}`,
              text: option.text,
            })),
          ];
        }
        return [];
      }),
    [blocks],
  );

  const anchorMatches = useMemo(
    () => findAnchorMatches(anchorItems, readingNotes),
    [anchorItems, readingNotes],
  );

  // Scene audio: the file per scene is cached by the backend; this only loads
  // what already exists so the player shows up without generating anything.
  useEffect(() => {
    let cancelled = false;
    setTtsAudio(null);
    setTtsEntry(null);
    setTtsError(null);
    void ttsConfigLoad(workspace)
      .then((config) => {
        if (!cancelled) setTtsConfig(config);
      })
      .catch(() => {
        if (!cancelled) setTtsConfig(null);
      });
    void ttsStatus(workspace)
      .then(async (status) => {
        if (cancelled) return;
        setTtsReady(status.configured);
        if (!status.configured) return;
        const [index, audio] = await Promise.all([
          ttsSceneIndex(workspace),
          ttsReadScene(workspace, currentSceneId),
        ]);
        if (cancelled) return;
        setTtsEntry(index[currentSceneId] ?? null);
        setTtsAudio(audio);
      })
      .catch(() => {
        if (!cancelled) setTtsReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentSceneId, workspace]);

  const generateTts = async (force: boolean) => {
    if (ttsBusy || !currentSceneId) return;
    setTtsBusy(true);
    setTtsError(null);
    try {
      const segments = ttsSegmentsFromBlocks(blocks, speakerMap);
      const result = await ttsGenerateScene(workspace, currentSceneId, segments, force);
      const audio = await ttsReadScene(workspace, currentSceneId);
      setTtsEntry({
        hash: "",
        file: result.file,
        format: result.format,
        durationMs: result.durationMs,
        lines: result.lines,
        generatedAt: "",
      });
      setTtsAudio(audio);
    } catch (reason) {
      setTtsError(errorMessage(reason));
    } finally {
      setTtsBusy(false);
    }
  };

  /** Binds a hidden speaker label ("???") to a character for this scene only. */
  const assignSpeaker = async (label: string, characterId: string) => {
    if (!ttsConfig) return;
    const sceneSpeakerAliases = { ...(ttsConfig.sceneSpeakerAliases ?? {}) };
    const forScene = { ...(sceneSpeakerAliases[currentSceneId] ?? {}) };
    if (characterId) forScene[label] = characterId;
    else delete forScene[label];
    if (Object.keys(forScene).length > 0) sceneSpeakerAliases[currentSceneId] = forScene;
    else delete sceneSpeakerAliases[currentSceneId];
    const next = { ...ttsConfig, sceneSpeakerAliases };
    setTtsConfig(next);
    setTtsError(null);
    try {
      setTtsConfig(await ttsConfigSave(workspace, next));
    } catch (reason) {
      setTtsError(errorMessage(reason));
    }
  };

  // The script or a voice changed since this audio was generated: warn
  // instead of playing something that no longer matches the text.
  useEffect(() => {
    if (!ttsAudio) {
      setTtsStale(false);
      return;
    }
    let cancelled = false;
    void ttsSceneMatches(
      workspace,
      currentSceneId,
      ttsSegmentsFromBlocks(blocks, speakerMap),
    )
      .then((matches) => {
        if (!cancelled) setTtsStale(!matches);
      })
      .catch(() => {
        if (!cancelled) setTtsStale(false);
      });
    return () => {
      cancelled = true;
    };
  }, [blocks, currentSceneId, speakerMap, ttsAudio, workspace]);

  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max));

  const positionBelowRect = (rect: DOMRect, width: number) => {
    const container = readerRef.current;
    if (!container) return { x: 8, y: 8 };
    const box = container.getBoundingClientRect();
    const x = clamp(rect.left - box.left, 8, Math.max(8, container.clientWidth - width - 8));
    const y = rect.bottom - box.top + container.scrollTop + 8;
    return { x, y };
  };

  const toggleNote = (note: ReadingNote, event: ReactMouseEvent<HTMLButtonElement>) => {
    if (openNote?.id === note.id) {
      setOpenNote(null);
      return;
    }
    setPending(null);
    setEditingOpenNote(false);
    setOpenNoteError(null);
    setOpenNote({
      id: note.id,
      ...positionBelowRect(event.currentTarget.getBoundingClientRect(), 288),
    });
  };

  const renderMarked = (text: string, key: string) => {
    const matches = anchorMatches.get(key);
    if (!matches || matches.length === 0) return text;
    const nodes: ReactNode[] = [];
    let cursor = 0;
    for (const match of matches) {
      if (match.start > cursor) nodes.push(text.slice(cursor, match.start));
      nodes.push(
        <button
          key={`${match.note.id}-${match.start}`}
          type="button"
          className="script-note-mark"
          data-note-id={match.note.id}
          aria-label={match.note.title}
          title={match.note.title}
          onClick={(event) => toggleNote(match.note, event)}
        >
          {text.slice(match.start, match.end)}
        </button>,
      );
      cursor = match.end;
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
  };

  const handleSelectionEnd = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      setPending(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const excerpt = capAnchoredExcerpt(
      selectionTextWithoutSpeakers(range, selection.toString()),
    );
    if (excerpt.length < 2) {
      setPending(null);
      return;
    }
    const node = range.commonAncestorContainer;
    const element =
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement;
    if (!element || !articleRef.current?.contains(element)) {
      setPending(null);
      return;
    }
    if (element.closest("[data-note-id]")) {
      setPending(null);
      return;
    }
    const container = readerRef.current;
    if (!container) return;
    const rect = range.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    const x = clamp(
      rect.left - box.left + rect.width / 2,
      72,
      Math.max(72, container.clientWidth - 72),
    );
    const y = rect.top - box.top + container.scrollTop;
    setOpenNote(null);
    setPending({
      excerpt,
      line: anchorLineForExcerpt(content, excerpt),
      x,
      y,
    });
  };

  const reloadNotes = async () => {
    try {
      setNoteSummaries(await listEntities(`${workspace}/notes`, noteSchema));
    } catch {
      // The note was written; the next visit to the scene will pick it up.
    }
  };

  const saveNote = async () => {
    if (!pending || !draft.trim() || savingNote) return;
    setSavingNote(true);
    setNoteError(null);
    try {
      const body = draft.trim();
      const title = noteTitleFromBody(body);
      const id = uniqueId(
        slugify(title),
        noteSummaries.map((summary) => summary.id),
      );
      await createEntityFile(
        `${workspace}/notes/${id}.md`,
        noteSchema,
        {
          title,
          target: scriptRelativePath,
          status: "open",
          created: new Date().toISOString().slice(0, 10),
          anchorLine: String(pending.line),
          anchorText: pending.excerpt,
          body,
        },
        id,
        title,
      );
      setComposerOpen(false);
      setDraft("");
      setPending(null);
      window.getSelection()?.removeAllRanges();
      await reloadNotes();
    } catch (reason) {
      setNoteError(errorMessage(reason));
    } finally {
      setSavingNote(false);
    }
  };

  const notePathFor = (id: string) => `${workspace}/notes/${id}.md`;

  /** Edits the open sticky: body or status, through the normal guarded save. */
  const patchOpenNote = async (patch: Record<string, string>) => {
    if (!openNoteNote || openNoteBusy) return;
    setOpenNoteBusy(true);
    setOpenNoteError(null);
    try {
      const loaded = await loadEntity(notePathFor(openNoteNote.id), noteSchema);
      const result = await saveEntity(loaded, noteSchema, { ...loaded.values, ...patch });
      if (result.outcome.kind === "conflict") {
        setOpenNoteError(t.editor.conflictBody);
        return;
      }
      setEditingOpenNote(false);
      await reloadNotes();
    } catch (reason) {
      setOpenNoteError(errorMessage(reason));
    } finally {
      setOpenNoteBusy(false);
    }
  };

  const deleteOpenNote = async () => {
    if (!openNoteNote || openNoteBusy) return;
    const accepted = await confirm({
      title: t.delete.action,
      body: t.delete.confirmNote,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;
    setOpenNoteBusy(true);
    setOpenNoteError(null);
    try {
      await archiveEntityFile(notePathFor(openNoteNote.id), workspace);
      setOpenNote(null);
      await reloadNotes();
    } catch (reason) {
      setOpenNoteError(errorMessage(reason));
    } finally {
      setOpenNoteBusy(false);
    }
  };

  useEffect(() => {
    if (!composerOpen && !openNote) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setComposerOpen(false);
        setOpenNote(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [composerOpen, openNote]);

  const stageLabel = (type: "sound" | "transition" | "effect") => {
    if (type === "sound") return t.editor.readSound;
    if (type === "transition") return t.editor.readTransition;
    return t.editor.readEffect;
  };

  const targetPreview = (id: string): HoverPreviewContent | null => {
    const target = targetLabels[id];
    if (!target) return null;
    return {
      title: target.title || id,
      ...(target.chapter ? { subtitle: t.list.chapterShort(target.chapter) } : {}),
      ...(target.summary ? { body: target.summary } : {}),
    };
  };

  const renderBlock = (block: ScriptReaderBlock, index: number) => {
    if (block.type === "narration") {
      return (
        <p className="script-reader__narration" key={index}>
          {renderMarked(block.text, `narration:${index}`)}
        </p>
      );
    }
    if (block.type === "dialogue") {
      const color = characterColors[normalizeSpeakerName(block.speaker)] ?? speakerColor(block.speaker);
      return (
        <div
          className="script-reader__dialogue"
          key={index}
          style={{ "--speaker-color": color } as CSSProperties}
        >
          <div>
            <strong>{block.speaker}</strong>
            <p>{renderMarked(block.text, `dialogue:${index}`)}</p>
          </div>
        </div>
      );
    }
    if (block.type === "background") {
      const asset = resolveMediaReference(mediaLibrary.assets, block.value, "background");
      return (
        <div className="script-reader__background" key={index}>
          <div className="script-reader__background-art">
            {asset ? (
              <MediaAssetPreview
                workspace={workspace}
                asset={asset}
                size="thumb"
                className="script-reader__background-preview"
              />
            ) : (
              <Image size={22} />
            )}
          </div>
          <div>
            <span>{t.editor.readBackground}</span>
            <strong>{block.value}</strong>
          </div>
        </div>
      );
    }
    if (block.type === "sound") {
      const asset = resolveMediaReference(mediaLibrary.assets, block.value, "audio");
      return (
        <div className="script-reader__stage" key={index}>
          <StageIcon type="sound" />
          <span>{stageLabel("sound")}</span>
          <strong>{block.value}</strong>
          {asset && <ScriptSound workspace={workspace} asset={asset} />}
        </div>
      );
    }
    if (block.type === "transition" || block.type === "effect") {
      return (
        <div className="script-reader__stage" key={index}>
          <StageIcon type={block.type} />
          <span>{stageLabel(block.type)}</span>
          <strong>{block.value}</strong>
        </div>
      );
    }
    if (block.type === "jump") {
      return (
        <div className="script-reader__stage" key={index}>
          <ArrowRight size={13} />
          <span>{t.editor.blocks.jump}</span>
          <strong>
            {block.target ? (
              <HoverPreview content={targetPreview(block.target)}>
                {block.target}
              </HoverPreview>
            ) : t.editor.readNoTarget}
            {block.condition ? ` · if ${block.condition}` : ""}
            {block.unless ? ` · unless ${block.unless}` : ""}
          </strong>
        </div>
      );
    }
    if (block.type === "set") {
      return (
        <div className="script-reader__stage" key={index}>
          <Sparkles size={13} />
          <span>{t.editor.blocks.set}</span>
          <strong>
            {block.variable} {block.operator === "set" ? "=" : block.operator} {block.value}
          </strong>
        </div>
      );
    }
    if (block.type === "choice") {
      return (
        <section className="script-reader__choice" key={index}>
          <span className="script-reader__choice-label">
            <GitBranch size={13} />
            {t.editor.readChoice}
          </span>
          <h2>{renderMarked(block.text, `choice:${index}`)}</h2>
          <div className="script-reader__options">
            {block.options.map((option, optionIndex) => (
              <div className="script-reader__option" key={optionIndex}>
                <span>{renderMarked(option.text, `option:${index}:${optionIndex}`)}</span>
                <small>
                  {option.target ? (
                    <>
                      <HoverPreview content={targetPreview(option.target)}>
                        {option.target}
                      </HoverPreview>
                      {` · ${targetLabels[option.target]?.title ?? t.editor.readUnknownTarget}`}
                    </>
                  ) : t.editor.readNoTarget}
                  <ArrowRight size={12} />
                </small>
                {option.flag && <em>{option.flag}</em>}
                {option.condition && <em>if {option.condition}</em>}
                {option.unless && <em>unless {option.unless}</em>}
              </div>
            ))}
          </div>
        </section>
      );
    }
    return (
      <div className="script-reader__unknown" key={index}>
        <span>{t.editor.readUnknown}</span>
        <pre>{renderMarked(block.text, `unknown:${index}`)}</pre>
      </div>
    );
  };

  const openNoteStatusLabel = openNoteNote
    ? noteSchema.fields
        .find((field) => field.key === "status")
        ?.options?.find((option) => option.value === openNoteNote.status)?.label
    : undefined;

  return (
    <div className="script-reader" ref={readerRef}>
      {ttsReady && (
        <div className="script-reader__tts">
          <span className="script-reader__tts-label">
            <Volume2 size={13} />
            {t.tts.sceneAudio}
          </span>
          {ttsAudio ? (
            <audio
              className="script-reader__tts-audio"
              controls
              src={ttsAudioUrl(ttsAudio)}
            />
          ) : (
            <span className="script-reader__tts-empty">{t.tts.noAudio}</span>
          )}
          {ttsEntry && (
            <small>
              {ttsSeconds(ttsEntry.durationMs)} · {t.tts.lines(ttsEntry.lines)}
            </small>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => void generateTts(Boolean(ttsAudio))}
            disabled={ttsBusy}
          >
            {ttsBusy ? <Loader2 size={13} className="spin" /> : <Volume2 size={13} />}
            {ttsBusy ? t.tts.generating : ttsAudio ? t.tts.regenerate : t.tts.generate}
          </button>
          {unresolvedSpeakers.length > 0 && (
            <span className="script-reader__tts-alias">
              <span className="script-reader__tts-alias-label">{t.tts.aliasWho}</span>
              {unresolvedSpeakers.map((label) => (
                <label key={label}>
                  <em>{label}</em>
                  <select
                    value={sceneAliases[label] ?? ""}
                    onChange={(event) => void assignSpeaker(label, event.target.value)}
                  >
                    <option value="">{t.tts.aliasDefault}</option>
                    {characters.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </span>
          )}
          {ttsStale && (
            <span className="script-reader__tts-stale">
              <TriangleAlert size={12} />
              {t.tts.staleNote}
            </span>
          )}
          {ttsError && <span className="script-reader__tts-error">{ttsError}</span>}
        </div>
      )}
      <header className="script-reader__head">
        <h1>{sceneTitle}</h1>
        {readingSubtitle && <p>{readingSubtitle}</p>}
      </header>
      <SceneContextStrip workspace={workspace} scenePath={scenePath} scene={scene} />
      <article
        className="script-reader__page"
        ref={articleRef}
        onMouseUp={handleSelectionEnd}
      >
        {blocks.map(renderBlock)}
      </article>
      {pending && !composerOpen && !openNote && (
        <button
          type="button"
          className="btn btn--primary script-note-add"
          style={{ left: pending.x, top: pending.y }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setNoteError(null);
            setComposerOpen(true);
          }}
        >
          <StickyNote size={13} />
          {t.editor.addNote}
        </button>
      )}
      {openNote && openNoteNote && (
        <div
          className="script-note-sticky"
          role="dialog"
          aria-label={openNoteNote.title}
          style={{ left: openNote.x, top: openNote.y }}
        >
          <span className="script-note-sticky__tape" aria-hidden="true" />
          <button
            type="button"
            className="script-note-sticky__close"
            onClick={() => setOpenNote(null)}
            aria-label={t.common.close}
          >
            <X size={13} />
          </button>
          {editingOpenNote ? (
            <textarea
              className="input script-note-sticky__edit"
              rows={4}
              autoFocus
              value={openNoteDraft}
              onChange={(event) => setOpenNoteDraft(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  void patchOpenNote({ body: openNoteDraft });
                }
              }}
            />
          ) : (
            <p className="script-note-sticky__body">
              {openNoteNote.body || openNoteNote.title}
            </p>
          )}
          <blockquote className="script-note-sticky__quote">
            “{openNoteNote.anchorText}”
          </blockquote>
          <p className="script-note-sticky__meta">
            {scriptRelativePath}
            {openNoteNote.anchorLine > 0
              ? ` · ${t.editor.noteLine(openNoteNote.anchorLine)}`
              : ""}
            {openNoteStatusLabel ? ` · ${openNoteStatusLabel}` : ""}
          </p>
          <div className="script-note-sticky__actions">
            {editingOpenNote ? (
              <>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={openNoteBusy || !openNoteDraft.trim()}
                  onClick={() => void patchOpenNote({ body: openNoteDraft })}
                >
                  {openNoteBusy ? t.forms.saving : t.editor.save}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={openNoteBusy}
                  onClick={() => setEditingOpenNote(false)}
                >
                  {t.common.cancel}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={openNoteBusy}
                  onClick={() => {
                    setOpenNoteDraft(openNoteNote.body);
                    setOpenNoteError(null);
                    setEditingOpenNote(true);
                  }}
                >
                  <Pencil size={12} />
                  {t.common.edit}
                </button>
                {openNoteNote.status !== "done" && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={openNoteBusy}
                    onClick={() => void patchOpenNote({ status: "done" })}
                  >
                    <Check size={12} />
                    {t.editor.resolveNote}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--ghost detail-danger"
                  disabled={openNoteBusy}
                  onClick={() => void deleteOpenNote()}
                >
                  <Trash2 size={12} />
                  {t.delete.action}
                </button>
              </>
            )}
          </div>
          {openNoteError && (
            <p className="script-note-sticky__error">{openNoteError}</p>
          )}
        </div>
      )}
      {onOpenScript && (neighbors.previous || neighbors.next) && (
        <nav className="script-reader__nav" aria-label={t.editor.readMode}>
          {neighbors.previous ? (
            <button
              type="button"
              className="btn script-reader__nav-btn"
              onClick={() => neighbors.previous && onOpenScript(neighbors.previous.id)}
            >
              <ArrowLeft size={15} />
              <span className="script-reader__nav-text">
                <small>{t.editor.previousScene}</small>
                <strong>{neighbors.previous.title}</strong>
              </span>
            </button>
          ) : (
            <span />
          )}
          {neighbors.next && (
            <button
              type="button"
              className="btn btn--primary script-reader__nav-btn script-reader__nav-btn--next"
              onClick={() => neighbors.next && onOpenScript(neighbors.next.id)}
            >
              <span className="script-reader__nav-text">
                <small>{t.editor.nextScene}</small>
                <strong>{neighbors.next.title}</strong>
              </span>
              <ArrowRight size={15} />
            </button>
          )}
        </nav>
      )}
      {composerOpen && pending && (
        <div
          className="script-note-modal"
          role="dialog"
          aria-modal="true"
          aria-label={t.editor.noteDialogTitle}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setComposerOpen(false);
          }}
        >
          <div className="script-note-modal__card">
            <span className="script-note-modal__tape" aria-hidden="true" />
            <div className="script-note-modal__head">
              <h2>
                <StickyNote size={15} />
                {t.editor.noteDialogTitle}
              </h2>
              <button
                type="button"
                className="btn btn--ghost script-note-modal__close"
                onClick={() => setComposerOpen(false)}
                aria-label={t.common.close}
              >
                <X size={15} />
              </button>
            </div>
            <blockquote className="script-note-modal__quote">“{pending.excerpt}”</blockquote>
            <p className="script-note-modal__meta">
              {scriptRelativePath} · {t.editor.noteLine(pending.line)}
            </p>
            <textarea
              className="input script-note-modal__input"
              autoFocus
              rows={4}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  void saveNote();
                }
              }}
              placeholder={t.editor.notePlaceholder}
            />
            {noteError && (
              <div className="create-form__error" role="alert">
                {noteError}
              </div>
            )}
            <div className="script-note-modal__actions">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setComposerOpen(false)}
                disabled={savingNote}
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void saveNote()}
                disabled={!draft.trim() || savingNote}
              >
                {savingNote ? t.forms.saving : t.editor.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
