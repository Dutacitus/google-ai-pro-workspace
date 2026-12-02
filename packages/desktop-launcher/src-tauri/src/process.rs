use crate::models::ENV_PROBE_TTL;
use crate::storage::detect_google_drive_mount;
use serde::Deserialize;
#[cfg(unix)]
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::Instant;

static ENV_PROBE_CACHE: Mutex<Option<CachedEnvProbe>> = Mutex::new(None);

struct CachedEnvProbe {
    checked_at: Instant,
    chrome_installed: bool,
    ffmpeg_available: bool,
    detected_mount: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ProfileRunState {
    Running(u32),
    Stopped,
    Unknown,
}

impl ProfileRunState {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Running(_) => "running",
            Self::Stopped => "stopped",
            Self::Unknown => "unknown",
        }
    }

    pub(crate) fn is_running(self) -> bool {
        matches!(self, Self::Running(_))
    }
}

#[derive(Debug, Clone)]
pub(crate) struct ProcessEntry {
    pub(crate) pid: u32,
    pub(crate) name: String,
    pub(crate) cmdline: String,
}

#[derive(Debug, Clone)]
pub(crate) enum ProcessSnapshot {
    Available(Vec<ProcessEntry>),
    Unavailable,
}

pub(crate) fn cmdline_matches_profile(cmdline: &str, profile_id: &str) -> bool {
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
pub(crate) fn parse_unix_ps_snapshot(ps_stdout: &str) -> Vec<ProcessEntry> {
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
pub(crate) fn parse_windows_process_json(json_str: &str) -> Result<Vec<ProcessEntry>, String> {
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
    pub(crate) fn profile_state(&self, profile_id: &str) -> ProfileRunState {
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

    pub(crate) fn is_google_drive_running(&self) -> bool {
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

pub(crate) fn capture_process_snapshot() -> ProcessSnapshot {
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
pub(crate) fn parse_running_pid_from_ps_output(ps_stdout: &str, profile_id: &str) -> Option<u32> {
    let entries = parse_unix_ps_snapshot(ps_stdout);
    match ProcessSnapshot::Available(entries).profile_state(profile_id) {
        ProfileRunState::Running(pid) => Some(pid),
        _ => None,
    }
}

pub(crate) fn is_profile_lock_active(data_dir: &Path) -> bool {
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
            match std::fs::OpenOptions::new()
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

pub(crate) fn focus_running_chrome(pid: u32) -> Result<(), String> {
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

pub(crate) fn find_chrome_path() -> Result<PathBuf, String> {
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

pub(crate) fn is_ffmpeg_available() -> bool {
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

pub(crate) fn get_env_probe(force_refresh: bool) -> (bool, bool, Option<String>) {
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

pub(crate) fn open_folder_in_os(path: &Path) -> Result<(), String> {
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
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    Command::new("xdg-open")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
