use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);
static ENV_PROBE_CACHE: Mutex<Option<CachedEnvProbe>> = Mutex::new(None);
const ENV_PROBE_TTL: Duration = Duration::from_secs(60);

struct CachedEnvProbe {
    checked_at: Instant,
    chrome_installed: bool,
    ffmpeg_available: bool,
    detected_mount: Option<String>,
}

const NATIVE_HOST_NAME: &str = "ai.workspace.native_host";
const DEFAULT_EXTENSION_ID: &str = "kbadebomkplhalnhfgolijmdfajopieo";
const AUTO_DOWNLOAD_ORIGINS: &[&str] = &[
    "https://flow.google.com:443,*",
    "https://flow.google:443,*",
    "https://labs.google:443,*",
    "https://www.flowmusic.app:443,*",
    "https://flowmusic.app:443,*",
    "https://aistudio.google.com:443,*",
    "https://notebooklm.google.com:443,*",
    "https://notebook.google.com:443,*",
    "https://whisk.google:443,*",
];

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub created_at: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct AppSettings {
    pub extension_id: String,
    pub google_drive_sync_enabled: bool,
    pub google_drive_root: Option<String>,
    pub move_downloads_to_workspace: bool,
    pub open_all_on_launch: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            extension_id: DEFAULT_EXTENSION_ID.to_string(),
            google_drive_sync_enabled: false,
            google_drive_root: None,
            move_downloads_to_workspace: false,
            open_all_on_launch: false,
        }
    }
}

#[derive(Debug, Serialize, Clone)]
pub struct GoogleDriveStatus {
    pub detected_mount: Option<String>,
    pub drive_running: bool,
    pub sync_enabled: bool,
    pub move_downloads: bool,
    pub active_dir: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct ProfileDashboardItem {
    pub id: String,
    pub name: String,
    pub created_at: u64,
    pub running: bool,
    pub running_state: String,
    pub data_dir: String,
    pub extension_installed: bool,
    pub loaded_extension_path: Option<String>,
    pub loaded_extension_version: Option<String>,
    pub extension_version_mismatch: bool,
    pub multi_downloads_allowed: bool,
    pub snapshot: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Clone)]
pub struct DashboardState {
    pub profiles: Vec<ProfileDashboardItem>,
    pub settings: AppSettings,
    pub native_host_registered: bool,
    pub chrome_installed: bool,
    pub ffmpeg_available: bool,
    pub extension_dir: Option<String>,
    pub expected_extension_version: Option<String>,
    pub drive_status: GoogleDriveStatus,
}

fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let base_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let tmp = parent.join(format!(".{}.{}.{}.tmp", base_name, pid, seq));
    if let Err(e) = fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, target)) {
        let _ = fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    Ok(())
}

fn backup_corrupt_json(path: &Path) {
    if !path.is_file() {
        return;
    }
    let ts = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("config.json");
    let backup = path.with_file_name(format!("{}.corrupt.{}", name, ts));
    let _ = fs::rename(path, backup);
}

fn is_unstable_host_path(path: &str) -> bool {
    path.contains("AppTranslocation") || path.starts_with("/Volumes/")
}

fn sync_native_host_binary(src: &Path, dst: &Path) -> Result<PathBuf, String> {
    let src_bytes = fs::read(src).map_err(|e| format!("读取 native_host 失败: {}", e))?;
    let needs_write = match fs::read(dst) {
        Ok(dst_bytes) => dst_bytes != src_bytes,
        Err(_) => true,
    };
    if needs_write {
        atomic_write_bytes(dst, &src_bytes)?;
    }
    #[cfg(unix)]
    {
        let _ = fs::set_permissions(dst, fs::Permissions::from_mode(0o755));
    }
    Ok(dst.to_path_buf())
}

fn is_profile_lock_active(data_dir: &Path) -> bool {
    #[cfg(unix)]
    {
        let lock_path = data_dir.join("SingletonLock");
        let Ok(target) = fs::read_link(&lock_path) else {
            return false;
        };
        let target_str = target.to_string_lossy();
        let Some(pid_part) = target_str.rsplit('-').next() else {
            return false;
        };
        let Ok(pid) = pid_part.trim().parse::<u32>() else {
            return false;
        };
        if pid == 0 {
            return false;
        }
        Command::new("ps")
            .args(["-p", &pid.to_string(), "-o", "pid="])
            .output()
            .map(|o| o.status.success() && !String::from_utf8_lossy(&o.stdout).trim().is_empty())
            .unwrap_or(false)
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let lock_file = data_dir.join("lockfile");
        if lock_file.exists() {
            match fs::OpenOptions::new()
                .write(true)
                .share_mode(0)
                .open(&lock_file)
            {
                Ok(_) => {}
                Err(e) => {
                    if e.kind() == std::io::ErrorKind::PermissionDenied
                        || matches!(e.raw_os_error(), Some(32) | Some(33))
                    {
                        return true;
                    }
                }
            }
        }
        false
    }
    #[cfg(not(any(unix, target_os = "windows")))]
    {
        data_dir.join("SingletonLock").exists() || data_dir.join("lockfile").exists()
    }
}

fn is_valid_extension_id(ext_id: &str) -> bool {
    let trimmed = ext_id.trim();
    trimmed.len() == 32 && trimmed.chars().all(|c| c.is_ascii_lowercase())
}

fn validate_native_host_manifest_content(content: &str, ext_id: &str) -> bool {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(content) else {
        return false;
    };
    let has_valid_path = val
        .get("path")
        .and_then(|v| v.as_str())
        .map(|s| {
            let trimmed = s.trim();
            !trimmed.is_empty() && !is_unstable_host_path(trimmed)
        })
        .unwrap_or(false);
    if !has_valid_path {
        return false;
    }
    let expected_origin = format!("chrome-extension://{}/", ext_id.trim());
    val.get("allowed_origins")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().any(|item| item.as_str() == Some(expected_origin.as_str())))
        .unwrap_or(false)
}

#[allow(unused_variables)]
fn is_native_host_registered(app: &AppHandle, extension_id: &str) -> bool {
    if !is_valid_extension_id(extension_id) {
        return false;
    }

    #[cfg(target_os = "macos")]
    let manifest_path = match std::env::var("HOME") {
        Ok(home) => PathBuf::from(home)
            .join("Library/Application Support/Google/Chrome/NativeMessagingHosts")
            .join(format!("{}.json", NATIVE_HOST_NAME)),
        Err(_) => return false,
    };

    #[cfg(target_os = "windows")]
    let manifest_path = match app_data_path(app) {
        Ok(dir) => dir.join(format!("{}.json", NATIVE_HOST_NAME)),
        Err(_) => return false,
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        return false;
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let Ok(content) = fs::read_to_string(&manifest_path) else {
            return false;
        };
        if !validate_native_host_manifest_content(&content, extension_id) {
            return false;
        }
        serde_json::from_str::<serde_json::Value>(&content)
            .ok()
            .and_then(|v| v.get("path").and_then(|p| p.as_str()).map(|s| Path::new(s).exists()))
            .unwrap_or(false)
    }
}

fn is_valid_profile_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ProfileRunState {
    Running(u32),
    Stopped,
    Unknown,
}

impl ProfileRunState {
    fn as_str(self) -> &'static str {
        match self {
            Self::Running(_) => "running",
            Self::Stopped => "stopped",
            Self::Unknown => "unknown",
        }
    }

    fn is_running(self) -> bool {
        matches!(self, Self::Running(_))
    }
}

#[derive(Debug, Clone)]
struct ProcessEntry {
    pid: u32,
    name: String,
    cmdline: String,
}

#[derive(Debug, Clone)]
enum ProcessSnapshot {
    Available(Vec<ProcessEntry>),
    Unavailable,
}

