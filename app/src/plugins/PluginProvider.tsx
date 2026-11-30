import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  readPluginState,
  setPluginEnabled,
  setPluginSetting,
  writePluginState,
} from "./pluginState";
import { PLUGINS } from "./registry";
import type {
  PluginDefinition,
  PluginSettingValue,
  PluginSettingValues,
  PluginState,
} from "./types";

type PluginContextValue = {
  plugins: readonly PluginDefinition[];
  enabled: Record<string, boolean>;
  settings: Record<string, PluginSettingValues>;
  isEnabled: (id: string) => boolean;
  settingsFor: (id: string) => PluginSettingValues;
  togglePlugin: (id: string) => void;
  setSetting: (pluginId: string, key: string, value: PluginSettingValue) => void;
};

const PluginContext = createContext<PluginContextValue | null>(null);

export function PluginProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PluginState>(() =>
    readPluginState(localStorage, PLUGINS),
  );

  useEffect(() => {
    writePluginState(localStorage, state);
  }, [state]);

  const togglePlugin = useCallback((id: string) => {
    setState((current) =>
      setPluginEnabled(current, PLUGINS, id, current.enabled[id] !== true),
    );
  }, []);

  const setSetting = useCallback(
    (pluginId: string, key: string, value: PluginSettingValue) => {
      setState((current) => setPluginSetting(current, PLUGINS, pluginId, key, value));
    },
    [],
  );

  const value = useMemo<PluginContextValue>(
    () => ({
      plugins: PLUGINS,
      enabled: state.enabled,
      settings: state.settings,
      isEnabled: (id) => state.enabled[id] === true,
      settingsFor: (id) => state.settings[id] ?? {},
      togglePlugin,
      setSetting,
    }),
    [setSetting, state, togglePlugin],
  );

  return <PluginContext.Provider value={value}>{children}</PluginContext.Provider>;
}

export function usePlugins(): PluginContextValue {
  const context = useContext(PluginContext);
  if (!context) {
    throw new Error("usePlugins must be used inside PluginProvider");
  }
  return context;
}
