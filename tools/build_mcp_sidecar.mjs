import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mcpRoot = path.join(root, "mcp");
const dist = path.join(mcpRoot, "dist");
const seaEntry = path.join(dist, "novelroot-mcp.cjs");
const seaBlob = path.join(dist, "novelroot-mcp.blob");
const seaExecutable = path.join(dist, "novelroot-mcp.exe");
const requireFromMcp = createRequire(path.join(mcpRoot, "package.json"));

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} terminó con código ${result.status ?? "desconocido"}.`);
  }
}

if (process.platform !== "win32" || process.arch !== "x64") {
  throw new Error("El sidecar MCP se genera para Windows x64.");
}

const esbuild = requireFromMcp("esbuild");
await mkdir(dist, { recursive: true });
await rm(seaBlob, { force: true });
await rm(seaExecutable, { force: true });

await esbuild.build({
  entryPoints: [path.join(mcpRoot, "src/index.ts")],
  outfile: seaEntry,
  bundle: true,
  platform: "node",
  target: "node26",
  format: "cjs",
  sourcemap: false,
  legalComments: "none",
  define: { "import.meta.url": "importMetaUrl" },
  banner: {
    js: 'const importMetaUrl = require("node:url").pathToFileURL(__filename).href;',
  },
});

const nodeVersion = process.versions.node;
const configPath = path.join(dist, "sea-config.json");
await writeFile(configPath, `${JSON.stringify({
  main: path.relative(root, seaEntry).split(path.sep).join("/"),
  output: seaBlob,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
}, null, 2)}\n`, "utf8");

run(process.execPath, ["--experimental-sea-config", configPath]);
await copyFile(process.execPath, seaExecutable);
run(process.execPath, [
  requireFromMcp.resolve("postject/dist/cli.js"),
  seaExecutable,
  "NODE_SEA_BLOB",
  seaBlob,
  "--sentinel-fuse",
  "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
]);

const targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE || "x86_64-pc-windows-msvc";
const sidecar = path.join(
  root,
  "app/src-tauri/binaries",
  `novelroot-mcp-${targetTriple}.exe`,
);
await mkdir(path.dirname(sidecar), { recursive: true });
await copyFile(seaExecutable, sidecar);

const size = (await stat(sidecar)).size;
console.log(`MCP sidecar listo: ${path.relative(root, sidecar)} (${(size / 1024 / 1024).toFixed(1)} MiB, Node ${nodeVersion})`);