fn cmdline_matches_profile(cmdline: &str, profile_id: &str) -> bool {
    if cmdline.to_ascii_lowercase().contains("--type=") {
        return false;
    }
    for sep in ['/', '\\'] {
        let needle = format!("chrome-profiles{}{}", sep, profile_id);
        let mut search_start = 0usize;
        while let Some(rel) = cmdline[search_start..].find(&needle) {
            let end_idx = search_start + rel + needle.len();
            let after = cmdline[end_idx..].chars().next();
            let is_boundary = matches!(
                after,
                None | Some('/') | Some('\\') | Some(' ') | Some('\t') | Some('"') | Some('\'')
            );
            if is_boundary {
                return true;
            }
            search_start += rel + needle.len();
        }
    }
    false
}

#[cfg_attr(not(any(unix, test)), allow(dead_code))]
fn parse_unix_ps_snapshot(ps_stdout: &str) -> Vec<ProcessEntry> {
    let mut out = Vec::new();
    for line in ps_stdout.lines() {
        let trimmed = line.trim_start();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.splitn(2, char::is_whitespace);
        let Some(pid_str) = parts.next() else {
            continue;
        };
        let Ok(pid) = pid_str.parse::<u32>() else {
            continue;
        };
        let args = parts.next().unwrap_or("").trim();
        let first_tok = args.split_whitespace().next().unwrap_or("");
        let name = Path::new(first_tok)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(first_tok)
            .to_string();
        out.push(ProcessEntry {
            pid,
            name,
            cmdline: args.to_string(),
        });
    }
    out
}

#[cfg_attr(not(any(target_os = "windows", test)), allow(dead_code))]
#[derive(Deserialize)]
struct RawWinProcEntry {
    #[serde(alias = "ProcessId", alias = "pid")]
    pid: u32,
    #[serde(alias = "Name", alias = "name", default)]
    name: Option<String>,
    #[serde(alias = "CommandLine", alias = "commandLine", alias = "command_line", default)]
    command_line: Option<String>,
}

#[cfg_attr(not(any(target_os = "windows", test)), allow(dead_code))]
fn parse_windows_process_json(json_str: &str) -> Result<Vec<ProcessEntry>, String> {
    let trimmed = json_str.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let rows: Vec<RawWinProcEntry> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).map_err(|e| e.to_string())?
    } else {
        let single =
            serde_json::from_str::<RawWinProcEntry>(trimmed).map_err(|e| e.to_string())?;
        vec![single]
    };
    Ok(rows
        .into_iter()
        .map(|r| ProcessEntry {
            pid: r.pid,
            name: r.name.unwrap_or_default(),
            cmdline: r.command_line.unwrap_or_default(),
        })
        .collect())
}

impl ProcessSnapshot {
    fn profile_state(&self, profile_id: &str) -> ProfileRunState {
        match self {
            Self::Unavailable => ProfileRunState::Unknown,
            Self::Available(entries) => {
                for entry in entries {
                    if cmdline_matches_profile(&entry.cmdline, profile_id) {
                        return ProfileRunState::Running(entry.pid);
                    }
                }
                ProfileRunState::Stopped
            }
        }
    }

    fn is_google_drive_running(&self) -> bool {
        match self {
            Self::Unavailable => false,
            Self::Available(entries) => entries.iter().any(|entry| {
                let cmd = entry.cmdline.trim();
                cmd == "Google Drive"
                    || cmd.ends_with("/Google Drive")
                    || cmd.contains("Google Drive.app/")
                    || entry.name.eq_ignore_ascii_case("googledrivefs.exe")
                    || cmd.to_ascii_lowercase().contains("googledrivefs.exe")
            }),
        }
    }
}

fn capture_process_snapshot() -> ProcessSnapshot {
    #[cfg(unix)]
    {
        let Ok(out) = Command::new("ps").args(["-ax", "-o", "pid=,args="]).output() else {
            return ProcessSnapshot::Unavailable;
        };
        if !out.status.success() {
            return ProcessSnapshot::Unavailable;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        ProcessSnapshot::Available(parse_unix_ps_snapshot(&stdout))
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let ps_cmd = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='GoogleDriveFS.exe'\" -ErrorAction Stop | Select-Object ProcessId, Name, CommandLine | ConvertTo-Json -Compress";
        let Ok(out) = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", ps_cmd])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        else {
            return ProcessSnapshot::Unavailable;
        };
        if !out.status.success() {
            return ProcessSnapshot::Unavailable;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        match parse_windows_process_json(&stdout) {
            Ok(entries) => ProcessSnapshot::Available(entries),
            Err(_) => ProcessSnapshot::Unavailable,
        }
    }
    #[cfg(not(any(unix, target_os = "windows")))]
    {
        ProcessSnapshot::Unavailable
    }
}

#[cfg_attr(not(test), allow(dead_code))]
fn parse_running_pid_from_ps_output(ps_stdout: &str, profile_id: &str) -> Option<u32> {
    let entries = parse_unix_ps_snapshot(ps_stdout);
    match ProcessSnapshot::Available(entries).profile_state(profile_id) {
        ProfileRunState::Running(pid) => Some(pid),
        _ => None,
    }
}

fn focus_running_chrome(pid: u32) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let script = format!(
            "tell application \"System Events\" to set frontmost of (first process whose unix id is {}) to true",
            pid
        );
        let status = Command::new("osascript").args(["-e", &script]).status();
        if matches!(status, Ok(s) if s.success()) {
            return Ok(());
        }
        Command::new("open")
            .args(["-a", "Google Chrome"])
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = pid;
        Ok(())
    }
}

fn find_chrome_path() -> Result<PathBuf, String> {
    #[cfg(target_os = "macos")]
    let candidates = vec![
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome".to_string(),
        "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary".to_string(),
    ];

    #[cfg(target_os = "windows")]
    let mut candidates = vec![
        r"C:\Program Files\Google\Chrome\Application\chrome.exe".to_string(),
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe".to_string(),
    ];
    #[cfg(target_os = "windows")]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        candidates.push(format!(r"{}\Google\Chrome\Application\chrome.exe", local_app_data));
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let candidates: Vec<String> = vec![];

    for path in candidates {
        let p = PathBuf::from(path);
        if p.exists() {
            return Ok(p);
        }
    }
    Err("未在本机找到 Google Chrome，请确认已安装标准版 Chrome".into())
}

fn is_ffmpeg_available() -> bool {
    if let Ok(custom) = std::env::var("FFMPEG_PATH") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_file() {
            return true;
        }
    }

    #[cfg(not(target_os = "windows"))]
    let candidates = [
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ];
    #[cfg(target_os = "windows")]
    let candidates = [
        r"C:\ffmpeg\bin\ffmpeg.exe",
        r"C:\ProgramData\chocolatey\bin\ffmpeg.exe",
    ];

    if candidates.iter().any(|p| Path::new(p).is_file()) {
        return true;
    }

    let lookup = if cfg!(target_os = "windows") { "where" } else { "which" };
    Command::new(lookup)
        .arg("ffmpeg")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn ensure_object_field<'a>(
    map: &'a mut serde_json::Map<String, serde_json::Value>,
    key: &str,
) -> Option<&'a mut serde_json::Map<String, serde_json::Value>> {
    if !map.contains_key(key) {
        map.insert(key.to_string(), serde_json::Value::Object(serde_json::Map::new()));
    }
    map.get_mut(key).and_then(|v| v.as_object_mut())
}

