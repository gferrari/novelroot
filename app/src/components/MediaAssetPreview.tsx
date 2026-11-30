import { useEffect, useState } from "react";
import { FileAudio, ImageOff } from "lucide-react";
import type { MediaAsset } from "../../../core/src/media.ts";
import { useI18n } from "../i18n/useI18n";
import { readMediaAsset } from "../lib/tauri";

type MediaAssetPreviewProps = {
  workspace: string;
  asset: MediaAsset;
  size?: "thumb" | "large";
  className?: string;
};

export function MediaAssetPreview({
  workspace,
  asset,
  size = "thumb",
  className = "",
}: MediaAssetPreviewProps) {
  const { t } = useI18n();
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSource(null);
    setFailed(false);
    if (asset.kind === "audio" && size === "thumb") return;
    const path = size === "thumb" ? asset.thumb || asset.file : asset.file;
    void readMediaAsset(workspace, path)
      .then((data) => {
        if (!cancelled) setSource(`data:${data.mime};base64,${data.dataBase64}`);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [asset.file, asset.kind, asset.thumb, size, workspace]);

  if (asset.kind === "audio") {
    return (
      <div className={`media-preview media-preview--audio media-preview--${size} ${className}`}>
        <FileAudio size={size === "large" ? 42 : 24} />
        {size === "large" && source && <audio controls src={source} />}
        {size === "large" && !source && !failed && <span>{t.media.previewLoading}</span>}
      </div>
    );
  }

  return (
    <div className={`media-preview media-preview--${size} ${className}`}>
      {source ? (
        <img src={source} alt={asset.title} />
      ) : (
        <span className="media-preview__placeholder">
          <ImageOff size={size === "large" ? 36 : 20} />
          {size === "large" && <span>{failed ? t.media.previewError : t.media.previewLoading}</span>}
        </span>
      )}
    </div>
  );
}
