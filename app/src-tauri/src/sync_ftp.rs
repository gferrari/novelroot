use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::net::ToSocketAddrs;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::Duration;
use suppaftp::native_tls::TlsConnector;
use suppaftp::{FtpStream, NativeTlsConnector, NativeTlsFtpStream};

const SERVICE: &str = "dev.gferrari.novelroot.sync";
const CONFIG_FILE: &str = "sync.json";
const META_DIR: &str = ".novelroot";
const LEGACY_META_DIR: &str = ".novelmark";
const STAGING: &str = "_novelroot_sync/staging";

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FtpRemoteConfig {
    #[serde(default = "default_kind")]
    pub kind: String,
    #[serde(default)]
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default)]
    pub user: String,
    #[serde(default)]
    pub root: String,
    #[serde(default = "default_secure")]
    pub secure: String,
    #[serde(default)]
    pub secret_ref: String,
    /// Password kept in the project file when the OS keychain is unavailable.
    /// `.novelroot` is excluded from sync, so it never leaves the machine.
    #[serde(default)]
    pub password: String,
    #[serde(default = "default_timeout")]
    pub timeout_ms: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncConfigFile {
    #[serde(default = "default_version")]
    pub v: u32,
    #[serde(default)]
    pub workspace_id: String,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub remote: FtpRemoteConfig,
    #[serde(default)]
    pub last_sync_at: Option<String>,
    /// Optional audio converter (ffmpeg) used to compress voice audio before sync.
    #[serde(default)]
    pub converter_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeCheck {
    pub name: String,
    pub ok: bool,
    pub detail: String,
}

fn default_kind() -> String {
    "ftp".into()
}
fn default_port() -> u16 {
    21
}
fn default_secure() -> String {
    "none".into()
}
fn default_timeout() -> u64 {
    20_000
}
fn default_version() -> u32 {
    1
}
fn default_enabled() -> bool {
    true
}

impl Default for FtpRemoteConfig {
    fn default() -> Self {
        Self {
            kind: default_kind(),
            host: String::new(),
            port: default_port(),
            user: String::new(),
            root: String::new(),
            secure: default_secure(),
            secret_ref: String::new(),
            password: String::new(),
            timeout_ms: default_timeout(),
        }
    }
}

impl Default for SyncConfigFile {
    fn default() -> Self {
        Self {
            v: default_version(),
            workspace_id: String::new(),
            enabled: true,
            remote: FtpRemoteConfig::default(),
            last_sync_at: None,
            converter_path: String::new(),
        }
    }
}

fn meta_dir(workspace: &Path) -> PathBuf {
    if workspace.join(META_DIR).is_dir() || !workspace.join(LEGACY_META_DIR).is_dir() {
        workspace.join(META_DIR)
    } else {
        workspace.join(LEGACY_META_DIR)
    }
}

fn config_path(workspace: &Path) -> PathBuf {
    meta_dir(workspace).join(CONFIG_FILE)
}

pub const BASE_FOLDER_MISSING: &str =
    "La carpeta base no existe en el servidor. Revisá la ruta.";

/// Where the configured root points once FTP login has landed in the
/// account's home directory. A path without a leading slash stays relative
/// to that home (`_novelroot/x` under e.g. `public_html/`); a leading slash
/// is absolute from the server root and must already exist.
#[derive(Debug, Clone, PartialEq, Eq)]
enum RootTarget {
    Home,
    Relative(String),
    Absolute(String),
}

fn resolve_root(root: &str) -> RootTarget {
    let value = root.trim().replace('\\', "/");
    let absolute = value.starts_with('/');
    let mut segments: Vec<&str> = Vec::new();
    for segment in value.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                if matches!(segments.last(), Some(last) if *last != "..") {
                    segments.pop();
                } else if !absolute {
                    segments.push("..");
                }
            }
            other => segments.push(other),
        }
    }
    if segments.is_empty() {
        RootTarget::Home
    } else if absolute {
        RootTarget::Absolute(format!("/{}", segments.join("/")))
    } else {
        RootTarget::Relative(segments.join("/"))
    }
}

/// Test-CWDs into the base folder so a sync never silently runs in the login
/// home or the server root. Relative roots are created under the login home
/// on first use (the app manages its folder); absolute roots are validated
/// as-is and rejected with a clear message when missing.
fn enter_base_folder(ftp: &mut impl FtpOps, root: &RootTarget) -> Result<(), String> {
    match root {
        RootTarget::Home => Ok(()),
        RootTarget::Absolute(path) => ftp
            .x_cd(path)
            .map_err(|_| BASE_FOLDER_MISSING.to_string()),
        RootTarget::Relative(path) => {
            if ftp.x_cd(path).is_ok() {
                return Ok(());
            }
            ensure_dirs(ftp, path)?;
            ftp.x_cd(path)
                .map_err(|_| BASE_FOLDER_MISSING.to_string())
        }
    }
}

fn normalize_path(path: &str) -> String {
    path.replace('\\', "/").trim_matches('/').to_string()
}

