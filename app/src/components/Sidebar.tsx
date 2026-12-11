import {
  BookOpen,
  FileText,
  FolderPlus,
  Globe,
  House,
  Image,
  ListTree,
  PenLine,
  Star,
  StickyNote,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import logo from "../assets/novelroot.png";
import { useI18n } from "../i18n/useI18n";
import { useBookmarks } from "../hooks/useBookmarks";
import type { WorkspaceCounts } from "../hooks/useWorkspaceCounts";
import { APP_VERSION } from "../lib/appInfo";
import { isDesktop } from "../lib/tauri";
import { PluginSlot } from "../plugins/PluginSlot";
import { useMcp } from "../state/mcp";
import type { ViewId } from "../lib/views";

const NAV: { id: ViewId; icon: LucideIcon }[] = [
  { id: "home", icon: House },
  { id: "bible", icon: BookOpen },
  { id: "structure", icon: ListTree },
  { id: "script", icon: PenLine },
  { id: "cast", icon: Users },
  { id: "locations", icon: Globe },
  { id: "documents", icon: FileText },
  { id: "notes", icon: StickyNote },
  { id: "media", icon: Image },
];

type SidebarProps = {
  workspace: string;
  view: ViewId;
  counts: WorkspaceCounts;
  onNavigate: (view: ViewId) => void;
  onOpenPath: (path: string) => void;
  onNewProject: () => void;
  onOpenMcpSettings: () => void;
};

export function Sidebar({
  workspace,
  view,
  counts,
  onNavigate,
  onOpenPath,
  onNewProject,
  onOpenMcpSettings,
}: SidebarProps) {
  const { t } = useI18n();
  const { statusFor } = useMcp();
  const bookmarks = useBookmarks(workspace);
  const desktop = isDesktop();
  const mcp = statusFor(workspace);
  const mcpLabel =
    mcp.phase === "ready"
      ? t.status.mcpOn
      : mcp.phase === "preparing"
        ? t.status.mcpPreparing
        : mcp.phase === "error"
          ? t.status.mcpError
          : t.status.mcpOff;
  const mcpDotClass =
    mcp.phase === "ready"
      ? ""
      : mcp.phase === "preparing"
        ? " sidebar__dot--pending"
        : mcp.phase === "error"
          ? " sidebar__dot--error"
          : " sidebar__dot--off";

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <img className="brand-logo" src={logo} alt="" />
        <span className="brand-name">{t.app.name}</span>
      </div>

      <button
        type="button"
        className="sidebar__new-project"
        disabled={!desktop}
        title={desktop ? t.home.newProject : t.home.projectsDesktopOnly}
        onClick={onNewProject}
      >
        <FolderPlus size={14} />
        {t.home.newProject}
      </button>

      <nav className="sidebar__nav" aria-label={t.app.name}>
        {NAV.map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-current={view === id ? "page" : undefined}
            onClick={() => onNavigate(id)}
          >
            <Icon />
            <span className="nav-item__label">{t.nav[id]}</span>
            {id !== "home" && counts[id] > 0 && (
              <span className="nav-item__count">{counts[id]}</span>
            )}
            <kbd className="nav-item__kbd">{t.navHints[id]}</kbd>
          </button>
        ))}
      </nav>

      {bookmarks.items.length > 0 && (
        <div className="sidebar__pins">
          <div className="sidebar__pins-title">
            <Star size={12} />
            {t.bookmarks.title}
          </div>
          {bookmarks.items.map((item) => (
            <div className="sidebar__pin" key={item.path}>
              <button
                type="button"
                className="sidebar__pin-open"
                title={item.path}
                onClick={() => onOpenPath(`${workspace}/${item.path}`)}
              >
                <FileText size={12} />
                <span>{item.label}</span>
              </button>
              <button
                type="button"
                className="sidebar__pin-remove"
                title={t.bookmarks.remove}
                aria-label={`${t.bookmarks.remove}: ${item.label}`}
                onClick={() => bookmarks.remove(item.path)}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      <PluginSlot slot="sidebar" workspace={workspace} />

      <div className="sidebar__spacer" />

      <div className="sidebar__footer">
        <span className="sidebar__dot" />
        <span>{t.status.local}</span>
        <button
          type="button"
          className="sidebar__mcp"
          title={mcpLabel}
          aria-label={`${t.settings.nav.mcp}: ${mcpLabel}`}
          onClick={onOpenMcpSettings}
        >
          <span className={`sidebar__dot${mcpDotClass}`} />
          <span>{t.status.mcp}</span>
        </button>
        <span className="sidebar__footer-spacer" />
        <span>v{APP_VERSION}</span>
      </div>
    </aside>
  );
}
