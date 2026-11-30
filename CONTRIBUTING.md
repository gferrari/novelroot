# Contributing to NovelRoot

Thanks for helping improve NovelRoot. The project is local-first: Markdown is the source of truth and
workspace files belong to their authors.

## Before opening a pull request

- Read `AGENTS.md`, `README.md` and the relevant source/tests before changing behavior.
- Keep changes focused. Do not include personal novels, local workspaces, portable binaries or
  generated build output.
- Do not rewrite Markdown implicitly. Preserve front-matter, unknown keys, unknown sections and
  unedited bytes.
- Do not add a second parser, serializer or schema implementation in the UI, Rust or MCP; shared
  behavior belongs in `core/`.
- Do not install dependencies or generate installers as part of a routine code change without prior
  agreement.

## Development setup

Requirements are listed in `README.md`. From the repository root:

```powershell
npm --prefix app ci
npm --prefix mcp ci
npm --prefix app run dev
```

The browser development server uses an in-memory fixture generated from The Midnight Relay. After
changing the demo, regenerate it with:

```powershell
python tools/build_preview_fixture.py
```

## Verification

Run the checks relevant to your change, then the full matrix before requesting review:

```powershell
npm --prefix app run typecheck
npm --prefix app test
npm --prefix app run build
npm --prefix core run typecheck
npm --prefix core test
npm --prefix mcp run typecheck
npm --prefix mcp test
cargo test --manifest-path app/src-tauri/Cargo.toml
python -m unittest discover -s tests
```

For desktop changes, also run:

```powershell
npm --prefix app run tauri:build
```

That command uses `--no-bundle`. Do not generate MSI/NSIS installers for a normal pull request.

## Pull requests

- Explain the problem and the user-visible behavior.
- Include regression tests for bugs, especially data-loss, conflict and filesystem cases.
- Update `README.md` or `docs/status.md` when a user-facing capability or release status changes.
- Keep commits small and use clear messages.
- Never include personal workspace content, API keys, local absolute paths or portable executables.

## License

By contributing, you agree that your contributions are provided under the NovelRoot Free Use License
1.0. You retain copyright in your original contributions and grant the rights necessary for
NovelRoot to use, modify and distribute them under that license.
