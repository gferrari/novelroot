use base64::engine::general_purpose::{
    GeneralPurpose, GeneralPurposeConfig, STANDARD,
};
use base64::engine::DecodePaddingMode;
use base64::Engine as _;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

mod sync_ftp;
mod tts;
mod update;

#[derive(Serialize)]
struct ErrorDetails {
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cause: Option<String>,
}

#[derive(Serialize)]
struct AppErrorPayload {
    code: String,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<ErrorDetails>,
}

/// Errors stay JSON strings at the IPC boundary for compatibility with existing
/// callers, while the frontend can branch on a stable code and translate copy.
fn app_error(code: &str, message: impl Into<String>) -> String {
    app_error_details(code, message, None)
}

fn app_error_with_cause(
    code: &str,
    message: impl Into<String>,
    cause: impl std::fmt::Display,
) -> String {
    app_error_details(
        code,
        message,
        Some(ErrorDetails {
            path: None,
            cause: Some(cause.to_string()),
        }),
    )
}

fn app_path_error(code: &str, message: impl Into<String>, path: &Path) -> String {
    app_error_details(
        code,
        message,
        Some(ErrorDetails {
            path: Some(path.to_string_lossy().into_owned()),
            cause: None,
        }),
    )
}

fn path_error(
    code: &str,
    action: &str,
    path: &Path,
    cause: impl std::fmt::Display,
) -> String {
    app_error_details(
        code,
        format!("{action} {}: {cause}", path.display()),
        Some(ErrorDetails {
            path: Some(path.to_string_lossy().into_owned()),
            cause: Some(cause.to_string()),
        }),
    )
}

fn read_path_error(action: &str, path: &Path, error: std::io::Error) -> String {
    if error.kind() == std::io::ErrorKind::NotFound {
        return app_error_details(
            "notFound",
            format!("No existe: {}", path.display()),
            Some(ErrorDetails {
                path: Some(path.to_string_lossy().into_owned()),
                cause: Some(error.to_string()),
            }),
        );
    }
    path_error("readFailed", action, path, error)
}

fn app_error_details(code: &str, message: impl Into<String>, details: Option<ErrorDetails>) -> String {
    let payload = AppErrorPayload {
        code: code.to_string(),
        message: message.into(),
        details,
    };
    serde_json::to_string(&payload).unwrap_or_else(|_| payload.message.clone())
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileDoc {
    path: String,
    content: String,
    mtime_ms: u64,
    size: u64,
}

#[tauri::command]
fn read_text(path: String) -> Result<FileDoc, String> {
    let p = PathBuf::from(&path);
    let content = fs::read_to_string(&p)
        .map_err(|e| read_path_error("No se pudo leer", &p, e))?;
    let meta =
        fs::metadata(&p).map_err(|e| read_path_error("No se pudo leer", &p, e))?;
    Ok(FileDoc {
        path: p.to_string_lossy().into_owned(),
        content,
        mtime_ms: mtime_ms(&meta),
        size: meta.len(),
    })
}

#[tauri::command]
fn file_mtime(path: String) -> Result<u64, String> {
    let p = PathBuf::from(&path);
    let meta =
        fs::metadata(&p).map_err(|e| read_path_error("No se pudo leer", &p, e))?;
    Ok(mtime_ms(&meta))
}

const ACTIVITY_ACTORS: [&str; 3] = ["user", "agent", "external"];
const ACTIVITY_ACTIONS: [&str; 5] = ["save", "create", "edit", "archive", "external"];
static ACTIVITY_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const WORKSPACE_CONFIG_FILE: &str = "novelroot.json";
const LEGACY_WORKSPACE_CONFIG_FILE: &str = "novelmark.json";
const WORKSPACE_META_DIR: &str = ".novelroot";
const LEGACY_WORKSPACE_META_DIR: &str = ".novelmark";

fn workspace_has_config(root: &Path) -> bool {
    root.join(WORKSPACE_CONFIG_FILE).is_file() || root.join(LEGACY_WORKSPACE_CONFIG_FILE).is_file()
}

fn workspace_meta_dir_name(root: &Path) -> &'static str {
    if root.join(LEGACY_WORKSPACE_META_DIR).is_dir() && !root.join(WORKSPACE_META_DIR).is_dir() {
        LEGACY_WORKSPACE_META_DIR
    } else {
        WORKSPACE_META_DIR
    }
}

fn validate_activity_path(relative: &str) -> Result<(), String> {
    if relative.is_empty()
        || relative.trim() != relative
        || relative.chars().any(char::is_control)
    {
        return Err(app_error(
            "invalidPath",
            "La ruta de actividad debe ser relativa y estar limpia.",
        ));
    }
    let portable = relative.replace('\\', "/");
    if portable.starts_with('/') || portable.contains(':') {
        return Err(app_error(
            "invalidPath",
            "No se aceptan rutas absolutas ni rutas con unidad.",
        ));
    }
    let parts: Vec<&str> = portable.split('/').collect();
    if parts
        .iter()
        .any(|part| part.is_empty() || *part == "." || *part == "..")
    {
        return Err(app_error(
            "pathOutsideWorkspace",
            "No se acepta path traversal en la actividad.",
        ));
    }
    if parts.first().is_some_and(|part| {
        part.eq_ignore_ascii_case(WORKSPACE_META_DIR)
            || part.eq_ignore_ascii_case(LEGACY_WORKSPACE_META_DIR)
    }) {
        return Err(app_error(
            "invalidPath",
            "La actividad no puede registrar su propio log.",
        ));
    }
    Ok(())
}

fn workspace_meta_path(root: &Path, file: &str, create_dir: bool) -> Result<PathBuf, String> {
    let directory = root.join(workspace_meta_dir_name(root));
    if create_dir {
        fs::create_dir_all(&directory)
            .map_err(|e| path_error("createFailed", "No se pudo crear", &directory, e))?;
    }
    if directory.exists() {
        let resolved = fs::canonicalize(&directory)
            .map_err(|e| path_error("verifyFailed", "No se pudo resolver", &directory, e))?;
        if !resolved.starts_with(root) || !resolved.is_dir() {
            return Err(app_error(
                "pathOutsideWorkspace",
                "La carpeta de metadatos queda fuera del workspace.",
            ));
        }
        return Ok(resolved.join(file));
    }
    Ok(directory.join(file))
}

fn activity_log_path(root: &Path, create_dir: bool) -> Result<PathBuf, String> {
    workspace_meta_path(root, "activity.jsonl", create_dir)
}

/// Appends one metadata line. Compaction keeps one event per path once the log
/// grows past the threshold. Markdown files are never touched.
#[tauri::command]
fn append_activity(
    workspace: String,
    path: String,
    actor: String,
    action: String,
    at: String,
    mtime_ms: Option<u64>,
) -> Result<(), String> {
    let root = fs::canonicalize(PathBuf::from(&workspace))
        .map_err(|e| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", e))?;
    if !root.is_dir() {
        return Err(app_error("workspaceInvalid", "El workspace no es una carpeta."));
    }
    validate_activity_path(&path)?;
    if !ACTIVITY_ACTORS.contains(&actor.as_str()) {
        return Err(app_error("activityFailed", "El actor de actividad no es válido."));
    }
    if !ACTIVITY_ACTIONS.contains(&action.as_str()) {
        return Err(app_error("activityFailed", "La acción de actividad no es válida."));
    }
    if at.len() < 20 || !at.contains('T') {
        return Err(app_error("activityFailed", "La fecha de actividad debe ser ISO 8601 con zona."));
    }

    let log = activity_log_path(&root, true)?;
    let mut entry = serde_json::json!({
        "v": 1,
        "path": path.replace('\\', "/"),
        "at": at,
        "actor": actor,
        "action": action,
    });
    if let Some(mtime) = mtime_ms {
        entry["mtime"] = serde_json::json!(mtime);
    }
    let line = serde_json::to_string(&entry)
        .map_err(|e| app_error_with_cause("serializationFailed", "No se pudo serializar la actividad.", e))?;
    append_activity_event(&log, &line, 2000)
}

fn append_activity_event(log: &Path, line: &str, limit: usize) -> Result<(), String> {
    let _guard = ACTIVITY_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log)
        .map_err(|e| path_error("activityFailed", "No se pudo abrir", log, e))?;
    writeln!(file, "{line}")
        .map_err(|e| app_error_with_cause("activityFailed", "No se pudo registrar actividad.", e))?;
    file.sync_all()
        .map_err(|e| app_error_with_cause("activityFailed", "No se pudo sincronizar la actividad.", e))?;
    drop(file);

    // Compaction runs under the same lock as every append, so it cannot
    // overwrite an event appended between its read and atomic rename.
    let _ = compact_activity_log(log, limit);
    Ok(())
}

fn compact_activity_log(log: &Path, limit: usize) -> Result<bool, String> {
    let content =
        fs::read_to_string(log).map_err(|e| path_error("activityFailed", "No se pudo leer", log, e))?;
    let lines: Vec<&str> = content.lines().collect();
    if lines.len() <= limit {
        return Ok(false);
    }

    let mut latest: HashMap<String, usize> = HashMap::new();
    for (index, line) in lines.iter().enumerate() {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(line) {
            if let Some(path) = value.get("path").and_then(|value| value.as_str()) {
                latest.insert(path.replace('\\', "/").to_lowercase(), index);
            }
        }
    }
    let keep: HashSet<usize> = latest.values().copied().collect();
    let mut output = String::new();
    for (index, line) in lines.iter().enumerate() {
        if keep.contains(&index) {
            output.push_str(line);
            output.push('\n');
        }
    }
    atomic_write(log, &output)
        .map_err(|e| app_error_with_cause("activityFailed", "No se pudo compactar actividad.", e))?;
    Ok(true)
}

/// Returns the raw log so the pure core owns parsing and validation.
#[tauri::command]
fn read_activity(workspace: String) -> Result<Option<String>, String> {
    let root = fs::canonicalize(PathBuf::from(&workspace))
        .map_err(|e| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", e))?;
    if !root.is_dir() {
        return Err(app_error("workspaceInvalid", "El workspace no es una carpeta."));
    }
    let log = activity_log_path(&root, false)?;
    match fs::read_to_string(&log) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(path_error("activityFailed", "No se pudo leer", &log, error)),
    }
}

