import type { LucideIcon } from "lucide-react";

export type SegmentedTab = {
  id: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
  count?: number;
  onSelect: () => void;
};

type SegmentedTabsProps = {
  label: string;
  tabs: readonly SegmentedTab[];
};

/**
 * The compact tab control used by Guion. Every mode or section switch that
 * behaves like tabs uses this exact shape, with an icon and the same active
 * treatment, so the app has one tab standard.
 */
export function SegmentedTabs({ label, tabs }: SegmentedTabsProps) {
  return (
    <div className="editor__modes" role="group" aria-label={label}>
      {tabs.map(({ id, label: tabLabel, icon: Icon, active, count, onSelect }) => (
        <button
          key={id}
          type="button"
          className={`editor__mode${active ? " editor__mode--active" : ""}`}
          aria-pressed={active}
          onClick={onSelect}
        >
          <Icon size={13} />
          {tabLabel}
          {typeof count === "number" && count > 0 && (
            <span className="editor__mode-count">{count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
