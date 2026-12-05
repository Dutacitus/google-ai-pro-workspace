use crate::protocol::{
    AppSettings, DRIVE_RUNNING_CACHE_TTL, MAX_DIAG_LOG_BYTES, MAX_STDERR_TAIL_BYTES,
    MAX_STDOUT_BYTES,
};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, UNIX_EPOCH};

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

pub(crate) fn unique_tmp_path(dir: &Path, label: &str, ext: &str) -> PathBuf {
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let safe_label: String = label
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .take(40)
        .collect();
    let clean_label = if safe_label.is_empty() {
        "tmp"
    } else {
        safe_label.as_str()
    };
    dir.join(format!(".{}.{}.{}.{}", clean_label, pid, seq, ext))
}

pub(crate) fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;
    let label = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let tmp = unique_tmp_path(parent, label, "tmp");
    if let Err(e) = (|| -> io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        fs::rename(&tmp, target)?;
        Ok(())
    })() {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

/// 先复制到同目录临时文件、落盘并核对大小后改名；保留修改时间，素材列表依赖它排序
pub(crate) fn copy_file_atomic(src: &Path, dst: &Path) -> Result<(), String> {
    let parent = dst.parent().unwrap_or_else(|| Path::new("."));
    let label = dst.file_name().and_then(|s| s.to_str()).unwrap_or("file");
    let tmp = unique_tmp_path(parent, label, "part");
    let result = (|| -> io::Result<()> {
        let written = fs::copy(src, &tmp)?;
        let source = fs::metadata(src)?;
        if written != source.len() {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "复制后大小不一致"));
        }
        if let Ok(file) = fs::OpenOptions::new().write(true).open(&tmp) {
            if let Ok(modified) = source.modified() {
                let _ = file.set_modified(modified);
            }
            file.sync_all()?;
        }
        fs::rename(&tmp, dst)
    })();
    result.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum DriveState {
    Ready,
    Unavailable,
    Disabled,
}

impl DriveState {
    pub(crate) fn unavailable_reason(self) -> Option<&'static str> {
        match self {
            DriveState::Ready => None,
            DriveState::Unavailable => Some("Google Drive 桌面版未运行或未找到云盘目录"),
            DriveState::Disabled => Some("未开启云盘同步"),
        }
    }
}

/// `archive_root` 须来自 `resolve_active_archive_root`：仅当云盘可写时它才不是本机默认目录
pub(crate) fn drive_state(app_data_root: &Path, archive_root: &Path) -> DriveState {
    if !load_app_settings(app_data_root).google_drive_sync_enabled {
        DriveState::Disabled
    } else if archive_root == default_archive_root() {
        DriveState::Unavailable
    } else {
        DriveState::Ready
    }
}

pub(crate) fn append_diag_log(app_data_root: &Path, level: &str, msg: &str) {
    let log_dir = app_data_root.join("logs");
    if fs::create_dir_all(&log_dir).is_err() {
        return;
    }
    let log_path = log_dir.join("native_host.log");
    if let Ok(meta) = fs::metadata(&log_path) {
        if meta.len() > MAX_DIAG_LOG_BYTES {
            let rotated = log_dir.join("native_host.log.1");
            let _ = fs::remove_file(&rotated);
            let _ = fs::rename(&log_path, &rotated);
        }
    }
    let ts = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let sanitized_msg = msg.replace(['\r', '\n'], " ");
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&log_path) {
        let _ = writeln!(file, "[{}][{}] {}", ts, level, sanitized_msg);
    }
}

pub(crate) struct CommandRunOutput {
    pub(crate) status: ExitStatus,
    pub(crate) stdout: Vec<u8>,
    pub(crate) stderr: Vec<u8>,
}

fn read_capped_stream<R: Read>(mut reader: R, max_bytes: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut buf = [0u8; 8192];
    while let Ok(n) = reader.read(&mut buf) {
        if n == 0 {
            break;
        }
        if out.len() < max_bytes {
            let take = (max_bytes - out.len()).min(n);
            out.extend_from_slice(&buf[..take]);
        }
    }
    out
}

pub(crate) fn read_tail_stream<R: Read>(mut reader: R, max_tail_bytes: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut buf = [0u8; 8192];
    while let Ok(n) = reader.read(&mut buf) {
        if n == 0 {
            break;
        }
        out.extend_from_slice(&buf[..n]);
        if out.len() > max_tail_bytes.saturating_mul(2) {
            let drop_len = out.len() - max_tail_bytes;
            out.drain(..drop_len);
        }
    }
    if out.len() > max_tail_bytes {
        let drop_len = out.len() - max_tail_bytes;
        out.drain(..drop_len);
    }
    out
}

