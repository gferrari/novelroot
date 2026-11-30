# NovelRoot contributor guidance

## Product principles

- NovelRoot is a local-first desktop workspace; Markdown files are the source of truth.
- Keep parsing, serialization, schemas and domain rules in `core/`.
- Keep filesystem access in the Tauri and MCP adapters.
- Preserve unknown front-matter keys, sections and unedited Markdown.
- Keep user-facing UI text in the app's localization files.

## Changes and verification

- Follow the patterns and naming used by nearby code.
- Add or update regression tests for behavior changes, especially filesystem and data-integrity work.
- Do not add user workspaces, secrets, machine-specific paths, generated binaries or build output.
- Do not add dependencies without prior approval.
- Run the relevant checks listed in `CONTRIBUTING.md`.