/// Cooperative MCP lifecycle marker. The MCP client owns the sidecar process,
/// so the app publishes its PID and the sidecar exits when the app closes.
#[tauri::command]
fn write_mcp_session(workspace: String, active: bool) -> Result<(), String> {
    let root = fs::canonicalize(PathBuf::from(&workspace))
        .map_err(|e| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", e))?;
    if !root.is_dir() {
        return Err(app_error("workspaceInvalid", "El workspace no es una carpeta."));
    }
    let path = workspace_meta_path(&root, "mcp-session.json", true)?;
    let at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);
    let session = serde_json::json!({
        "v": 1,
        "active": active,
        "pid": std::process::id(),
        "at": at,
    });
    let text = format!(
        "{}\n",
        serde_json::to_string(&session)
            .map_err(|e| app_error_with_cause("serializationFailed", "No se pudo serializar la sesión MCP.", e))?
    );
    atomic_write(&path, &text)
        .map_err(|e| path_error("writeFailed", "No se pudo escribir", &path, e))
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
enum SaveOutcome {
    Saved { mtime_ms: u64, backup: Option<String> },
    Conflict { current_mtime_ms: u64 },
}

const BACKUP_RETENTION_PER_FILE: usize = 5;

fn workspace_root_for(path: &Path) -> Result<PathBuf, String> {
    let absolute = std::path::absolute(path)
        .map_err(|error| app_error_with_cause("verifyFailed", "No se pudo resolver la ruta absoluta.", error))?;
    for ancestor in absolute.ancestors() {
        if workspace_has_config(ancestor) {
            return Ok(ancestor.to_path_buf());
        }
    }
    Ok(absolute
        .parent()
        .unwrap_or(&absolute)
        .to_path_buf())
}

fn prune_backups(directory: &Path, original_name: &str) -> Result<(), String> {
    let entries = fs::read_dir(directory)
        .map_err(|error| path_error("backupFailed", "No se pudo listar backups", directory, error))?;
    let prefix = format!("{original_name}.");
    let mut backups = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| app_error_with_cause("backupFailed", "No se pudo leer una entrada de backups.", error))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(&prefix) && name.ends_with(".bak") {
            backups.push(entry.path());
        }
    }
    backups.sort();
    while backups.len() > BACKUP_RETENTION_PER_FILE {
        let oldest = backups.remove(0);
        fs::remove_file(&oldest)
            .map_err(|error| path_error("backupFailed", "No se pudo podar el backup", &oldest, error))?;
    }
    Ok(())
}

fn create_backup(root: &Path, original: &Path) -> Result<String, String> {
    let root = fs::canonicalize(root)
        .map_err(|error| app_error_with_cause("backupFailed", "No se pudo resolver el workspace para backups.", error))?;
    let original = fs::canonicalize(original)
        .map_err(|error| app_error_with_cause("backupFailed", "No se pudo resolver el archivo para backup.", error))?;
    let relative = original
        .strip_prefix(&root)
        .map_err(|_| app_error("pathOutsideWorkspace", "El archivo del backup queda fuera del workspace."))?;
    let parent = relative.parent().unwrap_or_else(|| Path::new(""));
    let file_name = relative
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| app_error("backupFailed", "El archivo no tiene un nombre válido."))?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let meta_dir = workspace_meta_dir_name(&root);
    let backup_relative = PathBuf::from(meta_dir)
        .join("backups")
        .join(parent)
        .join(format!("{file_name}.{timestamp:019}.bak"));
    let backup_text = backup_relative.to_string_lossy().replace('\\', "/");
    let backup = resolve_workspace_relative(&root, &backup_text)?;
    let backup_parent = backup
        .parent()
        .ok_or_else(|| app_error("backupFailed", "El backup no tiene carpeta."))?;
    fs::create_dir_all(backup_parent)
        .map_err(|error| app_error_with_cause("backupFailed", "No se pudo crear la carpeta de backups.", error))?;
    let backups_root = fs::canonicalize(root.join(meta_dir).join("backups"))
        .map_err(|error| app_error_with_cause("backupFailed", "No se pudo resolver la carpeta de backups.", error))?;
    let resolved_parent = fs::canonicalize(backup_parent)
        .map_err(|error| app_error_with_cause("backupFailed", "No se pudo resolver la carpeta de backups.", error))?;
    if !resolved_parent.starts_with(&backups_root) {
        return Err(app_error(
            "pathOutsideWorkspace",
            "La carpeta de backups queda fuera de la carpeta de metadatos.",
        ));
    }
    fs::copy(&original, &backup)
        .map_err(|error| path_error("backupFailed", "No se pudo crear el backup", &backup, error))?;
    prune_backups(backup_parent, file_name)?;
    Ok(backup_text)
}

