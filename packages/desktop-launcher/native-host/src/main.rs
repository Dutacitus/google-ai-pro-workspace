mod archive;
mod compose;
mod media;
mod protocol;
mod quota;
mod util;

use archive::{
    handle_archive_text, handle_delete_archive, handle_export_colab_notebook,
    handle_get_storage_status, handle_list_archives, handle_open_archive_dir,
    handle_read_archive, handle_set_storage_settings,
};
use compose::{
    handle_compose_image_video_with_progress, handle_compose_project_video_with_progress,
    handle_process_audio, CancelCheck, ProgressCallback,
};
use media::{
    handle_list_project_media, handle_open_archive_file, handle_read_media_chunk,
    handle_reveal_archive_file, handle_sync_media_file, scan_recent_downloads_in,
};
use protocol::{
    read_message_from, write_message_to, ArchivePayload, ComposeImageVideoPayload,
    ComposeVideoPayload, DeleteArchivePayload, ExportColabPayload, ListArchivesPayload,
    ListProjectMediaPayload, NativeRequest, NativeResponse, OpenArchiveDirPayload,
    ProcessAudioPayload, ReadArchivePayload, ReadMediaChunkPayload, ScanRecentDownloadsPayload,
    SetStorageSettingsPayload, SyncMediaFilePayload, SyncSnapshotPayload,
};
use quota::{detect_profile_id_from_parent, handle_sync_quota_snapshot};
use std::io;
use std::path::Path;
use std::sync::mpsc;
use std::time::UNIX_EPOCH;
use util::{
    default_app_data_root, default_downloads_workspace_root, home_dir, resolve_active_archive_root,
};

fn dispatch_request(
    raw: &str,
    archive_root: &Path,
    app_data_root: &Path,
    detected_profile: Option<String>,
) -> NativeResponse {
    let req = match serde_json::from_str::<NativeRequest>(raw) {
        Ok(r) => r,
        Err(e) => return NativeResponse::err(format!("协议解析失败: {}", e)),
    };

    match req.action.as_str() {
        "ARCHIVE_TEXT" => match req.payload.map(serde_json::from_value::<ArchivePayload>) {
            Some(Ok(p)) => handle_archive_text(archive_root, p),
            Some(Err(e)) => NativeResponse::err(format!("归档参数无效: {}", e)),
            None => NativeResponse::err("缺少归档内容"),
        },
        "LIST_ARCHIVES" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<ListArchivesPayload>(v).ok())
                .unwrap_or_default();
            handle_list_archives(archive_root, p)
        }
        "READ_ARCHIVE" => match req.payload.map(serde_json::from_value::<ReadArchivePayload>) {
            Some(Ok(p)) => handle_read_archive(archive_root, p),
            Some(Err(e)) => NativeResponse::err(format!("读取参数无效: {}", e)),
            None => NativeResponse::err("缺少目标文件名"),
        },
        "DELETE_ARCHIVE" => match req.payload.map(serde_json::from_value::<DeleteArchivePayload>) {
            Some(Ok(p)) => handle_delete_archive(archive_root, p),
            Some(Err(e)) => NativeResponse::err(format!("删除参数无效: {}", e)),
            None => NativeResponse::err("缺少目标文件名"),
        },
        "OPEN_ARCHIVE_DIR" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<OpenArchiveDirPayload>(v).ok())
                .unwrap_or_default();
            handle_open_archive_dir(archive_root, p)
        }
        "OPEN_ARCHIVE_FILE" => match req.payload.map(serde_json::from_value::<ReadArchivePayload>) {
            Some(Ok(p)) => {
                handle_open_archive_file(archive_root, &default_downloads_workspace_root(), p)
            }
            Some(Err(e)) => NativeResponse::err(format!("文件参数无效: {}", e)),
            None => NativeResponse::err("缺少目标文件名"),
        },
        "REVEAL_ARCHIVE_FILE" => {
            match req.payload.map(serde_json::from_value::<ReadArchivePayload>) {
                Some(Ok(p)) => {
                    handle_reveal_archive_file(archive_root, &default_downloads_workspace_root(), p)
                }
                Some(Err(e)) => NativeResponse::err(format!("定位参数无效: {}", e)),
                None => NativeResponse::err("缺少目标文件名"),
            }
        }
        "DELETE_MEDIA_FILE" => {
            match req.payload.map(serde_json::from_value::<DeleteArchivePayload>) {
                Some(Ok(p)) => media::handle_delete_media_file(
                    archive_root,
                    &default_downloads_workspace_root(),
                    p,
                ),
                Some(Err(e)) => NativeResponse::err(format!("删除参数无效: {}", e)),
                None => NativeResponse::err("缺少目标文件名"),
            }
        }
        "SCAN_RECENT_DOWNLOADS" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<ScanRecentDownloadsPayload>(v).ok())
                .unwrap_or_default();
            let now_secs = std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs();
            scan_recent_downloads_in(
                &home_dir().join("Downloads"),
                archive_root,
                &default_downloads_workspace_root(),
                p.project.as_deref(),
                now_secs,
            )
        }
        "IMPORT_DOWNLOAD_FILE" => {
            match req.payload.map(serde_json::from_value::<SyncMediaFilePayload>) {
                Some(Ok(p)) => handle_sync_media_file(
                    archive_root,
                    app_data_root,
                    &home_dir().join("Downloads"),
                    p,
                ),
                Some(Err(e)) => NativeResponse::err(format!("导入参数无效: {}", e)),
                None => NativeResponse::err("缺少下载文件路径"),
            }
        }
        "GET_STORAGE_STATUS" => handle_get_storage_status(archive_root, app_data_root),
        "SET_STORAGE_SETTINGS" => {
            match req
                .payload
                .map(serde_json::from_value::<SetStorageSettingsPayload>)
            {
                Some(Ok(p)) => handle_set_storage_settings(app_data_root, p),
                Some(Err(e)) => NativeResponse::err(format!("存储设置参数无效: {}", e)),
                None => NativeResponse::err("缺少存储设置参数"),
            }
        }
        "SYNC_MEDIA_FILE" => {
            match req.payload.map(serde_json::from_value::<SyncMediaFilePayload>) {
                Some(Ok(p)) => handle_sync_media_file(archive_root, app_data_root, &home_dir(), p),
                Some(Err(e)) => NativeResponse::err(format!("同步媒体参数无效: {}", e)),
                None => NativeResponse::err("缺少媒体文件路径"),
            }
        }
        "LIST_PROJECT_MEDIA" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<ListProjectMediaPayload>(v).ok())
                .unwrap_or_default();
            handle_list_project_media(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                p,
            )
        }
        "COMPOSE_PROJECT_VIDEO" => {
            match req.payload.map(serde_json::from_value::<ComposeVideoPayload>) {
                Some(Ok(p)) => handle_compose_project_video_with_progress(
                    archive_root,
                    &default_downloads_workspace_root(),
                    app_data_root,
                    p,
                    None,
                    None,
                ),
                Some(Err(e)) => NativeResponse::err(format!("视频合成参数无效: {}", e)),
                None => NativeResponse::err("缺少合成参数"),
            }
        }
        "COMPOSE_IMAGE_VIDEO" => {
            match req
                .payload
                .map(serde_json::from_value::<ComposeImageVideoPayload>)
            {
                Some(Ok(p)) => handle_compose_image_video_with_progress(
                    archive_root,
                    &default_downloads_workspace_root(),
                    app_data_root,
                    p,
                    None,
                    None,
                ),
                Some(Err(e)) => NativeResponse::err(format!("图文合成参数无效: {}", e)),
                None => NativeResponse::err("缺少图文合成参数"),
            }
        }
        "READ_MEDIA_CHUNK" => {
            match req.payload.map(serde_json::from_value::<ReadMediaChunkPayload>) {
                Some(Ok(p)) => handle_read_media_chunk(
                    archive_root,
                    &default_downloads_workspace_root(),
                    p,
                ),
                Some(Err(e)) => NativeResponse::err(format!("读取音频分片参数无效: {}", e)),
                None => NativeResponse::err("缺少音频分片参数"),
            }
        }
        "PROCESS_AUDIO" => {
            match req.payload.map(serde_json::from_value::<ProcessAudioPayload>) {
                Some(Ok(p)) => handle_process_audio(
                    archive_root,
                    &default_downloads_workspace_root(),
                    app_data_root,
                    p,
                ),
                Some(Err(e)) => NativeResponse::err(format!("音频处理参数无效: {}", e)),
                None => NativeResponse::err("缺少音频处理参数"),
            }
        }
        "CANCEL_COMPOSE" => NativeResponse::ok("当前无进行中的合成任务"),
        "EXPORT_COLAB_NOTEBOOK" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<ExportColabPayload>(v).ok())
                .unwrap_or_default();
            handle_export_colab_notebook(archive_root, p)
        }
        "SYNC_QUOTA_SNAPSHOT" => {
            match req.payload.map(serde_json::from_value::<SyncSnapshotPayload>) {
                Some(Ok(p)) => handle_sync_quota_snapshot(app_data_root, p, detected_profile),
                Some(Err(e)) => NativeResponse::err(format!("快照参数无效: {}", e)),
                None => NativeResponse::err("缺少快照内容"),
            }
        }
        "PING" => NativeResponse::ok("PONG"),
        _ => NativeResponse::err(format!(
            "不支持的原生操作：{}（请升级并重启桌面启动器）",
            req.action
        )),
    }
}