/// Older builds auto-generated the remote root as `/_novelroot/<slug>` and
/// created that folder under the login home, so the saved absolute form
/// pointed at the wrong place on servers whose root is not the home. Only
/// that exact app-generated shape is migrated to the relative form; any
/// other absolute path stays untouched and is validated as-is on connect.
fn normalize_legacy_automatic_root(root: &str) -> String {
    let trimmed = root.trim().replace('\\', "/");
    let trimmed = trimmed.trim_end_matches('/');
    let Some(slug) = trimmed.strip_prefix("/_novelroot/") else {
        return root.to_string();
    };
    if slug.is_empty() || slug.contains('/') || slug == ".." {
        return root.to_string();
    }
    format!("_novelroot/{slug}")
}

fn default_config(_workspace: &Path) -> SyncConfigFile {
    let id = uuid::Uuid::new_v4().to_string();
    SyncConfigFile {
        v: 1,
        workspace_id: id.clone(),
        enabled: true,
        remote: FtpRemoteConfig {
            secret_ref: format!("sync:{id}"),
            ..Default::default()
        },
        last_sync_at: None,
        converter_path: String::new(),
    }
}

fn read_config(workspace: &Path) -> Result<SyncConfigFile, String> {
    let path = config_path(workspace);
    if !path.is_file() {
        return Ok(default_config(workspace));
    }
    let raw = std::fs::read_to_string(&path).map_err(|error| format!("No se pudo leer sync.json: {error}"))?;
    let mut config: SyncConfigFile = serde_json::from_str(&raw).map_err(|error| {
        format!("La configuración de sync no es JSON válido: {error}")
    })?;
    if config.workspace_id.is_empty() {
        config.workspace_id = uuid::Uuid::new_v4().to_string();
    }
    if config.remote.secret_ref.is_empty() {
        config.remote.secret_ref = format!("sync:{}", config.workspace_id);
    }
    if config.remote.port == 0 {
        config.remote.port = 21;
    }
    config.remote.root = normalize_legacy_automatic_root(&config.remote.root);
    Ok(config)
}

fn write_config(workspace: &Path, mut config: SyncConfigFile) -> Result<SyncConfigFile, String> {
    if config.workspace_id.trim().is_empty() {
        config.workspace_id = uuid::Uuid::new_v4().to_string();
    }
    if config.remote.secret_ref.trim().is_empty() {
        config.remote.secret_ref = format!("sync:{}", config.workspace_id);
    }
    if config.remote.port == 0 {
        config.remote.port = 21;
    }
    config.remote.root = normalize_legacy_automatic_root(&config.remote.root);
    config.v = 1;
    let dir = meta_dir(workspace);
    std::fs::create_dir_all(&dir).map_err(|error| format!("No se pudo crear .novelroot: {error}"))?;
    let path = dir.join(CONFIG_FILE);
    let text = serde_json::to_string_pretty(&config)
        .map_err(|error| format!("No se pudo serializar sync.json: {error}"))?;
    let temp = dir.join(format!(".sync.json.tmp-{}", std::process::id()));
    std::fs::write(&temp, format!("{text}\n")).map_err(|error| format!("No se pudo escribir sync.json: {error}"))?;
    std::fs::rename(&temp, &path).map_err(|error| {
        let _ = std::fs::remove_file(&temp);
        format!("No se pudo guardar sync.json: {error}")
    })?;
    Ok(config)
}

#[tauri::command]
pub fn sync_config_load(workspace: String) -> Result<SyncConfigFile, String> {
    read_config(&PathBuf::from(workspace))
}

#[tauri::command]
pub fn sync_config_save(workspace: String, config: SyncConfigFile) -> Result<SyncConfigFile, String> {
    write_config(&PathBuf::from(workspace), config)
}

#[tauri::command]
pub fn sync_secret_set(key: String, value: String) -> Result<(), String> {
    let entry = keyring::Entry::new(SERVICE, &key).map_err(|error| format!("Llavero: {error}"))?;
    entry.set_password(&value).map_err(|error| format!("No se pudo guardar la contraseña: {error}"))
}