fn write_temporary_file(p: &Path, content: &[u8]) -> std::io::Result<PathBuf> {
    let parent = p.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;
    let file_name = p.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let tmp = parent.join(format!(
        ".{file_name}.tmp-{}-{nonce}",
        std::process::id()
    ));
    let result = (|| {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(content)?;
        file.sync_all()?;
        Ok(tmp.clone())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn atomic_write_bytes(p: &Path, content: &[u8]) -> std::io::Result<()> {
    let tmp = write_temporary_file(p, content)?;
    let result = fs::rename(&tmp, p);
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn atomic_write(p: &Path, content: &str) -> std::io::Result<()> {
    atomic_write_bytes(p, content.as_bytes())
}

fn expected_file_conflict(
    path: &Path,
    expected_mtime_ms: u64,
    backup: Option<&Path>,
) -> Result<Option<SaveOutcome>, String> {
    let meta = match fs::metadata(path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Some(SaveOutcome::Conflict {
                current_mtime_ms: 0,
            }));
        }
        Err(error) => return Err(read_path_error("No se pudo verificar", path, error)),
    };
    let current_mtime_ms = mtime_ms(&meta);
    if current_mtime_ms != expected_mtime_ms {
        return Ok(Some(SaveOutcome::Conflict {
            current_mtime_ms,
        }));
    }
    if let Some(backup) = backup {
        let backup_meta = fs::metadata(backup)
            .map_err(|error| path_error("verifyFailed", "No se pudo verificar el backup", backup, error))?;
        let unchanged = if meta.len() == backup_meta.len() {
            fs::read(path)
                .map_err(|error| path_error("verifyFailed", "No se pudo verificar", path, error))?
                == fs::read(backup)
                    .map_err(|error| path_error("verifyFailed", "No se pudo verificar el backup", backup, error))?
        } else {
            false
        };
        if !unchanged {
            return Ok(Some(SaveOutcome::Conflict {
                current_mtime_ms,
            }));
        }
    }
    Ok(None)
}

/// Writes a text file atomically and keeps a short history under
/// `.novelroot/backups/` (or the legacy `.novelmark/backups/`), away from author-facing folders.
///
/// When `expected_mtime_ms` is provided, nothing is written if the file is
/// missing, changed, or replaced during backup. The caller receives `Conflict`
/// so it can reload or explicitly overwrite instead of losing an external edit.
fn save_bytes(
    p: &Path,
    bytes: &[u8],
    expected_mtime_ms: Option<u64>,
) -> Result<SaveOutcome, String> {
    let existing = match fs::metadata(p) {
        Ok(meta) => Some(meta),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(read_path_error("No se pudo verificar", p, error)),
    };

    if expected_mtime_ms.is_some() && existing.is_none() {
        return Ok(SaveOutcome::Conflict {
            current_mtime_ms: 0,
        });
    }
    if let Some(expected) = expected_mtime_ms {
        if let Some(conflict) = expected_file_conflict(p, expected, None)? {
            return Ok(conflict);
        }
    }

    let mut backup = None;
    let mut backup_path = None;
    if existing.is_some() {
        let root = workspace_root_for(p)?;
        let relative = create_backup(&root, p)?;
        backup_path = Some(root.join(&relative));
        backup = Some(relative);
    }

    let temporary = write_temporary_file(p, bytes)
        .map_err(|e| path_error("writeFailed", "No se pudo guardar", p, e))?;
    let result = (|| {
        if let Some(expected) = expected_mtime_ms {
            if let Some(conflict) =
                expected_file_conflict(p, expected, backup_path.as_deref())?
            {
                return Ok(conflict);
            }
        }
        fs::rename(&temporary, p)
            .map_err(|e| path_error("writeFailed", "No se pudo guardar", p, e))?;
        let meta = fs::metadata(p)
            .map_err(|e| path_error("verifyFailed", "No se pudo verificar", p, e))?;
        Ok(SaveOutcome::Saved {
            mtime_ms: mtime_ms(&meta),
            backup,
        })
    })();
    let _ = fs::remove_file(&temporary);
    result
}

#[tauri::command]
fn save_text(
    path: String,
    content: String,
    expected_mtime_ms: Option<u64>,
) -> Result<SaveOutcome, String> {
    save_bytes(&PathBuf::from(&path), content.as_bytes(), expected_mtime_ms)
}

/// Saves binary content (base64) with the same guard and backup as text.
#[tauri::command]
fn save_binary(
    path: String,
    base64: String,
    expected_mtime_ms: Option<u64>,
) -> Result<SaveOutcome, String> {
    let bytes = decode_asset(&base64)?;
    save_bytes(&PathBuf::from(&path), &bytes, expected_mtime_ms)
}

/// Creates a new file exclusively (no overwrite), shared by text and binary.
fn write_new_bytes(p: &Path, bytes: &[u8]) -> Result<(), String> {
    if p.exists() {
        return Err(app_path_error(
            "alreadyExists",
            format!("El archivo ya existe: {}", p.display()),
            p,
        ));
    }
    let temporary = write_temporary_file(p, bytes)
        .map_err(|e| path_error("createFailed", "No se pudo crear", p, e))?;
    let linked = fs::hard_link(&temporary, p);
    let _ = fs::remove_file(&temporary);
    match linked {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            return Err(app_path_error(
                "alreadyExists",
                format!("El archivo ya existe: {}", p.display()),
                p,
            ));
        }
        Err(error) => {
            return Err(path_error("createFailed", "No se pudo crear", p, error));
        }
    }
    Ok(())
}

/// Creates a new text file. Refuses to overwrite an existing one.
#[tauri::command]
fn write_new_text(path: String, content: String) -> Result<FileDoc, String> {
    let p = PathBuf::from(&path);
    write_new_bytes(&p, content.as_bytes())?;
    let meta = fs::metadata(&p)
        .map_err(|e| path_error("verifyFailed", "No se pudo verificar", &p, e))?;
    Ok(FileDoc {
        path: p.to_string_lossy().into_owned(),
        content,
        mtime_ms: mtime_ms(&meta),
        size: meta.len(),
    })
}

/// Creates a new binary file (base64). Refuses to overwrite an existing one.
#[tauri::command]
fn write_new_binary(path: String, base64: String) -> Result<BinaryDoc, String> {
    let p = PathBuf::from(&path);
    let bytes = decode_asset(&base64)?;
    write_new_bytes(&p, &bytes)?;
    let meta = fs::metadata(&p)
        .map_err(|e| path_error("verifyFailed", "No se pudo verificar", &p, e))?;
    Ok(BinaryDoc {
        path: p.to_string_lossy().into_owned(),
        data_base64: STANDARD.encode(&bytes),
        mtime_ms: mtime_ms(&meta),
        size: meta.len(),
    })
}

/// Reads a binary file as base64, capped like any other asset.
#[tauri::command]
fn read_binary(path: String) -> Result<BinaryDoc, String> {
    let p = PathBuf::from(&path);
    let meta = fs::metadata(&p).map_err(|e| read_path_error("No se pudo leer", &p, e))?;
    if meta.len() > MAX_ASSET_SIZE as u64 {
        return Err(app_path_error(
            "mediaTooLarge",
            "El archivo supera el máximo de 10 MiB.",
            &p,
        ));
    }
    let bytes = fs::read(&p).map_err(|e| read_path_error("No se pudo leer", &p, e))?;
    Ok(BinaryDoc {
        path: p.to_string_lossy().into_owned(),
        data_base64: STANDARD.encode(&bytes),
        mtime_ms: mtime_ms(&meta),
        size: meta.len(),
    })
}

fn archive_path_forbidden(relative: &Path) -> bool {
    relative
        .components()
        .next()
        .and_then(|component| component.as_os_str().to_str())
        .is_some_and(|first| {
            first.eq_ignore_ascii_case("source") || first.eq_ignore_ascii_case("_archivo")
        })
}

/// Moves a file to `_archivo/<timestamp>/<relative path>`. Nothing is destroyed.
#[tauri::command]
fn archive_file(path: String, workspace: String) -> Result<String, String> {
    let requested = PathBuf::from(&path);
    let root = fs::canonicalize(PathBuf::from(&workspace))
        .map_err(|error| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", error))?;
    if !root.is_dir() {
        return Err(app_error("workspaceInvalid", "El workspace no es una carpeta."));
    }
    let source = fs::canonicalize(&requested)
        .map_err(|error| read_path_error("No se pudo resolver", &requested, error))?;
    if !source.is_file() {
        return Err(app_error("archiveInvalid", "Sólo se pueden archivar archivos."));
    }
    if source == root || !source.starts_with(&root) {
        return Err(app_path_error(
            "pathOutsideWorkspace",
            "El archivo queda fuera del workspace.",
            &requested,
        ));
    }

    let absolute_root = std::path::absolute(Path::new(&workspace))
        .map_err(|error| app_error_with_cause("verifyFailed", "No se pudo resolver la ruta absoluta.", error))?;
    let absolute_source = std::path::absolute(&requested)
        .map_err(|error| app_error_with_cause("verifyFailed", "No se pudo resolver la ruta absoluta.", error))?;
    let relative = source
        .strip_prefix(&root)
        .map_err(|_| app_error("pathOutsideWorkspace", "El archivo queda fuera del workspace."))?;
    if archive_path_forbidden(relative)
        || absolute_source
            .strip_prefix(absolute_root)
            .is_ok_and(archive_path_forbidden)
    {
        return Err(app_error(
            "archiveForbidden",
            "No se pueden archivar archivos de source/ ni _archivo/.",
        ));
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let mut destination = root.join("_archivo").join(stamp.to_string()).join(relative);
    for suffix in 2.. {
        if !destination.exists() {
            break;
        }
        destination = root
            .join("_archivo")
            .join(format!("{stamp}-{suffix}"))
            .join(relative);
    }

    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| path_error("createFailed", "No se pudo crear", parent, e))?;
        let resolved_parent = fs::canonicalize(parent)
            .map_err(|e| path_error("verifyFailed", "No se pudo resolver", parent, e))?;
        if !resolved_parent.starts_with(&root) {
            return Err(app_error(
                "pathOutsideWorkspace",
                "El destino de archivo queda fuera del workspace.",
            ));
        }
    }
    fs::rename(&source, &destination)
        .map_err(|e| path_error("archiveFailed", "No se pudo archivar", &source, e))?;
    normal_absolute(&destination)
}

/// Deletes a file inside the workspace without keeping an archive copy.
/// Used for notes the author explicitly discards.
#[tauri::command]
fn delete_file(path: String, workspace: String) -> Result<(), String> {
    let requested = PathBuf::from(&path);
    let root = fs::canonicalize(PathBuf::from(&workspace))
        .map_err(|error| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", error))?;
    if !root.is_dir() {
        return Err(app_error("workspaceInvalid", "El workspace no es una carpeta."));
    }
    let source = fs::canonicalize(&requested)
        .map_err(|error| read_path_error("No se pudo resolver", &requested, error))?;
    if !source.is_file() {
        return Err(app_error("deleteInvalid", "Sólo se pueden eliminar archivos."));
    }
    if source == root || !source.starts_with(&root) {
        return Err(app_path_error(
            "pathOutsideWorkspace",
            "El archivo queda fuera del workspace.",
            &requested,
        ));
    }
    let relative = source
        .strip_prefix(&root)
        .map_err(|_| app_error("pathOutsideWorkspace", "El archivo queda fuera del workspace."))?;
    if archive_path_forbidden(relative) {
        return Err(app_error(
            "deleteForbidden",
            "No se pueden eliminar archivos de source/ ni _archivo/.",
        ));
    }
    fs::remove_file(&source)
        .map_err(|error| path_error("deleteFailed", "No se pudo eliminar", &source, error))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirEntry {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    mtime_ms: u64,
}

#[tauri::command]
fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let dir = PathBuf::from(&path);
    let mut out = Vec::new();
    for entry in
        fs::read_dir(&dir).map_err(|e| path_error("listFailed", "No se pudo listar", &dir, e))?
    {
        let entry = entry.map_err(|e| app_error_with_cause("listFailed", "No se pudo leer una entrada de la carpeta.", e))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        // Backups and in-flight temp files are never part of the author's view.
        if name.ends_with(".bak-auto") || name.contains(".tmp-") {
            continue;
        }
        let meta = entry.metadata().ok();
        out.push(DirEntry {
            name,
            path: entry.path().to_string_lossy().into_owned(),
            is_dir: entry.file_type().map(|t| t.is_dir()).unwrap_or(false),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            mtime_ms: meta.as_ref().map(mtime_ms).unwrap_or(0),
        });
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

const WORKSPACE_FOLDERS: [&str; 9] = [
    "bible",
    "structure",
    "script",
    "cast",
    "style",
    "locations",
    "documents",
    "notes",
    "media",
];

fn normal_absolute(path: &Path) -> Result<String, String> {
    // `canonicalize()` returns Windows extended-length paths (`\\\\?\C:\...`).
    // Those prefixes leak through IPC and break paths built by the frontend.
    // `absolute()` keeps the path absolute without introducing the prefix.
    let absolute = std::path::absolute(path)
        .map_err(|e| app_error_with_cause("verifyFailed", "No se pudo resolver la ruta absoluta.", e))?;
    let text = absolute.to_string_lossy();
    let clean = text.strip_prefix(r"\\?\").unwrap_or(&text);
    Ok(clean.to_string())
}

/// Stable identity for recent-project deduplication. Existing paths resolve
/// through Windows junctions/symlinks; missing paths fall back to absolute text.
#[tauri::command]
fn project_identity(path: String) -> Result<String, String> {
    let root = PathBuf::from(&path);
    let resolved = fs::canonicalize(&root)
        .or_else(|_| std::path::absolute(&root))
        .map_err(|error| app_error_with_cause("verifyFailed", "No se pudo resolver la identidad del proyecto.", error))?;
    let text = resolved.to_string_lossy();
    let clean = text.strip_prefix(r"\\?\").unwrap_or(&text);
    Ok(clean.replace('\\', "/").trim_end_matches('/').to_lowercase())
}

/// Opens an existing NovelRoot workspace.
#[tauri::command]
fn open_workspace(path: String) -> Result<String, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(app_path_error("notFound", format!("La carpeta no existe: {}", root.display()), &root));
    }
    let has_config = workspace_has_config(&root);
    let has_folder = WORKSPACE_FOLDERS
        .iter()
        .any(|folder| root.join(folder).is_dir());
    if !has_config && !has_folder {
        return Err(app_error(
            "workspaceInvalid",
            "La carpeta no parece un workspace de NovelRoot. Usá Crear para una carpeta nueva.",
        ));
    }
    normal_absolute(&root)
}

fn create_workspace_at(root: &Path) -> Result<String, String> {
    if root.exists() {
        return Err(app_path_error("alreadyExists", format!("La carpeta ya existe: {}", root.display()), root));
    }
    fs::create_dir_all(root)
        .map_err(|e| path_error("createFailed", "No se pudo crear", root, e))?;
    for folder in WORKSPACE_FOLDERS {
        fs::create_dir_all(root.join(folder))
            .map_err(|e| path_error("createFailed", "No se pudo crear", &root.join(folder), e))?;
    }
    for folder in ["backgrounds", "characters", "audio", ".thumbs"] {
        fs::create_dir_all(root.join("media").join(folder)).map_err(|e| {
            path_error("createFailed", "No se pudo crear", &root.join("media").join(folder), e)
        })?;
    }
    atomic_write(&root.join("media/index.json"), "{\n  \"v\": 1,\n  \"assets\": []\n}\n")
        .map_err(|e| app_error_with_cause("createFailed", "No se pudo crear media/index.json.", e))?;

    let name = root
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("Nuevo proyecto")
        .to_string();
    let config = serde_json::json!({
        "name": name,
        "version": 1,
        "created": std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_secs())
            .unwrap_or(0),
    });
    let config_text = serde_json::to_string_pretty(&config)
        .map_err(|e| app_error_with_cause("serializationFailed", "No se pudo serializar la configuración.", e))?;
    fs::write(root.join(WORKSPACE_CONFIG_FILE), format!("{config_text}\n"))
        .map_err(|e| app_error_with_cause("writeFailed", "No se pudo escribir la configuración.", e))?;
    fs::write(
        root.join("documents/README.md"),
        "# Bienvenido a NovelRoot\n\n\
         Este proyecto usa Markdown plano. Creá escenas en Estructura, personajes en Elenco y \
         documentos en Documentos. Cada entidad vive en su propio archivo.\n",
    )
    .map_err(|e| app_error_with_cause("createFailed", "No se pudo crear documents/README.md.", e))?;

    normal_absolute(root)
}

/// Creates a new workspace at an exact path.
#[tauri::command]
fn create_workspace(path: String) -> Result<String, String> {
    create_workspace_at(&PathBuf::from(&path))
}

/// Creates a named project inside an existing parent folder.
#[tauri::command]
fn create_project(parent: String, name: String) -> Result<String, String> {
    let name = name.trim();
    let invalid = name.is_empty()
        || name == "."
        || name == ".."
        || name.chars().any(|ch| {
            ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        });
    if invalid {
        return Err(app_error(
            "invalidProjectName",
            "El nombre no puede estar vacío ni contener caracteres de ruta.",
        ));
    }
    let parent = PathBuf::from(&parent);
    if !parent.is_dir() {
        return Err(app_path_error(
            "parentFolderNotFound",
            format!("La carpeta contenedora no existe: {}", parent.display()),
            &parent,
        ));
    }
    create_workspace_at(&parent.join(name))
}

const MAX_ASSET_SIZE: usize = 10 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedAsset {
    path: String,
    mime: &'static str,
    size: u64,
    mtime_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AssetData {
    data_base64: String,
    mime: &'static str,
    size: u64,
}

/// Binary workspace file: base64 payload plus the guard metadata sync needs.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BinaryDoc {
    path: String,
    data_base64: String,
    mtime_ms: u64,
    size: u64,
}

fn decode_asset(data_base64: &str) -> Result<Vec<u8>, String> {
    let max_encoded_size = MAX_ASSET_SIZE.div_ceil(3) * 4;
    if data_base64.len() > max_encoded_size {
        return Err(app_error("mediaTooLarge", "El asset supera el máximo de 10 MiB."));
    }

    let decoder = GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        GeneralPurposeConfig::new()
            .with_decode_padding_mode(DecodePaddingMode::RequireCanonical),
    );
    let bytes = decoder
        .decode(data_base64.as_bytes())
        .map_err(|error| app_error_with_cause("mediaInvalidData", "El asset no es base64 válido.", error))?;
    if bytes.len() > MAX_ASSET_SIZE {
        return Err(app_error("mediaTooLarge", "El asset supera el máximo de 10 MiB."));
    }
    Ok(bytes)
}

const MEDIA_PATH_ERROR: &str =
    "La ruta debe ser relativa, estar dentro del workspace y no apuntar a source/.";
const MEDIA_FOLDERS: [&str; 3] = ["backgrounds", "characters", "audio"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ArchivedMediaAsset {
    path: String,
    thumb: Option<String>,
}

fn workspace_relative_path(relative_path: &str) -> Result<PathBuf, String> {
    if relative_path.is_empty()
        || relative_path.trim() != relative_path
        || relative_path.chars().any(char::is_control)
    {
        return Err(app_error("mediaPathInvalid", MEDIA_PATH_ERROR));
    }
    let portable = relative_path.replace('\\', "/");
    if portable.starts_with('/') || portable.contains(':') {
        return Err(app_error("mediaPathInvalid", MEDIA_PATH_ERROR));
    }
    let parts: Vec<&str> = portable.split('/').collect();
    if parts.iter().any(|part| {
        part.is_empty() || matches!(*part, "." | "..")
    }) {
        return Err(app_error("mediaPathInvalid", MEDIA_PATH_ERROR));
    }
    if parts
        .first()
        .is_some_and(|part| part.eq_ignore_ascii_case("source"))
    {
        return Err(app_error("mediaPathInvalid", MEDIA_PATH_ERROR));
    }
    let mut relative = PathBuf::new();
    for part in parts {
        relative.push(part);
    }
    Ok(relative)
}

/// Resolve the nearest existing ancestor so a symlink or junction cannot
/// redirect an otherwise safe relative path outside the workspace.
fn resolve_workspace_relative(workspace: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let relative = workspace_relative_path(relative_path)?;
    let root = fs::canonicalize(workspace)
        .map_err(|error| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", error))?;
    if !root.is_dir() {
        return Err(app_error("workspaceInvalid", "El workspace no es una carpeta."));
    }
    let target = root.join(&relative);
    let mut existing = target.as_path();
    loop {
        match fs::canonicalize(existing) {
            Ok(resolved) => {
                if resolved != root && !resolved.starts_with(&root) {
                    return Err(app_error(
                        "pathOutsideWorkspace",
                        "La ruta resuelta queda fuera del workspace.",
                    ));
                }
                return Ok(target);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                existing = existing
                    .parent()
                    .ok_or_else(|| app_error("mediaPathInvalid", MEDIA_PATH_ERROR))?;
            }
            Err(error) => {
                return Err(app_error_with_cause("verifyFailed", "No se pudo verificar la ruta.", error));
            }
        }
    }
}

fn media_file_relative_path(relative_path: &str) -> Result<PathBuf, String> {
    let relative = workspace_relative_path(relative_path)?;
    let portable = relative.to_string_lossy().replace('\\', "/");
    let parts: Vec<&str> = portable.split('/').collect();
    if parts.len() != 3
        || parts[0] != "media"
        || !MEDIA_FOLDERS.contains(&parts[1])
    {
        return Err(app_error(
            "mediaPathInvalid",
            "El asset debe estar en media/backgrounds, media/characters o media/audio.",
        ));
    }
    let file_name = parts[2];
    let (stem, raw_extension) = file_name
        .rsplit_once('.')
        .ok_or_else(|| app_error("mediaPathInvalid", "El asset debe tener extensión."))?;
    if raw_extension != raw_extension.to_ascii_lowercase() {
        return Err(app_error("mediaPathInvalid", "La extensión debe estar en minúsculas."));
    }
    let extension = raw_extension.to_ascii_lowercase();
    if stem.is_empty()
        || !stem
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
    {
        return Err(app_error(
            "mediaPathInvalid",
            "El nombre del asset debe usar minúsculas ASCII y _.",
        ));
    }
    let allowed = if parts[1] == "audio" {
        matches!(extension.as_str(), "ogg" | "mp3" | "wav" | "m4a" | "aac" | "flac" | "opus" | "webm")
    } else {
        matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif")
    };
    if !allowed {
        return Err(app_error("mediaFormatUnsupported", "Formato de Media no admitido."));
    }
    Ok(relative)
}

fn media_thumb_relative_path(relative_path: &str) -> Result<PathBuf, String> {
    let relative = workspace_relative_path(relative_path)?;
    let portable = relative.to_string_lossy().replace('\\', "/");
    let parts: Vec<&str> = portable.split('/').collect();
    if parts.len() != 3 || parts[0] != "media" || parts[1] != ".thumbs" {
        return Err(app_error(
            "mediaPathInvalid",
            "El thumbnail debe ser un JPG dentro de media/.thumbs/.",
        ));
    }
    let Some((stem, extension)) = parts[2].rsplit_once('.') else {
        return Err(app_error(
            "mediaPathInvalid",
            "El thumbnail debe ser un JPG dentro de media/.thumbs/.",
        ));
    };
    if extension != "jpg"
        || stem.is_empty()
        || !stem
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
    {
        return Err(app_error(
            "mediaPathInvalid",
            "El thumbnail debe ser un JPG dentro de media/.thumbs/.",
        ));
    }
    Ok(relative)
}

fn media_mime(extension: &str) -> Option<&'static str> {
    match extension.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "ogg" => Some("audio/ogg"),
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "m4a" => Some("audio/mp4"),
        "aac" => Some("audio/aac"),
        "flac" => Some("audio/flac"),
        "opus" => Some("audio/opus"),
        "webm" => Some("audio/webm"),
        _ => None,
    }
}

fn imported_media_asset(path: &Path, relative: &str, bytes: usize) -> Result<ImportedAsset, String> {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("");
    let mime = media_mime(extension)
        .ok_or_else(|| app_error("mediaFormatUnsupported", "No se pudo determinar el tipo MIME del asset."))?;
    let meta = fs::metadata(path)
        .map_err(|error| path_error("verifyFailed", "No se pudo verificar", path, error))?;
    Ok(ImportedAsset {
        path: relative.replace('\\', "/"),
        mime,
        size: bytes as u64,
        mtime_ms: mtime_ms(&meta),
    })
}

/// Verifies any workspace-relative path, including symlinks/junctions.
#[tauri::command]
fn verify_workspace_path(workspace: String, relative_path: String) -> Result<String, String> {
    resolve_workspace_relative(Path::new(&workspace), &relative_path)?;
    Ok(relative_path.replace('\\', "/"))
}

/// Imports binary Media without passing through save_text. New imports never
/// overwrite; replacement is explicit and requires the current mtime.
#[tauri::command]
fn import_media_asset(
    workspace: String,
    relative_path: String,
    data_base64: String,
    overwrite: bool,
    expected_mtime_ms: Option<u64>,
) -> Result<ImportedAsset, String> {
    let _relative = media_file_relative_path(&relative_path)?;
    let destination = resolve_workspace_relative(Path::new(&workspace), &relative_path)?;
    let bytes = decode_asset(&data_base64)?;
    let existing = fs::metadata(&destination).ok();

    if let Some(meta) = existing.as_ref() {
        if !overwrite {
            return Err(app_path_error(
                "alreadyExists",
                format!("El archivo ya existe: {}", destination.display()),
                &destination,
            ));
        }
        let expected = expected_mtime_ms
            .ok_or_else(|| app_error("mediaMtimeRequired", "Reemplazar un asset requiere su mtime actual."))?;
        if mtime_ms(meta) != expected {
            return Err(app_path_error(
                "mediaMtimeConflict",
                format!(
                    "Conflicto de mtime en {}: recargá el asset antes de reemplazarlo.",
                    destination.display()
                ),
                &destination,
            ));
        }
        create_backup(Path::new(&workspace), &destination)?;
    }

    atomic_write_bytes(&destination, &bytes)
        .map_err(|error| path_error("writeFailed", "No se pudo guardar", &destination, error))?;
    imported_media_asset(&destination, &relative_path, bytes.len())
}

/// Writes a derived JPG thumbnail atomically. Thumbnails are replaceable build
/// artefacts, so they do not create rolling source-asset backups.
#[tauri::command]
fn write_media_thumbnail(
    workspace: String,
    relative_path: String,
    data_base64: String,
) -> Result<ImportedAsset, String> {
    let _relative = media_thumb_relative_path(&relative_path)?;
    let destination = resolve_workspace_relative(Path::new(&workspace), &relative_path)?;
    let bytes = decode_asset(&data_base64)?;
    atomic_write_bytes(&destination, &bytes)
        .map_err(|error| path_error("writeFailed", "No se pudo guardar el thumbnail", &destination, error))?;
    imported_media_asset(&destination, &relative_path, bytes.len())
}

/// Reads Media bytes for previews. Only paths inside media/ are accepted.
#[tauri::command]
fn read_media_asset(workspace: String, relative_path: String) -> Result<AssetData, String> {
    let _relative = match media_file_relative_path(&relative_path) {
        Ok(relative) => relative,
        Err(_) => media_thumb_relative_path(&relative_path)?,
    };
    let path = resolve_workspace_relative(Path::new(&workspace), &relative_path)?;
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("");
    let mime = media_mime(extension)
        .ok_or_else(|| app_error("mediaFormatUnsupported", "Formato de Media no admitido."))?;
    let metadata = fs::metadata(&path)
        .map_err(|error| read_path_error("No se pudo leer", &path, error))?;
    if metadata.len() > MAX_ASSET_SIZE as u64 {
        return Err(app_path_error(
            "mediaTooLarge",
            format!("El asset supera el máximo de 10 MiB: {}", path.display()),
            &path,
        ));
    }
    let bytes = fs::read(&path)
        .map_err(|error| read_path_error("No se pudo leer", &path, error))?;
    if bytes.len() > MAX_ASSET_SIZE {
        return Err(app_path_error(
            "mediaTooLarge",
            format!("El asset supera el máximo de 10 MiB: {}", path.display()),
            &path,
        ));
    }
    Ok(AssetData {
        data_base64: STANDARD.encode(bytes.as_slice()),
        mime,
        size: bytes.len() as u64,
    })
}

fn archive_workspace_relative(workspace: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let source = resolve_workspace_relative(workspace, relative_path)?;
    if !source.exists() {
        return Err(app_path_error("notFound", format!("No existe: {}", source.display()), &source));
    }
    let root = fs::canonicalize(workspace)
        .map_err(|error| app_error_with_cause("workspaceInvalid", "No se pudo resolver el workspace.", error))?;
    let relative = workspace_relative_path(relative_path)?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let destination = root.join("_archivo").join(stamp.to_string()).join(relative);
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| path_error("createFailed", "No se pudo crear", parent, error))?;
        let resolved_parent = fs::canonicalize(parent)
            .map_err(|error| path_error("verifyFailed", "No se pudo resolver", parent, error))?;
        if !resolved_parent.starts_with(&root) {
            return Err(app_error(
                "pathOutsideWorkspace",
                "El destino de archivo queda fuera del workspace.",
            ));
        }
    }
    fs::rename(&source, &destination)
        .map_err(|error| path_error("archiveFailed", "No se pudo archivar", &source, error))?;
    Ok(destination)
}