pub(crate) fn run_command_with_timeout(
    bin: &Path,
    args: &[String],
    timeout: Duration,
) -> Result<CommandRunOutput, String> {
    let mut child = Command::new(bin)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动子进程失败: {}", e))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_handle = std::thread::spawn(move || {
        stdout_pipe
            .map(|r| read_capped_stream(r, MAX_STDOUT_BYTES))
            .unwrap_or_default()
    });
    let stderr_handle = std::thread::spawn(move || {
        stderr_pipe
            .map(|r| read_tail_stream(r, MAX_STDERR_TAIL_BYTES))
            .unwrap_or_default()
    });

    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let stdout = stdout_handle.join().unwrap_or_default();
                let stderr = stderr_handle.join().unwrap_or_default();
                return Ok(CommandRunOutput {
                    status,
                    stdout,
                    stderr,
                });
            }
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = stdout_handle.join();
                    let _ = stderr_handle.join();
                    return Err(format!("命令执行超时（>{}s）", timeout.as_secs()));
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_handle.join();
                let _ = stderr_handle.join();
                return Err(format!("等待子进程状态失败: {}", e));
            }
        }
    }
}

pub(crate) fn truncate_utf8_prefix(s: &str, max_bytes: usize) -> String {
    let mut limited = String::new();
    for ch in s.chars() {
        if limited.len() + ch.len_utf8() > max_bytes {
            break;
        }
        limited.push(ch);
    }
    limited
}

fn clean_filename_chars(raw: &str, fallback: &str) -> Option<String> {
    let normalized = raw.replace('\\', "/");
    let base = Path::new(&normalized)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(fallback);

    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_control()
                || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            {
                '_'
            } else if c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' ') {
                c
            } else {
                '_'
            }
        })
        .collect();

    let trimmed = cleaned.trim_matches(|c| c == '.' || c == ' ');
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// 严防路径穿越：剥离 Unix/Windows 目录层级，允许保留中文/Unicode 安全文件名
pub(crate) fn sanitize_segment(raw: &str, fallback: &str, max_bytes: usize) -> String {
    let Some(trimmed) = clean_filename_chars(raw, fallback) else {
        return fallback.to_string();
    };

    let limited = truncate_utf8_prefix(&trimmed, max_bytes);
    let final_name = limited.trim_matches(|c| c == '.' || c == ' ');
    if final_name.is_empty() {
        fallback.to_string()
    } else {
        final_name.to_string()
    }
}

pub(crate) fn sanitize_filename(raw: &str) -> String {
    let Some(trimmed) = clean_filename_chars(raw, "archive.md") else {
        return "archive.md".to_string();
    };
    if trimmed.len() <= 200 {
        return trimmed;
    }

    if let Some(dot_idx) = trimmed.rfind('.') {
        let (raw_stem, ext_part) = trimmed.split_at(dot_idx);
        let ext = &ext_part[1..];
        if !raw_stem.is_empty()
            && !ext.is_empty()
            && ext.len() <= 10
            && ext.chars().all(|c| c.is_ascii_alphanumeric())
            && 200 > ext_part.len()
        {
            let clean_stem = raw_stem.trim_end_matches(['.', ' ']);
            let limited_stem = truncate_utf8_prefix(clean_stem, 200 - ext_part.len());
            let final_stem = limited_stem.trim_matches(['.', ' ']);
            if !final_stem.is_empty() {
                return format!("{}{}", final_stem, ext_part);
            }
        }
    }

    let limited = truncate_utf8_prefix(&trimmed, 200);
    let final_name = limited.trim_matches(['.', ' ']);
    if final_name.is_empty() {
        "archive.md".to_string()
    } else {
        final_name.to_string()
    }
}

pub(crate) fn sanitize_project(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() || t == "根目录" {
        return None;
    }
    Some(sanitize_segment(t, "默认项目", 80))
}

pub(crate) fn home_dir() -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home)
}

pub(crate) fn default_archive_root() -> PathBuf {
    home_dir().join("GoogleAIWorkspaceArchive")
}

pub(crate) fn default_downloads_workspace_root() -> PathBuf {
    home_dir().join("Downloads/GoogleAIWorkspace")
}

/// 云盘不可用时归档与下载素材落在本机的两个根目录
pub(crate) fn local_workspace_roots() -> [PathBuf; 2] {
    [default_archive_root(), default_downloads_workspace_root()]
}

pub(crate) fn load_app_settings(app_data_root: &Path) -> AppSettings {
    let file = app_data_root.join("settings.json");
    if let Ok(content) = fs::read_to_string(file) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&content) {
            return parsed;
        }
    }
    AppSettings::default()
}

