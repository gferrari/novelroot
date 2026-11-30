import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Crop, X } from "lucide-react";
import { useI18n } from "../i18n/useI18n";
import { useModalFocus } from "../hooks/useModalFocus";

const CROP_SIZE = 500;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

type ImageCropDialogProps = {
  file: File;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (file: File) => Promise<void> | void;
};

type Offset = { x: number; y: number };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ImageCropDialog({
  file,
  busy = false,
  onCancel,
  onConfirm,
}: ImageCropDialogProps) {
  const { t } = useI18n();
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [working, setWorking] = useState(false);
  const drag = useRef<{ startX: number; startY: number; origin: Offset } | null>(null);
  const dialogRef = useModalFocus<HTMLDivElement>(() => {
    if (!working && !busy) onCancel();
  });

  useEffect(() => {
    let cancelled = false;
    const url = URL.createObjectURL(file);
    const next = new Image();
    next.onload = () => {
      if (cancelled) return;
      setImage(next);
      setLoadError(false);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    next.onerror = () => {
      if (!cancelled) setLoadError(true);
    };
    next.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const baseScale = image
    ? Math.max(CROP_SIZE / image.naturalWidth, CROP_SIZE / image.naturalHeight)
    : 1;
  const scale = baseScale * zoom;
  const width = image ? image.naturalWidth * scale : CROP_SIZE;
  const height = image ? image.naturalHeight * scale : CROP_SIZE;

  const clampOffset = (next: Offset, nextWidth = width, nextHeight = height): Offset => ({
    x: clamp(next.x, CROP_SIZE - nextWidth, 0),
    y: clamp(next.y, CROP_SIZE - nextHeight, 0),
  });

  const changeZoom = (nextZoom: number) => {
    const next = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    const nextWidth = image ? image.naturalWidth * baseScale * next : CROP_SIZE;
    const nextHeight = image ? image.naturalHeight * baseScale * next : CROP_SIZE;
    setZoom(next);
    setOffset((current) => clampOffset(current, nextWidth, nextHeight));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (busy || working || !image) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      startX: event.clientX,
      startY: event.clientY,
      origin: offset,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setOffset(
      clampOffset({
        x: drag.current.origin.x + event.clientX - drag.current.startX,
        y: drag.current.origin.y + event.clientY - drag.current.startY,
      }),
    );
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    drag.current = null;
  };

  const confirm = async () => {
    if (!image || busy || working) return;
    setWorking(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = CROP_SIZE;
      canvas.height = CROP_SIZE;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, offset.x, offset.y, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) return;
      const stem = file.name.replace(/\.[^.]+$/, "").trim() || "retrato";
      await onConfirm(new File([blob], `${stem}.png`, { type: "image/png" }));
    } finally {
      setWorking(false);
    }
  };

  return createPortal(
    <div className="image-crop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !working && !busy) onCancel();
    }}>
      <div
        ref={dialogRef}
        className="image-crop__panel"
        role="dialog"
        aria-modal="true"
        aria-label={t.images.cropTitle}
      >
        <header className="image-crop__head">
          <div>
            <strong>{t.images.cropTitle}</strong>
            <p>{t.images.cropHint}</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onCancel}
            disabled={working || busy}
            aria-label={t.common.cancel}
            title={t.common.cancel}
          >
            <X size={15} />
          </button>
        </header>

        <div
          className={`image-crop__viewport${loadError ? " image-crop__viewport--error" : ""}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {image ? (
            <img
              src={image.src}
              alt=""
              draggable={false}
              style={{
                width,
                height,
                left: offset.x,
                top: offset.y,
              }}
            />
          ) : (
            <span className="image-crop__loading">
              {loadError ? t.images.invalidType : t.images.cropLoading}
            </span>
          )}
          <span className="image-crop__frame" aria-hidden="true">
            <Crop size={18} />
          </span>
        </div>

        <label className="image-crop__zoom">
          <span>{t.images.cropZoom}</span>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={!image || working || busy}
            onChange={(event) => changeZoom(Number(event.target.value))}
          />
        </label>

        <div className="image-crop__actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={working || busy}>
            {t.common.cancel}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void confirm()}
            disabled={!image || loadError || working || busy}
          >
            <Crop size={14} />
            {working || busy ? t.images.working : t.images.cropApply}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