fn rollback_archived_file(source: &Path, archived: &Path) -> Result<(), String> {
    if source.exists() {
        return Err(app_error(
            "mediaRollbackFailed",
            "La ruta original ya existe; no se sobrescribe durante el rollback.",
        ));
    }
    fs::hard_link(archived, source)
        .map_err(|error| path_error("mediaRollbackFailed", "No se pudo restaurar", source, error))?;
    // Both links are safe if cleanup fails; never remove the only restored copy.
    let _ = fs::remove_file(archived);
    Ok(())
}

/// Archives a Media file and its optional derived thumbnail. Nothing is deleted.
#[tauri::command]
fn archive_media_asset(
    workspace: String,
    relative_path: String,
    thumb_relative: Option<String>,
) -> Result<ArchivedMediaAsset, String> {
    media_file_relative_path(&relative_path)?;
    let root = Path::new(&workspace);
    let source = resolve_workspace_relative(root, &relative_path)?;
    let thumb_path = match thumb_relative.as_deref() {
        Some(thumb) => {
            media_thumb_relative_path(thumb)?;
            Some(resolve_workspace_relative(root, thumb)?)
        }
        None => None,
    };
    if !source.exists() {
        return Err(app_path_error("notFound", format!("No existe: {}", source.display()), &source));
    }
    let archived = archive_workspace_relative(root, &relative_path)?;
    let thumb_result = match thumb_path {
        Some(path) if path.exists() => archive_workspace_relative(
            root,
            thumb_relative.as_deref().unwrap_or_default(),
        )
        .map(Some),
        _ => Ok(None),
    };
    let archived_thumb = match thumb_result {
        Ok(thumb) => thumb,
        Err(error) => {
            if let Err(rollback_error) = rollback_archived_file(&source, &archived) {
                return Err(app_error_with_cause(
                    "mediaRollbackFailed",
                    "No se pudo archivar el thumbnail ni restaurar el asset principal.",
                    format!("{error}; {rollback_error}"),
                ));
            }
            return Err(error);
        }
    };
    Ok(ArchivedMediaAsset {
        path: normal_absolute(&archived)?,
        thumb: archived_thumb
            .as_deref()
            .map(normal_absolute)
            .transpose()?,
    })
}

