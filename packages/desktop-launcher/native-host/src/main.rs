mod archive;
mod backfill;
mod colab;
mod compose;
mod doctor;
mod inbox;
mod mcp;
mod media;
mod protocol;
mod quota;
mod util;

use archive::{
    handle_archive_text, handle_backfill_drive, handle_delete_archive, handle_get_storage_status, handle_list_archives, handle_open_archive_dir,
    handle_read_archive, handle_set_storage_settings,
};
use colab::{handle_export_colab_notebook, handle_get_colab_status, handle_save_colab_plan};
use compose::{
    handle_compose_image_video_with_progress, handle_compose_project_video_with_progress,
    handle_generate_contact_sheet, handle_process_audio, CancelCheck, ProgressCallback,
};
use doctor::{build_default_doctor_report, handle_get_doctor_report};
use inbox::handle_pull_storyboard_inbox;
use mcp::run_mcp_server;
use media::{
    handle_list_project_media, handle_open_archive_file, handle_read_media_chunk,
    handle_reveal_archive_file, handle_sync_download_media, handle_sync_media_file,
    scan_recent_downloads_in,
};
use protocol::{
    read_message_from, write_message_to, ArchivePayload, ColabStatusPayload,
    ComposeImageVideoPayload, ComposeVideoPayload, DeleteArchivePayload, ExportColabPayload,
    GenerateContactSheetPayload, ListArchivesPayload, ListProjectMediaPayload, NativeRequest,
    NativeResponse, OpenArchiveDirPayload, ProcessAudioPayload, ReadArchivePayload,
    ReadMediaChunkPayload, SaveColabPlanPayload, ScanRecentDownloadsPayload,
    SetStorageSettingsPayload, SyncMediaFilePayload, SyncSnapshotPayload,
};
use quota::{detect_profile_id_from_parent, handle_sync_quota_snapshot};
use std::io;
use std::path::Path;
use std::sync::mpsc;
use std::time::UNIX_EPOCH;
use util::{
    default_app_data_root, default_downloads_workspace_root, drive_state, home_dir,
    local_workspace_roots, resolve_active_archive_root,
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
                Some(Ok(p)) => handle_sync_download_media(archive_root, app_data_root, &home_dir(), p),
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
        "GENERATE_CONTACT_SHEET" => {
            match req.payload.map(serde_json::from_value::<GenerateContactSheetPayload>) {
                Some(Ok(p)) => handle_generate_contact_sheet(
                    archive_root,
                    &default_downloads_workspace_root(),
                    app_data_root,
                    p,
                ),
                Some(Err(e)) => NativeResponse::err(format!("接触表参数无效: {}", e)),
                None => NativeResponse::err("缺少接触表参数"),
            }
        }
        "CANCEL_COMPOSE" => NativeResponse::ok("当前无进行中的合成任务"),
        "EXPORT_COLAB_NOTEBOOK" => match req
            .payload
            .map(serde_json::from_value::<ExportColabPayload>)
            .unwrap_or_else(|| Ok(ExportColabPayload::default()))
        {
            Ok(p) => handle_export_colab_notebook(
                app_data_root,
                archive_root,
                drive_state(app_data_root, archive_root),
                &local_workspace_roots(),
                p,
            ),
            Err(e) => NativeResponse::err(format!("Colab 导出参数无效: {}", e)),
        },
        "SAVE_COLAB_PLAN" => match req.payload.map(serde_json::from_value::<SaveColabPlanPayload>) {
            Some(Ok(p)) => handle_save_colab_plan(
                archive_root,
                drive_state(app_data_root, archive_root),
                &local_workspace_roots(),
                p,
            ),
            Some(Err(e)) => NativeResponse::err(format!("Colab 计划参数无效: {}", e)),
            None => NativeResponse::err("缺少 Colab 计划"),
        },
        "GET_COLAB_STATUS" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<ColabStatusPayload>(v).ok())
                .unwrap_or_default();
            handle_get_colab_status(
                app_data_root,
                archive_root,
                drive_state(app_data_root, archive_root),
                p,
            )
        }
        "BACKFILL_DRIVE" => {
            let p = req
                .payload
                .and_then(|v| serde_json::from_value::<ExportColabPayload>(v).ok())
                .unwrap_or_default();
            handle_backfill_drive(
                archive_root,
                drive_state(app_data_root, archive_root),
                &local_workspace_roots(),
                p,
            )
        }
        "SYNC_QUOTA_SNAPSHOT" => {
            match req.payload.map(serde_json::from_value::<SyncSnapshotPayload>) {
                Some(Ok(p)) => handle_sync_quota_snapshot(app_data_root, p, detected_profile),
                Some(Err(e)) => NativeResponse::err(format!("快照参数无效: {}", e)),
                None => NativeResponse::err("缺少快照内容"),
            }
        }
        "GET_DOCTOR_REPORT" => handle_get_doctor_report(app_data_root, archive_root),
        "PULL_STORYBOARD_INBOX" => handle_pull_storyboard_inbox(app_data_root),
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
    let args: Vec<String> = std::env::args().collect();
    let app_data_root = default_app_data_root();

    if args.iter().any(|a| a == "--mcp") {
        run_mcp_server(&app_data_root);
        return;
    }

    if args.iter().any(|a| a == "--doctor") {
        let active_archive_root = resolve_active_archive_root(&app_data_root);
        let report = build_default_doctor_report(&app_data_root, &active_archive_root);
        if args.iter().any(|a| a == "--json") {
            println!(
                "{}",
                serde_json::to_string_pretty(&report).unwrap_or_else(|_| "{}".to_string())
            );
        } else {
            println!("{}", report.markdown_report);
        }
        if report.summary.error_count > 0 {
            std::process::exit(1);
        }
        return;
    }

    let mut stdout = io::stdout().lock();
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
mod tests;
