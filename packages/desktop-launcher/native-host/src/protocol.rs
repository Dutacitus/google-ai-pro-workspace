use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::time::Duration;

pub(crate) const MAX_MSG_LEN: usize = 10 * 1024 * 1024; // 10MB 输入安全上限
pub(crate) const MAX_RESPONSE_LEN: usize = 1024 * 1024; // Chrome Native Messaging 输出 1MB 上限
pub(crate) const MAX_READ_PREVIEW_BYTES: u64 = 512 * 1024; // 单次预览读取上限 512KB
pub(crate) const MAX_MEDIA_CHUNK_BYTES: usize = 512 * 1024; // 单片音频传输上限 512KB (Base64 后 < 700KB)
pub(crate) const MAX_AUDIO_PREVIEW_BYTES: u64 = 25 * 1024 * 1024; // 音频内联试听上限 25MB
pub(crate) const FFPROBE_TIMEOUT: Duration = Duration::from_secs(5);
pub(crate) const FFMPEG_BASE_TIMEOUT: Duration = Duration::from_secs(600);
pub(crate) const FFMPEG_MAX_TIMEOUT: Duration = Duration::from_secs(4 * 60 * 60);
/// 每秒成片时长额外放宽的处理时间
pub(crate) const FFMPEG_TIMEOUT_SECS_PER_OUTPUT_SEC: f64 = 10.0;
pub(crate) const DRIVE_RUNNING_CACHE_TTL: Duration = Duration::from_secs(15);
pub(crate) const MAX_STDOUT_BYTES: usize = 2 * 1024 * 1024;
pub(crate) const MAX_STDERR_TAIL_BYTES: usize = 128 * 1024;
pub(crate) const MAX_DIAG_LOG_BYTES: u64 = 1_048_576;
pub(crate) const MAX_META_CACHE_ENTRIES: usize = 2000;
pub(crate) const DEFAULT_EXTENSION_ID: &str = "kbadebomkplhalnhfgolijmdfajopieo";
pub(crate) const NATIVE_HOST_NAME: &str = "ai.workspace.native_host";
pub(crate) const COLAB_NOTEBOOK_TEMPLATE: &str =
    include_str!("../../../../docs/GoogleAIWorkspace_Composer.ipynb");

#[derive(Deserialize)]
pub(crate) struct NativeRequest {
    pub(crate) action: String,
    #[serde(default)]
    pub(crate) payload: Option<serde_json::Value>,
}

#[derive(Deserialize)]
pub(crate) struct ArchivePayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
    pub(crate) filename: String,
    pub(crate) content: String,
}

#[derive(Deserialize, Default)]
pub(crate) struct ListArchivesPayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct ReadArchivePayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
    pub(crate) filename: String,
}

#[derive(Deserialize)]
pub(crate) struct DeleteArchivePayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
    pub(crate) filename: String,
}

