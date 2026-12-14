use crate::archive::{handle_archive_text, handle_list_archives, handle_read_archive};
use crate::compose::{
    handle_compose_project_video_with_progress, handle_generate_contact_sheet,
    handle_process_audio,
};
use crate::doctor::build_default_doctor_report;
use crate::inbox::{push_storyboard_inbox, StoryboardInboxItem};
use crate::media::handle_list_project_media;
use crate::protocol::{
    ArchivePayload, ComposeVideoPayload, GenerateContactSheetPayload, ListArchivesPayload,
    ListProjectMediaPayload, ProcessAudioPayload, ProfileQuotaSnapshot, ReadArchivePayload,
};
use crate::util::{default_downloads_workspace_root, resolve_active_archive_root};
use serde_json::{json, Value};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::Path;

const MCP_PROTOCOL_VERSION: &str = "2024-11-05";

fn read_all_quota_snapshots(app_data_root: &Path) -> Vec<ProfileQuotaSnapshot> {
    let mut out = Vec::new();
    let snap_dir = app_data_root.join("quota-snapshots");
    if let Ok(entries) = fs::read_dir(&snap_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(parsed) = serde_json::from_str::<ProfileQuotaSnapshot>(&raw) {
                    out.push(parsed);
                }
            }
        }
    }
    if out.is_empty() {
        let legacy = app_data_root.join("quota-snapshots.json");
        if let Ok(raw) = fs::read_to_string(&legacy) {
            if let Ok(map) = serde_json::from_str::<serde_json::Map<String, Value>>(&raw) {
                for (profile_id, val) in map {
                    if let Ok(mut parsed) = serde_json::from_value::<ProfileQuotaSnapshot>(val) {
                        if parsed.profile_id.is_empty() {
                            parsed.profile_id = profile_id;
                        }
                        out.push(parsed);
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| a.profile_id.cmp(&b.profile_id));
    out
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "workspace_list_projects",
            "description": "List workspace projects and archived text files.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Optional project filter" }
                }
            }
        },
        {
            "name": "workspace_list_media",
            "description": "List video, audio, and image files under a workspace project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Project name" }
                },
                "required": ["project"]
            }
        },
        {
            "name": "workspace_get_quotas",
            "description": "Read latest cached AI Credits and usage snapshots across Chrome profiles.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "workspace_read_archive",
            "description": "Read a text/markdown archive file from a workspace project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string" },
                    "filename": { "type": "string" }
                },
                "required": ["filename"]
            }
        },
        {
            "name": "workspace_save_archive",
            "description": "Save a text or markdown note/script into a workspace project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string" },
                    "filename": { "type": "string" },
                    "content": { "type": "string" }
                },
                "required": ["filename", "content"]
            }
        },
        {
            "name": "workspace_push_storyboard",
            "description": "Push storyboard shots or Flow Music prompts into the extension storyboard inbox for a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Target project name (defaults to 默认项目)" },
                    "mode": { "type": "string", "enum": ["append", "replace"], "description": "Whether to append or replace the queue" },
                    "source": { "type": "string", "description": "Optional caller label (e.g. Claude Code / Cursor)" },
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "text": { "type": "string" },
                                "kind": { "type": "string", "enum": ["video", "music"] },
                                "repeatCount": { "type": "integer", "minimum": 1, "maximum": 3 }
                            },
                            "required": ["text"]
                        }
                    }
                },
                "required": ["items"]
            }
        },
        {
            "name": "workspace_compose_video",
            "description": "Compose project videos/audio/subtitles using local FFmpeg with optional per-clip trims, muted clips, and BGM ducking.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string" },
                    "videoFilenames": { "type": "array", "items": { "type": "string" } },
                    "voiceoverFilename": { "type": "string" },
                    "audioFilename": { "type": "string" },
                    "transition": { "type": "string" },
                    "crossfadeSec": { "type": "number" },
                    "bgmVolume": { "type": "number" },
                    "aspectRatio": { "type": "string" },
                    "subtitleText": { "type": "string" },
                    "clipTrims": {
                        "type": "object",
                        "description": "Per-clip trim windows keyed by video filename ({ startSec, endSec })",
                        "additionalProperties": {
                            "type": "object",
                            "properties": {
                                "startSec": { "type": "number" },
                                "endSec": { "type": "number" }
                            }
                        }
                    },
                    "mutedVideos": { "type": "array", "items": { "type": "string" } },
                    "duckBgm": { "type": "boolean" }
                },
                "required": ["project", "videoFilenames"]
            }
        },
        {
            "name": "workspace_inspect_clip_frames",
            "description": "Generate an evenly sampled JPEG contact sheet (default 4x3 = 12 frames, or 3x3 for 9-grid final check) to inspect defects or pick clean trim windows.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string" },
                    "filename": { "type": "string" },
                    "cols": { "type": "integer", "minimum": 2, "maximum": 6 },
                    "rows": { "type": "integer", "minimum": 2, "maximum": 5 },
                    "thumbWidth": { "type": "integer", "minimum": 120, "maximum": 480 }
                },
                "required": ["project", "filename"]
            }
        },
        {
            "name": "workspace_process_audio",
            "description": "Trim or apply fade-in/fade-out to an audio file using local FFmpeg.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string" },
                    "filename": { "type": "string" },
                    "startSec": { "type": "number" },
                    "endSec": { "type": "number" },
                    "fadeInSec": { "type": "number" },
                    "fadeOutSec": { "type": "number" },
                    "format": { "type": "string", "enum": ["mp3", "wav"] }
                },
                "required": ["project", "filename"]
            }
        },
        {
            "name": "workspace_doctor",
            "description": "Run unified workspace health check (FFmpeg, Native Host, extension sync, profiles, storage) with redacted output.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        }
    ])
}

