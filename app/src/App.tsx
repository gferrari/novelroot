import { useCallback, useEffect, useRef, useState } from "react";
import {
  currentMonitor,
  getCurrentWindow,
  PhysicalPosition,
  PhysicalSize,
} from "@tauri-apps/api/window";
import { AppMenuBar } from "./components/AppMenuBar";
import { BootScreen } from "./components/BootScreen";
import { useConfirm } from "./components/ConfirmProvider";
import { ScriptPrintView } from "./components/ScriptPrintView";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { useFileEditor } from "./hooks/useFileEditor";
import { useBackendErrorFormatter } from "./hooks/useBackendError";
import { useWorkspaceCounts } from "./hooks/useWorkspaceCounts";
import { useMcpCommandBridge } from "./hooks/useMcpCommandBridge";
import { useI18n } from "./i18n/useI18n";
import { setActivityWorkspace } from "./lib/activity";
import {
  discardAllAutosaves,
  flushAllAutosaves,
} from "./lib/autosave";
import { leaveEditableMode } from "./lib/editorMode";
import { writeMcpSession } from "./lib/mcp";
import { defaultWorkspace, isDesktop, openWorkspace, projectIdentity } from "./lib/tauri";
import { saveLastReading } from "./lib/lastReading";
import { loadScriptPrintDocument } from "./lib/scriptPrintData";
import { scenePathForScript } from "./lib/scriptTitle";
import type { ScriptPrintDocument } from "../../core/src/scriptPrint.ts";
import {
  forgetProject,
  readRecentProjects,
  reconcileRecentProjects,
  rememberProject,
  type RecentProject,
} from "./lib/projects";
import { WorkspaceSchemaProvider } from "./lib/schema/WorkspaceSchemaProvider";
import { VIEW_IDS, type ViewId } from "./lib/views";
import { loadWorkspaceName } from "./lib/workspaceInfo";
import { useStatus } from "./state/status";
import { BibleView } from "./views/BibleView";
import { CastView } from "./views/CastView";
import { DocumentsView } from "./views/DocumentsView";
import { EditorView } from "./views/EditorView";
import { HomeView } from "./views/HomeView";
import { MediaView } from "./views/MediaView";
import { ScriptFlowView } from "./views/ScriptFlowView";
import { ScriptListView } from "./views/ScriptListView";
import { SettingsView, type SettingsSection } from "./views/SettingsView";
import { StructureView } from "./views/StructureView";
import { LocationsView } from "./views/LocationsView";
import { NotesView } from "./views/NotesView";

function relativePath(workspace: string, path: string): string {
  return path.startsWith(workspace)
    ? path.slice(workspace.length).replace(/^[\\/]/, "")
    : path;
}