#[tauri::command]
pub fn sync_secret_has(key: String, host: Option<String>) -> Result<bool, String> {
    let entry = keyring::Entry::new(SERVICE, &key).map_err(|error| format!("Llavero: {error}"))?;
    if entry.get_password().is_ok() {
        return Ok(true);
    }
    if let Some(host) = host {
        if read_netrc_password(&host)?.is_some() {
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command]
pub fn sync_secret_delete(key: String) -> Result<(), String> {
    let entry = keyring::Entry::new(SERVICE, &key).map_err(|error| format!("Llavero: {error}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("No se pudo borrar la contraseña: {error}")),
    }
}

fn read_netrc_password(host: &str) -> Result<Option<String>, String> {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map_err(|_| "No se pudo encontrar la carpeta del usuario.".to_string())?;
    let candidates = [
        PathBuf::from(&home).join(".config").join("nuro").join("netrc.gferrari"),
        PathBuf::from(&home).join(".netrc"),
        PathBuf::from(&home).join("_netrc"),
    ];
    let mut fallback: Option<String> = None;
    for path in candidates {
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        for line in text.lines() {
            let tokens: Vec<&str> = line.split_whitespace().collect();
            let mut machine = "";
            let mut password = "";
            let mut index = 0;
            while index + 1 < tokens.len() {
                match tokens[index] {
                    "machine" => machine = tokens[index + 1],
                    "password" => password = tokens[index + 1],
                    _ => {}
                }
                index += 2;
            }
            if password.is_empty() {
                continue;
            }
            if !host.is_empty() && machine == host {
                return Ok(Some(password.to_string()));
            }
            if fallback.is_none() {
                fallback = Some(password.to_string());
            }
        }
    }
    Ok(fallback)
}

#[tauri::command]
pub fn sync_secret_import_netrc(key: String, host: String) -> Result<bool, String> {
    let Some(password) = read_netrc_password(&host)? else {
        return Ok(false);
    };
    let entry = keyring::Entry::new(SERVICE, &key).map_err(|error| format!("Llavero: {error}"))?;
    entry
        .set_password(&password)
        .map_err(|error| format!("No se pudo guardar la contraseña: {error}"))?;
    Ok(true)
}

fn password_for(config: &FtpRemoteConfig) -> Result<String, String> {
    if let Ok(entry) = keyring::Entry::new(SERVICE, &config.secret_ref) {
        if let Ok(password) = entry.get_password() {
            return Ok(password);
        }
    }
    if !config.password.is_empty() {
        return Ok(config.password.clone());
    }
    if let Some(password) = read_netrc_password(&config.host)? {
        return Ok(password);
    }
    Err(format!(
        "No hay contraseña guardada para {} y tampoco encontré el host {} en el netrc.",
        config.secret_ref, config.host
    ))
}

enum Inner {
    Plain(FtpStream),
    Secure(NativeTlsFtpStream),
}

struct Session {
    inner: Inner,
}

macro_rules! with_inner {
    ($inner:expr, $ftp:ident, $body:block) => {
        match &mut $inner {
            Inner::Plain($ftp) => $body,
            Inner::Secure($ftp) => $body,
        }
    };
}

macro_rules! with_ftp {
    ($session:expr, $ftp:ident, $body:block) => {
        match &mut $session.inner {
            Inner::Plain($ftp) => $body,
            Inner::Secure($ftp) => $body,
        }
    };
}

fn connect(config: &FtpRemoteConfig) -> Result<Inner, String> {
    let address = (config.host.as_str(), config.port)
        .to_socket_addrs()
        .map_err(|error| format!("No se pudo resolver {}: {error}", config.host))?
        .next()
        .ok_or_else(|| format!("No se pudo resolver {}.", config.host))?;
    let timeout = Duration::from_millis(config.timeout_ms.max(10_000));
    let password = password_for(config)?;
    let root = resolve_root(&config.root);

    let mut inner = match config.secure.as_str() {
        "implicit" => {
            let connector = NativeTlsConnector::from(
                TlsConnector::builder()
                    .build()
                    .map_err(|error| format!("TLS: {error}"))?,
            );
            Inner::Secure(
                NativeTlsFtpStream::connect_secure_implicit(address, connector, &config.host)
                    .map_err(|error| format!("Conexión FTPS implícita: {error}"))?,
            )
        }
        _ => {
            let plain = FtpStream::connect_timeout(address, timeout)
                .map_err(|error| format!("Conexión FTP: {error}"))?;
            if config.secure == "explicit" {
                let connector = NativeTlsConnector::from(
                    TlsConnector::builder()
                        .build()
                        .map_err(|error| format!("TLS: {error}"))?,
                );
                let secure = NativeTlsFtpStream::connect_timeout(address, timeout)
                    .map_err(|error| format!("Conexión FTP: {error}"))?;
                Inner::Secure(
                    secure
                        .into_secure(connector, &config.host)
                        .map_err(|error| format!("FTPS explícito: {error}"))?,
                )
            } else {
                Inner::Plain(plain)
            }
        }
    };

    with_inner!(inner, ftp, {
        ftp.x_login(&config.user, &password)
            .map_err(|error| format!("Usuario o contraseña FTP incorrectos: {error}"))?;
        let _ = ftp.x_transfer_type(suppaftp::types::FileType::Binary);
        ftp.x_set_mode(suppaftp::Mode::Passive);
        enter_base_folder(ftp, &root)?;
    });

    Ok(inner)
}

fn ensure_dirs(ftp: &mut impl FtpOps, path: &str) -> Result<(), String> {
    let mut current = String::new();
    for segment in path.split('/').filter(|segment| !segment.is_empty()) {
        current = if current.is_empty() {
            segment.to_string()
        } else {
            format!("{current}/{segment}")
        };
        let _ = ftp.x_mkdir(&current);
    }
    Ok(())
}

fn ensure_parent(ftp: &mut impl FtpOps, path: &str) {
    if let Some((parent, _)) = path.rsplit_once('/') {
        let _ = ensure_dirs(ftp, parent);
    }
}

trait FtpOps {
    fn x_cd(&mut self, path: &str) -> Result<(), String>;
    fn x_login(&mut self, user: &str, password: &str) -> Result<(), String>;
    fn x_mkdir(&mut self, path: &str) -> Result<(), String>;
    fn x_size(&mut self, path: &str) -> Result<u64, String>;
    fn x_mdtm(&mut self, path: &str) -> Result<u64, String>;
    fn x_retr(&mut self, path: &str) -> Result<Vec<u8>, String>;
    fn x_put(&mut self, path: &str, data: &[u8]) -> Result<u64, String>;
    fn x_rename(&mut self, from: &str, to: &str) -> Result<(), String>;
    fn x_remove(&mut self, path: &str) -> Result<(), String>;
    fn x_mlsd(&mut self, path: Option<&str>) -> Result<Vec<String>, String>;
    fn x_list(&mut self, path: Option<&str>) -> Result<Vec<String>, String>;
    fn x_transfer_type(&mut self, kind: suppaftp::types::FileType) -> Result<(), String>;
    fn x_set_mode(&mut self, mode: suppaftp::Mode);
}

macro_rules! impl_ftp_ops {
    ($type:ty) => {
        impl FtpOps for $type {
            fn x_cd(&mut self, path: &str) -> Result<(), String> {
                suppaftp::ImplFtpStream::cwd(self, path).map_err(|error| error.to_string())
            }
            fn x_login(&mut self, user: &str, password: &str) -> Result<(), String> {
                suppaftp::ImplFtpStream::login(self, user, password).map_err(|error| error.to_string())
            }
            fn x_mkdir(&mut self, path: &str) -> Result<(), String> {
                suppaftp::ImplFtpStream::mkdir(self, path).map_err(|error| error.to_string())
            }
            fn x_size(&mut self, path: &str) -> Result<u64, String> {
                suppaftp::ImplFtpStream::size(self, path)
                    .map(|value| value as u64)
                    .map_err(|error| error.to_string())
            }
            fn x_mdtm(&mut self, path: &str) -> Result<u64, String> {
                suppaftp::ImplFtpStream::mdtm(self, path)
                    .map(|value| value.and_utc().timestamp_millis() as u64)
                    .map_err(|error| error.to_string())
            }
            fn x_retr(&mut self, path: &str) -> Result<Vec<u8>, String> {
                suppaftp::ImplFtpStream::retr_as_buffer(self, path)
                    .map(|cursor| cursor.into_inner())
                    .map_err(|error| error.to_string())
            }
            fn x_put(&mut self, path: &str, data: &[u8]) -> Result<u64, String> {
                suppaftp::ImplFtpStream::put_file(self, path, &mut Cursor::new(data))
                    .map_err(|error| error.to_string())
            }
            fn x_rename(&mut self, from: &str, to: &str) -> Result<(), String> {
                suppaftp::ImplFtpStream::rename(self, from, to).map_err(|error| error.to_string())
            }
            fn x_remove(&mut self, path: &str) -> Result<(), String> {
                suppaftp::ImplFtpStream::rm(self, path).map_err(|error| error.to_string())
            }
            fn x_mlsd(&mut self, path: Option<&str>) -> Result<Vec<String>, String> {
                suppaftp::ImplFtpStream::mlsd(self, path).map_err(|error| error.to_string())
            }
            fn x_list(&mut self, path: Option<&str>) -> Result<Vec<String>, String> {
                suppaftp::ImplFtpStream::list(self, path).map_err(|error| error.to_string())
            }
            fn x_transfer_type(&mut self, kind: suppaftp::types::FileType) -> Result<(), String> {
                suppaftp::ImplFtpStream::transfer_type(self, kind).map_err(|error| error.to_string())
            }
            fn x_set_mode(&mut self, mode: suppaftp::Mode) {
                suppaftp::ImplFtpStream::set_mode(self, mode)
            }
        }
    };
}

impl_ftp_ops!(FtpStream);
impl_ftp_ops!(NativeTlsFtpStream);

fn new_session(config: &FtpRemoteConfig) -> Result<Session, String> {
    if config.host.trim().is_empty() {
        return Err("Configurá el servidor FTP.".into());
    }
    if config.user.trim().is_empty() {
        return Err("Configurá el usuario FTP.".into());
    }
    Ok(Session {
        inner: connect(config)?,
    })
}

/// Several control connections so independent file transfers can overlap;
/// the engine sends up to this many commands at once.
const FTP_POOL_SIZE: usize = 4;

struct SessionPool {
    fingerprint: String,
    idle: Vec<Session>,
    live: usize,
}

static POOL: OnceLock<(Mutex<SessionPool>, Condvar)> = OnceLock::new();

fn pool() -> &'static (Mutex<SessionPool>, Condvar) {
    POOL.get_or_init(|| {
        (
            Mutex::new(SessionPool {
                fingerprint: String::new(),
                idle: Vec::new(),
                live: 0,
            }),
            Condvar::new(),
        )
    })
}

fn session_fingerprint(config: &FtpRemoteConfig) -> String {
    format!(
        "{}:{}:{}:{}:{}",
        config.host, config.port, config.user, config.secure, config.root
    )
}

fn retire(mut session: Session) {
    with_ftp!(session, ftp, {
        let _ = ftp.x_cd("/");
        let _ = ftp.quit();
    });
}

/// Takes an idle connection or opens one, waiting while the pool is full.
fn checkout(config: &FtpRemoteConfig) -> Result<Session, String> {
    let (lock, ready) = pool();
    let mut state = lock.lock().map_err(|_| "Sesión FTP bloqueada.".to_string())?;
    let fingerprint = session_fingerprint(config);
    if state.fingerprint != fingerprint {
        for session in state.idle.drain(..) {
            retire(session);
        }
        state.fingerprint = fingerprint;
    }
    loop {
        if let Some(session) = state.idle.pop() {
            return Ok(session);
        }
        if state.live < FTP_POOL_SIZE {
            state.live += 1;
            drop(state);
            match new_session(config) {
                Ok(session) => return Ok(session),
                Err(error) => {
                    if let Ok(mut state) = lock.lock() {
                        state.live = state.live.saturating_sub(1);
                        ready.notify_one();
                    }
                    return Err(error);
                }
            }
        }
        state = ready.wait(state).map_err(|_| "Sesión FTP bloqueada.".to_string())?;
    }
}

fn release(session: Session, reusable: bool) {
    let (lock, ready) = pool();
    if let Ok(mut state) = lock.lock() {
        if reusable {
            state.idle.push(session);
            ready.notify_one();
        } else {
            state.live = state.live.saturating_sub(1);
            retire(session);
            ready.notify_one();
        }
    }
}

/// A checked-out connection returned to the pool (or discarded) on drop.
struct Lease {
    session: Option<Session>,
    reusable: bool,
}

impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(session) = self.session.take() {
            release(session, self.reusable);
        }
    }
}