fn is_project_root(path: &Path) -> bool {
    path.is_dir()
        && (workspace_has_config(&path)
            || WORKSPACE_FOLDERS
                .iter()
                .any(|folder| path.join(folder).is_dir()))
}

/// Opens a validated NovelRoot project folder in the system file manager.
#[tauri::command]
fn open_project_folder(path: String) -> Result<(), String> {
    let project = PathBuf::from(&path);
    if !is_project_root(&project) {
        return Err(app_error("workspaceInvalid", "La carpeta no es un proyecto de NovelRoot válido."));
    }
    #[cfg(windows)]
    {
        Command::new("explorer")
            .arg(&project)
            .spawn()
            .map_err(|error| app_error_with_cause("explorerFailed", "No se pudo abrir Explorer.", error))?;
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        let _ = project;
        Err(app_error(
            "explorerUnsupported",
            "Abrir el proyecto en el explorador está implementado para Windows.",
        ))
    }
}

fn resolve_default_workspace(candidates: &[PathBuf]) -> Result<String, String> {
    for candidate in candidates {
        if candidate.is_dir() {
            return normal_absolute(candidate);
        }
    }
    Err(app_error(
        "workspaceNotFound",
        "No se encontró un workspace. Definí NOVELROOT_WORKSPACE o creá workspaces/the-midnight-relay.",
    ))
}