fn is_cancel_message(raw: &str) -> bool {
    serde_json::from_str::<NativeRequest>(raw)
        .map(|r| r.action == "CANCEL_COMPOSE")
        .unwrap_or(false)
}

fn try_handle_streaming_compose(
    raw: &str,
    archive_root: &Path,
    app_data_root: &Path,
    should_cancel: CancelCheck<'_>,
    on_progress: ProgressCallback<'_>,
) -> Option<NativeResponse> {
    let req = serde_json::from_str::<NativeRequest>(raw).ok()?;
    match req.action.as_str() {
        "COMPOSE_PROJECT_VIDEO" => {
            let p = serde_json::from_value::<ComposeVideoPayload>(req.payload?).ok()?;
            if !p.stream_progress.unwrap_or(false) {
                return None;
            }
            Some(handle_compose_project_video_with_progress(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                p,
                Some(should_cancel),
                Some(on_progress),
            ))
        }
        "COMPOSE_IMAGE_VIDEO" => {
            let p = serde_json::from_value::<ComposeImageVideoPayload>(req.payload?).ok()?;
            if !p.stream_progress.unwrap_or(false) {
                return None;
            }
            Some(handle_compose_image_video_with_progress(
                archive_root,
                &default_downloads_workspace_root(),
                app_data_root,
                p,
                Some(should_cancel),
                Some(on_progress),
            ))
        }
        _ => None,
    }
}

