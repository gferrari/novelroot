# NovelRoot

**Alpha 0.1.0-alpha.1 — active development.**

[Download the Windows x64 portable build](https://github.com/gferrari/novelroot/releases/tag/v0.1.0-alpha.1)

A local-first desktop workspace for visual novels, built on plain Markdown. Bible, structure,
script with anchored reading notes, cast, locations, documents and Media share the same
files—without a proprietary project format, engine runtime or LLM calls. The UI is available in
Spanish, English and Simplified Chinese.

NovelRoot organises, displays and saves the Markdown. It does not call an LLM and does not implement a
VN runtime. An agent in your session can read and write the same files from disk; engine-specific
exporters can be added as external tools.

## Status

NovelRoot has nine content sections, a Projects Center, workspace creation/switching, open-file
watching, serialized writes, autosave, Media, project custom-field settings, safe script conditions,
flow maps, simulation, Kindle-style reading notes anchored to script excerpts, local voice reading,
FTP sync through the workspace and a desktop-style application menu. **The Midnight Relay** is the only
versioned demo. The Windows executable builds with `tauri:build --no-bundle`; installer generation
and release signing are separate decisions. See [`docs/status.md`](docs/status.md).

Existing NovelMark workspaces remain supported: `novelmark.json`, `.novelmark/`,
`NOVELMARK_WORKSPACE` and `NOVELMARK_MCP_PATH` are compatibility fallbacks. New workspaces use
`novelroot.json`, `.novelroot/` and the `NOVELROOT_*` variables.

## Highlights

- **Markdown first:** your files stay readable and editable outside the app.
- **One source of truth:** Read, Edit and .md Source work over the same content.
- **Reading notes:** while reading a script, select any passage to pin a note to it. The note is
  stored like any other note in `notes/` with its script, line and exact excerpt, renders as a
  highlight in reading mode, and opens as a closable sticky note. An MCP agent can read it, apply
  the requested edit to that passage and mark it done.
- **Voice reading:** read a script aloud with a local text-to-speech engine, one voice per
  character, one audio file per scene, generated on demand or for the whole script.
- **Notes as a section:** anchored notes and loose ideas live on their own board, split into open
  and resolved, grouped by scene, with search and a stamp for what is done.
- **Sync that respects deletions:** notes can travel between desktop and phone over FTP, and an
  explicit deletion propagates instead of resurrecting the file.
- **Portable by design:** projects, Media and backups travel with your workspace folder.
- **Optional MCP:** an agent can work on the same workspace without a proprietary database.

## Screenshots

**Home — project context and quick access.**

![NovelRoot home with The Midnight Relay](docs/images/novelroot-home.png)

**Structure — chapters and movements as an outline, with the scene sheet one click away.**

![NovelRoot structure tree for The Midnight Relay](docs/images/novelroot-structure.jpg)

**Notes — a board of paper notes, open or resolved, grouped by the scene they belong to.**

![NovelRoot notes board with anchored notes](docs/images/novelroot-notes.jpg)

**Cast — character sheets as index cards, with a separate writing voice and TTS voice.**

![NovelRoot cast index cards](docs/images/novelroot-cast.jpg)

**Script map — branches and endings derived from Markdown.**

![NovelRoot script map for The Midnight Relay](docs/images/novelroot-script-map.png)

**Reading notes — select a passage, leave a note, find it highlighted later (tap it for the sticky).**

![Reading mode with an anchored note highlight and its sticky note](docs/images/reading-notes.jpg)

**Media — portable backgrounds, portraits and audio inside the workspace.**

![NovelRoot Media library for The Midnight Relay](docs/images/novelroot-media.png)

## Layout

- `app/` — Tauri 2 window, React + TypeScript UI, tiny Rust filesystem boundary.
- `core/` — pure shared TypeScript document model, schemas, serializer, validation and filesystem ports.
- `mcp/` — optional Node stdio MCP server with a sandboxed `node:fs` adapter.
- `workspaces/` — versioned demos only. `the-midnight-relay/` is the sole demo; personal novels and
  migration material stay outside the repository on the author's disk.
- `docs/` — project status and screenshots.
- `tests/` — Python tests for the Markdown format and browser-preview fixture.

## Requirements

- Node 26 and npm 11.
- Rust 1.99 with the **MSVC** toolchain.
- Visual Studio Build Tools with the C++ workload (the MSVC linker `link.exe`).
- WebView2 runtime (already installed on Windows 11).

The verification matrix is documented in `docs/status.md`.

GitHub Actions runs the app/core/MCP/Python matrix on Ubuntu and Rust tests plus a Windows
`tauri:build --no-bundle` gate. The workflow is in `.github/workflows/ci.yml`.

## Run the UI in a browser

The browser build uses an in-memory fixture generated from the versioned The Midnight Relay demo,
so the shell and editor can be reviewed without compiling Rust:

```powershell
cd app
npm install
npm run dev
npm test
```

Open `http://localhost:1420`. After changing canon files, regenerate the fixture from the repository
root with `python tools/build_preview_fixture.py`.

## Run the desktop app

```powershell
cd app
npm run tauri:dev
```

Build the Windows desktop executable without installers:

```powershell
npm run tauri:build
```

The npm script already passes `--no-bundle`. The portable ZIP is distributed as an alpha GitHub
Release asset, not committed to Git. The bundled sidecar remains unsigned unless a release-signing
decision is made.

## MCP server

NovelRoot includes a self-contained MCP sidecar, so the portable build does not need Node.js.
Open **Configuración → MCP → Activar MCP** and paste the copied prompt into the agent. The agent
starts the stdio server on demand; NovelRoot does not leave a permanent background server running.

For source builds, generate the sidecar before packaging:

```powershell
npm --prefix mcp install
npm --prefix app run build:mcp
npm --prefix app run tauri:build
```

It exposes compact workspace/entity/script reads, style context, creation, search, validation,
surgical Markdown patches, safe entity save and archive. `list_workspace` is the project index:
folder per entity type, `[type, id, title, path]` items, reading order and which scenes have a
script. Reading-panel notes anchor author feedback to an exact script excerpt (`target`,
`anchorLine`, `anchorText`), so an agent can read the note, locate the passage, apply the
requested edit and then mark the note done. Responses use stable revisions and
`ifNoneMatch`/`ifMatch` to reduce tokens and avoid rereads. See
[`mcp/README.md`](mcp/README.md) for client configuration, caching, conflicts and overwrite.

## License

- **Application code:** [NovelRoot Free Use License 1.0](LICENSE.md), an MIT-style license that
  allows personal, commercial, educational and non-commercial use. Optional commercial support is
  available but not required; see [COMMERCIAL_SUPPORT.md](COMMERCIAL_SUPPORT.md).
- **The Midnight Relay demo:** [CC0 1.0 Universal](LICENSE-DEMO.md). Its story, Markdown and generated
  Media are dedicated to the public domain.
- **Third-party components:** remain under their own licenses; see
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Your novels and workspace content remain yours. NovelRoot does not claim rights over them.

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and
[SECURITY.md](SECURITY.md) to report a vulnerability privately.

## Format in one line

Front-matter with flat English keys, `##` sections with author-defined content, one entity per file,
no tables. Notes are `notes/<id>.md`. The files work without the app.