fn tool_ok(text: impl Into<String>) -> Value {
    json!({
        "content": [{ "type": "text", "text": text.into() }],
        "isError": false
    })
}

fn tool_err(text: impl Into<String>) -> Value {
    json!({
        "content": [{ "type": "text", "text": text.into() }],
        "isError": true
    })
}

fn format_native_response(resp: crate::protocol::NativeResponse) -> Value {
    let payload = json!({
        "ok": resp.ok,
        "message": resp.message,
        "data": resp.data
    });
    let text = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string());
    if resp.ok {
        tool_ok(text)
    } else {
        tool_err(text)
    }
}

fn call_tool(
    name: &str,
    args: Value,
    app_data_root: &Path,
    archive_root: &Path,
) -> Result<Value, (i64, String)> {
    match name {
        "workspace_list_projects" => {
            let project = args
                .get("project")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let resp = handle_list_archives(archive_root, ListArchivesPayload { project });
            Ok(format_native_response(resp))
        }
        "workspace_list_media" => {
            let payload: ListProjectMediaPayload = serde_json::from_value(args)
                .map_err(|e| (-32602, format!("Invalid args for workspace_list_media: {}", e)))?;
            let resp = handle_list_project_media(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                payload,
            );
            Ok(format_native_response(resp))
        }
        "workspace_get_quotas" => {
            let snapshots = read_all_quota_snapshots(app_data_root);
            let text = serde_json::to_string_pretty(&json!({ "snapshots": snapshots }))
                .unwrap_or_else(|_| "{}".to_string());
            Ok(tool_ok(text))
        }
        "workspace_read_archive" => {
            let payload: ReadArchivePayload = serde_json::from_value(args)
                .map_err(|e| (-32602, format!("Invalid args for workspace_read_archive: {}", e)))?;
            Ok(format_native_response(handle_read_archive(archive_root, payload)))
        }
        "workspace_save_archive" => {
            let payload: ArchivePayload = serde_json::from_value(args)
                .map_err(|e| (-32602, format!("Invalid args for workspace_save_archive: {}", e)))?;
            Ok(format_native_response(handle_archive_text(archive_root, payload)))
        }
        "workspace_push_storyboard" => {
            let project = args
                .get("project")
                .and_then(|v| v.as_str())
                .unwrap_or("默认项目");
            let mode = args
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("append");
            let source = args
                .get("source")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let raw_items = args
                .get("items")
                .cloned()
                .ok_or_else(|| (-32602, "Missing required field: items".to_string()))?;
            let items: Vec<StoryboardInboxItem> = serde_json::from_value(raw_items)
                .map_err(|e| (-32602, format!("Invalid items array: {}", e)))?;
            match push_storyboard_inbox(app_data_root, project, mode, items, source) {
                Ok(batch) => {
                    let body = serde_json::to_string_pretty(&json!({
                        "queued": true,
                        "batch": batch
                    }))
                    .unwrap_or_else(|_| "{}".to_string());
                    Ok(tool_ok(body))
                }
                Err(msg) => Ok(tool_err(msg)),
            }
        }
        "workspace_compose_video" => {
            let payload: ComposeVideoPayload = serde_json::from_value(args)
                .map_err(|e| (-32602, format!("Invalid args for workspace_compose_video: {}", e)))?;
            let resp = handle_compose_project_video_with_progress(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                payload,
                None,
                None,
            );
            Ok(format_native_response(resp))
        }
        "workspace_inspect_clip_frames" => {
            let payload: GenerateContactSheetPayload = serde_json::from_value(args).map_err(|e| {
                (
                    -32602,
                    format!("Invalid args for workspace_inspect_clip_frames: {}", e),
                )
            })?;
            let resp = handle_generate_contact_sheet(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                payload,
            );
            if !resp.ok {
                return Ok(format_native_response(resp));
            }
            let Some(mut data) = resp.data else {
                return Ok(tool_err("Missing contact sheet data"));
            };
            let b64 = data
                .as_object_mut()
                .and_then(|map| map.remove("base64"))
                .and_then(|v| v.as_str().map(str::to_string))
                .unwrap_or_default();
            let meta_text = serde_json::to_string_pretty(&json!({
                "ok": true,
                "message": resp.message,
                "data": data
            }))
            .unwrap_or(resp.message);
            if b64.is_empty() {
                Ok(tool_ok(meta_text))
            } else {
                Ok(json!({
                    "content": [
                        { "type": "text", "text": meta_text },
                        { "type": "image", "data": b64, "mimeType": "image/jpeg" }
                    ],
                    "isError": false
                }))
            }
        }
        "workspace_process_audio" => {
            let payload: ProcessAudioPayload = serde_json::from_value(args)
                .map_err(|e| (-32602, format!("Invalid args for workspace_process_audio: {}", e)))?;
            let resp = handle_process_audio(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                payload,
            );
            Ok(format_native_response(resp))
        }
        "workspace_doctor" => {
            let report = build_default_doctor_report(app_data_root, archive_root);
            let text = serde_json::to_string_pretty(&report).unwrap_or_else(|_| report.markdown_report.clone());
            Ok(tool_ok(text))
        }
        _ => Err((-32601, format!("Unknown tool: {}", name))),
    }
}

