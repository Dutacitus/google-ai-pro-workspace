use crate::backfill::{backfill_to_drive, locate_local_media};
use crate::protocol::{
    ArchiveFileEntry, ArchivePayload, DeleteArchivePayload, ExportColabPayload,
    ListArchivesPayload, NativeResponse, OpenArchiveDirPayload, ReadArchivePayload,
    SetStorageSettingsPayload, StorageStatusResponse, COLAB_NOTEBOOK_TEMPLATE,
    MAX_READ_PREVIEW_BYTES,
};
use crate::util::{
    DriveState, atomic_write_bytes, detect_google_drive_mount, file_mtime_secs, find_ffmpeg_bin,
    find_matching_file_in_dir, load_app_settings, open_dir_in_os, refresh_google_drive_running,
    resolve_active_archive_root, sanitize_filename, sanitize_project, save_app_settings,
    validate_existing_filename,
};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

pub(crate) fn handle_archive_text(archive_root: &Path, payload: ArchivePayload) -> NativeResponse {
    if let Err(e) = fs::create_dir_all(archive_root) {
        return NativeResponse::err(format!("创建归档根目录失败: {}", e));
    }
    let project_opt = payload.project.as_deref().and_then(sanitize_project);
    let target_dir = match project_opt {
        Some(ref proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };
    if let Err(e) = fs::create_dir_all(&target_dir) {
        return NativeResponse::err(format!("创建项目目录失败: {}", e));
    }

    let safe_name = sanitize_filename(&payload.filename);
    let target = target_dir.join(safe_name);
    match atomic_write_bytes(&target, payload.content.as_bytes()) {
        Ok(_) => NativeResponse::ok(format!("已归档至 {}", target.display())),
        Err(e) => NativeResponse::err(e.to_string()),
    }
}

pub(crate) fn handle_list_archives(
    archive_root: &Path,
    payload: ListArchivesPayload,
) -> NativeResponse {
    if !archive_root.exists() {
        return NativeResponse::ok_with_data(
            "归档目录为空",
            serde_json::json!({ "projects": [], "files": [] }),
        );
    }

    let filter_proj = payload
        .project
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut projects = BTreeSet::new();
    let mut files = Vec::new();

    let entries = match fs::read_dir(archive_root) {
        Ok(e) => e,
        Err(e) => return NativeResponse::err(format!("读取归档目录失败: {}", e)),
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            projects.insert(name.clone());
            if let Some(fp) = filter_proj {
                if fp != name {
                    continue;
                }
            }
            if let Ok(sub_entries) = fs::read_dir(&path) {
                for sub in sub_entries.flatten() {
                    let sub_path = sub.path();
                    let sub_name = sub.file_name().to_string_lossy().to_string();
                    if sub_name.starts_with('.') || !sub_path.is_file() {
                        continue;
                    }
                    if let Ok(meta) = sub.metadata() {
                        files.push(ArchiveFileEntry {
                            project: name.clone(),
                            filename: sub_name,
                            path: sub_path.display().to_string(),
                            updated_at: file_mtime_secs(&meta),
                            size_bytes: meta.len(),
                        });
                    }
                }
            }
        } else if path.is_file() {
            if let Some(fp) = filter_proj {
                if fp != "根目录" {
                    continue;
                }
            }
            if let Ok(meta) = entry.metadata() {
                files.push(ArchiveFileEntry {
                    project: "根目录".to_string(),
                    filename: name,
                    path: path.display().to_string(),
                    updated_at: file_mtime_secs(&meta),
                    size_bytes: meta.len(),
                });
            }
        }
    }

    files.sort_by_key(|f| std::cmp::Reverse(f.updated_at));
    files.truncate(200);

    let project_list: Vec<String> = projects.into_iter().collect();
    NativeResponse::ok_with_data(
        format!("共 {} 个归档文件", files.len()),
        serde_json::json!({
            "projects": project_list,
            "files": files
        }),
    )
}

