import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Palette } from "lucide-react";
import { useI18n } from "../i18n/useI18n";
import { useTheme } from "../theme/ThemeProvider";
import { THEME_IDS, THEME_SWATCH, type ThemeId } from "../theme/themes";

function swatchFor(id: ThemeId) {
  return id === "system" ? THEME_SWATCH.carbon : THEME_SWATCH[id];
}

type ThemeSwitcherProps = {
  motion: boolean;
  onToggleMotion: () => void;
};

export function ThemeSwitcher({ motion, onToggleMotion }: ThemeSwitcherProps) {
  const { t } = useI18n();
  const { choice, setChoice } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="theme-switcher" ref={rootRef}>
      <button
        type="button"
        className="theme-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t.topbar.theme}
        onClick={() => setOpen((value) => !value)}
      >
        <Palette size={13} />
        <span>{t.topbar.theme}</span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div className="theme-pop" role="listbox" aria-label={t.topbar.theme}>
          {THEME_IDS.map((id) => {
            const swatch = swatchFor(id);
            return (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={choice === id}
                className="theme-opt"
                onClick={() => {
                  setChoice(id);
                  setOpen(false);
                }}
              >
                <span className="theme-opt__swatch" aria-hidden="true">
                  {swatch.map((color, index) => (
                    <i key={index} style={{ background: color }} />
                  ))}
                </span>
                <span>{t.themes[id]}</span>
                {choice === id && <Check className="theme-opt__check" size={13} />}
              </button>
            );
          })}
          <div className="theme-pop__sep" aria-hidden="true" />
          <button
            type="button"
            className="theme-opt theme-opt--motion"
            aria-pressed={motion}
            onClick={onToggleMotion}
          >
            <span className="theme-opt__label">{t.topbar.motion}</span>
            <span
              className={`motion-switch${motion ? " motion-switch--on" : ""}`}
              aria-hidden="true"
            >
              <i />
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