fn jsonrpc_ok(id: Value, result: Value) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
    .to_string()
}

fn jsonrpc_err(id: Value, code: i64, message: impl Into<String>) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message.into()
        }
    })
    .to_string()
}

/// 纯函数 JSON-RPC 2.0 请求处理器：通知（无 id）返回 `None`，请求返回单行 JSON 响应
pub(crate) fn handle_mcp_request_line(
    line: &str,
    app_data_root: &Path,
    archive_root: &Path,
) -> Option<String> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }

    let req: Value = match serde_json::from_str(trimmed) {
        Ok(v) => v,
        Err(e) => return Some(jsonrpc_err(Value::Null, -32700, format!("Parse error: {}", e))),
    };

    let Some(id) = req.get("id").cloned() else {
        // JSON-RPC notifications (e.g. notifications/initialized) MUST NOT produce a response
        return None;
    };
    if id.is_null() {
        return None;
    }

    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    match method {
        "initialize" => Some(jsonrpc_ok(
            id,
            json!({
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "google-ai-workspace",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
        )),
        "ping" => Some(jsonrpc_ok(id, json!({}))),
        "tools/list" => Some(jsonrpc_ok(id, json!({ "tools": tool_definitions() }))),
        "tools/call" => {
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if name.is_empty() {
                return Some(jsonrpc_err(id, -32602, "Missing tool name"));
            }
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match call_tool(name, args, app_data_root, archive_root) {
                Ok(res) => Some(jsonrpc_ok(id, res)),
                Err((code, msg)) => Some(jsonrpc_err(id, code, msg)),
            }
        }
        other => Some(jsonrpc_err(id, -32601, format!("Method not found: {}", other))),
    }
}

pub(crate) fn run_mcp_server(app_data_root: &Path) {
    let stdin = io::stdin();
    let mut stdout = io::stdout().lock();
    for line_res in stdin.lock().lines() {
        let Ok(line) = line_res else {
            break;
        };
        let active_archive_root = resolve_active_archive_root(app_data_root);
        if let Some(resp_line) =
            handle_mcp_request_line(&line, app_data_root, &active_archive_root)
        {
            if writeln!(stdout, "{}", resp_line).is_err() {
                break;
            }
            if stdout.flush().is_err() {
                break;
            }
        }
    }
}