/// Resolves the workspace used by the app.
///
/// Priority: `NOVELROOT_WORKSPACE`, then the versioned The Midnight Relay demo across
/// development, portable and release layouts. Personal projects are never auto-discovered.
#[tauri::command]
fn default_workspace() -> Result<String, String> {
    if let Ok(p) = std::env::var("NOVELROOT_WORKSPACE").or_else(|_| std::env::var("NOVELMARK_WORKSPACE")) {
        if Path::new(&p).is_dir() {
            return Ok(p);
        }
    }

    let sample = "the-midnight-relay";
    let mut candidates: Vec<PathBuf> = Vec::new();
    #[cfg(debug_assertions)]
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../workspaces")
            .join(sample),
    );
    candidates.extend([
        PathBuf::from("../workspaces").join(sample),
        PathBuf::from("../../workspaces").join(sample),
    ]);
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("workspaces").join(sample));
            candidates.push(dir.join("../../../workspaces").join(sample));
            candidates.push(dir.join("../../../../workspaces").join(sample));
        }
    }
    resolve_default_workspace(&candidates)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Cleanup(PathBuf);

    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn test_root(label: &str) -> Cleanup {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "novelroot-test-{label}-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Cleanup(path)
    }

    #[test]
    fn errors_expose_stable_codes_without_changing_the_string_ipc_contract() {
        let error = app_error("workspaceInvalid", "Mensaje legado.");
        let payload: serde_json::Value = serde_json::from_str(&error).unwrap();
        assert_eq!(payload["code"], "workspaceInvalid");
        assert_eq!(payload["message"], "Mensaje legado.");
        assert!(error.contains("Mensaje legado."));
    }

    #[test]
    fn missing_reads_use_a_distinct_not_found_code() {
        let root = test_root("missing-read");
        let error = read_text(root.0.join("missing.md").to_string_lossy().into_owned())
            .err()
            .expect("missing file must fail");
        let payload: serde_json::Value = serde_json::from_str(&error).unwrap();
        assert_eq!(payload["code"], "notFound");
        assert_eq!(payload["details"]["path"], root.0.join("missing.md").to_string_lossy().as_ref());
    }

    fn assert_archived_under(path: &Path, workspace: &Path) {
        let resolved = fs::canonicalize(path).unwrap();
        let archive_root = fs::canonicalize(workspace.join("_archivo")).unwrap();
        assert!(
            resolved.starts_with(archive_root),
            "{} no está dentro de {}",
            path.display(),
            workspace.join("_archivo").display()
        );
    }

    fn latest_backup(root: &Path, relative: &str) -> PathBuf {
        let relative = Path::new(relative);
        let directory = root
            .join(".novelroot/backups")
            .join(relative.parent().unwrap_or_else(|| Path::new("")));
        let prefix = format!(
            "{}.",
            relative.file_name().and_then(|name| name.to_str()).unwrap_or("")
        );
        let mut backups: Vec<PathBuf> = fs::read_dir(directory)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with(&prefix) && name.ends_with(".bak"))
            })
            .collect();
        backups.sort();
        backups.pop().unwrap()
    }

    #[test]
    fn create_workspace_builds_the_expected_layout() {
        let root = test_root("create");
        let target = root.0.join("new-workspace");
        let resolved = create_workspace(target.to_string_lossy().into_owned()).unwrap();

        assert_eq!(PathBuf::from(&resolved), target);
        for folder in WORKSPACE_FOLDERS {
            assert!(target.join(folder).is_dir(), "missing folder {folder}");
        }
        assert!(target.join("novelroot.json").is_file());
        assert!(target.join("documents/README.md").is_file());
        assert!(target.join("media/backgrounds").is_dir());
        assert!(target.join("media/characters").is_dir());
        assert!(target.join("media/audio").is_dir());
        assert!(target.join("media/.thumbs").is_dir());
        assert!(target.join("locations").is_dir());
        assert!(!target.join("world").exists());
        assert!(!target.join("production").exists());
        assert_eq!(
            fs::read_to_string(target.join("media/index.json")).unwrap(),
            "{\n  \"v\": 1,\n  \"assets\": []\n}\n"
        );
        let config: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(target.join("novelroot.json")).unwrap())
                .unwrap();
        assert_eq!(config["version"], 1);
        assert_eq!(config["name"], "new-workspace");
    }

    #[test]
    fn open_workspace_accepts_legacy_config() {
        let root = test_root("open-legacy");
        let target = root.0.join("legacy-workspace");
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join(LEGACY_WORKSPACE_CONFIG_FILE), "{}\n").unwrap();
        let resolved = open_workspace(target.to_string_lossy().into_owned()).unwrap();
        assert_eq!(PathBuf::from(&resolved), target);
    }

    #[test]
    fn create_project_uses_the_parent_and_name() {
        let root = test_root("create-project");
        let resolved = create_project(
            root.0.to_string_lossy().into_owned(),
            "Mi Novela".into(),
        )
        .unwrap();
        let target = root.0.join("Mi Novela");
        assert_eq!(PathBuf::from(&resolved), target);
        assert!(target.join("structure").is_dir());
        let config: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(target.join("novelroot.json")).unwrap())
                .unwrap();
        assert_eq!(config["name"], "Mi Novela");
    }

    #[test]
    fn create_project_rejects_path_traversal() {
        let root = test_root("create-project-invalid");
        let error = create_project(root.0.to_string_lossy().into_owned(), "../escape".into())
            .unwrap_err();
        assert!(error.contains("caracteres de ruta"));
        assert!(!root.0.parent().unwrap().join("escape").exists());
    }

    #[test]
    fn project_identity_canonicalizes_existing_paths() {
        let root = test_root("project-identity");
        let first = root.0.join("first");
        let second = root.0.join("second");
        fs::create_dir_all(&first).unwrap();
        fs::create_dir_all(&second).unwrap();

        let identity = project_identity(first.to_string_lossy().into_owned()).unwrap();
        let dotted = project_identity(first.join(".").to_string_lossy().into_owned()).unwrap();
        let other = project_identity(second.to_string_lossy().into_owned()).unwrap();

        assert_eq!(identity, dotted);
        assert_ne!(identity, other);
        assert!(!identity.contains("\\\\?\\"));
    }

    #[test]
    fn default_workspace_uses_only_the_versioned_demo() {
        let root = test_root("default-workspace");
        let midnight = root.0.join("workspaces/the-midnight-relay");
        fs::create_dir_all(&midnight).unwrap();

        assert_eq!(
            PathBuf::from(resolve_default_workspace(&[midnight.clone()]).unwrap()),
            midnight
        );
        fs::remove_dir_all(&midnight).unwrap();
        assert!(resolve_default_workspace(&[midnight, root.0.join("missing")]).is_err());
    }

    #[test]
    fn open_workspace_rejects_an_unrelated_folder() {
        let root = test_root("open-invalid");
        let error = open_workspace(root.0.to_string_lossy().into_owned()).unwrap_err();
        assert!(error.contains("no parece un workspace"));
    }

    #[test]
    fn project_folder_validation_requires_a_workspace() {
        let root = test_root("project-folder");
        let workspace = root.0.join("workspace");
        fs::create_dir_all(workspace.join("structure")).unwrap();
        assert!(is_project_root(&workspace));
        assert!(!is_project_root(&root.0));
    }

    #[test]
    fn save_text_writes_a_backup_and_detects_conflicts() {
        let root = test_root("save");
        let path = root.0.join("scene.md");
        fs::write(&path, "original").unwrap();
        let original_mtime = mtime_ms(&fs::metadata(&path).unwrap());

        let saved = save_text(
            path.to_string_lossy().into_owned(),
            "updated".into(),
            Some(original_mtime),
        )
        .unwrap();
        assert!(matches!(saved, SaveOutcome::Saved { .. }));
        assert_eq!(fs::read_to_string(&path).unwrap(), "updated");
        assert_eq!(fs::read_to_string(latest_backup(&root.0, "scene.md")).unwrap(), "original");

        // The mtime returned to the frontend must make a consecutive own write
        // clean, rather than tripping its own conflict detection.
        let SaveOutcome::Saved { mtime_ms, .. } = saved else {
            panic!("first save should succeed");
        };
        let second = save_text(
            path.to_string_lossy().into_owned(),
            "updated again".into(),
            Some(mtime_ms),
        )
        .unwrap();
        assert!(matches!(second, SaveOutcome::Saved { .. }));
        assert_eq!(fs::read_to_string(&path).unwrap(), "updated again");
        assert_eq!(fs::read_to_string(latest_backup(&root.0, "scene.md")).unwrap(), "updated");

        // Windows can expose two writes in the same millisecond. Wait so the
        // stale expected mtime is deterministically different from the file.
        std::thread::sleep(std::time::Duration::from_millis(20));
        let conflict = save_text(
            path.to_string_lossy().into_owned(),
            "must not write".into(),
            Some(original_mtime),
        )
        .unwrap();
        assert!(matches!(conflict, SaveOutcome::Conflict { .. }));
        assert_eq!(fs::read_to_string(&path).unwrap(), "updated again");
    }

    #[test]
    fn write_new_text_never_overwrites_simultaneous_creation() {
        use std::sync::{Arc, Barrier};

        let root = test_root("create-race");
        let path = root.0.join("scene.md");
        let barrier = Arc::new(Barrier::new(8));
        let successes = std::thread::scope(|scope| {
            let mut handles = Vec::new();
            for index in 0..8 {
                let path = path.clone();
                let barrier = barrier.clone();
                handles.push(scope.spawn(move || {
                    barrier.wait();
                    let result = write_new_text(
                        path.to_string_lossy().into_owned(),
                        format!("writer {index}"),
                    );
                    (index, result)
                }));
            }
            handles
                .into_iter()
                .map(|handle| handle.join().unwrap())
                .filter_map(|(index, result)| match result {
                    Ok(_) => Some(index),
                    Err(_) => None,
                })
                .collect::<Vec<_>>()
        });

        assert_eq!(successes.len(), 1, "only one creator may win");
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            format!("writer {}", successes[0])
        );
    }

    #[test]
    fn save_text_does_not_recreate_an_externally_deleted_file() {
        let root = test_root("save-deleted");
        let path = root.0.join("scene.md");
        fs::write(&path, "original").unwrap();
        let expected = mtime_ms(&fs::metadata(&path).unwrap());
        fs::remove_file(&path).unwrap();

        let outcome = save_text(
            path.to_string_lossy().into_owned(),
            "must not recreate".into(),
            Some(expected),
        )
        .unwrap();

        assert!(matches!(outcome, SaveOutcome::Conflict { current_mtime_ms: 0 }));
        assert!(!path.exists());
    }

    #[test]
    fn save_guard_detects_content_changes_with_a_frozen_mtime() {
        let root = test_root("save-frozen-mtime");
        let path = root.0.join("scene.md");
        let backup = root.0.join("scene.backup");
        fs::write(&path, "original").unwrap();
        fs::copy(&path, &backup).unwrap();
        let original = fs::metadata(&path).unwrap();
        let expected = mtime_ms(&original);

        fs::write(&path, "external").unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(original.modified().unwrap()))
            .unwrap();

        let conflict = expected_file_conflict(&path, expected, Some(&backup))
            .unwrap()
            .expect("changed content must conflict");
        assert!(matches!(conflict, SaveOutcome::Conflict { current_mtime_ms } if current_mtime_ms == expected));
        assert_eq!(fs::read_to_string(&path).unwrap(), "external");
    }

    #[test]
    fn backup_history_is_internal_and_pruned_to_five_versions() {
        let root = test_root("backup-history");
        let workspace = root.0.join("workspace");
        let scene = workspace.join("structure/e1_4.md");
        fs::create_dir_all(scene.parent().unwrap()).unwrap();
        fs::write(workspace.join("novelroot.json"), "{}").unwrap();
        fs::write(&scene, "version 0").unwrap();
        let mut mtime = mtime_ms(&fs::metadata(&scene).unwrap());
        for version in 1..=7 {
            let outcome = save_text(
                scene.to_string_lossy().into_owned(),
                format!("version {version}"),
                Some(mtime),
            )
            .unwrap();
            let SaveOutcome::Saved { mtime_ms, .. } = outcome else {
                panic!("save should succeed");
            };
            mtime = mtime_ms;
        }
        let directory = workspace.join(".novelroot/backups/structure");
        let count = fs::read_dir(directory)
            .unwrap()
            .filter(|entry| {
                entry
                    .as_ref()
                    .ok()
                    .and_then(|entry| entry.file_name().into_string().ok())
                    .is_some_and(|name| name.starts_with("e1_4.md.") && name.ends_with(".bak"))
            })
            .count();
        assert_eq!(count, BACKUP_RETENTION_PER_FILE);
        assert!(!workspace.join("structure/e1_4.md.bak-auto").exists());
    }

    #[test]
    fn append_activity_creates_the_log_without_touching_markdown() {
        let root = test_root("activity");
        let scene = root.0.join("structure/e1_3.md");
        fs::create_dir_all(scene.parent().unwrap()).unwrap();
        fs::write(&scene, "original").unwrap();
        let scene_mtime = mtime_ms(&fs::metadata(&scene).unwrap());
        let workspace = root.0.to_string_lossy().into_owned();
        let relative = "script/e1_3.md";

        append_activity(
            workspace.clone(),
            relative.into(),
            "user".into(),
            "save".into(),
            "2026-11-27T10:30:00-03:00".into(),
            Some(scene_mtime),
        )
        .unwrap();
        append_activity(
            workspace.clone(),
            relative.into(),
            "agent".into(),
            "edit".into(),
            "2026-11-27T10:31:00-03:00".into(),
            Some(scene_mtime + 1),
        )
        .unwrap();

        let log = root.0.join(".novelroot/activity.jsonl");
        let content = fs::read_to_string(&log).unwrap();
        assert_eq!(content.lines().count(), 2);
        assert!(content.contains("\"actor\":\"user\""));
        assert!(content.contains("\"actor\":\"agent\""));
        assert!(content.contains("\"mtime\":"));
        assert_eq!(fs::read_to_string(&scene).unwrap(), "original");
        assert_eq!(mtime_ms(&fs::metadata(&scene).unwrap()), scene_mtime);
        assert_eq!(read_activity(workspace).unwrap().unwrap(), content);
        assert!(!root.0.join("structure/e1_3.md.bak-auto").exists());
    }

    #[test]
    fn append_activity_rejects_paths_outside_the_workspace() {
        let root = test_root("activity-path");
        let workspace = root.0.to_string_lossy().into_owned();
        for invalid in ["../escape.md", "C:/outside.md", "/outside.md", ".novelroot/activity.jsonl"] {
            let error = append_activity(
                workspace.clone(),
                invalid.into(),
                "user".into(),
                "save".into(),
                "2026-11-27T10:30:00Z".into(),
                None,
            )
            .unwrap_err();
            assert!(
                error.contains("ruta") || error.contains("traversal") || error.contains("log"),
                "{invalid}: {error}"
            );
        }
        assert!(!root.0.join(".novelroot/activity.jsonl").exists());
    }

    #[test]
    fn activity_compaction_keeps_the_last_event_per_path() {
        let root = test_root("activity-compact");
        let log = root.0.join("activity.jsonl");
        let lines = [
            r#"{"v":1,"path":"script/a.md","at":"2026-11-27T10:00:00Z","actor":"user","action":"save"}"#,
            r#"{"v":1,"path":"script/b.md","at":"2026-11-27T10:01:00Z","actor":"user","action":"save"}"#,
            r#"{"v":1,"path":"script/a.md","at":"2026-11-27T10:02:00Z","actor":"agent","action":"edit"}"#,
        ];
        fs::write(&log, format!("{}\n", lines.join("\n"))).unwrap();

        assert!(compact_activity_log(&log, 2).unwrap());
        let compacted = fs::read_to_string(&log).unwrap();
        assert_eq!(compacted.lines().count(), 2);
        assert_eq!(compacted.matches("\"path\":\"script/a.md\"").count(), 1);
        assert!(compacted.contains("\"path\":\"script/b.md\""));
        assert!(compacted.contains("\"action\":\"edit\""));
    }

    #[test]
    fn concurrent_activity_appends_survive_compaction() {
        use std::sync::{Arc, Barrier};

        let root = test_root("activity-append-race");
        let log = root.0.join("activity.jsonl");
        let barrier = Arc::new(Barrier::new(8));
        std::thread::scope(|scope| {
            let mut handles = Vec::new();
            for index in 0..8 {
                let log = log.clone();
                let barrier = barrier.clone();
                handles.push(scope.spawn(move || {
                    barrier.wait();
                    let line = serde_json::json!({
                        "v": 1,
                        "path": format!("structure/{index}.md"),
                        "at": "2026-11-29T10:00:00Z",
                        "actor": "agent",
                        "action": "save",
                    })
                    .to_string();
                    append_activity_event(&log, &line, 2)
                }));
            }
            for handle in handles {
                handle.join().unwrap().unwrap();
            }
        });

        let content = fs::read_to_string(&log).unwrap();
        let paths: HashSet<String> = content
            .lines()
            .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap()["path"]
                .as_str()
                .unwrap()
                .to_string())
            .collect();
        assert_eq!(paths.len(), 8);
    }

    #[test]
    fn mcp_session_marker_tracks_app_lifecycle() {
        let root = test_root("mcp-session");
        let workspace = root.0.to_string_lossy().into_owned();
        write_mcp_session(workspace.clone(), true).unwrap();
        let path = root.0.join(".novelroot/mcp-session.json");
        let active: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(active["v"], 1);
        assert_eq!(active["active"], true);
        assert_eq!(active["pid"], std::process::id());
        assert!(active["at"].as_u64().is_some());

        write_mcp_session(workspace, false).unwrap();
        let inactive: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(inactive["active"], false);
        assert!(!root.0.join(".novelroot/mcp-session.json.bak-auto").exists());
    }

    #[test]
    fn mcp_sidecar_resolution_uses_the_first_existing_candidate() {
        let root = test_root("mcp-sidecar");
        let missing = root.0.join("missing.exe");
        let sidecar = root.0.join(MCP_SIDECAR);
        fs::write(&sidecar, b"mcp").unwrap();

        let resolved = existing_mcp_sidecar(vec![missing, sidecar.clone()]).unwrap();
        assert_eq!(resolved, sidecar);
        assert!(existing_mcp_sidecar(vec![root.0.join("other.exe")])
            .unwrap_err()
            .contains("No se encontró"));
    }

    #[test]
    fn bundled_mcp_sidecar_checks_a_workspace() {
        let root = test_root("mcp-check");
        let workspace = root.0.join("workspace");
        fs::create_dir_all(workspace.join("structure")).unwrap();
        fs::write(workspace.join("novelroot.json"), "{\"name\":\"MCP test\"}").unwrap();
        let sidecar = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../mcp/dist")
            .join(MCP_SIDECAR);

        let runtime = check_mcp(&sidecar, &workspace).unwrap();
        assert_eq!(runtime.version, "0.1.0-alpha.7");
        assert_eq!(PathBuf::from(&runtime.workspace), workspace);
        assert!(PathBuf::from(&runtime.command).ends_with(MCP_SIDECAR));
    }

    #[test]
    fn archive_file_keeps_the_workspace_relative_path() {
        let root = test_root("archive");
        let workspace = root.0.join("workspace");
        let source = workspace.join("structure/scene.md");
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::write(&source, "scene").unwrap();

        let destination = archive_file(
            source.to_string_lossy().into_owned(),
            workspace.to_string_lossy().into_owned(),
        )
        .unwrap();
        let destination = PathBuf::from(destination);
        assert!(!source.exists());
        assert_archived_under(&destination, &workspace);
        assert!(destination.ends_with(Path::new("structure/scene.md")));
        assert_eq!(fs::read_to_string(destination).unwrap(), "scene");
    }

    #[test]
    fn archive_file_rejects_external_source_without_moving_it() {
        let root = test_root("archive-external");
        let workspace = root.0.join("workspace");
        let outside = root.0.join("outside.md");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(&outside, "user file").unwrap();

        let error = archive_file(
            outside.to_string_lossy().into_owned(),
            workspace.to_string_lossy().into_owned(),
        )
        .unwrap_err();

        assert!(error.contains("pathOutsideWorkspace"));
        assert_eq!(fs::read_to_string(&outside).unwrap(), "user file");
        assert!(!workspace.join("_archivo").exists());
    }

    #[test]
    fn archive_file_rejects_source_and_existing_archive_trees() {
        let root = test_root("archive-forbidden");
        let workspace = root.0.join("workspace");
        for relative in ["source/legacy.md", "_archivo/1/structure/old.md"] {
            let source = workspace.join(relative);
            fs::create_dir_all(source.parent().unwrap()).unwrap();
            fs::write(&source, "keep").unwrap();
            assert!(archive_file(
                source.to_string_lossy().into_owned(),
                workspace.to_string_lossy().into_owned(),
            )
            .is_err());
            assert_eq!(fs::read_to_string(&source).unwrap(), "keep");
        }
    }

    #[test]
    #[cfg(windows)]
    fn archive_file_rejects_junction_escape_and_accepts_workspace_alias() {
        let root = test_root("archive-junction");
        let workspace = root.0.join("workspace");
        let outside = root.0.join("outside");
        let alias = root.0.join("workspace-alias");
        fs::create_dir_all(workspace.join("structure")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("external.md"), "external").unwrap();
        fs::write(workspace.join("structure/scene.md"), "scene").unwrap();
        for (link, target) in [
            (workspace.join("structure/escape"), outside.clone()),
            (alias.clone(), workspace.clone()),
        ] {
            let command = format!(
                "New-Item -ItemType Junction -Path '{}' -Target '{}' | Out-Null",
                link.display(),
                target.display()
            );
            let output = Command::new("powershell")
                .args(["-NoProfile", "-Command", &command])
                .output()
                .unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        }

        assert!(archive_file(
            workspace.join("structure/escape/external.md").to_string_lossy().into_owned(),
            workspace.to_string_lossy().into_owned(),
        )
        .is_err());
        assert_eq!(fs::read_to_string(outside.join("external.md")).unwrap(), "external");

        let destination = archive_file(
            alias.join("structure/scene.md").to_string_lossy().into_owned(),
            alias.to_string_lossy().into_owned(),
        )
        .unwrap();
        let destination = PathBuf::from(destination);
        assert_archived_under(&destination, &workspace);
        assert!(!workspace.join("structure/scene.md").exists());
        assert_eq!(fs::read_to_string(destination).unwrap(), "scene");
    }

    #[test]
    fn list_dir_hides_backups_and_temporary_files() {
        let root = test_root("list");
        fs::write(root.0.join("scene.md"), "scene").unwrap();
        fs::write(root.0.join("scene.md.bak-auto"), "backup").unwrap();
        fs::write(root.0.join(".scene.md.tmp-123"), "temp").unwrap();

        let entries = list_dir(root.0.to_string_lossy().into_owned()).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "scene.md");
    }

    #[test]
    fn media_import_is_atomic_refuses_collisions_and_requires_mtime_for_replacement() {
        let root = test_root("media-import");
        let workspace = root.0.to_string_lossy().into_owned();
        fs::create_dir_all(root.0.join("media/backgrounds")).unwrap();
        let relative = "media/backgrounds/bg_test_room.png";

        let imported = import_media_asset(
            workspace.clone(),
            relative.into(),
            STANDARD.encode(b"old-image"),
            false,
            None,
        )
        .unwrap();
        assert_eq!(imported.path, relative);
        assert_eq!(imported.mime, "image/png");
        assert_eq!(fs::read(root.0.join(relative)).unwrap(), b"old-image");
        assert!(!root.0.join(format!("{relative}.bak-auto")).exists());

        let collision = import_media_asset(
            workspace.clone(),
            relative.into(),
            STANDARD.encode(b"must-not-overwrite"),
            false,
            None,
        )
        .unwrap_err();
        assert!(collision.contains("ya existe"));
        assert_eq!(fs::read(root.0.join(relative)).unwrap(), b"old-image");

        let missing_mtime = import_media_asset(
            workspace.clone(),
            relative.into(),
            STANDARD.encode(b"new-image"),
            true,
            None,
        )
        .unwrap_err();
        assert!(missing_mtime.contains("mtime"));

        let replacement = import_media_asset(
            workspace.clone(),
            relative.into(),
            STANDARD.encode(b"new-image"),
            true,
            Some(imported.mtime_ms),
        )
        .unwrap();
        assert_eq!(fs::read(root.0.join(relative)).unwrap(), b"new-image");
        assert_eq!(
            fs::read(latest_backup(&root.0, relative)).unwrap(),
            b"old-image"
        );
        assert_eq!(replacement.size, b"new-image".len() as u64);
    }

    #[test]
    fn media_read_rejects_an_external_file_above_the_size_limit() {
        let root = test_root("media-read-limit");
        let workspace = root.0.to_string_lossy().into_owned();
        fs::create_dir_all(root.0.join("media/backgrounds")).unwrap();
        let relative = "media/backgrounds/bg_huge.png";
        fs::write(root.0.join(relative), vec![0_u8; MAX_ASSET_SIZE + 1]).unwrap();

        let error = read_media_asset(workspace, relative.into())
            .err()
            .expect("oversized Media read must fail");

        assert!(error.contains("mediaTooLarge"));
        assert_eq!(fs::metadata(root.0.join(relative)).unwrap().len(), (MAX_ASSET_SIZE + 1) as u64);
    }

    #[test]
    fn media_audio_and_thumbnails_use_binary_commands() {
        let root = test_root("media-preview");
        let workspace = root.0.to_string_lossy().into_owned();
        fs::create_dir_all(root.0.join("media/audio")).unwrap();
        fs::create_dir_all(root.0.join("media/.thumbs")).unwrap();
        let audio_path = "media/audio/mus_lluvia_loop.ogg";
        let thumb_path = "media/.thumbs/bg_test_room.jpg";

        let audio = import_media_asset(
            workspace.clone(),
            audio_path.into(),
            STANDARD.encode(b"audio-bytes"),
            false,
            None,
        )
        .unwrap();
        assert_eq!(audio.mime, "audio/ogg");
        let read = read_media_asset(workspace.clone(), audio_path.into()).unwrap();
        assert_eq!(read.data_base64, STANDARD.encode(b"audio-bytes"));
        assert_eq!(read.mime, "audio/ogg");

        let thumb = write_media_thumbnail(
            workspace.clone(),
            thumb_path.into(),
            STANDARD.encode(b"jpeg-bytes"),
        )
        .unwrap();
        assert_eq!(thumb.mime, "image/jpeg");
        assert_eq!(fs::read(root.0.join(thumb_path)).unwrap(), b"jpeg-bytes");
        assert!(read_media_asset(workspace, thumb_path.into()).is_ok());
    }

    #[test]
    fn media_commands_reject_external_traversal_absolute_and_source_paths() {
        let root = test_root("media-unsafe");
        let workspace = root.0.join("workspace");
        fs::create_dir_all(workspace.join("media/backgrounds")).unwrap();
        let workspace_text = workspace.to_string_lossy().into_owned();
        for invalid in [
            "../outside.png".to_string(),
            "media/backgrounds/../../outside.png".to_string(),
            "media\\backgrounds\\..\\outside.png".to_string(),
            workspace.join("outside.png").to_string_lossy().into_owned(),
            "source/secret.png".to_string(),
        ] {
            assert!(verify_workspace_path(workspace_text.clone(), invalid.clone()).is_err());
            assert!(import_media_asset(
                workspace_text.clone(),
                invalid,
                STANDARD.encode(b"image"),
                false,
                None,
            )
            .is_err());
        }
        assert!(!workspace.join("outside.png").exists());
        assert!(!root.0.join("outside.png").exists());
        assert!(read_media_asset(
            workspace_text.clone(),
            "production/characters/example/example-profile.png".into(),
        )
        .is_err());
        assert!(archive_media_asset(
            workspace_text,
            "production/characters/example/example-profile.png".into(),
            None,
        )
        .is_err());
    }

    #[test]
    fn media_path_rejects_a_symlink_or_junction_escaping_the_workspace() {
        let root = test_root("media-symlink");
        let workspace = root.0.join("workspace");
        let outside = root.0.join("outside");
        fs::create_dir_all(workspace.join("media/backgrounds")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let link = workspace.join("media/backgrounds/escape");

        #[cfg(windows)]
        {
            let command = format!(
                "New-Item -ItemType Junction -Path '{}' -Target '{}' | Out-Null",
                link.display(),
                outside.display()
            );
            let output = Command::new("powershell")
                .args(["-NoProfile", "-Command", &command])
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, &link).unwrap();
        }

        let error = verify_workspace_path(
            workspace.to_string_lossy().into_owned(),
            "media/backgrounds/escape/escape.png".into(),
        )
        .unwrap_err();
        assert!(error.contains("fuera del workspace"));
        assert!(!outside.join("escape.png").exists());
    }

    #[test]
    fn media_archive_rollback_restores_without_overwriting_an_external_file() {
        let root = test_root("media-archive-rollback");
        let source = root.0.join("media/backgrounds/bg_casa.png");
        let archived = root.0.join("_archivo/1/media/backgrounds/bg_casa.png");
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::create_dir_all(archived.parent().unwrap()).unwrap();
        fs::write(&archived, b"original").unwrap();

        rollback_archived_file(&source, &archived).unwrap();
        assert_eq!(fs::read(&source).unwrap(), b"original");
        assert!(!archived.exists());

        fs::write(&archived, b"archived-again").unwrap();
        fs::write(&source, b"external").unwrap();
        assert!(rollback_archived_file(&source, &archived).is_err());
        assert_eq!(fs::read(&source).unwrap(), b"external");
        assert_eq!(fs::read(&archived).unwrap(), b"archived-again");
    }

    #[test]
    fn media_archive_moves_file_and_thumbnail_without_deleting_them() {
        let root = test_root("media-archive");
        let workspace = root.0.to_string_lossy().into_owned();
        fs::create_dir_all(root.0.join("media/backgrounds")).unwrap();
        fs::create_dir_all(root.0.join("media/.thumbs")).unwrap();
        let relative = "media/backgrounds/bg_test_room.png";
        let thumb = "media/.thumbs/bg_test_room.jpg";
        fs::write(root.0.join(relative), b"image").unwrap();
        fs::write(root.0.join(thumb), b"thumb").unwrap();

        let archived = archive_media_asset(
            workspace,
            relative.into(),
            Some(thumb.into()),
        )
        .unwrap();
        assert!(!root.0.join(relative).exists());
        assert!(!root.0.join(thumb).exists());
        assert_eq!(fs::read(Path::new(&archived.path)).unwrap(), b"image");
        let archived_thumb = archived.thumb.unwrap();
        assert_eq!(fs::read(Path::new(&archived_thumb)).unwrap(), b"thumb");
        assert_archived_under(Path::new(&archived.path), &root.0);
    }

}