/// Runs one command on a pooled connection. A failed command discards its
/// connection instead of returning a possibly desynced session.
fn with_session<T>(
    config: &FtpRemoteConfig,
    work: impl FnOnce(&mut Session) -> Result<T, String>,
) -> Result<T, String> {
    let mut lease = Lease {
        session: Some(checkout(config)?),
        reusable: true,
    };
    let session = lease.session.as_mut().ok_or("Sin sesión FTP.")?;
    match work(session) {
        Ok(value) => Ok(value),
        Err(error) => {
            lease.reusable = false;
            Err(error)
        }
    }
}

fn close_pool() {
    let (lock, ready) = pool();
    if let Ok(mut state) = lock.lock() {
        for session in state.idle.drain(..) {
            retire(session);
        }
        state.live = 0;
        state.fingerprint.clear();
        ready.notify_all();
    }
}

fn sync_ftp_open_blocking(config: FtpRemoteConfig) -> Result<(), String> {
    with_session(&config, |_| Ok(()))
}

fn sync_ftp_close_blocking() -> Result<(), String> {
    close_pool();
    Ok(())
}

fn sync_ftp_probe_blocking(config: FtpRemoteConfig) -> Result<Vec<ProbeCheck>, String> {
    let mut session = new_session(&config)?;
    let mut checks = vec![ProbeCheck {
        name: "connect".into(),
        ok: true,
        detail: format!("{}:{}", config.host, config.port),
    }];
    let list = with_ftp!(session, ftp, { ftp.x_mlsd(None).or_else(|_| ftp.x_list(None)) });
    checks.push(ProbeCheck {
        name: "passive".into(),
        ok: list.is_ok(),
        detail: if list.is_ok() { "PASV/MLSD ok".into() } else { "Sin listado".into() },
    });
    let id = uuid::Uuid::new_v4().to_string();
    let staging = format!("{STAGING}/probe-{id}.txt");
    let renamed = format!("{STAGING}/probe-{id}.ok");
    let write_ok = with_ftp!(session, ftp, {
        let _ = ensure_dirs(ftp, STAGING);
        let uploaded = ftp.x_put(&staging, b"ok").is_ok();
        let moved = uploaded && ftp.x_rename(&staging, &renamed).is_ok();
        if moved {
            let _ = ftp.x_remove(&renamed);
        } else {
            let _ = ftp.x_remove(&staging);
        }
        moved
    });
    checks.push(ProbeCheck {
        name: "rename".into(),
        ok: write_ok,
        detail: if write_ok { "STOR + RNFR/RNTO ok".into() } else { "Sin rename atómico".into() },
    });
    Ok(checks)
}

