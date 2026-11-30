import { useEffect, useState } from "react";
import {
  ChevronRight,
  Clock,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  ListTree,
  PenLine,
  Users,
  X,
} from "lucide-react";
import { pathComparisonKey } from "../../../core/src/paths.ts";
import { useI18n } from "../i18n/useI18n";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { revealProject } from "../lib/projectExplorer";
import {
  parentProjectPath,
  projectNameFromPath,
  recentProjectKey,
  type RecentProject,
} from "../lib/projects";
import {
  createProject,
  isDesktop,
  listDir,
  openWorkspace,
  pickWorkspaceFolder,
} from "../lib/tauri";
import { useStatus } from "../state/status";
import { loadWorkspaceName } from "../lib/workspaceInfo";
import { loadBibleSynopsis } from "../lib/bible";

type Stats = {
  scenes: number;
  characters: number;
  drafts: number;
  documents: number;
};

type ProjectCard = RecentProject & {
  scenes: number | null;
  characters: number | null;
};

type HomeViewProps = {
  workspace: string;
  workspaceIdentity?: string | null;
  active: boolean;
  onOpenStructure: () => void;
  onOpenScript: () => void;
  onOpenWorkspace: (path: string, name?: string) => void;
  onCreateWorkspace: (path: string, name?: string) => void;
  recentProjects: RecentProject[];
  onForgetProject: (path: string) => void;
  projectAction: { type: "new" | "open"; nonce: number } | null;
  onProjectActionHandled: () => void;
};

async function countFolder(folder: string): Promise<number | null> {
  try {
    const entries = await listDir(folder);
    return entries.filter((entry) => !entry.isDir && entry.name.endsWith(".md")).length;
  } catch {
    return null;
  }
}