fn ensure_profile_allow_multi_downloads(data_dir: &Path) -> Result<bool, String> {
    let pref_path = data_dir.join("Default").join("Preferences");
    if !pref_path.is_file() {
        return Ok(false);
    }

    let raw = fs::read_to_string(&pref_path).map_err(|e| e.to_string())?;
    let mut root: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    let Some(root_obj) = root.as_object_mut() else {
        return Ok(false);
    };

    let Some(profile_obj) = ensure_object_field(root_obj, "profile") else {
        return Ok(false);
    };
    let Some(cs_obj) = ensure_object_field(profile_obj, "content_settings") else {
        return Ok(false);
    };
    let Some(exc_obj) = ensure_object_field(cs_obj, "exceptions") else {
        return Ok(false);
    };
    let Some(ad_obj) = ensure_object_field(exc_obj, "automatic_downloads") else {
        return Ok(false);
    };

    let mut changed = false;
    for origin in AUTO_DOWNLOAD_ORIGINS {
        let already_allowed = ad_obj
            .get(*origin)
            .and_then(|v| v.get("setting"))
            .and_then(|s| s.as_i64())
            == Some(1);
        if !already_allowed {
            if let Some(existing) = ad_obj.get_mut(*origin).and_then(|v| v.as_object_mut()) {
                existing.insert("setting".to_string(), serde_json::json!(1));
            } else {
                ad_obj.insert((*origin).to_string(), serde_json::json!({ "setting": 1 }));
            }
            changed = true;
        }
    }

    if changed {
        let json = serde_json::to_string(&root).map_err(|e| e.to_string())?;
        atomic_write_bytes(&pref_path, json.as_bytes())?;
    }

    Ok(changed)
}

fn is_multi_downloads_allowed_in_profile(data_dir: &Path) -> bool {
    let pref_path = data_dir.join("Default").join("Preferences");
    let Ok(raw) = fs::read_to_string(pref_path) else {
        return false;
    };
    let Ok(root) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return false;
    };
    root.get("profile")
        .and_then(|v| v.get("content_settings"))
        .and_then(|v| v.get("exceptions"))
        .and_then(|v| v.get("automatic_downloads"))
        .and_then(|v| v.get("https://flow.google.com:443,*"))
        .and_then(|v| v.get("setting"))
        .and_then(|v| v.as_i64())
        == Some(1)
}

fn read_profile_extension_entry(data_dir: &Path, extension_id: &str) -> Option<serde_json::Value> {
    let ext_id = extension_id.trim();
    if !is_valid_extension_id(ext_id) {
        return None;
    }
    let default_dir = data_dir.join("Default");
    for filename in ["Secure Preferences", "Preferences"] {
        let path = default_dir.join(filename);
        let Ok(raw) = fs::read_to_string(path) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        if let Some(entry) = val
            .get("extensions")
            .and_then(|v| v.get("settings"))
            .and_then(|v| v.get(ext_id))
        {
            return Some(entry.clone());
        }
    }
    None
}

fn is_extension_installed_in_profile(data_dir: &Path, extension_id: &str) -> bool {
    read_profile_extension_entry(data_dir, extension_id).is_some()
}

fn read_profile_extension_path(data_dir: &Path, extension_id: &str) -> Option<String> {
    read_profile_extension_entry(data_dir, extension_id)?
        .get("path")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn read_extension_version_label(ext_dir: &Path) -> Option<String> {
    let manifest_path = ext_dir.join("manifest.json");
    let raw = fs::read_to_string(manifest_path).ok()?;
    let val = serde_json::from_str::<serde_json::Value>(&raw).ok()?;
    val.get("version_name")
        .or_else(|| val.get("version"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn resolve_expected_extension_dir_readonly(app: &AppHandle) -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../extension/.output/chrome-mv3");
        return dev_dir.exists().then_some(dev_dir);
    }
    if let Ok(app_data) = app_data_path(app) {
        let synced = app_data.join("extension-dist");
        if synced.exists() {
            return Some(synced);
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("extension-dist");
        if bundled.exists() {
            return Some(bundled);
        }
    }
    None
}

fn resolve_launch_urls(target_tool: Option<&str>, open_all_default: bool) -> Vec<&'static str> {
    let normalized = target_tool
        .map(str::trim)
        .filter(|s| !s.is_empty());
    match normalized {
        Some("gemini") => vec!["https://gemini.google.com/app"],
        Some("notebooklm") => vec!["https://notebooklm.google.com/"],
        Some("flow") => vec!["https://flow.google.com/"],
        Some("flowmusic") => vec!["https://www.flowmusic.app/"],
        Some("aistudio") => vec!["https://aistudio.google.com/"],
        Some("aistudio-tts") => vec!["https://aistudio.google.com/generate-speech"],
        Some("colab") => vec!["https://colab.research.google.com/"],
        Some("all") => vec![
            "https://gemini.google.com/app",
            "https://notebook.google.com/",
            "https://flow.google.com/",
            "https://www.flowmusic.app/",
        ],
        _ if open_all_default => vec![
            "https://gemini.google.com/app",
            "https://notebook.google.com/",
            "https://flow.google.com/",
            "https://www.flowmusic.app/",
        ],
        _ => vec!["https://gemini.google.com/app"],
    }
}

fn app_data_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// 增量同步目录：仅覆盖有变化的文件并清理多余旧文件，避免运行时整目录删空导致扩展中断
fn sync_dir_incremental(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    let mut expected_names = HashSet::new();

    for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        expected_names.insert(name.clone());

        let src_path = entry.path();
        let dst_path = dst.join(&name);
        let ty = entry.file_type().map_err(|e| e.to_string())?;

        if ty.is_dir() {
            if dst_path.is_file() {
                fs::remove_file(&dst_path).map_err(|e| e.to_string())?;
            }
            sync_dir_incremental(&src_path, &dst_path)?;
        } else {
            if dst_path.is_dir() {
                fs::remove_dir_all(&dst_path).map_err(|e| e.to_string())?;
            }
            let src_bytes = fs::read(&src_path).map_err(|e| e.to_string())?;
            let needs_write = match fs::read(&dst_path) {
                Ok(dst_bytes) => dst_bytes != src_bytes,
                Err(_) => true,
            };
            if needs_write {
                atomic_write_bytes(&dst_path, &src_bytes)?;
            }
        }
    }

    for entry in fs::read_dir(dst).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !expected_names.contains(&entry.file_name()) {
            let path = entry.path();
            if path.is_dir() {
                fs::remove_dir_all(&path).map_err(|e| e.to_string())?;
            } else {
                fs::remove_file(&path).map_err(|e| e.to_string())?;
            }
        }
    }

    Ok(())
}

fn resolve_extension_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../extension/.output/chrome-mv3"))
    } else {
        let src = app
            .path()
            .resource_dir()
            .map_err(|e| e.to_string())?
            .join("extension-dist");
        let dst = app_data_path(app)?.join("extension-dist");
        sync_dir_incremental(&src, &dst)?;
        Ok(dst)
    }
}

fn resolve_native_host_bin() -> Result<PathBuf, String> {
    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_dir = current_exe.parent().ok_or("无法定位可执行文件目录")?;
    let bin_name = if cfg!(target_os = "windows") {
        "native_host.exe"
    } else {
        "native_host"
    };
    let candidate = exe_dir.join(bin_name);
    if candidate.exists() {
        return Ok(candidate);
    }
    Err(format!(
        "未找到 native_host 程序（{}），请先执行 pnpm prepare:sidecar",
        candidate.display()
    ))
}

