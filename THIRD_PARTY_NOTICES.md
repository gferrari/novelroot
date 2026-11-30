# Third-party notices

NovelRoot uses open-source components and fonts. This file summarizes direct dependencies; transitive
packages remain under their respective licenses. The authoritative versions are recorded in
`app/package-lock.json`, `mcp/package-lock.json` and `app/src-tauri/Cargo.lock`.

## JavaScript and TypeScript

- React and React DOM — MIT.
- CodeMirror packages and Lezer — MIT.
- Lucide React — ISC.
- Vite, Vitest and esbuild — MIT.
- TypeScript — Apache-2.0.
- Tauri JavaScript API, dialog/opener plugins and CLI — Apache-2.0 OR MIT.
- Model Context Protocol TypeScript SDK — MIT.
- Zod — MIT.
- Postject — MPL-2.0.
- Node.js type definitions and other `@types` packages — their package licenses, primarily MIT/0BSD.

## Rust

- Tauri and Tauri plugins — Apache-2.0 OR MIT.
- Serde and Serde JSON — MIT OR Apache-2.0.
- Base64 — Apache-2.0 OR MIT.
- Other transitive crates retain the licenses recorded in `Cargo.lock` and their source packages.

## Fonts

- Inter Variable — SIL Open Font License 1.1.
- JetBrains Mono Variable — SIL Open Font License 1.1.

The font packages are distributed through `@fontsource-variable/inter` and
`@fontsource-variable/jetbrains-mono`. Their OFL notices are included with those packages.

## Bundled runtime and demo

- The Windows MCP sidecar includes the Node.js runtime and bundled JavaScript dependencies. Node.js is
  MIT-licensed; bundled packages retain their own notices.
- The Midnight Relay story, Markdown and generated Media are original and dedicated to CC0 1.0
  Universal. See `LICENSE-DEMO.md`.

## Preserving notices

Redistributors must preserve the license and notice files required by the components they distribute.
When building a release, generate a complete dependency/license inventory from the lockfiles and include
it with the release artifacts when required.