#[derive(Deserialize, Default)]
pub(crate) struct OpenArchiveDirPayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct SyncSnapshotPayload {
    #[serde(default)]
    pub(crate) profile_id: Option<String>,
    #[serde(default)]
    pub(crate) quotas: serde_json::Value,
    #[serde(default)]
    pub(crate) usage: Option<serde_json::Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SetStorageSettingsPayload {
    pub(crate) sync_enabled: bool,
    #[serde(default)]
    pub(crate) move_downloads: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncMediaFilePayload {
    pub(crate) source_path: String,
    #[serde(default)]
    pub(crate) project: Option<String>,
    #[serde(default)]
    pub(crate) move_file: Option<bool>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListProjectMediaPayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClipTrimRange {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) start_sec: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) end_sec: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerateContactSheetPayload {
    pub(crate) project: String,
    pub(crate) filename: String,
    #[serde(default)]
    pub(crate) cols: Option<u32>,
    #[serde(default)]
    pub(crate) rows: Option<u32>,
    #[serde(default)]
    pub(crate) thumb_width: Option<u32>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ComposeVideoPayload {
    pub(crate) project: String,
    pub(crate) video_filenames: Vec<String>,
    #[serde(default)]
    pub(crate) voiceover_filename: Option<String>,
    #[serde(default)]
    pub(crate) audio_filename: Option<String>,
    #[serde(default)]
    pub(crate) crossfade_sec: Option<f64>,
    #[serde(default)]
    pub(crate) bgm_volume: Option<f64>,
    #[serde(default)]
    pub(crate) transition: Option<String>,
    #[serde(default)]
    pub(crate) aspect_ratio: Option<String>,
    #[serde(default)]
    pub(crate) subtitle_text: Option<String>,
    #[serde(default)]
    pub(crate) clip_trims: HashMap<String, ClipTrimRange>,
    #[serde(default)]
    pub(crate) muted_videos: Vec<String>,
    #[serde(default)]
    pub(crate) duck_bgm: Option<bool>,
    #[serde(default)]
    pub(crate) stream_progress: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ComposeImageVideoPayload {
    pub(crate) project: String,
    pub(crate) image_filenames: Vec<String>,
    #[serde(default)]
    pub(crate) voiceover_filename: Option<String>,
    #[serde(default)]
    pub(crate) audio_filename: Option<String>,
    #[serde(default)]
    pub(crate) seconds_per_image: Option<f64>,
    #[serde(default)]
    pub(crate) crossfade_sec: Option<f64>,
    #[serde(default)]
    pub(crate) bgm_volume: Option<f64>,
    #[serde(default)]
    pub(crate) transition: Option<String>,
    #[serde(default)]
    pub(crate) aspect_ratio: Option<String>,
    #[serde(default)]
    pub(crate) subtitle_text: Option<String>,
    #[serde(default)]
    pub(crate) stream_progress: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReadMediaChunkPayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
    pub(crate) filename: String,
    #[serde(default)]
    pub(crate) offset_bytes: Option<u64>,
    #[serde(default)]
    pub(crate) chunk_bytes: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProcessAudioPayload {
    pub(crate) project: String,
    pub(crate) filename: String,
    #[serde(default)]
    pub(crate) start_sec: Option<f64>,
    #[serde(default)]
    pub(crate) end_sec: Option<f64>,
    #[serde(default)]
    pub(crate) fade_in_sec: Option<f64>,
    #[serde(default)]
    pub(crate) fade_out_sec: Option<f64>,
    #[serde(default)]
    pub(crate) format: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExportColabPayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
    #[serde(default)]
    pub(crate) plan: Option<ColabPlanPayload>,
    #[serde(default)]
    pub(crate) time_zone: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SaveColabPlanPayload {
    pub(crate) project: String,
    pub(crate) plan: ColabPlanPayload,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ColabStatusPayload {
    #[serde(default)]
    pub(crate) project: String,
}

/// 工作台当前的合成设置，字段含义与 `ComposeVideoPayload` 一致
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ColabPlanPayload {
    #[serde(default)]
    pub(crate) video_filenames: Vec<String>,
    #[serde(default)]
    pub(crate) voiceover_filename: Option<String>,
    #[serde(default)]
    pub(crate) audio_filename: Option<String>,
    #[serde(default)]
    pub(crate) crossfade_sec: Option<f64>,
    #[serde(default)]
    pub(crate) bgm_volume: Option<f64>,
    #[serde(default)]
    pub(crate) transition: Option<String>,
    #[serde(default)]
    pub(crate) aspect_ratio: Option<String>,
    #[serde(default)]
    pub(crate) subtitle_text: Option<String>,
    #[serde(default)]
    pub(crate) clip_trims: HashMap<String, ClipTrimRange>,
    #[serde(default)]
    pub(crate) muted_videos: Vec<String>,
    #[serde(default)]
    pub(crate) duck_bgm: Option<bool>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScanRecentDownloadsPayload {
    #[serde(default)]
    pub(crate) project: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecentDownloadCandidate {
    pub(crate) filename: String,
    pub(crate) kind: String,
    pub(crate) path: String,
    pub(crate) size_bytes: u64,
    pub(crate) updated_at: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(default)]
pub(crate) struct AppSettings {
    pub(crate) extension_id: String,
    pub(crate) google_drive_sync_enabled: bool,
    pub(crate) google_drive_root: Option<String>,
    pub(crate) move_downloads_to_workspace: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            extension_id: DEFAULT_EXTENSION_ID.to_string(),
            google_drive_sync_enabled: false,
            google_drive_root: None,
            move_downloads_to_workspace: false,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectMediaEntry {
    pub(crate) filename: String,
    pub(crate) kind: String,
    pub(crate) path: String,
    pub(crate) size_bytes: u64,
    pub(crate) updated_at: u64,
    pub(crate) source: String,
    pub(crate) is_output: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) duration_sec: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) height: Option<u32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MediaMetaCacheEntry {
    pub(crate) size_bytes: u64,
    pub(crate) updated_at: u64,
    #[serde(default)]
    pub(crate) duration_sec: Option<f64>,
    #[serde(default)]
    pub(crate) width: Option<u32>,
    #[serde(default)]
    pub(crate) height: Option<u32>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackfillReport {
    pub(crate) copied: usize,
    pub(crate) skipped: usize,
    pub(crate) failed: usize,
    pub(crate) copied_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) last_error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StorageStatusResponse {
    pub(crate) detected_mount: Option<String>,
    pub(crate) drive_running: bool,
    pub(crate) sync_enabled: bool,
    pub(crate) move_downloads: bool,
    pub(crate) active_dir: String,
    pub(crate) ffmpeg_available: bool,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ArchiveFileEntry {
    pub(crate) project: String,
    pub(crate) filename: String,
    pub(crate) path: String,
    pub(crate) updated_at: u64,
    pub(crate) size_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProfileQuotaSnapshot {
    pub(crate) profile_id: String,
    pub(crate) updated_at: u64,
    pub(crate) quotas: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) usage: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub(crate) struct NativeResponse {
    pub(crate) ok: bool,
    pub(crate) message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) data: Option<serde_json::Value>,
}

impl NativeResponse {
    pub(crate) fn ok(message: impl Into<String>) -> Self {
        Self {
            ok: true,
            message: message.into(),
            data: None,
        }
    }

    pub(crate) fn ok_with_data(message: impl Into<String>, data: serde_json::Value) -> Self {
        Self {
            ok: true,
            message: message.into(),
            data: Some(data),
        }
    }

    pub(crate) fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            message: message.into(),
            data: None,
        }
    }

    pub(crate) fn err_with_data(message: impl Into<String>, data: serde_json::Value) -> Self {
        Self {
            ok: false,
            message: message.into(),
            data: Some(data),
        }
    }
}

pub(crate) fn read_message_from<R: Read>(reader: &mut R) -> io::Result<Option<String>> {
    let mut len_bytes = [0u8; 4];
    match reader.read_exact(&mut len_bytes) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let len = u32::from_le_bytes(len_bytes) as usize;
    if len == 0 || len > MAX_MSG_LEN {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Message size out of allowed bounds",
        ));
    }
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf)?;
    Ok(Some(String::from_utf8_lossy(&buf).into_owned()))
}

pub(crate) fn write_message_to<W: Write>(writer: &mut W, resp: &NativeResponse) -> io::Result<()> {
    let mut json = serde_json::to_string(resp)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;

    if json.len() > MAX_RESPONSE_LEN {
        let truncated = NativeResponse {
            ok: false,
            message: format!(
                "响应超过 1MB 上限，已截断：{}",
                resp.message.chars().take(512).collect::<String>()
            ),
            data: None,
        };
        json = serde_json::to_string(&truncated)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
    }

    let len = (json.len() as u32).to_le_bytes();
    writer.write_all(&len)?;
    writer.write_all(json.as_bytes())?;
    writer.flush()
}