export function HomeView({
  workspace,
  workspaceIdentity,
  active,
  onOpenStructure,
  onOpenScript,
  onOpenWorkspace,
  onCreateWorkspace,
  recentProjects,
  onForgetProject,
  projectAction,
  onProjectActionHandled,
}: HomeViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const { resetStatus } = useStatus();
  const [stats, setStats] = useState<Stats>({
    scenes: 0,
    characters: 0,
    drafts: 0,
    documents: 0,
  });
  const [currentName, setCurrentName] = useState(() => projectNameFromPath(workspace));
  const [synopsis, setSynopsis] = useState("");
  const [projectCards, setProjectCards] = useState<ProjectCard[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [openPathOpen, setOpenPathOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [openPath, setOpenPath] = useState("");
  const [projectError, setProjectError] = useState<string | null>(null);
  const [projectBusy, setProjectBusy] = useState(false);
  const [revealBusy, setRevealBusy] = useState(false);
  const [picking, setPicking] = useState<"open" | "create" | null>(null);
  const desktop = isDesktop();

  useEffect(() => {
    if (active) resetStatus();
  }, [active, resetStatus]);

  useEffect(() => {
    let cancelled = false;
    setCurrentName(projectNameFromPath(workspace));
    Promise.all([
      countFolder(`${workspace}/structure`),
      countFolder(`${workspace}/cast`),
      countFolder(`${workspace}/script`),
      countFolder(`${workspace}/documents`),
      loadWorkspaceName(workspace),
      loadBibleSynopsis(workspace),
    ]).then(([scenes, characters, drafts, documents, name, nextSynopsis]) => {
      if (cancelled) return;
      setStats({
        scenes: scenes ?? 0,
        characters: characters ?? 0,
        drafts: drafts ?? 0,
        documents: documents ?? 0,
      });
      setCurrentName(name);
      setSynopsis(nextSynopsis);
    });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      recentProjects.map(async (project) => {
        const [scenes, characters] = await Promise.all([
          countFolder(`${project.path}/structure`),
          countFolder(`${project.path}/cast`),
        ]);
        return { ...project, scenes, characters };
      }),
    ).then((cards) => {
      if (!cancelled) setProjectCards(cards);
    });
    return () => {
      cancelled = true;
    };
  }, [recentProjects]);

  useEffect(() => {
    if (!projectAction) return;
    if (projectAction.type === "new") {
      setCreateOpen(true);
      setOpenPathOpen(false);
      setNewName("");
      setNewLocation(parentProjectPath(workspace));
    } else {
      setOpenPathOpen(true);
      setCreateOpen(false);
      setOpenPath("");
    }
    setProjectError(null);
    onProjectActionHandled();
  }, [projectAction, workspace, onProjectActionHandled]);

  const openCreate = () => {
    setCreateOpen(true);
    setOpenPathOpen(false);
    setNewName("");
    setNewLocation(parentProjectPath(workspace));
    setProjectError(null);
  };

  const runCreate = async () => {
    const name = newName.trim();
    const location = newLocation.trim();
    if (!name || !location) {
      setProjectError(t.home.projectFieldsRequired);
      return;
    }
    setProjectBusy(true);
    setProjectError(null);
    try {
      const resolved = await createProject(location, name);
      onCreateWorkspace(resolved, name);
      setCreateOpen(false);
    } catch (reason) {
      setProjectError(errorMessage(reason));
    } finally {
      setProjectBusy(false);
    }
  };

  const browseFolder = async (target: "open" | "create") => {
    if (picking) return;
    setPicking(target);
    setProjectError(null);
    try {
      const selected = await pickWorkspaceFolder(
        target === "open" ? t.home.chooseProjectFolder : t.home.chooseProjectLocation,
      );
      if (!selected) return;
      if (target === "open") {
        setOpenPath(selected);
      } else {
        setNewLocation(selected);
      }
    } catch (reason) {
      setProjectError(errorMessage(reason));
    } finally {
      setPicking(null);
    }
  };

  const runOpen = async () => {
    const path = openPath.trim();
    if (!path) {
      setProjectError(t.home.projectPathRequired);
      return;
    }
    setProjectBusy(true);
    setProjectError(null);
    try {
      const resolved = await openWorkspace(path);
      const name = await loadWorkspaceName(resolved);
      onOpenWorkspace(resolved, name);
      setOpenPathOpen(false);
      setOpenPath("");
    } catch (reason) {
      setProjectError(errorMessage(reason));
    } finally {
      setProjectBusy(false);
    }
  };

  const runReveal = async (path: string) => {
    setRevealBusy(true);
    setProjectError(null);
    try {
      await revealProject(path);
    } catch (reason) {
      setProjectError(errorMessage(reason));
    } finally {
      setRevealBusy(false);
    }
  };

  const cards: ProjectCard[] =
    projectCards.length > 0
      ? projectCards
      : [
          {
            path: workspace,
            name: currentName,
            lastOpened: 0,
            scenes: stats.scenes,
            characters: stats.characters,
          },
        ];
  const workspacePathKey = pathComparisonKey(workspace);
  const isCurrentProject = (project: RecentProject) =>
    pathComparisonKey(project.path) === workspacePathKey ||
    (workspaceIdentity ? recentProjectKey(project) === workspaceIdentity : false);

  return (
    <section className="view">
      <div className="view__scroll">
        <div className="view__inner view__inner--wide">
          <p className="view__eyebrow">{t.home.eyebrow}</p>
          <h1 className="home__title">{currentName}</h1>
          {synopsis && <p className="home__synopsis">{synopsis}</p>}

          <div className="home__actions">
            <button type="button" className="btn btn--primary" onClick={onOpenStructure}>
              <ListTree />
              {t.home.openStructure}
            </button>
            <button type="button" className="btn" onClick={onOpenScript}>
              <PenLine />
              {t.home.openScript}
            </button>
          </div>

          <div className="home__stats">
            <div className="home__stat">
              <strong>{stats.scenes}</strong>
              <span>{t.home.sceneLabel(stats.scenes)}</span>
            </div>
            <div className="home__stat">
              <strong>{stats.characters}</strong>
              <span>{t.home.characterLabel(stats.characters)}</span>
            </div>
            <div className="home__stat">
              <strong>{stats.drafts}</strong>
              <span>{t.home.draftLabel(stats.drafts)}</span>
            </div>
            <div className="home__stat">
              <strong>{stats.documents}</strong>
              <span>{t.home.documentLabel(stats.documents)}</span>
            </div>
          </div>

          <section className="projects-center">
            <div className="projects-center__head">
              <div>
                <p className="view__eyebrow">{t.home.projectsEyebrow}</p>
                <h2 className="projects-center__title">{t.home.recentProjects}</h2>
              </div>
              <div className="projects-center__actions">
                <button
                  type="button"
                  className="btn"
                  disabled={!desktop}
                  title={desktop ? t.home.openProject : t.home.projectsDesktopOnly}
                  onClick={() => {
                    setOpenPathOpen((value) => !value);
                    setCreateOpen(false);
                    setOpenPath("");
                    setProjectError(null);
                  }}
                >
                  <FolderOpen />
                  {t.home.openProject}
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={!desktop}
                  title={desktop ? t.home.newProject : t.home.projectsDesktopOnly}
                  onClick={openCreate}
                >
                  <FolderPlus />
                  {t.home.newProject}
                </button>
              </div>
            </div>

            {!desktop && (
              <p className="workspace-switcher__hint">{t.home.projectsDesktopOnly}</p>
            )}

            {projectError && !createOpen && !openPathOpen && (
              <div className="create-form__error" role="alert">
                {projectError}
              </div>
            )}

            {createOpen && desktop && (
              <div className="create-form create-form--wide project-form">
                <div className="create-form__row">
                  <label className="field">
                    <span className="field__label">{t.home.projectName}</span>
                    <input
                      className="input"
                      value={newName}
                      placeholder={t.home.projectNamePlaceholder}
                      onChange={(event) => setNewName(event.target.value)}
                      autoFocus
                    />
                  </label>
                  <div className="field">
                    <span className="field__label">{t.home.projectLocation}</span>
                    <div className="project-path-row">
                      <input
                        className="input"
                        value={newLocation}
                        placeholder={t.home.projectLocationPlaceholder}
                        onChange={(event) => setNewLocation(event.target.value)}
                      />
                      <button
                        type="button"
                        className="btn"
                        disabled={picking !== null || projectBusy}
                        onClick={() => void browseFolder("create")}
                      >
                        <FolderSearch />
                        {picking === "create" ? t.home.browsing : t.home.browseProject}
                      </button>
                    </div>
                    <span className="field__help">{t.home.projectLocationHelp}</span>
                  </div>
                </div>
                <div className="create-form__actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={projectBusy}
                    onClick={() => void runCreate()}
                  >
                    <FolderPlus />
                    {projectBusy ? t.home.projectBusy : t.home.createProject}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={projectBusy}
                    onClick={() => {
                      setCreateOpen(false);
                      setProjectError(null);
                    }}
                  >
                    {t.common.cancel}
                  </button>
                </div>
                {projectError && <div className="create-form__error">{projectError}</div>}
              </div>
            )}

            {openPathOpen && desktop && (
              <div className="create-form create-form--wide project-form">
                <div className="field">
                  <span className="field__label">{t.home.projectPath}</span>
                  <div className="project-path-row">
                    <input
                      className="input"
                      value={openPath}
                      placeholder={t.home.projectPathPlaceholder}
                      onChange={(event) => setOpenPath(event.target.value)}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn"
                      disabled={picking !== null || projectBusy}
                      onClick={() => void browseFolder("open")}
                    >
                      <FolderSearch />
                      {picking === "open" ? t.home.browsing : t.home.browseProject}
                    </button>
                  </div>
                  <span className="field__help">{t.home.projectPathHelp}</span>
                </div>
                <div className="create-form__actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={projectBusy}
                    onClick={() => void runOpen()}
                  >
                    <FolderOpen />
                    {projectBusy ? t.home.projectBusy : t.home.openProject}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={projectBusy}
                    onClick={() => {
                      setOpenPathOpen(false);
                      setProjectError(null);
                    }}
                  >
                    {t.common.cancel}
                  </button>
                </div>
                {projectError && <div className="create-form__error">{projectError}</div>}
              </div>
            )}

            <div className="project-grid">
              {cards.map((project) => {
                const current = isCurrentProject(project);
                const unavailable = project.scenes === null && project.characters === null;
                return (
                  <article
                    className={`project-card${current ? " project-card--current" : ""}${
                      unavailable ? " project-card--unavailable" : ""
                    }${desktop ? " project-card--reveal" : ""}`}
                    key={recentProjectKey(project)}
                  >
                    <button
                      type="button"
                      className="project-card__open"
                      disabled={unavailable || current}
                      onClick={() => onOpenWorkspace(project.path, project.name)}
                    >
                      <span className="project-card__top">
                        <span className="project-card__icon">
                          <Folder size={17} />
                        </span>
                        {current && <span className="project-card__badge">{t.home.currentBadge}</span>}
                      </span>
                      <strong className="project-card__name">{project.name}</strong>
                      <span className="project-card__path" title={project.path}>
                        {project.path}
                      </span>
                      <span className="project-card__stats">
                        <span>
                          <ListTree size={12} />
                          {project.scenes == null ? "—" : t.home.sceneCount(project.scenes)}
                        </span>
                        <span>
                          <Users size={12} />
                          {project.characters == null
                              ? "—"
                              : t.home.characterCount(project.characters)}
                        </span>
                      </span>
                      <span className="project-card__footer">
                        <span>
                          <Clock size={11} />
                          {project.lastOpened
                            ? new Date(project.lastOpened).toLocaleDateString(locale, {
                                day: "2-digit",
                                month: "short",
                              })
                            : t.home.currentBadge}
                        </span>
                        <span>
                          {current
                            ? t.home.currentBadge
                            : unavailable
                              ? t.home.projectUnavailable
                              : t.home.openProject}
                          {!unavailable && !current && <ChevronRight size={12} />}
                        </span>
                      </span>
                    </button>
                    {desktop && (
                      <button
                        type="button"
                        className="project-card__reveal"
                        disabled={unavailable || revealBusy}
                        title={t.home.revealProject}
                        aria-label={`${t.home.revealProject}: ${project.name}`}
                        onClick={() => void runReveal(project.path)}
                      >
                        <FolderSearch size={17} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="project-card__remove"
                      title={t.home.removeRecent}
                      aria-label={t.home.removeRecent}
                      onClick={() => onForgetProject(project.path)}
                    >
                      <X size={13} />
                    </button>
                  </article>
                );
              })}
            </div>
          </section>

        </div>
      </div>
    </section>
  );
}
