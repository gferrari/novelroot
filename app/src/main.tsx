import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/shell.css";
import "./styles/content.css";
import "./styles/forms.css";
import "./styles/media.css";
import "./styles/plugins.css";
import App from "./App";
import { ConfirmProvider } from "./components/ConfirmProvider";
import { I18nProvider } from "./i18n/I18nProvider";
import { applyDocumentLocale, readLocale } from "./i18n/locale";
import { PluginProvider } from "./plugins/PluginProvider";
import { McpProvider } from "./state/mcp";
import { StatusProvider } from "./state/status";
import { ThemeProvider } from "./theme/ThemeProvider";
import {
  applyContentWidth,
  applyEdgeFadeStrength,
  applyFontScale,
  readContentWidth,
  readEdgeFadeStrength,
  readFontScale,
} from "./lib/editorPreferences";

applyEdgeFadeStrength(readEdgeFadeStrength(localStorage));
applyContentWidth(readContentWidth(localStorage));
applyFontScale(readFontScale(localStorage));
applyDocumentLocale(document, readLocale(localStorage));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <PluginProvider>
          <ConfirmProvider>
            <StatusProvider>
              <McpProvider>
                <App />
              </McpProvider>
            </StatusProvider>
          </ConfirmProvider>
        </PluginProvider>
      </I18nProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