fn sync_ftp_stat_blocking(config: FtpRemoteConfig, path: String) -> Result<Option<RemoteEntry>, String> {
    with_session(&config, |session| {
        let target = normalize_path(&path);
        Ok(with_ftp!(session, ftp, {
            let size = ftp.x_size(&target);
            match size {
                Ok(size) => Some(RemoteEntry {
                    path: target.clone(),
                    name: target.rsplit('/').next().unwrap_or(&target).to_string(),
                    is_dir: false,
                    size,
                    mtime_ms: ftp.x_mdtm(&target).ok(),
                }),
                Err(_) => None,
            }
        }))
    })
}

fn sync_ftp_read_blocking(config: FtpRemoteConfig, path: String) -> Result<String, String> {
    with_session(&config, |session| {
        let data = with_ftp!(session, ftp, { ftp.x_retr(&normalize_path(&path)) })?;
        Ok(STANDARD.encode(data))
    })
}

fn sync_ftp_write_blocking(
    config: FtpRemoteConfig,
    path: String,
    base64: String,
) -> Result<RemoteEntry, String> {
    let data = STANDARD
        .decode(base64)
        .map_err(|error| format!("Base64 inválido: {error}"))?;
    with_session(&config, |session| {
    let target = normalize_path(&path);
    let staging = format!("{STAGING}/{}", uuid::Uuid::new_v4());
    with_ftp!(session, ftp, {
        ensure_parent(ftp, &target);
        let _ = ensure_dirs(ftp, STAGING);
        let staged = ftp.x_put(&staging, &data).is_ok();
        if !staged {
            ftp.x_put(&target, &data)
                .map_err(|error| format!("No se pudo escribir {target}: {error}"))?;
        } else {
            let mut moved = ftp.x_rename(&staging, &target).is_ok();
            if !moved {
                let _ = ftp.x_remove(&target);
                moved = ftp.x_rename(&staging, &target).is_ok();
            }
            if !moved {
                let _ = ftp.x_remove(&staging);
                ftp.x_put(&target, &data)
                    .map_err(|error| format!("No se pudo escribir {target}: {error}"))?;
            }
        }
        let size = ftp.x_size(&target).unwrap_or(data.len() as u64);
        if size != data.len() as u64 {
            return Err(format!(
                "La verificación de tamaño de {target} falló ({size} != {}).",
                data.len()
            ));
        }
        Ok(RemoteEntry {
            path: target.clone(),
            name: target.rsplit('/').next().unwrap_or(&target).to_string(),
            is_dir: false,
            size,
            mtime_ms: ftp.x_mdtm(&target).ok(),
        })
    })
    })
}