function NovelRootApp() {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const confirm = useConfirm();
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [workspaceIdentity, setWorkspaceIdentity] = useState<string | null>(null);
  const { counts } = useWorkspaceCounts(workspace);
  // Lets the MCP ask the app to run its real sync while both are open.
  useMcpCommandBridge(workspace);
  const [bootError, setBootError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem("novelroot.sidebar") !== "closed",
  );
  const [motion, setMotion] = useState(
    () => document.documentElement.dataset.motion !== "off",
  );
  const [homeRequest, setHomeRequest] = useState(0);
  const [projectAction, setProjectAction] = useState<{
    type: "new" | "open";
    nonce: number;
  } | null>(null);
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(readRecentProjects);
  const [view, setView] = useState<ViewId>("home");
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [openSceneTitle, setOpenSceneTitle] = useState<string | null>(null);
  const [openLine, setOpenLine] = useState<number | null>(null);
  const [sourceMode, setSourceMode] = useState<"read" | "edit" | "source" | "map">("read");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("appearance");
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [scriptFlowOpen, setScriptFlowOpen] = useState(false);
  const [scriptPrint, setScriptPrint] = useState<ScriptPrintDocument | null>(null);
  const [printBusy, setPrintBusy] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const focusSnapshot = useRef<{
    position: { x: number; y: number };
    size: { width: number; height: number };
    decorated: boolean;
    alwaysOnTop: boolean;
  } | null>(null);
  const [splashReady, setSplashReady] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const readingScript =
    openPath !== null && scenePathForScript(openPath) !== null && sourceMode === "read";
  const editor = useFileEditor(openPath, { autosave: true, paused: readingScript });
  const { status, setStatus } = useStatus();

  useEffect(() => {
    localStorage.setItem("novelroot.sidebar", sidebarOpen ? "open" : "closed");
  }, [sidebarOpen]);

  useEffect(() => {
    setActivityWorkspace(workspace);
  }, [workspace]);

  useEffect(() => {
    if (!workspace) return;
    void writeMcpSession(workspace, true);
    return () => {
      void writeMcpSession(workspace, false);
    };
  }, [workspace]);

  useEffect(() => {
    if (!workspace || splashReady) return;
    const timer = window.setTimeout(() => setSplashReady(true), 550);
    return () => window.clearTimeout(timer);
  }, [workspace, splashReady]);

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFocusMode(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFocus = useCallback(async () => {
    const next = !focusMode;
    setFocusMode(next);
    try {
      if (isDesktop()) {
        const window = getCurrentWindow();
        if (next) {
          const [position, size, monitor, decorated, alwaysOnTop] = await Promise.all([
            window.outerPosition(),
            window.innerSize(),
            currentMonitor(),
            window.isDecorated(),
            window.isAlwaysOnTop(),
          ]);
          focusSnapshot.current = {
            position: { x: position.x, y: position.y },
            size: { width: size.width, height: size.height },
            decorated,
            alwaysOnTop,
          };
          await window.setDecorations(false);
          await window.setAlwaysOnTop(true);
          if (monitor) {
            await window.setSize(monitor.size);
            await window.setPosition(monitor.position);
            // A borderless Windows window keeps an invisible resize/shadow
            // margin. Offset the outer window so the webview starts at 0,0.
            await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 30));
            const [outer, inner] = await Promise.all([
              window.outerPosition(),
              window.innerPosition(),
            ]);
            const dx = inner.x - outer.x;
            const dy = inner.y - outer.y;
            if (dx !== 0 || dy !== 0) {
              await window.setPosition(new PhysicalPosition(
                monitor.position.x - dx,
                monitor.position.y - dy,
              ));
            }
          }
        } else {
          const saved = focusSnapshot.current;
          await window.setAlwaysOnTop(saved?.alwaysOnTop ?? false);
          await window.setDecorations(saved?.decorated ?? true);
          if (saved) {
            await window.setSize(new PhysicalSize(saved.size.width, saved.size.height));
            await window.setPosition(new PhysicalPosition(saved.position.x, saved.position.y));
          }
          focusSnapshot.current = null;
        }
      } else if (next) {
        await document.documentElement.requestFullscreen?.();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      }
    } catch {
      // Keep the reduced-chrome state usable if the window API rejects the change.
    }
  }, [focusMode]);

  const toggleMotion = useCallback(() => {
    setMotion((current) => {
      const next = !current;
      document.documentElement.dataset.motion = next ? "on" : "off";
      localStorage.setItem("novelroot.motion", next ? "on" : "off");
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const stored = localStorage.getItem("novelroot.workspace");
    const load =
      stored && isDesktop()
        ? openWorkspace(stored).catch(() => defaultWorkspace())
        : defaultWorkspace();
    load
      .then(async (path) => {
        if (cancelled) return;
        const reconciled = await reconcileRecentProjects();
        if (cancelled) return;
        setRecentProjects(reconciled);
        const name = await loadWorkspaceName(path);
        if (cancelled) return;
        const identity = await projectIdentity(path).catch(() => "");
        if (cancelled) return;
        setActivityWorkspace(path);
        setWorkspace(path);
        setWorkspaceIdentity(identity || null);
        setRecentProjects(rememberProject(path, name, identity || undefined));
      })
      .catch((reason) => {
        if (!cancelled) setBootError(errorMessage(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [errorMessage]);

  useEffect(() => {
    if (!isDesktop()) return;
    let closing = false;
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      // Ignore repeated close clicks while the atomic flush is running.
      if (closing) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      closing = true;
      const summary = await flushAllAutosaves();
      if (summary.dirty || settingsDirty) {
        const leave = await confirm({
          title: t.common.unsavedTitle,
          body: t.common.unsavedLeave,
          confirmLabel: t.common.leaveWithoutSaving,
          tone: "danger",
        });
        if (!leave) {
          closing = false;
          return;
        }
        discardAllAutosaves();
      }
      try {
        if (workspace) await writeMcpSession(workspace, false);
        await getCurrentWindow().destroy();
      } catch {
        closing = false;
      }
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [confirm, settingsDirty, t.common, workspace]);

  const confirmLeave = useCallback(async (force = false) => {
    if (!force && !status.unsaved && !status.dirty) return true;
    return confirm({
      title: t.common.unsavedTitle,
      body: t.common.unsavedLeave,
      confirmLabel: t.common.leaveWithoutSaving,
      tone: "danger",
    });
  }, [confirm, status.dirty, status.unsaved, t.common]);

  const prepareNavigation = useCallback(async () => {
    const summary = await flushAllAutosaves();
    if (!summary.dirty) return true;
    if (!(await confirmLeave(true))) return false;
    discardAllAutosaves();
    return true;
  }, [confirmLeave]);

  const leaveSettings = useCallback(async () => {
    if (!settingsOpen) return true;
    if (settingsDirty) {
      const leave = await confirm({
        title: t.common.unsavedTitle,
        body: t.settings.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return false;
    }
    setSettingsOpen(false);
    setSettingsDirty(false);
    return true;
  }, [
    confirm,
    settingsDirty,
    settingsOpen,
    t.common.leaveWithoutSaving,
    t.common.unsavedTitle,
    t.settings.unsavedLeave,
  ]);

  const openScriptFlow = useCallback(async () => {
    if (!(await prepareNavigation())) return;
    setScriptFlowOpen(true);
  }, [prepareNavigation]);

  const exportScriptPdf = useCallback(async () => {
    if (!workspace || printBusy) return;
    if (!(await prepareNavigation())) return;
    setPrintBusy(true);
    try {
      const doc = await loadScriptPrintDocument(workspace, {
        locale,
        fallbackTitle: t.scriptPrint.fallbackTitle,
      });
      if (doc.chapters.length === 0) {
        await confirm({
          title: t.scriptPrint.emptyTitle,
          body: t.scriptPrint.emptyBody,
          confirmLabel: t.common.close,
          tone: "danger",
        });
        return;
      }
      setScriptPrint(doc);
    } catch (reason) {
      await confirm({
        title: t.scriptPrint.errorTitle,
        body: errorMessage(reason),
        confirmLabel: t.common.close,
        tone: "danger",
      });
    } finally {
      setPrintBusy(false);
    }
  }, [confirm, errorMessage, locale, prepareNavigation, printBusy, t, workspace]);

  const navigate = useCallback(
    async (next: ViewId) => {
      const wasSettings = settingsOpen;
      const wasFlow = scriptFlowOpen;
      if (!(await leaveSettings())) return;
      setScriptFlowOpen(false);
      if (next === view) {
        // Clicking the current sidebar tab while an overlay is open simply closes
        // the overlay and returns to the content underneath.
        if (wasSettings || wasFlow) return;
        if (!(await prepareNavigation())) return;
        if (openPath) {
          setOpenPath(null);
          setOpenLine(null);
          setCursor({ line: 1, col: 1 });
          setStatus({ filePath: null, saveState: "idle", dirty: false });
        }
        setHomeRequest((value) => value + 1);
        return;
      }
      if (!(await prepareNavigation())) return;
      setOpenPath(null);
      setOpenLine(null);
      setView(next);
      setCursor({ line: 1, col: 1 });
      setStatus({ filePath: null, saveState: "idle", dirty: false });
    },
    [
      leaveSettings,
      openPath,
      prepareNavigation,
      scriptFlowOpen,
      setStatus,
      settingsOpen,
      view,
    ],
  );

  const back = useCallback(async () => {
    if (!(await prepareNavigation())) return;
    setScriptFlowOpen(false);
    setOpenPath(null);
    setOpenLine(null);
    setCursor({ line: 1, col: 1 });
    setStatus({ filePath: null, saveState: "idle", dirty: false });
  }, [prepareNavigation, setStatus]);

  const openFile = useCallback(
    async (path: string, line?: number) => {
      if (!(await leaveSettings())) return;
      if (!(await prepareNavigation())) return;
      setScriptFlowOpen(false);
      // Keep the current view underneath: the editor is an overlay, so closing it
      // returns to the exact scene/character/document that was open.
      if (workspace && scenePathForScript(path)) {
        saveLastReading(localStorage, workspace, path);
      }
      setOpenPath(path);
      setOpenLine(line ?? null);
      setSourceMode(line ? "source" : scenePathForScript(path) ? "read" : "edit");
      setCursor({ line: 1, col: 1 });
    },
    [leaveSettings, prepareNavigation, workspace],
  );

  const changeSourceMode = useCallback(async (next: "read" | "edit" | "source" | "map") => {
    if (next === sourceMode) return;
    if (next === "read" && sourceMode !== "read") {
      const leave = await leaveEditableMode(editor, confirm, {
        title: t.common.unsavedTitle,
        body: t.common.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
    }
    setSourceMode(next);
  }, [confirm, editor, sourceMode, t.common]);

  const openSceneScript = useCallback(
    (sceneId: string) => {
      if (!workspace) return;
      void openFile(`${workspace}/script/${sceneId}.md`);
    },
    [openFile, workspace],
  );

  const switchWorkspace = useCallback(
    async (path: string, name?: string) => {
      if (!(await leaveSettings())) return;
      const summary = await flushAllAutosaves();
      if (summary.dirty) return;
      const identity = await projectIdentity(path).catch(() => "");
      localStorage.setItem("novelroot.workspace", path);
      setActivityWorkspace(path);
      setWorkspace(path);
      setWorkspaceIdentity(identity || null);
      setRecentProjects(rememberProject(path, name, identity || undefined));
      setView("home");
      setScriptFlowOpen(false);
      setOpenPath(null);
      setOpenLine(null);
      setHomeRequest((value) => value + 1);
      setCursor({ line: 1, col: 1 });
      setStatus({ filePath: null, saveState: "idle", dirty: false });
    },
    [leaveSettings, setStatus],
  );

  const forgetRecentProject = useCallback((path: string) => {
    setRecentProjects(forgetProject(path));
  }, []);

  const requestProjectAction = useCallback(async (type: "new" | "open") => {
    if (!(await leaveSettings())) return;
    const summary = await flushAllAutosaves();
    if (summary.dirty) return;
    setView("home");
    setScriptFlowOpen(false);
    setOpenPath(null);
    setOpenLine(null);
    setCursor({ line: 1, col: 1 });
    setProjectAction({ type, nonce: Date.now() });
  }, [leaveSettings]);

  const openSettings = useCallback(async (section: SettingsSection = "appearance") => {
    if (settingsOpen) {
      setSettingsSection(section);
      return;
    }
    if (!(await prepareNavigation())) return;
    setScriptFlowOpen(false);
    setSettingsSection(section);
    setSettingsDirty(false);
    setSettingsOpen(true);
  }, [prepareNavigation, settingsOpen]);

  useEffect(() => {
    if (!openPath || !workspace) return;
    setStatus({
      filePath: relativePath(workspace, openPath),
      saveState: editor.state,
      dirty: editor.dirty,
      unsaved: editor.dirty,
      line: cursor.line,
      col: cursor.col,
      backup: editor.backup,
      mtimeMs: editor.doc?.mtimeMs,
    });
  }, [
    openPath,
    workspace,
    editor.state,
    editor.dirty,
    editor.backup,
    editor.doc?.mtimeMs,
    readingScript,
    cursor.line,
    cursor.col,
    setStatus,
  ]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (scriptPrint) return;
      if (event.key === "Escape" && focusMode) {
        event.preventDefault();
        void toggleFocus();
        return;
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        void toggleFocus();
        return;
      }
      if (!event.ctrlKey && !event.metaKey) return;

      if (event.key.toLowerCase() === "s") {
        if (!openPath) return;
        event.preventDefault();
        if (!readingScript) void editor.save();
        return;
      }

      // Reload every list from disk (e.g. after an agent changed files).
      if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("novelroot:workspace-changed"));
        return;
      }

      if (event.shiftKey || event.altKey) return;
      const index = Number.parseInt(event.key, 10);
      if (index >= 1 && index <= VIEW_IDS.length) {
        event.preventDefault();
        void navigate(VIEW_IDS[index - 1]);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, focusMode, navigate, openPath, readingScript, scriptPrint, toggleFocus]);

  if (bootError) {
    return (
      <div className="boot">
        <div className="boot__panel">
          <h1 className="boot__title">{t.app.loadError}</h1>
          <p className="boot__body">{t.app.tagline}</p>
          <code className="boot__code">{bootError}</code>
        </div>
      </div>
    );
  }

  if (!workspace || !splashReady) {
    return <BootScreen />;
  }

  const active = !openPath && !settingsOpen && !scriptFlowOpen && !scriptPrint;

  const content = (
    <>
      {view === "home" ? (
        <HomeView
          workspace={workspace}
          workspaceIdentity={workspaceIdentity}
          active={active}
          onOpenStructure={() => void navigate("structure")}
          onOpenScript={() => void navigate("script")}
          onOpenWorkspace={switchWorkspace}
          onCreateWorkspace={switchWorkspace}
          recentProjects={recentProjects}
          onForgetProject={forgetRecentProject}
          projectAction={projectAction}
          onProjectActionHandled={() => setProjectAction(null)}
        />
      ) : view === "bible" ? (
        <BibleView workspace={workspace} active={active} onOpenSource={openFile} />
      ) : view === "structure" ? (
        <StructureView
          workspace={workspace}
          active={active}
          onOpenSource={openFile}
          onOpenScript={openFile}
          resetSignal={homeRequest}
        />
      ) : view === "cast" ? (
        <CastView
          workspace={workspace}
          active={active}
          onOpenSource={openFile}
          resetSignal={homeRequest}
        />
      ) : view === "locations" ? (
        <LocationsView
          workspace={workspace}
          active={active}
          onOpenSource={openFile}
          resetSignal={homeRequest}
        />
      ) : view === "documents" ? (
        <DocumentsView
          workspace={workspace}
          onOpenSource={openFile}
          resetSignal={homeRequest}
        />
      ) : view === "notes" ? (
        <NotesView
          workspace={workspace}
          active={active}
          onOpenSource={openFile}
          resetSignal={homeRequest}
        />
      ) : view === "media" ? (
        <MediaView workspace={workspace} active={active} resetSignal={homeRequest} onOpenPath={(path) => void openFile(path)} />
      ) : (
        <ScriptListView
          workspace={workspace}
          active={active}
          onOpen={openFile}
          onOpenFlow={() => void openScriptFlow()}
          onExport={() => void exportScriptPdf()}
          exporting={printBusy}
          onOpenStructure={() => void navigate("structure")}
        />
      )}

      {settingsOpen ? (
        <div className="settings-modal">
          <SettingsView
            workspace={workspace}
            initialSection={settingsSection}
            onBack={() => {
              setSettingsOpen(false);
              setSettingsDirty(false);
            }}
            onDirtyChange={setSettingsDirty}
          />
        </div>
      ) : scriptFlowOpen ? (
        <div className="editor-overlay">
          <ScriptFlowView
            workspace={workspace}
            onBack={() => setScriptFlowOpen(false)}
            onOpenScript={openSceneScript}
          />
        </div>
      ) : openPath ? (
        <div className="editor-overlay">
          <EditorView
            workspace={workspace}
            path={openPath}
            editor={editor}
            mode={sourceMode}
            focusLine={openLine}
            onModeChange={(mode) => void changeSourceMode(mode)}
            onBack={back}
            onCursor={(line, col) => setCursor({ line, col })}
            onOpenScript={openSceneScript}
            onOpenFlow={() => void openScriptFlow()}
            onSceneTitleChange={setOpenSceneTitle}
          />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="app">
      <div className="app-menu-strip">
        <AppMenuBar
          recentProjects={recentProjects}
          sidebarOpen={sidebarOpen}
          motion={motion}
          canSave={Boolean(openPath && !readingScript && editor.dirty && editor.state !== "saving")}
          canReload={Boolean(editor.doc)}
          onNewProject={() => requestProjectAction("new")}
          onOpenProject={() => requestProjectAction("open")}
          onOpenRecent={switchWorkspace}
          onOpenStructure={() => void navigate("structure")}
          onOpenScript={() => void navigate("script")}
          onToggleSidebar={() => setSidebarOpen((value) => !value)}
          onToggleMotion={toggleMotion}
          focusMode={focusMode}
          onToggleFocus={() => void toggleFocus()}
          onSave={() => {
            if (!readingScript) void editor.save();
          }}
          onReload={() => void editor.reload()}
          onOpenSettings={() => void openSettings()}
        />
      </div>
      <div className="shell">
        {sidebarOpen && (
          <Sidebar
            workspace={workspace}
            view={view}
            counts={counts}
            onNavigate={navigate}
            onOpenPath={(path) => void openFile(path)}
            onNewProject={() => requestProjectAction("new")}
            onOpenMcpSettings={() => void openSettings("mcp")}
          />
        )}
        <div className="shell__main">
          <TopBar
            workspace={workspace}
            view={view}
            detail={
              openPath
                ? scenePathForScript(openPath) !== null && openSceneTitle
                  ? openSceneTitle
                  : openPath.split(/[\\/]/).pop()
                : undefined
            }
            motion={motion}
            onToggleMotion={toggleMotion}
          />
          <main className="shell__content">
            <WorkspaceSchemaProvider key={workspace} workspace={workspace}>
              {content}
            </WorkspaceSchemaProvider>
          </main>
          <StatusBar workspace={workspace} />
        </div>
      </div>
      {scriptPrint && (
        <ScriptPrintView doc={scriptPrint} onClose={() => setScriptPrint(null)} />
      )}
    </div>
  );
}

export default function App() {
  return <NovelRootApp />;
}
