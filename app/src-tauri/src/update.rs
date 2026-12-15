//! In-place update for the portable build.
//!
//! The frontend downloads and checks the new executable (WebView fetch +
//! SHA-256); this module only swaps it on disk and restarts the app. Windows
//! keeps the running image alive under its renamed file, so the exe in use is
//! moved aside before the new one takes its place.

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn unique_backup(path: &Path) -> PathBuf {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or(0);
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    path.with_file_name(format!("{name}.old-{stamp}"))
}

/// Restart helper: waits for this process to exit, starts the new exe and
/// deletes itself. A separate process avoids the single-instance guard that
/// would otherwise hand focus back to the instance being replaced.
fn write_restart_script(dir: &Path, exe: &Path) -> Result<PathBuf, String> {
    let script = dir.join("novelroot-update.ps1");
    let escaped = exe.to_string_lossy().replace('\'', "''");
    let text = format!(
        "$exe = '{escaped}'\n\
         $procId = {}\n\
         while (Get-Process -Id $procId -ErrorAction SilentlyContinue) {{ Start-Sleep -Milliseconds 400 }}\n\
         Start-Process -FilePath $exe\n\
         Remove-Item -LiteralPath $PSCommandPath -Force\n",
        std::process::id()
    );
    fs::write(&script, text).map_err(|error| format!("No se pudo preparar el reinicio: {error}"))?;
    Ok(script)
}

#[tauri::command]
pub fn install_update(app: tauri::AppHandle, data_base64: String) -> Result<(), String> {
    let bytes = STANDARD
        .decode(data_base64.trim())
        .map_err(|error| format!("La actualización llegó dañada: {error}"))?;
    if bytes.len() < 1024 * 1024 {
        return Err("La actualización descargada está incompleta.".into());
    }
    let current =
        std::env::current_exe().map_err(|error| format!("No se pudo ubicar la app: {error}"))?;
    let dir = current
        .parent()
        .ok_or_else(|| "No se pudo ubicar la carpeta de la app.".to_string())?;
    // Stage next to the exe so every move stays on the same volume.
    let staging = dir.join(format!(".novelroot-update-{}.exe", std::process::id()));
    fs::write(&staging, &bytes)
        .map_err(|error| format!("No se pudo escribir la actualización: {error}"))?;
    let backup = unique_backup(&current);
    // The running image keeps living under the renamed file.
    fs::rename(&current, &backup).map_err(|error| {
        let _ = fs::remove_file(&staging);
        format!("No se pudo apartar la versión anterior: {error}")
    })?;
    if let Err(error) = fs::rename(&staging, &current) {
        let _ = fs::rename(&backup, &current);
        let _ = fs::remove_file(&staging);
        return Err(format!("No se pudo instalar la actualización: {error}"));
    }
    let script = write_restart_script(dir, &current)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        Command::new("powershell")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"])
            .arg(&script)
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|error| format!("No se pudo reiniciar la app: {error}"))?;
    }
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restart_script_quotes_the_path_and_waits_for_this_process() {
        let dir = std::env::temp_dir().join(format!("novelroot-update-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("it's here.exe");
        let script = write_restart_script(&dir, &exe).unwrap();
        let text = fs::read_to_string(&script).unwrap();
        assert!(text.contains("$exe = '") && text.contains("it''s here.exe"));
        assert!(text.contains(&format!("$procId = {}", std::process::id())));
        assert!(text.contains("Start-Process -FilePath $exe"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backups_never_reuse_the_running_name() {
        let path = Path::new("C:/app/novelroot.exe");
        let backup = unique_backup(path);
        assert_ne!(backup, path);
        assert_eq!(backup.parent(), path.parent());
        assert!(backup
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("novelroot.exe.old-"));
    }
}
