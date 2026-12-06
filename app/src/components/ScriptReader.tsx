import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, GitBranch, Image, Pause, Play, Sparkles, Volume2 } from "lucide-react";
import { resolveMediaReference, type MediaAsset } from "../../../core/src/media.ts";
import type { EntityEditor } from "../hooks/useEntity";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { useI18n } from "../i18n/useI18n";
import { parseScriptForReading, type ScriptReaderBlock } from "../lib/scriptReader";
import { scriptNeighbors, scriptReadingOrder, type ScriptReadingItem } from "../lib/scriptList";
import { listDir, readMediaAsset } from "../lib/tauri";
import { normalizeSpeakerName, speakerColor } from "../lib/speakerLabels";
import { listEntities } from "../lib/schema/entity";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { SceneContextStrip } from "./SceneContextStrip";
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
  const { scene: sceneSchema } = useWorkspaceSchemas();
  const mediaLibrary = useMediaLibrary(workspace);
  const [targetLabels, setTargetLabels] = useState<Readonly<Record<string, string>>>({});
  const [readingOrder, setReadingOrder] = useState<ScriptReadingItem[]>([]);
  const readerRef = useRef<HTMLDivElement>(null);

  // Anterior/Siguiente swaps the scene without remounting: restart at the top.
  useEffect(() => {
    readerRef.current?.scrollTo({ top: 0 });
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
    ])
      .then(([scenes, entries]) => {
        if (cancelled) return;
        setTargetLabels(Object.fromEntries(scenes.map((entry) => [entry.id, entry.title])));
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
      });
    return () => {
      cancelled = true;
    };
  }, [locale, sceneSchema, workspace]);

  const currentSceneId =
    scenePath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
  const neighbors = scriptNeighbors(readingOrder, currentSceneId);

  const stageLabel = (type: "sound" | "transition" | "effect") => {
    if (type === "sound") return t.editor.readSound;
    if (type === "transition") return t.editor.readTransition;
    return t.editor.readEffect;
  };

  const renderBlock = (block: ScriptReaderBlock, index: number) => {
    if (block.type === "narration") {
      return (
        <p className="script-reader__narration" key={index}>
          {block.text}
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
            <p>{block.text}</p>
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
            {block.target ?? t.editor.readNoTarget}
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
          <h2>{block.text}</h2>
          <div className="script-reader__options">
            {block.options.map((option, optionIndex) => (
              <div className="script-reader__option" key={optionIndex}>
                <span>{option.text}</span>
                <small>
                  {option.target
                    ? `${option.target} · ${targetLabels[option.target] ?? t.editor.readUnknownTarget}`
                    : t.editor.readNoTarget}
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
        <pre>{block.text}</pre>
      </div>
    );
  };

  return (
    <div className="script-reader" ref={readerRef}>
      <header className="script-reader__head">
        <h1>{sceneTitle}</h1>
        {readingSubtitle && <p>{readingSubtitle}</p>}
      </header>
      <SceneContextStrip workspace={workspace} scenePath={scenePath} scene={scene} />
      <article className="script-reader__page">{blocks.map(renderBlock)}</article>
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
    </div>
  );
}
