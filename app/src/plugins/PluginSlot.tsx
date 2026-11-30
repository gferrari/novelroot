import { usePlugins } from "./PluginProvider";
import type { PluginWidgetSlot } from "./types";

export function PluginSlot({ slot, workspace }: { slot: PluginWidgetSlot; workspace: string }) {
  const { plugins, isEnabled, settingsFor } = usePlugins();
  const widgets = plugins
    .filter((plugin) => isEnabled(plugin.id))
    .flatMap((plugin) =>
      plugin.widgets
        .filter((widget) => widget.slot === slot)
        .map((widget) => ({ plugin, widget })),
    )
    .sort((left, right) => left.widget.priority - right.widget.priority);

  if (widgets.length === 0) return null;

  return (
    <div className={`plugin-slot plugin-slot--${slot}`}>
      {widgets.map(({ plugin, widget }) => {
        const Widget = widget.component;
        return (
          <Widget
            key={`${plugin.id}:${widget.id}`}
            workspace={workspace}
            settings={settingsFor(plugin.id)}
          />
        );
      })}
    </div>
  );
}
