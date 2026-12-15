import type { ComponentType } from "react";

export type PluginSettingValue = boolean | string;

export type PluginSelectOption = {
  value: string;
  label: string;
};

export type PluginSettingField =
  | {
      kind: "boolean";
      key: string;
      label: string;
      hint?: string;
      defaultValue: boolean;
    }
  | {
      kind: "select";
      key: string;
      label: string;
      hint?: string;
      defaultValue: string;
      options: readonly PluginSelectOption[];
    }
  | {
      kind: "number";
      key: string;
      label: string;
      hint?: string;
      defaultValue: number;
      min?: number;
      max?: number;
    };

export type PluginSettingValues = Record<string, PluginSettingValue>;

export type PluginWidgetProps = {
  workspace: string;
  settings: Readonly<PluginSettingValues>;
};

export type PluginWidgetSlot = "topbar" | "sidebar";

export type PluginWidgetContribution = {
  id: string;
  slot: PluginWidgetSlot;
  component: ComponentType<PluginWidgetProps>;
  priority: number;
};

export type PluginDefinition = {
  id: string;
  name: string;
  description: string;
  version: string;
  defaultEnabled: boolean;
  widgets: readonly PluginWidgetContribution[];
  settings?: readonly PluginSettingField[];
};

export type PluginState = {
  enabled: Record<string, boolean>;
  settings: Record<string, PluginSettingValues>;
};