pub(crate) fn save_app_settings(app_data_root: &Path, settings: &AppSettings) -> io::Result<()> {
    let target = app_data_root.join("settings.json");
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
    atomic_write_bytes(&target, json.as_bytes())
}

pub(crate) fn detect_google_drive_mount() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let cloud_dir = home_dir().join("Library/CloudStorage");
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
        let candidates = [
            PathBuf::from(r"G:\My Drive"),
            home_dir().join("Google Drive").join("My Drive"),
        ];
        candidates.into_iter().find(|p| p.is_dir())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

pub(crate) fn is_google_drive_running() -> bool {
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("ps").args(["-ax", "-o", "comm="]).output() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            return stdout.lines().any(|line| {
                let t = line.trim();
                t == "Google Drive"
                    || t.ends_with("/Google Drive")
                    || t.contains("Google Drive.app/")
            });
        }
        false
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(out) = Command::new("tasklist").output() {
            let stdout = String::from_utf8_lossy(&out.stdout).to_lowercase();
            return stdout.contains("googledrivefs.exe");
        }
        false
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        false
    }
}

#[derive(serde::Serialize, serde::Deserialize)]
struct DriveRunningCache {
    running: bool,
    checked_at_ms: u64,
}

fn unix_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

const DRIVE_RUNNING_CACHE_FILE: &str = "drive-running-cache.json";

/// 实时探测并刷新缓存
pub(crate) fn refresh_google_drive_running(app_data_root: &Path) -> bool {
    let running = is_google_drive_running();
    let entry = DriveRunningCache {
        running,
        checked_at_ms: unix_millis(),
    };
    if let Ok(json) = serde_json::to_string(&entry) {
        let _ = atomic_write_bytes(&app_data_root.join(DRIVE_RUNNING_CACHE_FILE), json.as_bytes());
    }
    running
}

pub(crate) fn read_cached_drive_running(app_data_root: &Path) -> Option<bool> {
    let raw = fs::read_to_string(app_data_root.join(DRIVE_RUNNING_CACHE_FILE)).ok()?;
    let entry: DriveRunningCache = serde_json::from_str(&raw).ok()?;
    let age = unix_millis().checked_sub(entry.checked_at_ms)?;
    (u128::from(age) < DRIVE_RUNNING_CACHE_TTL.as_millis()).then_some(entry.running)
}

/// 每条原生消息都会拉起一个宿主进程（试听音频时连续数十条），用短期磁盘缓存避免反复扫描进程表
fn is_google_drive_running_cached(app_data_root: &Path) -> bool {
    read_cached_drive_running(app_data_root)
        .unwrap_or_else(|| refresh_google_drive_running(app_data_root))
}

pub(crate) fn resolve_active_archive_root(app_data_root: &Path) -> PathBuf {
    let settings = load_app_settings(app_data_root);
    if settings.google_drive_sync_enabled && is_google_drive_running_cached(app_data_root) {
        if let Some(ref custom) = settings.google_drive_root {
            let trimmed = custom.trim();
            if !trimmed.is_empty() {
                let path = PathBuf::from(trimmed);
                if path.parent().map(|p| p.exists()).unwrap_or(false) {
                    return path;
                }
            }
        }
        if let Some(mount) = detect_google_drive_mount() {
            return mount.join("GoogleAIWorkspace");
        }
    }
    default_archive_root()
}