fn sync_ftp_remove_blocking(config: FtpRemoteConfig, path: String) -> Result<(), String> {
    with_session(&config, |session| {
        with_ftp!(session, ftp, { ftp.x_remove(&normalize_path(&path)) })
    })
}

fn sync_ftp_rename_blocking(config: FtpRemoteConfig, from: String, to: String) -> Result<(), String> {
    with_session(&config, |session| {
        let target = normalize_path(&to);
        with_ftp!(session, ftp, {
            ensure_parent(ftp, &target);
            ftp.x_rename(&normalize_path(&from), &target)
        })
    })
}

fn sync_ftp_mkdir_blocking(config: FtpRemoteConfig, path: String) -> Result<(), String> {
    with_session(&config, |session| {
        with_ftp!(session, ftp, {
            let _ = ensure_dirs(ftp, &normalize_path(&path));
            Ok(())
        })
    })
}

fn parse_mlsd(lines: &[String], base: &str) -> Vec<RemoteEntry> {
    let mut entries = Vec::new();
    for line in lines {
        let Some((facts, name)) = line.split_once(' ') else { continue };
        if name == "." || name == ".." {
            continue;
        }
        let mut is_dir = false;
        let mut size = 0u64;
        let mut mtime = None;
        for fact in facts.split(';') {
            if let Some((key, value)) = fact.split_once('=') {
                match key.to_ascii_lowercase().as_str() {
                    "type" => is_dir = value.eq_ignore_ascii_case("dir"),
                    "size" => size = value.parse().unwrap_or(0),
                    "modify" => {
                        if let Ok(date) = chrono::NaiveDateTime::parse_from_str(value, "%Y%m%d%H%M%S") {
                            mtime = Some(date.and_utc().timestamp_millis() as u64);
                        }
                    }
                    _ => {}
                }
            }
        }
        let path = if base.is_empty() {
            name.to_string()
        } else {
            format!("{}/{}", base.trim_end_matches('/'), name)
        };
        entries.push(RemoteEntry {
            path: if is_dir { format!("{path}/") } else { path },
            name: name.to_string(),
            is_dir,
            size,
            mtime_ms: mtime,
        });
    }
    entries
}