const MCP_SIDECAR: &str = "novelroot-mcp.exe";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct McpRuntime {
    command: String,
    workspace: String,
    version: String,
}

fn mcp_sidecar_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(explicit) = std::env::var("NOVELROOT_MCP_PATH").or_else(|_| std::env::var("NOVELMARK_MCP_PATH")) {
        candidates.push(PathBuf::from(explicit));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join(MCP_SIDECAR));
        }
    }
    #[cfg(debug_assertions)]
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../mcp/dist")
            .join(MCP_SIDECAR),
    );
    candidates
}

fn existing_mcp_sidecar(candidates: Vec<PathBuf>) -> Result<PathBuf, String> {
    for candidate in candidates {
        if candidate.is_file() {
            return normal_absolute(&candidate).map(PathBuf::from);
        }
    }
    Err(app_error(
        "mcpSidecarMissing",
        "No se encontró el ejecutable MCP incluido con NovelRoot. Recompilá la app con el sidecar.",
    ))
}

fn check_mcp(sidecar: &Path, workspace: &Path) -> Result<McpRuntime, String> {
    let output = Command::new(sidecar)
        .arg("--check")
        .env("NOVELROOT_WORKSPACE", workspace)
        .output()
        .map_err(|error| app_error_with_cause("mcpStartFailed", "No se pudo iniciar el MCP.", error))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(app_error_with_cause(
            "mcpStartFailed",
            "El MCP no pudo iniciarse.",
            if stderr.trim().is_empty() {
                "El proceso terminó con un error.".to_string()
            } else {
                stderr.trim().to_string()
            },
        ));
    }
    let check: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|error| app_error_with_cause("mcpResponseInvalid", "El MCP devolvió una respuesta inválida.", error))?;
    if check["ready"] != true {
        return Err(app_error("mcpNotReady", "El MCP no confirmó que está listo."));
    }
    Ok(McpRuntime {
        command: normal_absolute(sidecar)?,
        workspace: normal_absolute(workspace)?,
        version: check["version"].as_str().unwrap_or("0.1.0-alpha.7").to_string(),
    })
}