#[allow(unused_variables)]
fn do_register_native_host(app: &AppHandle, extension_id: &str) -> Result<String, String> {
    let ext_id = extension_id.trim();
    if !is_valid_extension_id(ext_id) {
        return Err("扩展 ID 格式无效（应为 32 位小写字母）".into());
    }

    let bundled_host_bin = resolve_native_host_bin()?;
    let bin_name = if cfg!(target_os = "windows") {
        "native_host.exe"
    } else {
        "native_host"
    };
    let stable_dst = app_data_path(app)?.join("bin").join(bin_name);
    let host_bin = sync_native_host_binary(&bundled_host_bin, &stable_dst)?;
    let manifest = serde_json::json!({
        "name": NATIVE_HOST_NAME,
        "description": "Google AI Workspace Native Bridge",
        "path": host_bin.display().to_string(),
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{}/", ext_id)]
    });
    let manifest_str = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").map_err(|e| e.to_string())?;
        let default_dir = PathBuf::from(home)
            .join("Library/Application Support/Google/Chrome/NativeMessagingHosts");
        fs::create_dir_all(&default_dir).map_err(|e| e.to_string())?;
        let default_file = default_dir.join(format!("{}.json", NATIVE_HOST_NAME));
        atomic_write_bytes(&default_file, manifest_str.as_bytes())?;

        let mut registered_profiles = 0usize;
        let profiles_root = app_data_path(app)?.join("chrome-profiles");
        if profiles_root.exists() {
            if let Ok(entries) = fs::read_dir(&profiles_root) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        let nm_dir = path.join("NativeMessagingHosts");
                        fs::create_dir_all(&nm_dir).map_err(|e| e.to_string())?;
                        let nm_file = nm_dir.join(format!("{}.json", NATIVE_HOST_NAME));
                        atomic_write_bytes(&nm_file, manifest_str.as_bytes())?;
                        registered_profiles += 1;
                    }
                }
            }
        }

        Ok(format!(
            "已注册 macOS 原生通道：{}（并同步至 {} 个隔离工作区）",
            default_file.display(),
            registered_profiles
        ))
    }

    #[cfg(target_os = "windows")]
    {
        let manifest_file = app_data_path(app)?.join(format!("{}.json", NATIVE_HOST_NAME));
        atomic_write_bytes(&manifest_file, manifest_str.as_bytes())?;
        let reg_key = format!(
            r"HKCU\Software\Google\Chrome\NativeMessagingHosts\{}",
            NATIVE_HOST_NAME
        );
        let status = Command::new("reg")
            .args([
                "add",
                &reg_key,
                "/ve",
                "/t",
                "REG_SZ",
                "/d",
                &manifest_file.display().to_string(),
                "/f",
            ])
            .status()
            .map_err(|e| format!("写入注册表失败: {}", e))?;

        if !status.success() {
            return Err("Windows 注册表写入返回非零状态".into());
        }
        Ok(format!("已注册 Windows 原生通道：{}", reg_key))
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    Err("暂不支持当前操作系统自动注册".into())
}

fn save_profiles_to_dir(app_data_root: &Path, profiles: &[Profile]) -> Result<(), String> {
    let file = app_data_root.join("profiles.json");
    let json = serde_json::to_string_pretty(profiles).map_err(|e| e.to_string())?;
    atomic_write_bytes(&file, json.as_bytes())
}

fn save_profiles(app: &AppHandle, profiles: &[Profile]) -> Result<(), String> {
    save_profiles_to_dir(&app_data_path(app)?, profiles)
}

fn save_settings(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let file = app_data_path(app)?.join("settings.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write_bytes(&file, json.as_bytes())
}

fn open_folder_in_os(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    Command::new("open")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    Command::new("explorer")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn list_profiles(app: AppHandle) -> Result<Vec<Profile>, String> {
    let file = app_data_path(&app)?.join("profiles.json");
    let default_profiles = || {
        vec![Profile {
            id: "default-pro".into(),
            name: "主账号 (Google AI Pro)".into(),
            created_at: 0,
        }]
    };
    if !file.exists() {
        let default_list = default_profiles();
        save_profiles(&app, &default_list)?;
        return Ok(default_list);
    }
    let content = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    match serde_json::from_str::<Vec<Profile>>(&content) {
        Ok(list) if !list.is_empty() => Ok(list),
        _ => {
            backup_corrupt_json(&file);
            let default_list = default_profiles();
            save_profiles(&app, &default_list)?;
            Ok(default_list)
        }
    }
}

fn default_local_archive_dir() -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join("GoogleAIWorkspaceArchive")
}

fn detect_google_drive_mount() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").ok()?;
        let cloud_dir = PathBuf::from(home).join("Library/CloudStorage");
        if let Ok(entries) = fs::read_dir(&cloud_dir) {
            let mut dirs: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.is_dir()
                        && p.file_name()
                            .and_then(|s| s.to_str())
                            .map(|n| n.starts_with("GoogleDrive-"))
                            .unwrap_or(false)
                })
                .collect();
            dirs.sort();
            for dir in dirs {
                for sub in ["My Drive", "我的云端硬盘"] {
                    let candidate = dir.join(sub);
                    if candidate.is_dir() {
                        return Some(candidate);
                    }
                }
            }
        }
        None
    }
    #[cfg(target_os = "windows")]
    {
        let mut candidates = vec![PathBuf::from(r"G:\My Drive")];
        if let Ok(home) = std::env::var("USERPROFILE") {
            candidates.push(PathBuf::from(home).join("Google Drive").join("My Drive"));
        }
        candidates.into_iter().find(|p| p.is_dir())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn get_env_probe(force_refresh: bool) -> (bool, bool, Option<String>) {
    if !force_refresh {
        if let Ok(guard) = ENV_PROBE_CACHE.lock() {
            if let Some(ref cached) = *guard {
                if cached.checked_at.elapsed() < ENV_PROBE_TTL {
                    return (
                        cached.chrome_installed,
                        cached.ffmpeg_available,
                        cached.detected_mount.clone(),
                    );
                }
            }
        }
    }
    let chrome_installed = find_chrome_path().is_ok();
    let ffmpeg_available = is_ffmpeg_available();
    let detected_mount = detect_google_drive_mount().map(|p| p.display().to_string());
    if let Ok(mut guard) = ENV_PROBE_CACHE.lock() {
        *guard = Some(CachedEnvProbe {
            checked_at: Instant::now(),
            chrome_installed,
            ffmpeg_available,
            detected_mount: detected_mount.clone(),
        });
    }
    (chrome_installed, ffmpeg_available, detected_mount)
}

fn resolve_active_archive_root_with(
    settings: &AppSettings,
    drive_running: bool,
    detected_mount: Option<&str>,
) -> PathBuf {
    if settings.google_drive_sync_enabled && drive_running {
        if let Some(ref custom) = settings.google_drive_root {
            let trimmed = custom.trim();
            if !trimmed.is_empty() {
                let p = PathBuf::from(trimmed);
                if p.parent().map(|par| par.exists()).unwrap_or(false) {
                    return p;
                }
            }
        }
        if let Some(mount) = detected_mount {
            return PathBuf::from(mount).join("GoogleAIWorkspace");
        }
    }
    default_local_archive_dir()
}

fn resolve_active_archive_root(settings: &AppSettings) -> PathBuf {
    let drive_running = capture_process_snapshot().is_google_drive_running();
    let (_, _, detected_mount) = get_env_probe(false);
    resolve_active_archive_root_with(settings, drive_running, detected_mount.as_deref())
}

fn build_drive_status_with_probe(
    settings: &AppSettings,
    drive_running: bool,
    detected_mount: Option<String>,
) -> GoogleDriveStatus {
    let active_dir =
        resolve_active_archive_root_with(settings, drive_running, detected_mount.as_deref())
            .display()
            .to_string();
    GoogleDriveStatus {
        detected_mount,
        drive_running,
        sync_enabled: settings.google_drive_sync_enabled,
        move_downloads: settings.move_downloads_to_workspace,
        active_dir,
    }
}

fn build_drive_status(settings: &AppSettings) -> GoogleDriveStatus {
    let drive_running = capture_process_snapshot().is_google_drive_running();
    let (_, _, detected_mount) = get_env_probe(true);
    build_drive_status_with_probe(settings, drive_running, detected_mount)
}

fn load_quota_snapshots(app_data_root: &Path) -> HashMap<String, serde_json::Value> {
    let mut snapshots: HashMap<String, serde_json::Value> =
        fs::read_to_string(app_data_root.join("quota-snapshots.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

    let per_profile_dir = app_data_root.join("quota-snapshots");
    if let Ok(entries) = fs::read_dir(per_profile_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if !is_valid_profile_id(stem) {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    snapshots.insert(stem.to_string(), val);
                }
            }
        }
    }
    snapshots
}

#[tauri::command]
fn get_dashboard_state(
    app: AppHandle,
    force_env_refresh: Option<bool>,
) -> Result<DashboardState, String> {
    let profiles = list_profiles(app.clone())?;
    let settings = get_settings(app.clone())?;
    let app_data_root = app_data_path(&app)?;
    let profiles_root = app_data_root.join("chrome-profiles");

    let proc_snapshot = capture_process_snapshot();
    let (chrome_installed, ffmpeg_available, detected_mount) =
        get_env_probe(force_env_refresh.unwrap_or(false));
    let snapshots = load_quota_snapshots(&app_data_root);
    let expected_ext_dir = resolve_expected_extension_dir_readonly(&app);
    let expected_extension_version = expected_ext_dir
        .as_deref()
        .and_then(read_extension_version_label);

    let items = profiles
        .into_iter()
        .map(|p| {
            let run_state = proc_snapshot.profile_state(&p.id);
            let data_dir = profiles_root.join(&p.id);
            let extension_installed =
                is_extension_installed_in_profile(&data_dir, &settings.extension_id);
            let loaded_extension_path = if extension_installed {
                read_profile_extension_path(&data_dir, &settings.extension_id)
            } else {
                None
            };
            let loaded_extension_version = loaded_extension_path
                .as_deref()
                .map(Path::new)
                .and_then(read_extension_version_label);
            let extension_version_mismatch = matches!(
                (&expected_extension_version, &loaded_extension_version),
                (Some(expected), Some(loaded)) if expected != loaded
            );
            let multi_downloads_allowed = is_multi_downloads_allowed_in_profile(&data_dir);
            let snapshot = snapshots.get(&p.id).cloned();
            ProfileDashboardItem {
                id: p.id,
                name: p.name,
                created_at: p.created_at,
                running: run_state.is_running(),
                running_state: run_state.as_str().to_string(),
                data_dir: data_dir.display().to_string(),
                extension_installed,
                loaded_extension_path,
                loaded_extension_version,
                extension_version_mismatch,
                multi_downloads_allowed,
                snapshot,
            }
        })
        .collect();

    let native_host_registered = is_native_host_registered(&app, &settings.extension_id);
    let drive_status = build_drive_status_with_probe(
        &settings,
        proc_snapshot.is_google_drive_running(),
        detected_mount,
    );

    Ok(DashboardState {
        profiles: items,
        settings,
        native_host_registered,
        chrome_installed,
        ffmpeg_available,
        extension_dir: expected_ext_dir.map(|p| p.display().to_string()),
        expected_extension_version,
        drive_status,
    })
}

#[tauri::command]
fn create_profile(app: AppHandle, name: String) -> Result<Profile, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("工作区名称不能为空".into());
    }

    let mut profiles = list_profiles(app.clone())?;
    let now_dur = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let now_secs = now_dur.as_secs();
    let now_millis = now_dur.as_millis();

    let mut candidate_id = format!("profile-{}", now_millis);
    let mut seq = 1u32;
    while profiles.iter().any(|p| p.id == candidate_id) {
        candidate_id = format!("profile-{}-{}", now_millis, seq);
        seq += 1;
    }

    let new_profile = Profile {
        id: candidate_id,
        name: trimmed.to_string(),
        created_at: now_secs,
    };
    profiles.push(new_profile.clone());

    save_profiles(&app, &profiles)?;
    Ok(new_profile)
}