fn find_binary(env_var: &str, bin_name: &str) -> Option<PathBuf> {
    if let Ok(custom) = std::env::var(env_var) {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_file() {
                return Some(p);
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    let candidates = [
        format!("/opt/homebrew/bin/{}", bin_name),
        format!("/usr/local/bin/{}", bin_name),
        format!("/usr/bin/{}", bin_name),
    ];
    #[cfg(target_os = "windows")]
    let candidates = [
        format!(r"C:\ffmpeg\bin\{}.exe", bin_name),
        format!(r"C:\ProgramData\chocolatey\bin\{}.exe", bin_name),
    ];

    for c in candidates {
        let p = PathBuf::from(c);
        if p.is_file() {
            return Some(p);
        }
    }

    let lookup_cmd = if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    };
    if let Ok(out) = Command::new(lookup_cmd).arg(bin_name).output() {
        if out.status.success() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            if let Some(first) = stdout.lines().next() {
                let p = PathBuf::from(first.trim());
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }

    None
}

pub(crate) fn find_ffmpeg_bin() -> Option<PathBuf> {
    find_binary("FFMPEG_PATH", "ffmpeg")
}

pub(crate) fn find_ffprobe_bin() -> Option<PathBuf> {
    find_binary("FFPROBE_PATH", "ffprobe")
}

pub(crate) fn default_app_data_root() -> PathBuf {
    if let Ok(override_dir) = std::env::var("GAW_APP_DATA_ROOT") {
        let trimmed = override_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(target_os = "macos")]
    {
        home_dir()
            .join("Library/Application Support")
            .join("ai.workspace.launcher")
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            PathBuf::from(appdata).join("ai.workspace.launcher")
        } else {
            home_dir().join(".ai.workspace.launcher")
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        home_dir().join(".ai.workspace.launcher")
    }
}

pub(crate) fn file_mtime_secs(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub(crate) fn validate_existing_filename(raw: &str) -> Option<&str> {
    if raw.is_empty()
        || raw == "."
        || raw == ".."
        || raw.contains('/')
        || raw.contains('\\')
        || raw.chars().any(|c| c == '\0' || c.is_control())
    {
        return None;
    }
    let file_part = Path::new(raw).file_name().and_then(|s| s.to_str())?;
    if file_part != raw {
        return None;
    }
    Some(raw)
}

pub(crate) fn check_canonical_under(
    dir: &Path,
    file: &Path,
    escape_err: &str,
) -> Result<PathBuf, String> {
    let canon_dir = fs::canonicalize(dir).map_err(|e| format!("校验目录失败: {}", e))?;
    let canon_file = fs::canonicalize(file).map_err(|e| format!("校验目标文件路径失败: {}", e))?;
    if !canon_file.starts_with(&canon_dir) {
        return Err(escape_err.to_string());
    }
    Ok(canon_file)
}

pub(crate) fn find_matching_file_in_dir(
    dir: &Path,
    exact_name: &str,
    escape_err: &str,
) -> Result<Option<PathBuf>, String> {
    if !dir.is_dir() {
        return Ok(None);
    }

    let direct = dir.join(exact_name);
    if direct.is_file() {
        return check_canonical_under(dir, &direct, escape_err).map(Some);
    }

    let target_sanitized = sanitize_filename(exact_name);
    if target_sanitized != exact_name {
        let sanitized_path = dir.join(&target_sanitized);
        if sanitized_path.is_file() {
            return check_canonical_under(dir, &sanitized_path, escape_err).map(Some);
        }
    }

    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let entry_name = entry.file_name().to_string_lossy().to_string();
            if entry_name.starts_with('.') {
                continue;
            }
            if sanitize_filename(&entry_name) == target_sanitized {
                return check_canonical_under(dir, &path, escape_err).map(Some);
            }
        }
    }

    Ok(None)
}

pub(crate) fn open_dir_in_os(dir: &Path) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(dir).spawn()?;
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer").arg(dir).spawn()?;
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("xdg-open").arg(dir).spawn()?;
        Ok(())
    }
}

pub(crate) fn open_file_in_os(file: &Path) -> io::Result<()> {
    open_dir_in_os(file)
}

pub(crate) fn reveal_file_in_os(file: &Path, fallback_dir: &Path) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let _ = fallback_dir;
        Command::new("open").arg("-R").arg(file).spawn()?;
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        let _ = fallback_dir;
        Command::new("explorer")
            .arg(format!("/select,{}", file.display()))
            .spawn()?;
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let target = file.parent().unwrap_or(fallback_dir);
        Command::new("xdg-open").arg(target).spawn()?;
        Ok(())
    }
}

pub(crate) fn detect_media_kind(filename: &str) -> Option<&'static str> {
    let ext = Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())?;
    match ext.as_str() {
        "mp4" | "webm" | "mov" | "m4v" => Some("video"),
        "mp3" | "wav" | "m4a" | "ogg" | "aac" | "flac" => Some("audio"),
        "png" | "jpg" | "jpeg" | "webp" | "gif" => Some("image"),
        _ => None,
    }
}

pub(crate) fn current_timestamp_label() -> String {
    #[cfg(not(target_os = "windows"))]
    if let Ok(out) = Command::new("date").arg("+%Y%m%d-%H%M%S").output() {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return s;
            }
        }
    }
    let secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("{}", secs)
}

pub(crate) fn unique_dest_path(dir: &Path, filename: &str) -> PathBuf {
    let direct = dir.join(filename);
    if !direct.exists() {
        return direct;
    }
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = Path::new(filename).extension().and_then(|s| s.to_str());
    for idx in 1..1000 {
        let candidate_name = match ext {
            Some(e) if !e.is_empty() => format!("{}-{}.{}", stem, idx, e),
            _ => format!("{}-{}", stem, idx),
        };
        let candidate = dir.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    direct
}

pub(crate) fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    if input.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}