pub(crate) fn handle_read_archive(
    archive_root: &Path,
    payload: ReadArchivePayload,
) -> NativeResponse {
    let Some(exact_name) = validate_existing_filename(&payload.filename) else {
        return NativeResponse::err("文件名格式无效");
    };
    let project_opt = payload.project.as_deref().and_then(sanitize_project);
    let target_dir = match project_opt {
        Some(proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };

    let target =
        match find_matching_file_in_dir(&target_dir, exact_name, "拒绝访问归档目录之外的文件")
        {
            Ok(Some(p)) => p,
            Ok(None) => return NativeResponse::err("未找到指定的归档文件"),
            Err(msg) => return NativeResponse::err(msg),
        };

    match fs::metadata(&target) {
        Ok(meta) if meta.len() > MAX_READ_PREVIEW_BYTES => {
            return NativeResponse::err("文件内容超过 512KB 预览上限，请打开归档目录查看");
        }
        Err(e) => return NativeResponse::err(e.to_string()),
        Ok(_) => {}
    }

    match fs::read_to_string(&target) {
        Ok(content) => NativeResponse::ok_with_data(
            "读取成功",
            serde_json::json!({
                "content": content,
                "path": target.display().to_string()
            }),
        ),
        Err(e) => NativeResponse::err(format!("读取失败: {}", e)),
    }
}

pub(crate) fn handle_delete_archive(
    archive_root: &Path,
    payload: DeleteArchivePayload,
) -> NativeResponse {
    let Some(exact_name) = validate_existing_filename(&payload.filename) else {
        return NativeResponse::err("文件名格式无效");
    };
    let project_opt = payload.project.as_deref().and_then(sanitize_project);
    let target_dir = match project_opt {
        Some(ref proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };

    let canon_target =
        match find_matching_file_in_dir(&target_dir, exact_name, "拒绝删除归档目录之外的文件")
        {
            Ok(Some(p)) => p,
            Ok(None) => return NativeResponse::err("未找到指定的归档文件"),
            Err(msg) => return NativeResponse::err(msg),
        };

    match fs::remove_file(&canon_target) {
        Ok(_) => NativeResponse::ok(format!("已删除归档：{}", exact_name)),
        Err(e) => NativeResponse::err(format!("删除归档失败: {}", e)),
    }
}

pub(crate) fn handle_open_archive_dir(
    archive_root: &Path,
    payload: OpenArchiveDirPayload,
) -> NativeResponse {
    if let Err(e) = fs::create_dir_all(archive_root) {
        return NativeResponse::err(format!("创建归档根目录失败: {}", e));
    }

    let target_dir = match payload.project.as_deref().and_then(sanitize_project) {
        Some(proj) => {
            let sub = archive_root.join(proj);
            if sub.is_dir() {
                sub
            } else {
                archive_root.to_path_buf()
            }
        }
        None => archive_root.to_path_buf(),
    };

    match open_dir_in_os(&target_dir) {
        Ok(_) => NativeResponse::ok(format!("已打开目录：{}", target_dir.display())),
        Err(e) => NativeResponse::err(format!("打开目录失败: {}", e)),
    }
}

fn build_storage_status(archive_root: &Path, app_data_root: &Path) -> StorageStatusResponse {
    let settings = load_app_settings(app_data_root);
    let detected = detect_google_drive_mount().map(|p| p.display().to_string());
    let drive_running = refresh_google_drive_running(app_data_root);
    StorageStatusResponse {
        detected_mount: detected,
        drive_running,
        sync_enabled: settings.google_drive_sync_enabled,
        move_downloads: settings.move_downloads_to_workspace,
        active_dir: archive_root.display().to_string(),
        ffmpeg_available: find_ffmpeg_bin().is_some(),
    }
}

pub(crate) fn handle_get_storage_status(
    archive_root: &Path,
    app_data_root: &Path,
) -> NativeResponse {
    let status = build_storage_status(archive_root, app_data_root);
    let msg = if status.sync_enabled && status.drive_running {
        "Google 云盘同步运行中"
    } else if status.sync_enabled {
        "云盘未运行，暂存本地目录"
    } else {
        "使用本地归档目录"
    };
    NativeResponse::ok_with_data(msg, serde_json::to_value(status).unwrap_or_default())
}

pub(crate) fn handle_set_storage_settings(
    app_data_root: &Path,
    payload: SetStorageSettingsPayload,
) -> NativeResponse {
    let mut settings = load_app_settings(app_data_root);
    settings.google_drive_sync_enabled = payload.sync_enabled;
    if let Some(mv) = payload.move_downloads {
        settings.move_downloads_to_workspace = mv;
    }
    if settings.google_drive_sync_enabled {
        if let Some(mount) = detect_google_drive_mount() {
            settings.google_drive_root = Some(mount.join("GoogleAIWorkspace").display().to_string());
        }
    }
    if let Err(e) = save_app_settings(app_data_root, &settings) {
        return NativeResponse::err(format!("保存存储设置失败: {}", e));
    }

    if settings.google_drive_sync_enabled {
        refresh_google_drive_running(app_data_root);
    }
    let next_active_root = resolve_active_archive_root(app_data_root);
    let status = build_storage_status(&next_active_root, app_data_root);
    let msg = if status.sync_enabled && status.drive_running {
        format!("已开启 Google 云盘同步：{}", status.active_dir)
    } else if status.sync_enabled {
        "已开启云盘同步（请确保已安装并登录 Google Drive 桌面端，未运行时暂存本地）".to_string()
    } else {
        format!("已切回本地目录：{}", status.active_dir)
    };
    NativeResponse::ok_with_data(msg, serde_json::to_value(status).unwrap_or_default())
}

pub(crate) fn handle_backfill_drive(
    archive_root: &Path,
    drive: DriveState,
    local_roots: &[PathBuf],
    payload: ExportColabPayload,
) -> NativeResponse {
    if let Some(reason) = drive.unavailable_reason() {
        return NativeResponse::err(format!("{}，暂时无法补传（素材仍保留在本机）", reason));
    }
    let project = payload.project.as_deref().and_then(sanitize_project);
    let report = backfill_to_drive(local_roots, archive_root, project.as_deref());
    let mut message = if report.copied > 0 {
        format!(
            "已补传 {} 个文件到云盘（{:.1} MB），{} 个已存在",
            report.copied,
            report.copied_bytes as f64 / 1_048_576.0,
            report.skipped
        )
    } else {
        format!("云盘无需补传（{} 个文件已存在）", report.skipped)
    };
    let ok = report.failed == 0;
    if !ok {
        message.push_str(&format!(
            "；{} 个失败：{}",
            report.failed,
            report.last_error.as_deref().unwrap_or("无法读取源文件")
        ));
    }
    NativeResponse {
        ok,
        message,
        data: serde_json::to_value(report).ok(),
    }
}

pub(crate) fn handle_export_colab_notebook(
    archive_root: &Path,
    drive: DriveState,
    local_roots: &[PathBuf],
    payload: ExportColabPayload,
) -> NativeResponse {
    if let Err(e) = fs::create_dir_all(archive_root) {
        return NativeResponse::err(format!("创建目录失败: {}", e));
    }
    let filename = "GoogleAIWorkspace_Composer.ipynb";
    let target = archive_root.join(filename);

    let content_to_write =
        if let Some(proj) = payload.project.as_deref().and_then(sanitize_project) {
            if let Ok(mut nb) = serde_json::from_str::<serde_json::Value>(COLAB_NOTEBOOK_TEMPLATE) {
                if let Some(cells) = nb.get_mut("cells").and_then(|c| c.as_array_mut()) {
                    for cell in cells {
                        if let Some(lines) = cell.get_mut("source").and_then(|s| s.as_array_mut()) {
                            for line in lines {
                                if let Some(s) = line
                                    .as_str()
                                    .filter(|s| s.contains("PROJECT_NAME = \"默认项目\""))
                                {
                                    let safe_py_proj = proj.replace(['\\', '"'], "_");
                                    *line = serde_json::Value::String(s.replace(
                                        "PROJECT_NAME = \"默认项目\"",
                                        &format!("PROJECT_NAME = \"{}\"", safe_py_proj),
                                    ));
                                }
                            }
                        }
                    }
                }
                serde_json::to_string_pretty(&nb)
                    .unwrap_or_else(|_| COLAB_NOTEBOOK_TEMPLATE.to_string())
            } else {
                COLAB_NOTEBOOK_TEMPLATE.to_string()
            }
        } else {
            COLAB_NOTEBOOK_TEMPLATE.to_string()
        };

    if let Err(e) = atomic_write_bytes(&target, content_to_write.as_bytes()) {
        return NativeResponse::err(format!("导出 Colab 模板失败: {}", e));
    }
    let project = payload.project.as_deref().and_then(sanitize_project);
    let mut data = serde_json::json!({
        "filename": filename,
        "path": target.display().to_string(),
        "activeDir": archive_root.display().to_string(),
        "driveReady": drive == DriveState::Ready
    });
    let message = match drive.unavailable_reason() {
        None => {
            let report = project
                .as_deref()
                .map(|p| backfill_to_drive(local_roots, archive_root, Some(p)))
                .unwrap_or_default();
            let mut message = "笔记本已写入云盘 GoogleAIWorkspace".to_string();
            if report.copied > 0 {
                message.push_str(&format!("，补传素材 {} 个", report.copied));
            }
            if report.failed > 0 {
                message.push_str(&format!("，{} 个补传失败", report.failed));
            }
            message.push_str("；请在 Google 云盘中用 Colab 打开它");
            data["backfill"] = serde_json::to_value(report).unwrap_or_default();
            message
        }
        Some(reason) => {
            let (count, dir) = project
                .as_deref()
                .map(|p| locate_local_media(local_roots, p))
                .unwrap_or((0, None));
            let mut message = format!(
                "{}：请在 Colab「文件 → 上传笔记本」选择刚定位的 {}",
                reason, filename
            );
            if let Some(dir) = dir {
                message.push_str(&format!(
                    "，运行第 1 步时上传素材（本机 {} 个，位于 {}）",
                    count,
                    dir.display()
                ));
                data["localMediaDir"] = serde_json::Value::String(dir.display().to_string());
            }
            data["localMediaCount"] = serde_json::json!(count);
            message
        }
    };
    NativeResponse::ok_with_data(message, data)
}