#[tauri::command]
fn rename_profile(app: AppHandle, profile_id: String, new_name: String) -> Result<Profile, String> {
    if !is_valid_profile_id(&profile_id) {
        return Err("工作区 ID 格式无效".into());
    }
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err("工作区名称不能为空".into());
    }

    let mut profiles = list_profiles(app.clone())?;
    let target = profiles
        .iter_mut()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| "未找到指定工作区".to_string())?;
    target.name = trimmed.to_string();
    let updated = target.clone();

    save_profiles(&app, &profiles)?;
    Ok(updated)
}

fn delete_profile_core<F>(
    app_data_root: &Path,
    profile_id: &str,
    delete_data: bool,
    run_state: ProfileRunState,
    lock_active: bool,
    remove_dir_fn: F,
) -> Result<String, String>
where
    F: FnOnce(&Path) -> std::io::Result<()>,
{
    if !is_valid_profile_id(profile_id) {
        return Err("工作区 ID 格式无效".into());
    }
    if profile_id == "default-pro" {
        return Err("默认主账号工作区不可删除".into());
    }

    let profiles_file = app_data_root.join("profiles.json");
    let raw = fs::read_to_string(&profiles_file).map_err(|e| e.to_string())?;
    let mut profiles: Vec<Profile> =
        serde_json::from_str(&raw).map_err(|e| format!("读取工作区列表失败: {}", e))?;
    if !profiles.iter().any(|p| p.id == profile_id) {
        return Err("未找到指定工作区".into());
    }

    if delete_data {
        if run_state.is_running() || lock_active {
            return Err(
                "该工作区 Chrome 正在运行或配置锁活跃，请先完全关闭窗口后再删除本地浏览器数据"
                    .into(),
            );
        }
        if run_state == ProfileRunState::Unknown {
            return Err(
                "无法可靠检测该工作区运行状态，已禁止删除本地浏览器数据；请确认关闭 Chrome 后重试或选择「仅从列表移除」"
                    .into(),
            );
        }

        let data_dir = app_data_root.join("chrome-profiles").join(profile_id);
        if data_dir.exists() {
            remove_dir_fn(&data_dir).map_err(|e| {
                format!(
                    "删除本地浏览器数据目录失败（工作区已保留在列表中，关闭占用程序后可重试）：{}",
                    e
                )
            })?;
        }

        let per_profile_snap = app_data_root
            .join("quota-snapshots")
            .join(format!("{}.json", profile_id));
        if per_profile_snap.is_file() {
            let _ = fs::remove_file(&per_profile_snap);
        }
        let legacy_snap_file = app_data_root.join("quota-snapshots.json");
        if let Ok(legacy_raw) = fs::read_to_string(&legacy_snap_file) {
            if let Ok(mut map) =
                serde_json::from_str::<HashMap<String, serde_json::Value>>(&legacy_raw)
            {
                if map.remove(profile_id).is_some() {
                    if let Ok(updated) = serde_json::to_string_pretty(&map) {
                        let _ = atomic_write_bytes(&legacy_snap_file, updated.as_bytes());
                    }
                }
            }
        }
    }

    profiles.retain(|p| p.id != profile_id);
    save_profiles_to_dir(app_data_root, &profiles)?;

    if delete_data {
        Ok(format!(
            "已删除工作区 {} 及全部本地浏览器数据（再次使用需重新新建并登录）",
            profile_id
        ))
    } else {
        Ok(format!(
            "已将工作区 {} 从列表移除（本地浏览器数据仍保留在磁盘）",
            profile_id
        ))
    }
}

#[tauri::command]
fn delete_profile(
    app: AppHandle,
    profile_id: String,
    delete_data: Option<bool>,
) -> Result<String, String> {
    let _ = list_profiles(app.clone())?;
    let app_data_root = app_data_path(&app)?;
    let should_delete_data = delete_data.unwrap_or(false);
    let (run_state, lock_active) = if should_delete_data {
        let snap = capture_process_snapshot();
        let data_dir = app_data_root.join("chrome-profiles").join(&profile_id);
        (snap.profile_state(&profile_id), is_profile_lock_active(&data_dir))
    } else {
        (ProfileRunState::Stopped, false)
    };
    delete_profile_core(
        &app_data_root,
        &profile_id,
        should_delete_data,
        run_state,
        lock_active,
        |p| fs::remove_dir_all(p),
    )
}

#[tauri::command]
fn get_settings(app: AppHandle) -> Result<AppSettings, String> {
    let file = app_data_path(&app)?.join("settings.json");
    if !file.exists() {
        return Ok(AppSettings::default());
    }
    let content = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    match serde_json::from_str::<AppSettings>(&content) {
        Ok(parsed) => Ok(parsed),
        Err(_) => {
            backup_corrupt_json(&file);
            let defaults = AppSettings::default();
            let _ = save_settings(&app, &defaults);
            Ok(defaults)
        }
    }
}

