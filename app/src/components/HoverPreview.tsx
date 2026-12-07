import { useEffect, useRef, useState, type ReactNode } from "react";

export type HoverPreviewContent = {
  title: string;
  subtitle?: string;
  body?: string;
};

type HoverPreviewProps = {
  content: HoverPreviewContent | null;
  children: ReactNode;
  delay?: number;
};

/**
 * Small Obsidian-style page preview on hover. It renders a fixed card so it is
 * not clipped by scroll containers; content comes from the caller, so no file
 * is read until the owning view already has the data.
 */
export function HoverPreview({ content, children, delay = 250 }: HoverPreviewProps) {
  const host = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | null>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const schedule = () => {
    if (!content) return;
    clear();
    timer.current = window.setTimeout(() => {
      const rect = host.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition({
        x: Math.max(8, Math.min(rect.left, window.innerWidth - 328)),
        y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 170)),
      });
    }, delay);
  };

  const hide = () => {
    clear();
    setPosition(null);
  };

  useEffect(() => clear, []);

  return (
    <span
      ref={host}
      className="hover-preview"
      onMouseEnter={schedule}
      onMouseLeave={hide}
    >
      {children}
      {content && position && (
        <span
          className="hover-preview__card"
          role="tooltip"
          style={{ left: position.x, top: position.y }}
        >
          <strong>{content.title}</strong>
          {content.subtitle && (
            <span className="hover-preview__subtitle">{content.subtitle}</span>
          )}
          {content.body && <span className="hover-preview__body">{content.body}</span>}
        </span>
      )}
    </span>
  );
}
