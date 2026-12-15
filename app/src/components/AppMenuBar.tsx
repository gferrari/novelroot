import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  ListTree,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  RefreshCw,
  Save,
  Settings2,
  X,
} from "lucide-react";
import logo from "../assets/novelroot.png";
import { useI18n } from "../i18n/useI18n";
import { APP_VERSION } from "../lib/appInfo";
import { UpdateSection } from "./UpdateSection";
import type { RecentProject } from "../lib/projects";

type MenuId = "file" | "edit" | "view" | "help";

type AppMenuBarProps = {
  recentProjects: RecentProject[];
  sidebarOpen: boolean;
  motion: boolean;
  canSave: boolean;
  canReload: boolean;
  onNewProject: () => void;
  onOpenProject: () => void;
  onOpenRecent: (path: string, name?: string) => void;
  onOpenStructure: () => void;
  onOpenScript: () => void;
  onToggleSidebar: () => void;
  onToggleMotion: () => void;
  focusMode: boolean;
  onToggleFocus: () => void;
  onSave: () => void;
  onReload: () => void;
  onOpenSettings: () => void;
};

export function AppMenuBar({
  recentProjects,
  sidebarOpen,
  motion,
  canSave,
  canReload,
  onNewProject,
  onOpenProject,
  onOpenRecent,
  onOpenStructure,
  onOpenScript,
  onToggleSidebar,
  onToggleMotion,
  focusMode,
  onToggleFocus,
  onSave,
  onReload,
  onOpenSettings,
}: AppMenuBarProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState<MenuId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const aboutCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open && !aboutOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(null);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(null);
        setAboutOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, aboutOpen]);

  useEffect(() => {
    if (aboutOpen) aboutCloseRef.current?.focus();
  }, [aboutOpen]);

  const run = (action: () => void) => {
    setOpen(null);
    action();
  };

  const toggle = (id: MenuId) => setOpen((current) => (current === id ? null : id));

  return (
    <>
      <div className="app-menu-bar" ref={rootRef}>
        <button
          type="button"
          className="icon-btn app-menu__sidebar-toggle"
          onClick={onToggleSidebar}
          title={sidebarOpen ? t.app.hideSidebar : t.app.showSidebar}
          aria-label={sidebarOpen ? t.app.hideSidebar : t.app.showSidebar}
        >
          {sidebarOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
        </button>
        <div className="app-menu">
          <button
            type="button"
            className="app-menu__trigger"
            aria-haspopup="menu"
            aria-expanded={open === "file"}
            onClick={() => toggle("file")}
          >
            {t.menu.file}
            <ChevronDown size={10} />
          </button>
          {open === "file" && (
            <div className="app-menu__pop" role="menu">
              <button type="button" role="menuitem" onClick={() => run(onNewProject)}>
                <FolderPlus size={14} />
                {t.menu.newProject}
              </button>
              <button type="button" role="menuitem" onClick={() => run(onOpenProject)}>
                <FolderOpen size={14} />
                {t.menu.openProject}
              </button>
              <div className="app-menu__sep" />
              <div className="app-menu__label">{t.menu.recent}</div>
              {recentProjects.slice(0, 5).map((project) => (
                <button
                  key={project.path}
                  type="button"
                  role="menuitem"
                  title={project.path}
                  onClick={() => run(() => onOpenRecent(project.path, project.name))}
                >
                  <Folder size={14} />
                  <span>{project.name}</span>
                </button>
              ))}
              <div className="app-menu__sep" />
              <button type="button" role="menuitem" onClick={() => run(onOpenStructure)}>
                <ListTree size={14} />
                {t.home.openStructure}
              </button>
              <button type="button" role="menuitem" onClick={() => run(onOpenScript)}>
                <PenLine size={14} />
                {t.home.openScript}
              </button>
            </div>
          )}
        </div>

        <div className="app-menu">
          <button
            type="button"
            className="app-menu__trigger"
            aria-haspopup="menu"
            aria-expanded={open === "edit"}
            onClick={() => toggle("edit")}
          >
            {t.menu.edit}
            <ChevronDown size={10} />
          </button>
          {open === "edit" && (
            <div className="app-menu__pop" role="menu">
              <button
                type="button"
                role="menuitem"
                disabled={!canSave}
                onClick={() => run(onSave)}
              >
                <Save size={14} />
                {t.menu.save}
                <kbd>Ctrl S</kbd>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canReload}
                onClick={() => run(onReload)}
              >
                <RefreshCw size={14} />
                {t.menu.reload}
              </button>
              <div className="app-menu__sep" />
              <button type="button" role="menuitem" onClick={() => run(onOpenSettings)}>
                <Settings2 size={14} />
                {t.settings.title}
              </button>
            </div>
          )}
        </div>

        <div className="app-menu">
          <button
            type="button"
            className="app-menu__trigger"
            aria-haspopup="menu"
            aria-expanded={open === "view"}
            onClick={() => toggle("view")}
          >
            {t.menu.view}
            <ChevronDown size={10} />
          </button>
          {open === "view" && (
            <div className="app-menu__pop" role="menu">
              <button type="button" role="menuitem" onClick={() => run(onToggleSidebar)}>
                {sidebarOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
                {sidebarOpen ? t.app.hideSidebar : t.app.showSidebar}
              </button>
              <button
                type="button"
                role="menuitem"
                title={t.focus.hint}
                onClick={() => run(onToggleFocus)}
              >
                {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                {focusMode ? t.focus.exit : t.focus.enter}
                <kbd>Ctrl Shift F</kbd>
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={motion}
                onClick={() => run(onToggleMotion)}
              >
                <span className="app-menu__check">{motion && <Check size={13} />}</span>
                {t.topbar.motion}
              </button>
            </div>
          )}
        </div>

        <div className="app-menu">
          <button
            type="button"
            className="app-menu__trigger"
            aria-haspopup="menu"
            aria-expanded={open === "help"}
            onClick={() => toggle("help")}
          >
            {t.menu.help}
            <ChevronDown size={10} />
          </button>
          {open === "help" && (
            <div className="app-menu__pop" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => run(() => setAboutOpen(true))}
              >
                <Info size={14} />
                {t.menu.about}
              </button>
            </div>
          )}
        </div>
      </div>

      {aboutOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAboutOpen(false);
          }}
        >
          <section
            className="about-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="about-title"
          >
            <button
              ref={aboutCloseRef}
              type="button"
              className="icon-btn about-dialog__close"
              onClick={() => setAboutOpen(false)}
              aria-label={t.common.close}
            >
              <X size={15} />
            </button>
            <img src={logo} alt="" className="about-dialog__logo" />
            <p className="view__eyebrow">v{APP_VERSION}</p>
            <UpdateSection />
            <h2 id="about-title">{t.app.name}</h2>
            <p className="about-dialog__tagline">{t.app.tagline}</p>
            <p className="about-dialog__body">{t.menu.aboutBody}</p>
            <details className="about-dialog__philosophy">
              <summary>{t.menu.aboutPhilosophy}</summary>
              <div className="about-dialog__philosophy-body">
                <h3>{t.menu.aboutPhilosophyHeading}</h3>
                <p>{t.menu.aboutPhilosophyOwnership}</p>
                <p>{t.menu.aboutPhilosophySingleSource}</p>
                <p>{t.menu.aboutPhilosophyTokenEconomy}</p>
                <p>{t.menu.aboutPhilosophyScope}</p>
                <p>{t.menu.aboutPhilosophyNeutralFormat}</p>
                <p className="about-dialog__philosophy-summary">
                  {t.menu.aboutPhilosophySummary}
                </p>
              </div>
            </details>
          </section>
        </div>
      )}
    </>
  );
}
