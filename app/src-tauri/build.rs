use std::path::PathBuf;
use std::process::Command;

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let target = std::env::var("TARGET").unwrap_or_else(|_| "x86_64-pc-windows-msvc".into());
    let sidecar = manifest
        .join("binaries")
        .join(format!("novelroot-mcp-{target}.exe"));
    if !sidecar.is_file() {
        let tool = manifest.join("../../tools/build_mcp_sidecar.mjs");
        let status = Command::new("node")
            .arg(&tool)
            .env("TAURI_ENV_TARGET_TRIPLE", &target)
            .current_dir(manifest.join("../.."))
            .status()
            .unwrap_or_else(|error| {
                panic!(
                    "No se pudo generar el sidecar MCP con Node: {error}. \
                     Ejecutá npm --prefix mcp install y node tools/build_mcp_sidecar.mjs."
                )
            });
        if !status.success() {
            panic!(
                "Falló la generación del sidecar MCP. \
                 Ejecutá npm --prefix mcp install y node tools/build_mcp_sidecar.mjs."
            );
        }
    }
    tauri_build::build()
}
