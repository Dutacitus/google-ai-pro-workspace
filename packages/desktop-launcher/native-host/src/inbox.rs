use crate::protocol::NativeResponse;
use crate::util::{atomic_write_bytes, sanitize_project};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

const INBOX_FILENAME: &str = "storyboard-inbox.json";
const MAX_ITEMS_PER_BATCH: usize = 50;
const MAX_ITEM_CHARS: usize = 4000;
const MAX_QUEUED_BATCHES: usize = 20;

static INBOX_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoryboardInboxItem {
    pub(crate) text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub(crate) kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub(crate) repeat_count: Option<u8>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoryboardInboxBatch {
    pub(crate) id: String,
    pub(crate) project: String,
    pub(crate) mode: String,
    pub(crate) items: Vec<StoryboardInboxItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub(crate) source: Option<String>,
    pub(crate) created_at: u64,
}

fn inbox_path(app_data_root: &Path) -> PathBuf {
    app_data_root.join(INBOX_FILENAME)
}

fn read_inbox_file(path: &Path) -> Vec<StoryboardInboxBatch> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<StoryboardInboxBatch>>(&raw).unwrap_or_default()
}

pub(crate) fn push_storyboard_inbox(
    app_data_root: &Path,
    project: &str,
    mode: &str,
    raw_items: Vec<StoryboardInboxItem>,
    source: Option<String>,
) -> Result<StoryboardInboxBatch, String> {
    let clean_project = sanitize_project(project).unwrap_or_else(|| "默认项目".to_string());
    let clean_mode = if mode.trim().eq_ignore_ascii_case("replace") {
        "replace".to_string()
    } else {
        "append".to_string()
    };

    let mut clean_items = Vec::new();
    for item in raw_items.into_iter().take(MAX_ITEMS_PER_BATCH) {
        let trimmed = item.text.trim();
        if trimmed.is_empty() {
            continue;
        }
        let limited: String = trimmed.chars().take(MAX_ITEM_CHARS).collect();
        let kind = item
            .kind
            .as_deref()
            .map(str::trim)
            .filter(|k| k.eq_ignore_ascii_case("music"))
            .map(|_| "music".to_string());
        let repeat_count = item.repeat_count.filter(|n| matches!(n, 2 | 3));
        clean_items.push(StoryboardInboxItem {
            text: limited,
            kind,
            repeat_count,
        });
    }

    if clean_items.is_empty() {
        return Err("推送的分镜列表为空".to_string());
    }

    let now_secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let seq = INBOX_SEQ.fetch_add(1, Ordering::Relaxed);
    let batch = StoryboardInboxBatch {
        id: format!("inbox-{}-{}", now_secs, seq),
        project: clean_project,
        mode: clean_mode,
        items: clean_items,
        source: source
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        created_at: now_secs,
    };

    let path = inbox_path(app_data_root);
    let mut existing = read_inbox_file(&path);
    existing.push(batch.clone());
    if existing.len() > MAX_QUEUED_BATCHES {
        let drop_n = existing.len() - MAX_QUEUED_BATCHES;
        existing.drain(..drop_n);
    }

    let json = serde_json::to_string_pretty(&existing)
        .map_err(|e| format!("序列化分镜收件箱失败: {}", e))?;
    atomic_write_bytes(&path, json.as_bytes()).map_err(|e| format!("写入分镜收件箱失败: {}", e))?;

    Ok(batch)
}

pub(crate) fn pull_storyboard_inbox(app_data_root: &Path) -> Result<Vec<StoryboardInboxBatch>, String> {
    let path = inbox_path(app_data_root);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let batches = read_inbox_file(&path);
    if batches.is_empty() {
        let _ = fs::remove_file(&path);
        return Ok(Vec::new());
    }
    atomic_write_bytes(&path, b"[]").map_err(|e| format!("清空分镜收件箱失败: {}", e))?;
    Ok(batches)
}

pub(crate) fn handle_pull_storyboard_inbox(app_data_root: &Path) -> NativeResponse {
    match pull_storyboard_inbox(app_data_root) {
        Ok(batches) => {
            let total_items: usize = batches.iter().map(|b| b.items.len()).sum();
            let msg = if batches.is_empty() {
                "暂无外部推送的分镜".to_string()
            } else {
                format!("已拉取 {} 批共 {} 条分镜", batches.len(), total_items)
            };
            NativeResponse::ok_with_data(msg, serde_json::json!({ "batches": batches }))
        }
        Err(e) => NativeResponse::err(e),
    }
}