fn parse_list(lines: &[String], base: &str) -> Vec<RemoteEntry> {
    let mut entries = Vec::new();
    for line in lines {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 9 {
            continue;
        }
        let name = parts[parts.len() - 1];
        if name == "." || name == ".." {
            continue;
        }
        let is_dir = parts[0].starts_with('d');
        let size = parts[4].parse().unwrap_or(0);
        let path = if base.is_empty() {
            name.to_string()
        } else {
            format!("{}/{}", base.trim_end_matches('/'), name)
        };
        entries.push(RemoteEntry {
            path: if is_dir { format!("{path}/") } else { path },
            name: name.to_string(),
            is_dir,
            size,
            mtime_ms: None,
        });
    }
    entries
}

fn sync_ftp_list_blocking(config: FtpRemoteConfig, path: String) -> Result<Vec<RemoteEntry>, String> {
    with_session(&config, |session| {
        let base = normalize_path(&path);
        let argument = if base.is_empty() { None } else { Some(base.as_str()) };
        Ok(with_ftp!(session, ftp, {
            match ftp.x_mlsd(argument) {
                Ok(lines) => parse_mlsd(&lines, &base),
                Err(_) => {
                    let lines = ftp.x_list(argument).map_err(|error| format!("No se pudo listar {base}: {error}"))?;
                    parse_list(&lines, &base)
                }
            }
        }))
    })
}



async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|error| format!("Tarea FTP interrumpida: {error}"))?
}

#[tauri::command]
pub async fn sync_ftp_open(config: FtpRemoteConfig) -> Result<(), String> {
    blocking(move || sync_ftp_open_blocking(config)).await
}

#[tauri::command]
pub async fn sync_ftp_close() -> Result<(), String> {
    blocking(sync_ftp_close_blocking).await
}

#[tauri::command]
pub async fn sync_ftp_probe(config: FtpRemoteConfig) -> Result<Vec<ProbeCheck>, String> {
    blocking(move || sync_ftp_probe_blocking(config)).await
}

#[tauri::command]
pub async fn sync_ftp_stat(config: FtpRemoteConfig, path: String) -> Result<Option<RemoteEntry>, String> {
    blocking(move || sync_ftp_stat_blocking(config, path)).await
}

#[tauri::command]
pub async fn sync_ftp_read(config: FtpRemoteConfig, path: String) -> Result<String, String> {
    blocking(move || sync_ftp_read_blocking(config, path)).await
}

#[tauri::command]
pub async fn sync_ftp_write(
    config: FtpRemoteConfig,
    path: String,
    base64: String,
) -> Result<RemoteEntry, String> {
    blocking(move || sync_ftp_write_blocking(config, path, base64)).await
}

#[tauri::command]
pub async fn sync_ftp_remove(config: FtpRemoteConfig, path: String) -> Result<(), String> {
    blocking(move || sync_ftp_remove_blocking(config, path)).await
}

#[tauri::command]
pub async fn sync_ftp_rename(config: FtpRemoteConfig, from: String, to: String) -> Result<(), String> {
    blocking(move || sync_ftp_rename_blocking(config, from, to)).await
}

#[tauri::command]
pub async fn sync_ftp_mkdir(config: FtpRemoteConfig, path: String) -> Result<(), String> {
    blocking(move || sync_ftp_mkdir_blocking(config, path)).await
}