#[tauri::command]
fn save_and_bind_extension(app: AppHandle, extension_id: String) -> Result<String, String> {
    let reg_msg = do_register_native_host(&app, &extension_id)?;
    let mut settings = get_settings(app.clone()).unwrap_or_default();
    settings.extension_id = extension_id.trim().to_string();
    save_settings(&app, &settings)?;
    Ok(reg_msg)
}

#[tauri::command]
fn update_storage_settings(
    app: AppHandle,
    google_drive_sync_enabled: bool,
    move_downloads_to_workspace: bool,
) -> Result<GoogleDriveStatus, String> {
    let mut settings = get_settings(app.clone()).unwrap_or_default();
    settings.google_drive_sync_enabled = google_drive_sync_enabled;
    settings.move_downloads_to_workspace = move_downloads_to_workspace;
    if google_drive_sync_enabled {
        if let Some(mount) = detect_google_drive_mount() {
            settings.google_drive_root = Some(mount.join("GoogleAIWorkspace").display().to_string());
        }
    }
    save_settings(&app, &settings)?;
    Ok(build_drive_status(&settings))
}

#[tauri::command]
fn update_launcher_preferences(
    app: AppHandle,
    open_all_on_launch: bool,
) -> Result<AppSettings, String> {
    let mut settings = get_settings(app.clone()).unwrap_or_default();
    settings.open_all_on_launch = open_all_on_launch;
    save_settings(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
fn get_extension_dir_path(app: AppHandle) -> Result<String, String> {
    let ext_dir = resolve_extension_dir(&app)?;
    if !ext_dir.exists() {
        return Err(format!(
            "扩展产物目录不存在：{}，请先执行 pnpm build:ext",
            ext_dir.display()
        ));
    }
    Ok(ext_dir.display().to_string())
}

#[tauri::command]
fn open_extension_dir(app: AppHandle) -> Result<String, String> {
    let ext_dir = resolve_extension_dir(&app)?;
    if !ext_dir.exists() {
        return Err(format!(
            "扩展产物目录不存在：{}，请先执行 pnpm build:ext",
            ext_dir.display()
        ));
    }
    open_folder_in_os(&ext_dir)?;
    Ok(ext_dir.display().to_string())
}

#[tauri::command]
fn open_archive_dir(app: AppHandle) -> Result<String, String> {
    let settings = get_settings(app).unwrap_or_default();
    let archive_dir = resolve_active_archive_root(&settings);
    fs::create_dir_all(&archive_dir).map_err(|e| e.to_string())?;
    open_folder_in_os(&archive_dir)?;
    Ok(archive_dir.display().to_string())
}

#[tauri::command]
fn launch_workspace(
    app: AppHandle,
    profile_id: String,
    target_tool: Option<String>,
) -> Result<String, String> {
    if !is_valid_profile_id(&profile_id) {
        return Err("工作区 ID 格式无效".into());
    }

    let data_dir = app_data_path(&app)?.join("chrome-profiles").join(&profile_id);

    let run_state = capture_process_snapshot().profile_state(&profile_id);
    if let ProfileRunState::Running(pid) = run_state {
        if let Some(ref tool) = target_tool {
            let trimmed = tool.trim();
            if !trimmed.is_empty() {
                let chrome_path = find_chrome_path()?;
                let urls = resolve_launch_urls(Some(trimmed), false);
                let mut cmd = Command::new(chrome_path);
                cmd.arg(format!("--user-data-dir={}", data_dir.display()));
                for url in urls {
                    cmd.arg(url);
                }
                cmd.spawn().map_err(|e| format!("打开工具页面失败: {}", e))?;
                let _ = focus_running_chrome(pid);
                return Ok(format!("已在工作区打开目标工具（{}）", profile_id));
            }
        }
        let _ = focus_running_chrome(pid);
        return Ok(format!("已聚焦运行中的工作区窗口（{}）", profile_id));
    }

    let chrome_path = find_chrome_path()?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    if run_state == ProfileRunState::Stopped && !is_profile_lock_active(&data_dir) {
        let _ = ensure_profile_allow_multi_downloads(&data_dir);
    }

    let settings = get_settings(app.clone()).unwrap_or_default();
    if !settings.extension_id.is_empty() {
        let _ = do_register_native_host(&app, &settings.extension_id);
    }

    let urls = resolve_launch_urls(target_tool.as_deref(), settings.open_all_on_launch);
    let ext_dir = resolve_extension_dir(&app)?;
    let mut cmd = Command::new(chrome_path);
    cmd.arg(format!("--user-data-dir={}", data_dir.display()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check");

    if ext_dir.exists() {
        cmd.arg(format!("--load-extension={}", ext_dir.display()));
    }

    for url in urls {
        cmd.arg(url);
    }
    cmd.spawn().map_err(|e| format!("启动 Chrome 失败: {}", e))?;

    Ok(format!(
        "已启动工作台（{}）。若新版 Chrome 未自动加载扩展，请点击下方“打开扩展目录”手动加载一次。",
        profile_id
    ))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = resolve_extension_dir(&handle);
            if let Ok(settings) = get_settings(handle.clone()) {
                if !settings.extension_id.is_empty() {
                    let _ = do_register_native_host(&handle, &settings.extension_id);
                }
            }

            // 1. 注册系统托盘菜单
            if let (
                Ok(show_item),
                Ok(launch_item),
                Ok(gemini_item),
                Ok(notebook_item),
                Ok(flow_item),
                Ok(music_item),
                Ok(aistudio_item),
                Ok(archive_item),
                Ok(quit_item),
            ) = (
                MenuItem::with_id(app, "show", "显示启动器", true, None::<&str>),
                MenuItem::with_id(app, "launch_default", "启动 / 聚焦主账号", true, None::<&str>),
                MenuItem::with_id(app, "open_gemini", "打开 Gemini", true, None::<&str>),
                MenuItem::with_id(app, "open_notebooklm", "打开 NotebookLM", true, None::<&str>),
                MenuItem::with_id(app, "open_flow", "打开 Flow (图/视频)", true, None::<&str>),
                MenuItem::with_id(app, "open_flowmusic", "打开 Flow Music", true, None::<&str>),
                MenuItem::with_id(app, "open_aistudio", "打开 AI Studio (配音)", true, None::<&str>),
                MenuItem::with_id(app, "open_archive", "打开归档目录", true, None::<&str>),
                MenuItem::with_id(app, "quit", "退出", true, None::<&str>),
            ) {
                if let Ok(menu) = Menu::with_items(
                    app,
                    &[
                        &show_item,
                        &launch_item,
                        &gemini_item,
                        &notebook_item,
                        &flow_item,
                        &music_item,
                        &aistudio_item,
                        &archive_item,
                        &quit_item,
                    ],
                ) {
                    let mut builder = TrayIconBuilder::with_id("main-tray")
                        .tooltip("Google AI Pro 工作台")
                        .menu(&menu)
                        .show_menu_on_left_click(false)
                        .on_menu_event(|app, event| match event.id.as_ref() {
                            "show" => show_main_window(app),
                            "launch_default" => {
                                let _ = launch_workspace(app.clone(), "default-pro".to_string(), None);
                            }
                            "open_gemini" => {
                                let _ = launch_workspace(
                                    app.clone(),
                                    "default-pro".to_string(),
                                    Some("gemini".to_string()),
                                );
                            }
                            "open_notebooklm" => {
                                let _ = launch_workspace(
                                    app.clone(),
                                    "default-pro".to_string(),
                                    Some("notebooklm".to_string()),
                                );
                            }
                            "open_flow" => {
                                let _ = launch_workspace(
                                    app.clone(),
                                    "default-pro".to_string(),
                                    Some("flow".to_string()),
                                );
                            }
                            "open_flowmusic" => {
                                let _ = launch_workspace(
                                    app.clone(),
                                    "default-pro".to_string(),
                                    Some("flowmusic".to_string()),
                                );
                            }
                            "open_aistudio" => {
                                let _ = launch_workspace(
                                    app.clone(),
                                    "default-pro".to_string(),
                                    Some("aistudio".to_string()),
                                );
                            }
                            "open_archive" => {
                                let _ = open_archive_dir(app.clone());
                            }
                            "quit" => app.exit(0),
                            _ => {}
                        })
                        .on_tray_icon_event(|tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            } = event
                            {
                                show_main_window(tray.app_handle());
                            }
                        });

                    if let Some(icon) = app.default_window_icon().cloned() {
                        builder = builder.icon(icon);
                    }
                    let _ = builder.build(app);
                }
            }

            // 2. 注册全局快捷键 Cmd/Ctrl + Shift + G 随时呼出工作台启动器
            let _ = app.global_shortcut().on_shortcut(
                "CommandOrControl+Shift+G",
                |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        show_main_window(app);
                    }
                },
            );

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            get_dashboard_state,
            create_profile,
            rename_profile,
            delete_profile,
            get_settings,
            save_and_bind_extension,
            update_storage_settings,
            update_launcher_preferences,
            get_extension_dir_path,
            open_extension_dir,
            open_archive_dir,
            launch_workspace
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_id_validation() {
        assert!(is_valid_profile_id("default-pro"));
        assert!(is_valid_profile_id("profile_123456"));
        assert!(!is_valid_profile_id(""));
        assert!(!is_valid_profile_id("../escape"));
        assert!(!is_valid_profile_id("bad/slash"));
        assert!(!is_valid_profile_id(&"a".repeat(65)));
    }

    #[test]
    fn parse_running_pid_ignores_helpers_and_respects_boundaries() {
        let ps_out = "\
33890 /Applications/Google Chrome.app/... --type=gpu-process --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/default-pro
34001 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/profile-10 --no-first-run
33882 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/default-pro --no-first-run
";
        assert_eq!(parse_running_pid_from_ps_output(ps_out, "default-pro"), Some(33882));
        assert_eq!(parse_running_pid_from_ps_output(ps_out, "profile-1"), None);
        assert_eq!(parse_running_pid_from_ps_output(ps_out, "profile-10"), Some(34001));
    }

    #[test]
    fn incremental_sync_updates_and_prunes() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-sync-test-{}", nanos));
        let src = base.join("src");
        let dst = base.join("dst");

        fs::create_dir_all(src.join("chunks")).unwrap();
        fs::create_dir_all(dst.join("old-dir")).unwrap();
        fs::write(src.join("manifest.json"), b"{\"v\":1}").unwrap();
        fs::write(src.join("chunks/app.js"), b"console.log(1)").unwrap();
        fs::write(dst.join("manifest.json"), b"{\"v\":0}").unwrap();
        fs::write(dst.join("stale.txt"), b"remove-me").unwrap();
        fs::write(dst.join("old-dir/x.js"), b"remove-dir").unwrap();

        sync_dir_incremental(&src, &dst).unwrap();

        assert_eq!(fs::read(dst.join("manifest.json")).unwrap(), b"{\"v\":1}");
        assert_eq!(fs::read(dst.join("chunks/app.js")).unwrap(), b"console.log(1)");
        assert!(!dst.join("stale.txt").exists());
        assert!(!dst.join("old-dir").exists());

        sync_dir_incremental(&src, &dst).unwrap();
        assert_eq!(fs::read(dst.join("manifest.json")).unwrap(), b"{\"v\":1}");

        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn manifest_validation_checks_origin_and_path() {
        let valid = serde_json::json!({
            "name": NATIVE_HOST_NAME,
            "path": "/Applications/Google AI Workspace.app/Contents/MacOS/native_host",
            "type": "stdio",
            "allowed_origins": [format!("chrome-extension://{}/", DEFAULT_EXTENSION_ID)]
        })
        .to_string();

        assert!(validate_native_host_manifest_content(&valid, DEFAULT_EXTENSION_ID));
        assert!(!validate_native_host_manifest_content(&valid, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));

        let missing_path = serde_json::json!({
            "path": "  ",
            "allowed_origins": [format!("chrome-extension://{}/", DEFAULT_EXTENSION_ID)]
        })
        .to_string();
        assert!(!validate_native_host_manifest_content(&missing_path, DEFAULT_EXTENSION_ID));
        assert!(!validate_native_host_manifest_content("not json", DEFAULT_EXTENSION_ID));
    }

    #[test]
    fn ensure_multi_downloads_updates_and_is_idempotent() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let data_dir = std::env::temp_dir().join(format!("gaw-pref-test-{}", nanos));
        let default_dir = data_dir.join("Default");
        fs::create_dir_all(&default_dir).unwrap();

        // Preferences 不存在时返回 Ok(false)
        assert!(!ensure_profile_allow_multi_downloads(&data_dir).unwrap());

        let pref_file = default_dir.join("Preferences");
        fs::write(&pref_file, r#"{"homepage":"https://example.com","profile":{"name":"P1"}}"#)
            .unwrap();

        assert!(ensure_profile_allow_multi_downloads(&data_dir).unwrap());
        assert!(is_multi_downloads_allowed_in_profile(&data_dir));

        let updated: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&pref_file).unwrap()).unwrap();
        assert_eq!(updated["homepage"], "https://example.com");
        assert_eq!(updated["profile"]["name"], "P1");
        for origin in AUTO_DOWNLOAD_ORIGINS {
            assert_eq!(
                updated["profile"]["content_settings"]["exceptions"]["automatic_downloads"]
                    [*origin]["setting"],
                1
            );
        }

        // 第二次调用应保持幂等返回 Ok(false)
        assert!(!ensure_profile_allow_multi_downloads(&data_dir).unwrap());

        fs::remove_dir_all(&data_dir).unwrap();
    }

    #[test]
    fn detects_extension_installed_in_secure_preferences() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let data_dir = std::env::temp_dir().join(format!("gaw-ext-detect-{}", nanos));
        let default_dir = data_dir.join("Default");
        fs::create_dir_all(&default_dir).unwrap();

        assert!(!is_extension_installed_in_profile(&data_dir, DEFAULT_EXTENSION_ID));

        let sec_pref = serde_json::json!({
            "extensions": {
                "settings": {
                    DEFAULT_EXTENSION_ID: { "path": "/tmp/ext" }
                }
            }
        });
        fs::write(default_dir.join("Secure Preferences"), sec_pref.to_string()).unwrap();

        assert!(is_extension_installed_in_profile(&data_dir, DEFAULT_EXTENSION_ID));
        assert_eq!(
            read_profile_extension_path(&data_dir, DEFAULT_EXTENSION_ID).as_deref(),
            Some("/tmp/ext")
        );
        assert!(!is_extension_installed_in_profile(&data_dir, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));

        fs::remove_dir_all(&data_dir).unwrap();
    }

    #[test]
    fn reads_extension_version_label_with_version_name_priority() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gaw-ext-ver-{}", nanos));
        fs::create_dir_all(&dir).unwrap();

        fs::write(
            dir.join("manifest.json"),
            r#"{"version":"3.0.0","version_name":"3.0.0 (20261201-1900)"}"#,
        )
        .unwrap();
        assert_eq!(
            read_extension_version_label(&dir).as_deref(),
            Some("3.0.0 (20261201-1900)")
        );

        fs::write(dir.join("manifest.json"), r#"{"version":"3.0.0"}"#).unwrap();
        assert_eq!(read_extension_version_label(&dir).as_deref(), Some("3.0.0"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_launch_urls_covers_single_all_and_default_mode() {
        assert_eq!(
            resolve_launch_urls(Some("flow"), false),
            vec!["https://flow.google.com/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("flowmusic"), false),
            vec!["https://www.flowmusic.app/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("aistudio"), false),
            vec!["https://aistudio.google.com/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("aistudio-tts"), false),
            vec!["https://aistudio.google.com/generate-speech"]
        );
        assert_eq!(resolve_launch_urls(Some("all"), false).len(), 4);
        assert_eq!(resolve_launch_urls(None, true).len(), 4);
        assert_eq!(
            resolve_launch_urls(None, false),
            vec!["https://gemini.google.com/app"]
        );
    }

    #[test]
    fn sync_native_host_binary_copies_sets_exec_and_is_idempotent() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-bin-sync-{}", nanos));
        fs::create_dir_all(&base).unwrap();
        let src = base.join("src_host");
        let dst = base.join("bin/native_host");

        fs::write(&src, b"#!/bin/sh\necho ok\n").unwrap();
        let res = sync_native_host_binary(&src, &dst).unwrap();
        assert_eq!(res, dst);
        assert_eq!(fs::read(&dst).unwrap(), b"#!/bin/sh\necho ok\n");
        #[cfg(unix)]
        {
            let mode = fs::metadata(&dst).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode & 0o111, 0o111);
        }

        // 第二次调用保持幂等
        sync_native_host_binary(&src, &dst).unwrap();
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn detects_unstable_translocated_or_dmg_host_paths() {
        assert!(is_unstable_host_path(
            "/Volumes/Google AI Workspace/Google AI Workspace.app/Contents/MacOS/native_host"
        ));
        assert!(is_unstable_host_path(
            "/private/var/folders/xx/AppTranslocation/abc/d/Google AI Workspace.app/Contents/MacOS/native_host"
        ));
        assert!(!is_unstable_host_path(
            "/Users/demo/Library/Application Support/ai.workspace.launcher/bin/native_host"
        ));

        let dmg_manifest = serde_json::json!({
            "name": NATIVE_HOST_NAME,
            "path": "/Volumes/Google AI Workspace/Google AI Workspace.app/Contents/MacOS/native_host",
            "allowed_origins": [format!("chrome-extension://{}/", DEFAULT_EXTENSION_ID)]
        })
        .to_string();
        assert!(!validate_native_host_manifest_content(
            &dmg_manifest,
            DEFAULT_EXTENSION_ID
        ));
    }

    #[test]
    fn corrupt_json_backup_helper_recovers_safely() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-corrupt-bak-{}", nanos));
        fs::create_dir_all(&base).unwrap();
        let cfg = base.join("settings.json");
        fs::write(&cfg, b"{broken json").unwrap();

        backup_corrupt_json(&cfg);
        assert!(!cfg.exists());

        let has_backup = fs::read_dir(&base)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with("settings.json.corrupt."));
        assert!(has_backup);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn windows_process_snapshot_parses_single_array_and_matches_profiles_and_drive() {
        let single_json = r#"{"ProcessId":4100,"Name":"chrome.exe","CommandLine":"\"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\" --user-data-dir=\"C:\\Users\\u\\AppData\\Roaming\\ai.workspace.launcher\\chrome-profiles\\profile-1\""}"#;
        let single_snap =
            ProcessSnapshot::Available(parse_windows_process_json(single_json).unwrap());
        assert_eq!(single_snap.profile_state("profile-1"), ProfileRunState::Running(4100));
        assert_eq!(single_snap.profile_state("profile-10"), ProfileRunState::Stopped);
        assert!(!single_snap.is_google_drive_running());

        let array_json = serde_json::json!([
            {
                "ProcessId": 5001,
                "Name": "chrome.exe",
                "CommandLine": r"C:\Chrome\chrome.exe --type=gpu-process --user-data-dir=C:\Data\chrome-profiles\profile-10"
            },
            {
                "ProcessId": 5002,
                "Name": "chrome.exe",
                "CommandLine": r#"C:\Chrome\chrome.exe --user-data-dir="C:\Data\chrome-profiles\profile-10" --no-first-run"#
            },
            {
                "ProcessId": 6001,
                "Name": "GoogleDriveFS.exe",
                "CommandLine": r"C:\Program Files\Google\Drive File Stream\GoogleDriveFS.exe"
            }
        ])
        .to_string();
        let array_snap =
            ProcessSnapshot::Available(parse_windows_process_json(&array_json).unwrap());
        assert_eq!(array_snap.profile_state("profile-10"), ProfileRunState::Running(5002));
        assert_eq!(array_snap.profile_state("profile-1"), ProfileRunState::Stopped);
        assert!(array_snap.is_google_drive_running());

        assert!(parse_windows_process_json("   ").unwrap().is_empty());
        assert_eq!(ProcessSnapshot::Unavailable.profile_state("profile-1"), ProfileRunState::Unknown);
    }

    #[test]
    fn delete_profile_core_preserves_entry_on_error_and_guards_running_or_unknown() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-del-profile-{}", nanos));
        let profiles_dir = base.join("chrome-profiles").join("profile-x");
        let snaps_dir = base.join("quota-snapshots");
        fs::create_dir_all(&profiles_dir).unwrap();
        fs::create_dir_all(&snaps_dir).unwrap();
        fs::write(profiles_dir.join("marker.txt"), b"keep").unwrap();
        fs::write(snaps_dir.join("profile-x.json"), br#"{"profileId":"profile-x"}"#).unwrap();

        let profiles = vec![
            Profile {
                id: "default-pro".into(),
                name: "主账号".into(),
                created_at: 1,
            },
            Profile {
                id: "profile-x".into(),
                name: "副号 X".into(),
                created_at: 2,
            },
        ];
        save_profiles_to_dir(&base, &profiles).unwrap();

        // 1. Running 状态禁止删数据
        let running_err = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Running(1234),
            false,
            |p| fs::remove_dir_all(p),
        )
        .unwrap_err();
        assert!(running_err.contains("正在运行"));

        // 2. Unknown 状态禁止删数据，避免在检测失败时误删目录
        let unknown_err = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Unknown,
            false,
            |p| fs::remove_dir_all(p),
        )
        .unwrap_err();
        assert!(unknown_err.contains("无法可靠检测"));

        // 3. 配置锁活跃禁止删数据
        let lock_err = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Stopped,
            true,
            |p| fs::remove_dir_all(p),
        )
        .unwrap_err();
        assert!(lock_err.contains("配置锁活跃"));

        // 4. 目录删除失败时，profiles.json 必须完整保留该工作区以便用户重试
        let fail_remove = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Stopped,
            false,
            |_| Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "locked")),
        )
        .unwrap_err();
        assert!(fail_remove.contains("已保留在列表中"));
        let persisted_after_fail: Vec<Profile> =
            serde_json::from_str(&fs::read_to_string(base.join("profiles.json")).unwrap()).unwrap();
        assert!(persisted_after_fail.iter().any(|p| p.id == "profile-x"));
        assert!(profiles_dir.exists());

        // 5. 目录删除成功后，一并移除快照与列表条目
        let ok_msg = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Stopped,
            false,
            |p| fs::remove_dir_all(p),
        )
        .unwrap();
        assert!(ok_msg.contains("全部本地浏览器数据"));
        assert!(!profiles_dir.exists());
        assert!(!snaps_dir.join("profile-x.json").exists());
        let persisted_after_ok: Vec<Profile> =
            serde_json::from_str(&fs::read_to_string(base.join("profiles.json")).unwrap()).unwrap();
        assert_eq!(persisted_after_ok.len(), 1);
        assert_eq!(persisted_after_ok[0].id, "default-pro");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn load_quota_snapshots_reads_per_profile_with_legacy_fallback() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-snap-read-{}", nanos));
        fs::create_dir_all(base.join("quota-snapshots")).unwrap();

        fs::write(
            base.join("quota-snapshots.json"),
            serde_json::json!({
                "default-pro": { "profileId": "default-pro", "updatedAt": 10 },
                "legacy-only": { "profileId": "legacy-only", "updatedAt": 5 }
            })
            .to_string(),
        )
        .unwrap();
        fs::write(
            base.join("quota-snapshots/default-pro.json"),
            serde_json::json!({ "profileId": "default-pro", "updatedAt": 99 }).to_string(),
        )
        .unwrap();

        let loaded = load_quota_snapshots(&base);
        assert_eq!(loaded["default-pro"]["updatedAt"], 99);
        assert_eq!(loaded["legacy-only"]["updatedAt"], 5);

        let _ = fs::remove_dir_all(&base);
    }
}
