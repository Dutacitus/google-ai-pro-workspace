use serde::{Deserialize, Serialize};
use std::time::Duration;

pub(crate) const NATIVE_HOST_NAME: &str = "ai.workspace.native_host";
pub(crate) const DEFAULT_EXTENSION_ID: &str = "kbadebomkplhalnhfgolijmdfajopieo";
pub(crate) const ENV_PROBE_TTL: Duration = Duration::from_secs(60);

pub(crate) const AUTO_DOWNLOAD_ORIGINS: &[&str] = &[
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

#[derive(Debug, Serialize, Clone)]
pub struct ProfileRuntimeItem {
    pub id: String,
    pub running: bool,
    pub running_state: String,
    pub snapshot: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Clone)]
pub struct RuntimeStatus {
    pub profiles: Vec<ProfileRuntimeItem>,
    pub drive_running: bool,
}
