import { PluginSlot } from "../plugins/PluginSlot";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { useI18n } from "../i18n/useI18n";
import type { ViewId } from "../lib/views";

type TopBarProps = {
  workspace: string;
  view: ViewId;
  detail?: string;
  motion: boolean;
  onToggleMotion: () => void;
};

export function TopBar({ workspace, view, detail, motion, onToggleMotion }: TopBarProps) {
  const { t } = useI18n();

  return (
    <header className="topbar">
      {detail && (
        <div className="topbar__crumbs">
          <span className="topbar__section">{t.nav[view]}</span>
          <span className="topbar__sep">/</span>
          <span className="topbar__detail" title={detail}>
            {detail}
          </span>
        </div>
      )}
      <div className="topbar__spacer" />
      <PluginSlot slot="topbar" workspace={workspace} />
      <ThemeSwitcher motion={motion} onToggleMotion={onToggleMotion} />
    </header>
  );
}
