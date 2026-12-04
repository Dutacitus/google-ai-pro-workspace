use crate::models::{AppSettings, GoogleDriveStatus, Profile};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

pub(crate) fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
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

pub(crate) fn backup_corrupt_json(path: &Path) {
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

pub(crate) fn is_valid_extension_id(ext_id: &str) -> bool {
    let trimmed = ext_id.trim();
    // Chrome 扩展 ID 是公钥哈希的 base16 变体，只使用 a-p
    trimmed.len() == 32 && trimmed.chars().all(|c| matches!(c, 'a'..='p'))
}

pub(crate) fn is_valid_profile_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

pub(crate) fn app_data_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub(crate) fn save_profiles_to_dir(
    app_data_root: &Path,
    profiles: &[Profile],
) -> Result<(), String> {
    let file = app_data_root.join("profiles.json");
    let json = serde_json::to_string_pretty(profiles).map_err(|e| e.to_string())?;
    atomic_write_bytes(&file, json.as_bytes())
}

pub(crate) fn save_profiles(app: &AppHandle, profiles: &[Profile]) -> Result<(), String> {
    save_profiles_to_dir(&app_data_path(app)?, profiles)
}

pub(crate) fn save_settings(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let file = app_data_path(app)?.join("settings.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write_bytes(&file, json.as_bytes())
}

pub(crate) fn read_profiles_from_dir(app_data_root: &Path) -> Result<Vec<Profile>, String> {
    let file = app_data_root.join("profiles.json");
    let default_profiles = || {
        vec![Profile {
            id: "default-pro".into(),
            name: "主账号 (Google AI Pro)".into(),
            created_at: 0,
        }]
    };
    if !file.exists() {
        let default_list = default_profiles();
        save_profiles_to_dir(app_data_root, &default_list)?;
        return Ok(default_list);
    }
    let content = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    match serde_json::from_str::<Vec<Profile>>(&content) {
        Ok(list) if !list.is_empty() => Ok(list),
        _ => {
            backup_corrupt_json(&file);
            let default_list = default_profiles();
            save_profiles_to_dir(app_data_root, &default_list)?;
            Ok(default_list)
        }
    }
}

pub(crate) fn default_local_archive_dir() -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join("GoogleAIWorkspaceArchive")
}

pub(crate) fn detect_google_drive_mount() -> Option<PathBuf> {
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

pub(crate) fn resolve_active_archive_root_with(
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

pub(crate) fn build_drive_status_with_probe(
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

pub(crate) fn load_quota_snapshots(app_data_root: &Path) -> HashMap<String, serde_json::Value> {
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