fn main() {
    let mut stdout = io::stdout().lock();
    let app_data_root = default_app_data_root();
    let detected_profile = detect_profile_id_from_parent();

    let (tx, rx) = mpsc::channel::<io::Result<Option<String>>>();
    std::thread::spawn(move || {
        let mut stdin = io::stdin().lock();
        loop {
            let res = read_message_from(&mut stdin);
            let done = !matches!(res, Ok(Some(_)));
            if tx.send(res).is_err() || done {
                break;
            }
        }
    });

    while let Ok(Ok(Some(raw))) = rx.recv() {
        let active_archive_root = resolve_active_archive_root(&app_data_root);
        let resp = {
            let mut canceled = false;
            let mut should_cancel = || -> bool {
                if canceled {
                    return true;
                }
                while let Ok(item) = rx.try_recv() {
                    match item {
                        Ok(Some(msg)) if is_cancel_message(&msg) => {
                            canceled = true;
                            return true;
                        }
                        Ok(Some(_)) => {}
                        Ok(None) | Err(_) => {
                            canceled = true;
                            return true;
                        }
                    }
                }
                false
            };
            let mut on_progress =
                |percent: u8, elapsed_sec: f64, out_time_sec: f64, total_sec: f64| {
                    let ev = NativeResponse::ok_with_data(
                        format!("正在合成视频... {}%", percent),
                        serde_json::json!({
                            "event": "progress",
                            "percent": percent,
                            "elapsedSec": (elapsed_sec * 10.0).round() / 10.0,
                            "outTimeSec": (out_time_sec * 10.0).round() / 10.0,
                            "totalSec": (total_sec * 10.0).round() / 10.0,
                        }),
                    );
                    let _ = write_message_to(&mut stdout, &ev);
                };

            try_handle_streaming_compose(
                &raw,
                &active_archive_root,
                &app_data_root,
                &mut should_cancel,
                &mut on_progress,
            )
            .unwrap_or_else(|| {
                dispatch_request(
                    &raw,
                    &active_archive_root,
                    &app_data_root,
                    detected_profile.clone(),
                )
            })
        };
        if write_message_to(&mut stdout, &resp).is_err() {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compose::{
        build_ffmpeg_compose_args, build_ffmpeg_image_compose_args, build_srt_content,
        handle_compose_image_video, handle_compose_project_video, normalize_transition,
        resolve_media_in_project, ComposeRenderOptions, VideoClipMeta,
    };
    use crate::media::{find_safe_project_file, handle_delete_media_file};
    use crate::protocol::{MediaMetaCacheEntry, ProfileQuotaSnapshot, MAX_MSG_LEN};
    use crate::quota::{
        extract_profile_id_from_cmdline, extract_profile_id_from_win_proc_table,
        parse_win_proc_chain_json, WinProcInfo,
    };
    use crate::util::{
        atomic_write_bytes, find_ffmpeg_bin, find_ffprobe_bin, run_command_with_timeout,
        sanitize_filename, sanitize_project,
    };
    use std::collections::HashMap;
    use std::fs;
    use std::io::Cursor;
    use std::path::PathBuf;
    use std::process::Command;
    use std::time::Duration;

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("gaw-nh-{}-{}", label, nanos))
    }

    #[test]
    fn sanitize_keeps_chinese_and_blocks_traversal() {
        assert_eq!(sanitize_filename("prompt-123.md"), "prompt-123.md");
        assert_eq!(sanitize_filename("分镜脚本-v1.md"), "分镜脚本-v1.md");
        assert_eq!(sanitize_filename("../../.zshrc"), "zshrc");
        assert_eq!(sanitize_filename("..\\..\\evil.txt"), "evil.txt");
        assert_eq!(sanitize_filename(".."), "archive.md");
        assert_eq!(sanitize_project("../../短片A"), Some("短片A".to_string()));
        assert_eq!(sanitize_project("根目录"), None);

        let long_flow = format!("{}_1080p.mp4", "Cyberpunk_neon_rain_camera_dolly".repeat(8));
        let truncated = sanitize_filename(&long_flow);
        assert!(truncated.len() <= 200);
        assert!(truncated.ends_with(".mp4"));
    }

    #[test]
    fn extract_profile_id_works_for_macos_and_windows() {
        assert_eq!(
            extract_profile_id_from_cmdline(
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/default-pro --no-first-run"
            ),
            Some("default-pro".to_string())
        );
        assert_eq!(
            extract_profile_id_from_cmdline(
                r"C:\Program Files\Google\Chrome\chrome.exe --user-data-dir=C:\Users\u\AppData\Roaming\ai.workspace.launcher\chrome-profiles\profile-12345"
            ),
            Some("profile-12345".to_string())
        );
        assert_eq!(extract_profile_id_from_cmdline("chrome --no-first-run"), None);
    }

    #[test]
    fn archive_list_and_read_roundtrip() {
        let root = temp_dir("arch");
        let app_data = temp_dir("appdata");

        let resp = dispatch_request(
            r#"{"action":"ARCHIVE_TEXT","payload":{"project":"短片A","filename":"../../镜头1.md","content":"hello 分镜"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(resp.ok, "{}", resp.message);
        assert!(root.join("短片A/镜头1.md").is_file());

        let list = dispatch_request(r#"{"action":"LIST_ARCHIVES"}"#, &root, &app_data, None);
        assert!(list.ok);
        let data = list.data.unwrap();
        assert_eq!(data["projects"], serde_json::json!(["短片A"]));
        assert_eq!(data["files"][0]["filename"], "镜头1.md");
        assert_eq!(data["files"][0]["project"], "短片A");

        let read = dispatch_request(
            r#"{"action":"READ_ARCHIVE","payload":{"project":"短片A","filename":"镜头1.md"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(read.ok);
        assert_eq!(read.data.unwrap()["content"], "hello 分镜");

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&app_data);
    }

    #[test]
    fn quota_snapshot_per_profile_and_rejects_unidentified() {
        let root = temp_dir("snap_arch");
        let app_data = temp_dir("snap_data");

        let r1 = dispatch_request(
            r#"{"action":"SYNC_QUOTA_SNAPSHOT","payload":{"quotas":{"flow":{"text":"剩余: 800 积分","updatedAt":1,"status":"ok"}}}}"#,
            &root,
            &app_data,
            Some("default-pro".to_string()),
        );
        assert!(r1.ok, "{}", r1.message);
        assert_eq!(r1.data.as_ref().unwrap()["profileId"], "default-pro");

        let r2 = dispatch_request(
            r#"{"action":"SYNC_QUOTA_SNAPSHOT","payload":{"quotas":{"flow":{"text":"剩余: 1200 积分","updatedAt":2,"status":"ok"}}}}"#,
            &root,
            &app_data,
            Some("profile-2".to_string()),
        );
        assert!(r2.ok, "{}", r2.message);
        assert_eq!(r2.data.as_ref().unwrap()["profileId"], "profile-2");

        // 无有效归属且无有效 payload.profile_id 时必须显式拒绝，绝不静默写入 default-chrome
        let r_unknown = dispatch_request(
            r#"{"action":"SYNC_QUOTA_SNAPSHOT","payload":{"quotas":{"flow":{"text":"剩余: 100 积分","updatedAt":3,"status":"ok"}}}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(!r_unknown.ok);
        assert_eq!(
            r_unknown
                .data
                .as_ref()
                .and_then(|d| d.get("code"))
                .and_then(|c| c.as_str()),
            Some("UNKNOWN_PROFILE")
        );
        assert!(!app_data.join("quota-snapshots/default-chrome.json").exists());

        let snap1: ProfileQuotaSnapshot = serde_json::from_str(
            &fs::read_to_string(app_data.join("quota-snapshots/default-pro.json")).unwrap(),
        )
        .unwrap();
        let snap2: ProfileQuotaSnapshot = serde_json::from_str(
            &fs::read_to_string(app_data.join("quota-snapshots/profile-2.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(snap1.quotas["flow"]["text"], "剩余: 800 积分");
        assert_eq!(snap2.quotas["flow"]["text"], "剩余: 1200 积分");

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&app_data);
    }

    #[test]
    fn windows_parent_process_chain_extraction_handles_helpers_and_cycles() {
        let single_json = r#"{"ProcessId":400,"ParentProcessId":300,"CommandLine":"\"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\" --user-data-dir=\"C:\\Users\\demo\\AppData\\Roaming\\ai.workspace.launcher\\chrome-profiles\\profile-win-1\""}"#;
        let single = parse_win_proc_chain_json(single_json);
        assert_eq!(single.len(), 1);
        assert_eq!(
            extract_profile_id_from_win_proc_table(400, &single),
            Some("profile-win-1".to_string())
        );

        let chain_json = serde_json::json!([
            {
                "ProcessId": 1000,
                "ParentProcessId": 900,
                "CommandLine": "native_host.exe chrome-extension://kbadebomkplhalnhfgolijmdfajopieo/"
            },
            {
                "ProcessId": 900,
                "ParentProcessId": 800,
                "CommandLine": "cmd.exe /c helper"
            },
            {
                "ProcessId": 800,
                "ParentProcessId": 100,
                "CommandLine": r"C:\Chrome\chrome.exe --user-data-dir=C:\Data\chrome-profiles\profile-win-2 --no-first-run"
            }
        ])
        .to_string();
        let chain = parse_win_proc_chain_json(&chain_json);
        assert_eq!(
            extract_profile_id_from_win_proc_table(1000, &chain),
            Some("profile-win-2".to_string())
        );

        // 环形 PPID 不会死循环
        let cycle = vec![
            WinProcInfo {
                pid: 10,
                parent_pid: 20,
                command_line: "a.exe".to_string(),
            },
            WinProcInfo {
                pid: 20,
                parent_pid: 10,
                command_line: "b.exe".to_string(),
            },
        ];
        assert_eq!(extract_profile_id_from_win_proc_table(10, &cycle), None);
        assert!(parse_win_proc_chain_json("  ").is_empty());
    }

    #[test]
    fn stdio_binary_framing_roundtrip_and_bounds() {
        let resp = NativeResponse::ok("已归档");
        let mut buf = Vec::new();
        write_message_to(&mut buf, &resp).unwrap();

        let mut cursor = Cursor::new(buf);
        let decoded_str = read_message_from(&mut cursor).unwrap().unwrap();
        let decoded: NativeResponse = serde_json::from_str(&decoded_str).unwrap();
        assert_eq!(decoded, resp);
        assert_eq!(read_message_from(&mut cursor).unwrap(), None);

        let oversized = ((MAX_MSG_LEN as u32) + 1).to_le_bytes();
        let mut bad_cursor = Cursor::new(oversized.to_vec());
        assert!(read_message_from(&mut bad_cursor).is_err());
    }

    #[test]
    fn delete_archive_works_and_blocks_traversal() {
        let base = temp_dir("del_base");
        let root = base.join("archive");
        let app_data = base.join("appdata");
        fs::create_dir_all(root.join("短片B")).unwrap();
        fs::write(root.join("短片B/shot1.md"), "shot body").unwrap();
        let sibling = base.join("outside.txt");
        fs::write(&sibling, "keep me").unwrap();

        let del_ok = dispatch_request(
            r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"shot1.md"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(del_ok.ok, "{}", del_ok.message);
        assert!(!root.join("短片B/shot1.md").exists());

        let del_missing = dispatch_request(
            r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"shot1.md"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(!del_missing.ok);

        let del_traversal = dispatch_request(
            r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"../../outside.txt"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(!del_traversal.ok);
        assert!(sibling.is_file());

        #[cfg(unix)]
        {
            let link_path = root.join("短片B/escape.md");
            std::os::unix::fs::symlink(&sibling, &link_path).unwrap();
            let del_sym = dispatch_request(
                r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"escape.md"}}"#,
                &root,
                &app_data,
                None,
            );
            assert!(!del_sym.ok);
            assert_eq!(del_sym.message, "拒绝删除归档目录之外的文件");
            assert!(sibling.is_file());
        }

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn sync_media_file_copies_and_moves_safely() {
        let base = temp_dir("sync_media");
        let root = base.join("archive");
        let app_data = base.join("appdata");
        let downloads = base.join("downloads");
        fs::create_dir_all(&downloads).unwrap();

        let src_vid = downloads.join("clip1.mp4");
        fs::write(&src_vid, b"fake-mp4-bytes").unwrap();

        let copy_res = handle_sync_media_file(
            &root,
            &app_data,
            &base,
            SyncMediaFilePayload {
                source_path: src_vid.display().to_string(),
                project: Some("短片C".to_string()),
                move_file: Some(false),
            },
        );
        assert!(copy_res.ok, "{}", copy_res.message);
        assert!(src_vid.is_file());
        assert!(root.join("短片C/clip1.mp4").is_file());

        // 第二次同步同名文件应自动避免覆盖
        let copy_dup = handle_sync_media_file(
            &root,
            &app_data,
            &base,
            SyncMediaFilePayload {
                source_path: src_vid.display().to_string(),
                project: Some("短片C".to_string()),
                move_file: Some(true),
            },
        );
        assert!(copy_dup.ok, "{}", copy_dup.message);
        assert!(!src_vid.exists());
        assert!(root.join("短片C/clip1-1.mp4").is_file());

        // 不支持的扩展名必须拒绝
        let bad_ext = downloads.join("script.exe");
        fs::write(&bad_ext, b"nope").unwrap();
        let bad_res = handle_sync_media_file(
            &root,
            &app_data,
            &base,
            SyncMediaFilePayload {
                source_path: bad_ext.display().to_string(),
                project: Some("短片C".to_string()),
                move_file: Some(false),
            },
        );
        assert!(!bad_res.ok);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn export_colab_notebook_writes_valid_json() {
        let root = temp_dir("colab_nb");
        let app_data = temp_dir("colab_data");

        let resp = dispatch_request(
            r#"{"action":"EXPORT_COLAB_NOTEBOOK","payload":{"project":"短片X"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(resp.ok, "{}", resp.message);
        let nb_path = root.join("GoogleAIWorkspace_Composer.ipynb");
        assert!(nb_path.is_file());

        let raw = fs::read_to_string(&nb_path).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed["nbformat"], 4);
        assert!(parsed["cells"].as_array().unwrap().len() >= 4);
        assert!(raw.contains("短片X"));

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&app_data);
    }

    #[test]
    fn delete_media_file_validates_extension_and_traversal() {
        let base = temp_dir("del_media");
        let root = base.join("archive");
        let dl = base.join("downloads");
        fs::create_dir_all(root.join("项目1")).unwrap();
        fs::create_dir_all(dl.join("项目1")).unwrap();
        fs::write(root.join("项目1/clip.mp4"), b"vid").unwrap();
        fs::write(root.join("项目1/notes.md"), b"doc").unwrap();
        let outside = base.join("outside.mp4");
        fs::write(&outside, b"keep").unwrap();

        let ok_res = handle_delete_media_file(
            &root,
            &dl,
            DeleteArchivePayload {
                project: Some("项目1".to_string()),
                filename: "clip.mp4".to_string(),
            },
        );
        assert!(ok_res.ok, "{}", ok_res.message);
        assert!(!root.join("项目1/clip.mp4").exists());

        let non_media = handle_delete_media_file(
            &root,
            &dl,
            DeleteArchivePayload {
                project: Some("项目1".to_string()),
                filename: "notes.md".to_string(),
            },
        );
        assert!(!non_media.ok);
        assert!(root.join("项目1/notes.md").is_file());

        let trav = handle_delete_media_file(
            &root,
            &dl,
            DeleteArchivePayload {
                project: Some("项目1".to_string()),
                filename: "../../outside.mp4".to_string(),
            },
        );
        assert!(!trav.ok);
        assert!(outside.is_file());

        #[cfg(unix)]
        {
            let link_path = root.join("项目1/sym.mp4");
            std::os::unix::fs::symlink(&outside, &link_path).unwrap();
            let sym_res = handle_delete_media_file(
                &root,
                &dl,
                DeleteArchivePayload {
                    project: Some("项目1".to_string()),
                    filename: "sym.mp4".to_string(),
                },
            );
            assert!(!sym_res.ok);
            assert!(outside.is_file());
        }

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn scan_recent_downloads_filters_media_and_existing() {
        let base = temp_dir("scan_dl");
        let root = base.join("archive");
        let dl_ws = base.join("dl_ws");
        let raw_dl = base.join("Downloads");
        fs::create_dir_all(root.join("短片A")).unwrap();
        fs::create_dir_all(&dl_ws).unwrap();
        fs::create_dir_all(&raw_dl).unwrap();

        fs::write(root.join("短片A/already.mp4"), b"1").unwrap();
        fs::write(raw_dl.join("already.mp4"), b"1").unwrap();
        fs::write(raw_dl.join("fresh_clip.mp4"), b"22").unwrap();
        fs::write(raw_dl.join("fresh_bgm.mp3"), b"333").unwrap();
        fs::write(raw_dl.join("ignored.txt"), b"txt").unwrap();

        let now_secs = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let resp = scan_recent_downloads_in(&raw_dl, &root, &dl_ws, Some("短片A"), now_secs);
        assert!(resp.ok, "{}", resp.message);
        let items = resp.data.unwrap()["items"].as_array().unwrap().clone();
        let names: Vec<&str> = items
            .iter()
            .filter_map(|v| v["filename"].as_str())
            .collect();
        assert!(names.contains(&"fresh_clip.mp4"));
        assert!(names.contains(&"fresh_bgm.mp3"));
        assert!(!names.contains(&"already.mp4"));
        assert!(!names.contains(&"ignored.txt"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn build_ffmpeg_args_handles_single_multi_xfade_and_bgm() {
        let v1 = PathBuf::from("/tmp/a.mp4");
        let v2 = PathBuf::from("/tmp/b.mp4");
        let vo = PathBuf::from("/tmp/vo.wav");
        let bgm = PathBuf::from("/tmp/bgm.mp3");
        let srt = PathBuf::from("/tmp/sub.srt");
        let out = PathBuf::from("/tmp/final.mp4");

        // 1. 单视频无音频
        let single_args = build_ffmpeg_compose_args(
            std::slice::from_ref(&v1),
            &[VideoClipMeta {
                width: 1280,
                height: 720,
                duration: 4.0,
                has_audio: false,
            }],
            ComposeRenderOptions {
                voiceover_path: None,
                audio_path: None,
                srt_path: None,
                output_path: &out,
                crossfade_sec: 0.5,
                bgm_volume: 0.45,
                transition: None,
                aspect_ratio: None,
            },
        );
        assert!(single_args.contains(&"-an".to_string()));

        // 2. 双视频 + xfade + BGM
        let xfade_args = build_ffmpeg_compose_args(
            &[v1.clone(), v2.clone()],
            &[
                VideoClipMeta {
                    width: 1281,
                    height: 721,
                    duration: 3.0,
                    has_audio: false,
                },
                VideoClipMeta {
                    width: 1920,
                    height: 1080,
                    duration: 3.0,
                    has_audio: false,
                },
            ],
            ComposeRenderOptions {
                voiceover_path: None,
                audio_path: Some(&bgm),
                srt_path: None,
                output_path: &out,
                crossfade_sec: 0.5,
                bgm_volume: 0.45,
                transition: None,
                aspect_ratio: None,
            },
        );
        let fc_idx = xfade_args
            .iter()
            .position(|a| a == "-filter_complex")
            .unwrap();
        let fc = &xfade_args[fc_idx + 1];
        assert!(fc.contains("scale=1280:720"));
        assert!(fc.contains("xfade=transition=fade:duration=0.500:offset=2.500"));
        assert!(fc.contains("afade=t=out"));
        assert!(xfade_args.contains(&"-c:a".to_string()));

        // 3. dissolve 转场 + 9:16 竖屏裁剪 + 双轨配音/配乐 + 字幕
        let vertical_args = build_ffmpeg_compose_args(
            &[v1, v2],
            &[
                VideoClipMeta {
                    width: 1280,
                    height: 720,
                    duration: 3.0,
                    has_audio: false,
                },
                VideoClipMeta {
                    width: 1280,
                    height: 720,
                    duration: 3.0,
                    has_audio: false,
                },
            ],
            ComposeRenderOptions {
                voiceover_path: Some(&vo),
                audio_path: Some(&bgm),
                srt_path: Some(&srt),
                output_path: &out,
                crossfade_sec: 0.5,
                bgm_volume: 0.25,
                transition: Some("dissolve"),
                aspect_ratio: Some("9:16"),
            },
        );
        let vfc_idx = vertical_args
            .iter()
            .position(|a| a == "-filter_complex")
            .unwrap();
        let vfc = &vertical_args[vfc_idx + 1];
        assert!(vfc.contains("crop=720:1280"));
        assert!(vfc.contains("xfade=transition=dissolve:duration=0.500:offset=2.500"));
        assert!(vfc.contains("[voa][bgma]amix=inputs=2"));
        assert!(vfc.contains("subtitles="));

        // 4. 新电影转场枚举（fadeblack / smoothleft / zoomin）与自定义 0.8s 时长
        assert_eq!(normalize_transition(Some("fadeblack")), "fadeblack");
        assert_eq!(normalize_transition(Some("smoothleft")), "smoothleft");
        assert_eq!(normalize_transition(Some("zoomin")), "zoomin");

        let smooth_video_args = build_ffmpeg_compose_args(
            &[PathBuf::from("/tmp/a.mp4"), PathBuf::from("/tmp/b.mp4")],
            &[
                VideoClipMeta {
                    width: 1280,
                    height: 720,
                    duration: 3.0,
                    has_audio: false,
                },
                VideoClipMeta {
                    width: 1280,
                    height: 720,
                    duration: 3.0,
                    has_audio: false,
                },
            ],
            ComposeRenderOptions {
                voiceover_path: None,
                audio_path: None,
                srt_path: None,
                output_path: &out,
                crossfade_sec: 0.8,
                bgm_volume: 0.45,
                transition: Some("smoothleft"),
                aspect_ratio: None,
            },
        );
        let svfc_idx = smooth_video_args
            .iter()
            .position(|a| a == "-filter_complex")
            .unwrap();
        assert!(smooth_video_args[svfc_idx + 1]
            .contains("xfade=transition=smoothleft:duration=0.800:offset=2.200"));

        let smooth_img_args = build_ffmpeg_image_compose_args(
            &[PathBuf::from("/tmp/1.png"), PathBuf::from("/tmp/2.png")],
            (1280, 720),
            4.0,
            ComposeRenderOptions {
                voiceover_path: None,
                audio_path: None,
                srt_path: None,
                output_path: &out,
                crossfade_sec: 0.8,
                bgm_volume: 0.45,
                transition: Some("zoomin"),
                aspect_ratio: None,
            },
        );
        let sifc_idx = smooth_img_args
            .iter()
            .position(|a| a == "-filter_complex")
            .unwrap();
        assert!(smooth_img_args[sifc_idx + 1]
            .contains("xfade=transition=zoomin:duration=0.800:offset=3.200"));
    }

    #[test]
    fn srt_generation_formats_plain_lines_and_preserves_existing_srt() {
        let plain = "第一句旁白\n第二句旁白";
        let srt = build_srt_content(plain, 6.0).unwrap();
        assert!(srt.contains("1\n00:00:00,000 --> 00:00:02,960\n第一句旁白"));
        assert!(srt.contains("2\n00:00:03,000 --> 00:00:06,000\n第二句旁白"));

        let existing = "1\n00:00:00,000 --> 00:00:01,500\nHello";
        assert_eq!(build_srt_content(existing, 10.0).as_deref(), Some(existing));
        assert_eq!(build_srt_content("   ", 5.0), None);
    }

    #[test]
    fn compose_video_real_ffmpeg_end_to_end() {
        let Some(ffmpeg) = find_ffmpeg_bin() else {
            return;
        };

        let base = temp_dir("ffmpeg_e2e");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let proj_dir = root.join("测试短片");
        fs::create_dir_all(&proj_dir).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let clip1 = proj_dir.join("shot1.mp4");
        let clip2 = proj_dir.join("shot2.mp4");
        let bgm = proj_dir.join("bgm.wav");

        let s1 = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=1.5", "-pix_fmt", "yuv420p",
            ])
            .arg(&clip1)
            .output()
            .unwrap();
        assert!(s1.status.success());

        let s2 = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "color=c=red:s=320x240:d=1.5", "-pix_fmt", "yuv420p",
            ])
            .arg(&clip2)
            .output()
            .unwrap();
        assert!(s2.status.success());

        let sa = Command::new(&ffmpeg)
            .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=4.0"])
            .arg(&bgm)
            .output()
            .unwrap();
        assert!(sa.status.success());

        let resp = handle_compose_project_video(
            &root,
            &dl,
            &base,
            ComposeVideoPayload {
                project: "测试短片".to_string(),
                video_filenames: vec!["shot1.mp4".to_string(), "shot2.mp4".to_string()],
                voiceover_filename: None,
                audio_filename: Some("bgm.wav".to_string()),
                crossfade_sec: Some(0.4),
                bgm_volume: Some(0.4),
                transition: Some("dissolve".to_string()),
                aspect_ratio: Some("9:16".to_string()),
                subtitle_text: None,
                stream_progress: None,
            },
        );
        assert!(resp.ok, "{}", resp.message);
        let data = resp.data.unwrap();
        let out_path = PathBuf::from(data["path"].as_str().unwrap());
        assert!(out_path.is_file());
        assert!(fs::metadata(&out_path).unwrap().len() > 1000);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn compose_image_video_with_audio_and_subtitles_end_to_end() {
        let Some(ffmpeg) = find_ffmpeg_bin() else {
            return;
        };

        let base = temp_dir("ffmpeg_img_e2e");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let proj_dir = root.join("图文测试");
        fs::create_dir_all(&proj_dir).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let img1 = proj_dir.join("slide1.png");
        let img2 = proj_dir.join("slide2.png");
        let vo = proj_dir.join("voice.wav");

        for (color, img) in [("green", &img1), ("purple", &img2)] {
            let out = Command::new(&ffmpeg)
                .args([
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    &format!("color=c={color}:s=320x240:d=1"),
                    "-frames:v",
                    "1",
                ])
                .arg(img)
                .output()
                .unwrap();
            assert!(out.status.success());
        }

        let sv = Command::new(&ffmpeg)
            .args(["-y", "-f", "lavfi", "-i", "sine=frequency=520:duration=4.5"])
            .arg(&vo)
            .output()
            .unwrap();
        assert!(sv.status.success());

        let resp = handle_compose_image_video(
            &root,
            &dl,
            &base,
            ComposeImageVideoPayload {
                project: "图文测试".to_string(),
                image_filenames: vec!["slide1.png".to_string(), "slide2.png".to_string()],
                voiceover_filename: Some("voice.wav".to_string()),
                audio_filename: None,
                seconds_per_image: None,
                crossfade_sec: None,
                bgm_volume: Some(0.3),
                transition: Some("fade".to_string()),
                aspect_ratio: Some("1:1".to_string()),
                subtitle_text: Some("第一张画面旁白\n第二张画面旁白".to_string()),
                stream_progress: None,
            },
        );
        assert!(resp.ok, "{}", resp.message);
        let data = resp.data.unwrap();
        let out_path = PathBuf::from(data["path"].as_str().unwrap());
        assert!(out_path.is_file());
        assert!(out_path.with_extension("srt").is_file());
        assert!(fs::metadata(&out_path).unwrap().len() > 1000);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn ping_and_unknown_action_handling() {
        let root = temp_dir("ping_root");
        let app_data = temp_dir("ping_data");

        let ping_resp = dispatch_request(r#"{"action":"PING"}"#, &root, &app_data, None);
        assert!(ping_resp.ok);
        assert_eq!(ping_resp.message, "PONG");

        let unknown_resp =
            dispatch_request(r#"{"action":"FUTURE_ACTION_XYZ"}"#, &root, &app_data, None);
        assert!(!unknown_resp.ok);
        assert!(unknown_resp.message.contains("FUTURE_ACTION_XYZ"));
    }

    #[test]
    fn media_ellipsis_and_parens_dedup_open_and_delete() {
        let base = temp_dir("ellipsis_media");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let ws_proj = root.join("默认项目");
        let dl_proj = dl.join("默认项目");
        fs::create_dir_all(&ws_proj).unwrap();
        fs::create_dir_all(&dl_proj).unwrap();

        let raw_ellipsis =
            "flow-20261130-215243-Hover-car_roaring_past_cyberpunk…_4cf1a50b_1080p.mp4";
        let sanitized_ellipsis =
            "flow-20261130-215243-Hover-car_roaring_past_cyberpunk__4cf1a50b_1080p.mp4";
        let dup_parens = "clip (1).mp4";

        fs::write(dl_proj.join(raw_ellipsis), b"vid-dl").unwrap();
        fs::write(ws_proj.join(sanitized_ellipsis), b"vid-ws").unwrap();
        fs::write(dl_proj.join(dup_parens), b"vid-dup").unwrap();

        // 1. LIST_PROJECT_MEDIA 应去重为 2 个条目（ellipsis 与 sanitized 版本合并）
        let listed = handle_list_project_media(
            &root,
            &dl,
            &base,
            ListProjectMediaPayload {
                project: Some("默认项目".to_string()),
            },
        );
        assert!(listed.ok, "{}", listed.message);
        let media = listed.data.unwrap()["media"].as_array().unwrap().clone();
        assert_eq!(media.len(), 2);

        // 2. resolve_media_in_project 与 find_safe_project_file 可精确匹配带 … 与 (1) 的文件
        assert!(resolve_media_in_project(&ws_proj, &dl_proj, raw_ellipsis).is_ok());
        assert!(resolve_media_in_project(&ws_proj, &dl_proj, dup_parens).is_ok());
        assert!(find_safe_project_file(
            &root,
            &dl,
            &ReadArchivePayload {
                project: Some("默认项目".to_string()),
                filename: raw_ellipsis.to_string(),
            },
        )
        .is_ok());
        assert!(find_safe_project_file(
            &root,
            &dl,
            &ReadArchivePayload {
                project: Some("默认项目".to_string()),
                filename: dup_parens.to_string(),
            },
        )
        .is_ok());

        // 3. 删除带 … 的文件应同时清除 ws_dir 和 dl_dir 中的对应副本
        let del_ellipsis = handle_delete_media_file(
            &root,
            &dl,
            DeleteArchivePayload {
                project: Some("默认项目".to_string()),
                filename: raw_ellipsis.to_string(),
            },
        );
        assert!(del_ellipsis.ok, "{}", del_ellipsis.message);
        assert!(!dl_proj.join(raw_ellipsis).exists());
        assert!(!ws_proj.join(sanitized_ellipsis).exists());

        // 4. 删除带 (1) 的文件也应成功
        let del_parens = handle_delete_media_file(
            &root,
            &dl,
            DeleteArchivePayload {
                project: Some("默认项目".to_string()),
                filename: dup_parens.to_string(),
            },
        );
        assert!(del_parens.ok, "{}", del_parens.message);
        assert!(!dl_proj.join(dup_parens).exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn atomic_write_bytes_overwrites_without_leaving_tmp() {
        let base = temp_dir("atomic_write");
        let target = base.join("nested/config.json");
        atomic_write_bytes(&target, br#"{"v":1}"#).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":1}"#);

        atomic_write_bytes(&target, br#"{"v":2}"#).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":2}"#);

        let entries: Vec<String> = fs::read_dir(target.parent().unwrap())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries, vec!["config.json".to_string()]);
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn run_command_with_timeout_kills_stalled_process() {
        let err = match run_command_with_timeout(
            Path::new("/bin/sleep"),
            &["5".to_string()],
            Duration::from_millis(150),
        ) {
            Ok(_) => panic!("expected sleep command to time out"),
            Err(e) => e,
        };
        assert!(err.contains("超时"), "unexpected error: {}", err);
    }

    #[test]
    fn list_project_media_caches_ffprobe_metadata() {
        let Some(ffmpeg) = find_ffmpeg_bin() else {
            return;
        };
        if find_ffprobe_bin().is_none() {
            return;
        }
        let base = temp_dir("meta_cache");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let app_data = base.join("appdata");
        let proj_dir = root.join("缓存项目");
        fs::create_dir_all(&proj_dir).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let clip = proj_dir.join("cached_clip.mp4");
        let gen = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "color=c=navy:s=320x180:d=1.2", "-pix_fmt", "yuv420p",
            ])
            .arg(&clip)
            .output()
            .unwrap();
        assert!(gen.status.success());

        let first = handle_list_project_media(
            &root,
            &dl,
            &app_data,
            ListProjectMediaPayload {
                project: Some("缓存项目".to_string()),
            },
        );
        assert!(first.ok, "{}", first.message);
        let cache_file = app_data.join("media-meta-cache.json");
        assert!(cache_file.is_file());

        let media = first.data.unwrap()["media"].as_array().unwrap().clone();
        assert_eq!(media[0]["width"].as_u64(), Some(320));
        assert_eq!(media[0]["height"].as_u64(), Some(180));

        // 写入篡改后的缓存值以验证第二次命中缓存而不重新调用 ffprobe
        let mut cache_map: HashMap<String, MediaMetaCacheEntry> =
            serde_json::from_str(&fs::read_to_string(&cache_file).unwrap()).unwrap();
        let entry = cache_map.values_mut().next().unwrap();
        entry.duration_sec = Some(99.9);
        atomic_write_bytes(&cache_file, serde_json::to_string(&cache_map).unwrap().as_bytes())
            .unwrap();

        let second = handle_list_project_media(
            &root,
            &dl,
            &app_data,
            ListProjectMediaPayload {
                project: Some("缓存项目".to_string()),
            },
        );
        assert!(second.ok);
        let second_media = second.data.unwrap()["media"].as_array().unwrap().clone();
        assert_eq!(second_media[0]["durationSec"].as_f64(), Some(99.9));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn compose_video_mixed_timebase_xfade_end_to_end() {
        let Some(ffmpeg) = find_ffmpeg_bin() else {
            return;
        };

        let base = temp_dir("ffmpeg_mixed_tb");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let app_data = base.join("appdata");
        let proj_dir = root.join("混帧测试");
        fs::create_dir_all(&proj_dir).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let clip1 = proj_dir.join("tb1.mp4");
        let clip2 = proj_dir.join("tb2.mp4");

        let s1 = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=teal:s=320x240:d=1.4",
                "-r",
                "24",
                "-video_track_timescale",
                "15360",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(&clip1)
            .output()
            .unwrap();
        assert!(s1.status.success());

        let s2 = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=orange:s=640x360:d=1.4",
                "-r",
                "30",
                "-video_track_timescale",
                "90000",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(&clip2)
            .output()
            .unwrap();
        assert!(s2.status.success());

        let resp = handle_compose_project_video(
            &root,
            &dl,
            &app_data,
            ComposeVideoPayload {
                project: "混帧测试".to_string(),
                video_filenames: vec!["tb1.mp4".to_string(), "tb2.mp4".to_string()],
                voiceover_filename: None,
                audio_filename: None,
                crossfade_sec: Some(0.4),
                bgm_volume: None,
                transition: Some("slideleft".to_string()),
                aspect_ratio: Some("16:9".to_string()),
                subtitle_text: None,
                stream_progress: None,
            },
        );
        assert!(resp.ok, "{}", resp.message);
        let data = resp.data.unwrap();
        let out_path = PathBuf::from(data["path"].as_str().unwrap());
        assert!(out_path.is_file());
        assert!(fs::metadata(&out_path).unwrap().len() > 1000);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn base64_and_read_media_chunk_roundtrip() {
        use crate::util::encode_base64;

        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");

        let base = temp_dir("audio_chunk");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let proj = root.join("音乐项目");
        fs::create_dir_all(&proj).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let payload_bytes = vec![0x41u8; 2500];
        fs::write(proj.join("track.mp3"), &payload_bytes).unwrap();

        let c1 = handle_read_media_chunk(
            &root,
            &dl,
            ReadMediaChunkPayload {
                project: Some("音乐项目".to_string()),
                filename: "track.mp3".to_string(),
                offset_bytes: Some(0),
                chunk_bytes: Some(1500),
            },
        );
        assert!(c1.ok, "{}", c1.message);
        let d1 = c1.data.unwrap();
        assert_eq!(d1["mimeType"], "audio/mpeg");
        assert_eq!(d1["chunkLength"], 1500);
        assert_eq!(d1["totalBytes"], 2500);
        assert_eq!(d1["done"], false);

        let c2 = handle_read_media_chunk(
            &root,
            &dl,
            ReadMediaChunkPayload {
                project: Some("音乐项目".to_string()),
                filename: "track.mp3".to_string(),
                offset_bytes: Some(1500),
                chunk_bytes: Some(1500),
            },
        );
        assert!(c2.ok, "{}", c2.message);
        let d2 = c2.data.unwrap();
        assert_eq!(d2["chunkLength"], 1000);
        assert_eq!(d2["done"], true);

        let non_audio = handle_read_media_chunk(
            &root,
            &dl,
            ReadMediaChunkPayload {
                project: Some("音乐项目".to_string()),
                filename: "clip.mp4".to_string(),
                offset_bytes: Some(0),
                chunk_bytes: Some(1024),
            },
        );
        assert!(!non_audio.ok);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn ffmpeg_progress_parse_and_percent_clamp() {
        use crate::compose::{compute_progress_percent, parse_ffmpeg_progress_line};

        assert_eq!(parse_ffmpeg_progress_line("out_time_us=2500000\n"), Some(2.5));
        assert_eq!(parse_ffmpeg_progress_line("out_time=00:01:05.500000"), Some(65.5));
        assert_eq!(parse_ffmpeg_progress_line("bitrate=1200kbits/s"), None);
        assert_eq!(compute_progress_percent(2.5, 10.0), 25);
        assert_eq!(compute_progress_percent(12.0, 10.0), 99);
        assert_eq!(compute_progress_percent(1.0, 0.0), 0);
    }

    #[test]
    fn process_audio_trim_and_fade_end_to_end() {
        let Some(ffmpeg) = find_ffmpeg_bin() else {
            return;
        };

        let base = temp_dir("audio_proc_e2e");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let proj = root.join("音乐工坊");
        fs::create_dir_all(&proj).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let src_wav = proj.join("raw_song.wav");
        let gen = Command::new(&ffmpeg)
            .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=4.0"])
            .arg(&src_wav)
            .output()
            .unwrap();
        assert!(gen.status.success());

        let res = handle_process_audio(
            &root,
            &dl,
            &base,
            ProcessAudioPayload {
                project: "音乐工坊".to_string(),
                filename: "raw_song.wav".to_string(),
                start_sec: Some(0.5),
                end_sec: Some(2.5),
                fade_in_sec: Some(0.3),
                fade_out_sec: Some(0.4),
                format: Some("wav".to_string()),
            },
        );
        assert!(res.ok, "{}", res.message);
        let data = res.data.unwrap();
        let out_path = PathBuf::from(data["path"].as_str().unwrap());
        assert!(out_path.is_file());
        if let Some(dur) = data["durationSec"].as_f64() {
            assert!(dur > 1.7 && dur < 2.3, "unexpected durationSec: {}", dur);
        }

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn streaming_compose_progress_and_cancel_cleanup() {
        let Some(ffmpeg) = find_ffmpeg_bin() else {
            return;
        };

        let base = temp_dir("stream_cancel");
        let root = base.join("archive");
        let dl = base.join("downloads");
        let proj = root.join("流式测试");
        fs::create_dir_all(&proj).unwrap();
        fs::create_dir_all(&dl).unwrap();

        let clip = proj.join("s1.mp4");
        let gen = Command::new(&ffmpeg)
            .args(["-y", "-f", "lavfi", "-i", "color=c=cyan:s=320x240:d=2.0", "-pix_fmt", "yuv420p"])
            .arg(&clip)
            .output()
            .unwrap();
        assert!(gen.status.success());

        let mut progress_points: Vec<u8> = Vec::new();
        let mut no_cancel = || false;
        let mut capture = |pct: u8, _e: f64, _out: f64, _tot: f64| {
            progress_points.push(pct);
        };
        let ok_res = handle_compose_project_video_with_progress(
            &root,
            &dl,
            &base,
            ComposeVideoPayload {
                project: "流式测试".to_string(),
                video_filenames: vec!["s1.mp4".to_string()],
                voiceover_filename: None,
                audio_filename: None,
                crossfade_sec: Some(0.0),
                bgm_volume: None,
                transition: Some("none".to_string()),
                aspect_ratio: Some("original".to_string()),
                subtitle_text: None,
                stream_progress: Some(true),
            },
            Some(&mut no_cancel),
            Some(&mut capture),
        );
        assert!(ok_res.ok, "{}", ok_res.message);
        assert!(!progress_points.is_empty());

        let mut immediate_cancel = || true;
        let cancel_res = handle_compose_project_video_with_progress(
            &root,
            &dl,
            &base,
            ComposeVideoPayload {
                project: "流式测试".to_string(),
                video_filenames: vec!["s1.mp4".to_string()],
                voiceover_filename: None,
                audio_filename: None,
                crossfade_sec: Some(0.0),
                bgm_volume: None,
                transition: Some("none".to_string()),
                aspect_ratio: Some("original".to_string()),
                subtitle_text: None,
                stream_progress: Some(true),
            },
            Some(&mut immediate_cancel),
            None,
        );
        assert!(!cancel_res.ok);
        assert!(cancel_res.message.contains("取消"));

        let leftover_tmp: Vec<String> = fs::read_dir(&proj)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n.ends_with(".tmp"))
            .collect();
        assert!(leftover_tmp.is_empty());

        let _ = fs::remove_dir_all(&base);
    }
}
