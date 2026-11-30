import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Printer } from "lucide-react";
import type { ScriptPrintDocument } from "../../../core/src/scriptPrint.ts";
import { useI18n } from "../i18n/useI18n";

type ScriptPrintViewProps = {
  doc: ScriptPrintDocument;
  onClose: () => void;
};

export function ScriptPrintView({ doc, onClose }: ScriptPrintViewProps) {
  const { t, locale } = useI18n();

  useEffect(() => {
    const previous = window.document.title;
    window.document.title = `${doc.title} — ${t.scriptPrint.title}`;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.document.title = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [doc.title, onClose, t.scriptPrint.title]);

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
    new Date(doc.generatedAt),
  );

  const content = (
    <div
      className="script-print-portal"
      role="dialog"
      aria-modal="true"
      aria-label={t.scriptPrint.title}
    >
      <div className="script-print__toolbar">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          <ArrowLeft />
          {t.editor.back}
        </button>
        <div className="script-print__toolbar-title">
          <strong>{t.scriptPrint.title}</strong>
          <span>{doc.title}</span>
        </div>
        <span className="script-print__hint">{t.scriptPrint.hint}</span>
        <button type="button" className="btn btn--primary" onClick={() => window.print()}>
          <Printer />
          {t.scriptPrint.print}
        </button>
      </div>

      <div className="script-print__scroll">
        <article className="script-print__page">
          <header className="script-print__cover">
            <p className="script-print__eyebrow">{t.scriptPrint.title}</p>
            <h1>{doc.title}</h1>
            <p>{date}</p>
          </header>

          {doc.chapters.map((chapter, chapterIndex) => (
            <section
              key={chapter.chapter}
              className={`script-print__chapter${
                chapterIndex === 0 ? " script-print__chapter--first" : ""
              }`}
            >
              <h2>
                {chapter.chapter === "sin"
                  ? t.map.noChapter
                  : `${t.map.chapter} ${chapter.chapter}`}
              </h2>
              {chapter.scenes.map((scene) => (
                <section className="script-print__scene" key={scene.id}>
                  <header className="script-print__scene-head">
                    <h3>{scene.title}</h3>
                    {(scene.location || scene.time) && (
                      <p>{[scene.location, scene.time].filter(Boolean).join(" · ")}</p>
                    )}
                  </header>

                  {scene.paragraphs.map((paragraph, index) => {
                    switch (paragraph.type) {
                      case "narration":
                        return (
                          <p className="script-print__narration" key={index}>
                            {paragraph.text}
                          </p>
                        );
                      case "dialogue":
                        return (
                          <div className="script-print__dialogue" key={index}>
                            <span className="script-print__speaker">{paragraph.speaker}</span>
                            <p>{paragraph.text}</p>
                          </div>
                        );
                      case "direction":
                        return (
                          <p className="script-print__direction" key={index}>
                            {paragraph.text}
                          </p>
                        );
                      case "choice":
                        return (
                          <div className="script-print__choice" key={index}>
                            <p className="script-print__choice-title">
                              {t.scriptPrint.decision}
                              {paragraph.text ? `: ${paragraph.text}` : ""}
                            </p>
                            {paragraph.options.length > 0 && (
                              <ul>
                                {paragraph.options.map((option, optionIndex) => (
                                  <li key={optionIndex}>{option}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        );
                    }
                  })}
                </section>
              ))}
            </section>
          ))}
        </article>
      </div>
    </div>
  );

  return createPortal(content, window.document.body);
}