/// Verifica el sidecar empaquetado y devuelve el comando listo para el cliente MCP.
#[tauri::command]
async fn inspect_mcp(workspace: String) -> Result<McpRuntime, String> {
    let root = PathBuf::from(open_workspace(workspace)?);
    let sidecar = existing_mcp_sidecar(mcp_sidecar_candidates())?;
    check_mcp(&sidecar, &root)
}

#[tauri::command]
fn copy_to_clipboard(text: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let mut child = Command::new("clip")
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|error| app_error_with_cause("clipboardFailed", "No se pudo abrir el portapapeles.", error))?;
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| app_error("clipboardFailed", "No se pudo escribir en el portapapeles."))?;
        stdin
            .write_all(text.as_bytes())
            .map_err(|error| app_error_with_cause("clipboardFailed", "No se pudo copiar el prompt.", error))?;
        drop(stdin);
        // Do not wait for clip.exe: on this machine a child process can take
        // seconds to exit, and the clipboard text is already written.
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = text;
        Err(app_error(
            "clipboardFailed",
            "Copiar el prompt está implementado para Windows.",
        ))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // One window per user: a second launch focuses the one already open.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }));
    builder
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_text,
            file_mtime,
            append_activity,
            read_activity,
            write_mcp_session,
            project_identity,
            save_text,
            save_binary,
            read_binary,
            write_new_text,
            write_new_binary,
            archive_file,
            delete_file,
            list_dir,
            open_workspace,
            open_project_folder,
            create_workspace,
            create_project,
            verify_workspace_path,
            import_media_asset,
            write_media_thumbnail,
            read_media_asset,
            archive_media_asset,
            inspect_mcp,
            copy_to_clipboard,
            default_workspace,
            sync_ftp::sync_config_load,
            sync_ftp::sync_config_save,
            sync_ftp::sync_secret_set,
            sync_ftp::sync_secret_has,
            sync_ftp::sync_secret_delete,
            sync_ftp::sync_secret_import_netrc,
            sync_ftp::sync_ftp_open,
            sync_ftp::sync_ftp_close,
            sync_ftp::sync_ftp_probe,
            sync_ftp::sync_ftp_stat,
            sync_ftp::sync_ftp_read,
            sync_ftp::sync_ftp_write,
            sync_ftp::sync_ftp_remove,
            sync_ftp::sync_ftp_rename,
            sync_ftp::sync_ftp_mkdir,
            sync_ftp::sync_ftp_list,
            tts::tts_config_load,
            tts::tts_config_save,
            tts::tts_status,
            tts::tts_voices,
            tts::tts_preview,
            tts::tts_generate_scene,
            tts::tts_scene_index,
            tts::tts_read_scene,
            tts::tts_scene_matches,
            tts::tts_export_audio,
            tts::tts_clear_audio,
            update::install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