#[tauri::command]
pub async fn sync_ftp_list(config: FtpRemoteConfig, path: String) -> Result<Vec<RemoteEntry>, String> {
    blocking(move || sync_ftp_list_blocking(config, path)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_root_keeps_relative_paths_relative_to_the_login_home() {
        assert_eq!(resolve_root(""), RootTarget::Home);
        assert_eq!(resolve_root("  /  "), RootTarget::Home);
        assert_eq!(
            resolve_root("_novelroot"),
            RootTarget::Relative("_novelroot".into())
        );
        assert_eq!(
            resolve_root("_novelroot/mi-proyecto/"),
            RootTarget::Relative("_novelroot/mi-proyecto".into())
        );
        assert_eq!(
            resolve_root("./_novelroot//mi-proyecto"),
            RootTarget::Relative("_novelroot/mi-proyecto".into())
        );
        assert_eq!(
            resolve_root("public_html\\_novelroot\\mi-proyecto"),
            RootTarget::Relative("public_html/_novelroot/mi-proyecto".into())
        );
        assert_eq!(
            resolve_root("../_novelroot"),
            RootTarget::Relative("../_novelroot".into())
        );
    }

    #[test]
    fn legacy_automatic_root_migrates_to_relative() {
        assert_eq!(
            normalize_legacy_automatic_root("/_novelroot/mi-proyecto"),
            "_novelroot/mi-proyecto"
        );
        assert_eq!(
            normalize_legacy_automatic_root("/_novelroot/mi-proyecto/"),
            "_novelroot/mi-proyecto"
        );
        // A bare absolute typed by hand is not the app-generated shape.
        assert_eq!(normalize_legacy_automatic_root("/_novelroot"), "/_novelroot");
        assert_eq!(
            normalize_legacy_automatic_root("/public_html/_novelroot/mi-proyecto"),
            "/public_html/_novelroot/mi-proyecto"
        );
        assert_eq!(
            normalize_legacy_automatic_root("_novelroot/mi-proyecto"),
            "_novelroot/mi-proyecto"
        );
    }

    #[test]
    fn resolve_root_keeps_absolute_paths_absolute() {
        assert_eq!(
            resolve_root("/_novelroot"),
            RootTarget::Absolute("/_novelroot".into())
        );
        assert_eq!(
            resolve_root("/public_html/_novelroot/mi-proyecto/"),
            RootTarget::Absolute("/public_html/_novelroot/mi-proyecto".into())
        );
        assert_eq!(
            resolve_root("/public_html/../_novelroot"),
            RootTarget::Absolute("/_novelroot".into())
        );
    }

    /// Login home is `public_html`; only that folder exists at first.
    struct FakeFtp {
        existing: Vec<String>,
        cwd: String,
        mkdirs: Vec<String>,
    }

    impl FakeFtp {
        fn new() -> Self {
            Self {
                existing: vec!["public_html".into()],
                cwd: "public_html".into(),
                mkdirs: Vec::new(),
            }
        }

        fn resolve(&self, path: &str) -> String {
            let trimmed = path.trim_matches('/');
            if path.starts_with('/') {
                trimmed.to_string()
            } else if trimmed.is_empty() || trimmed == "." {
                self.cwd.clone()
            } else {
                format!("{}/{}", self.cwd, trimmed)
            }
        }
    }

    impl FtpOps for FakeFtp {
        fn x_cd(&mut self, path: &str) -> Result<(), String> {
            let target = self.resolve(path);
            if self.existing.iter().any(|dir| dir == &target) {
                self.cwd = target;
                Ok(())
            } else {
                Err("550 Failed to change directory".into())
            }
        }
        fn x_login(&mut self, _user: &str, _password: &str) -> Result<(), String> {
            Ok(())
        }
        fn x_mkdir(&mut self, path: &str) -> Result<(), String> {
            let target = self.resolve(path);
            self.mkdirs.push(target.clone());
            if !self.existing.contains(&target) {
                self.existing.push(target);
            }
            Ok(())
        }
        fn x_size(&mut self, _path: &str) -> Result<u64, String> {
            Err("not implemented".into())
        }
        fn x_mdtm(&mut self, _path: &str) -> Result<u64, String> {
            Err("not implemented".into())
        }
        fn x_retr(&mut self, _path: &str) -> Result<Vec<u8>, String> {
            Err("not implemented".into())
        }
        fn x_put(&mut self, _path: &str, _data: &[u8]) -> Result<u64, String> {
            Err("not implemented".into())
        }
        fn x_rename(&mut self, _from: &str, _to: &str) -> Result<(), String> {
            Err("not implemented".into())
        }
        fn x_remove(&mut self, _path: &str) -> Result<(), String> {
            Err("not implemented".into())
        }
        fn x_mlsd(&mut self, _path: Option<&str>) -> Result<Vec<String>, String> {
            Ok(Vec::new())
        }
        fn x_list(&mut self, _path: Option<&str>) -> Result<Vec<String>, String> {
            Ok(Vec::new())
        }
        fn x_transfer_type(
            &mut self,
            _kind: suppaftp::types::FileType,
        ) -> Result<(), String> {
            Ok(())
        }
        fn x_set_mode(&mut self, _mode: suppaftp::Mode) {}
    }

    #[test]
    fn missing_absolute_base_fails_without_creating_anything() {
        let mut ftp = FakeFtp::new();
        let root = resolve_root("/_novelroot");
        let error = enter_base_folder(&mut ftp, &root).expect_err("must cut");
        assert_eq!(error, BASE_FOLDER_MISSING);
        assert!(ftp.mkdirs.is_empty());
        assert_eq!(ftp.cwd, "public_html");
    }

    #[test]
    fn relative_base_is_created_under_the_login_home() {
        let mut ftp = FakeFtp::new();
        let root = resolve_root("_novelroot/mi-proyecto");
        enter_base_folder(&mut ftp, &root).expect("relative base must be created");
        assert_eq!(ftp.cwd, "public_html/_novelroot/mi-proyecto");
        assert_eq!(
            ftp.mkdirs,
            vec![
                "public_html/_novelroot".to_string(),
                "public_html/_novelroot/mi-proyecto".to_string(),
            ]
        );
    }

    #[test]
    fn existing_absolute_base_is_entered_without_creating() {
        let mut ftp = FakeFtp::new();
        ftp.existing.push("public_html/_novelroot".into());
        let root = resolve_root("/public_html/_novelroot");
        enter_base_folder(&mut ftp, &root).expect("existing absolute base must open");
        assert_eq!(ftp.cwd, "public_html/_novelroot");
        assert!(ftp.mkdirs.is_empty());
    }

    #[test]
    fn home_root_needs_no_cd() {
        let mut ftp = FakeFtp::new();
        enter_base_folder(&mut ftp, &resolve_root("")).expect("home stays home");
        assert_eq!(ftp.cwd, "public_html");
        assert!(ftp.mkdirs.is_empty());
    }
}

