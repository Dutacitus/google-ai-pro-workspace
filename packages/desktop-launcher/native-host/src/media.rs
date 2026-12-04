use crate::compose::{probe_audio_duration, probe_video_meta_opt};
use crate::protocol::{
    DeleteArchivePayload, ListProjectMediaPayload, MediaMetaCacheEntry, NativeResponse,
    ProjectMediaEntry, ReadArchivePayload, ReadMediaChunkPayload, RecentDownloadCandidate,
    SyncMediaFilePayload, MAX_AUDIO_PREVIEW_BYTES, MAX_MEDIA_CHUNK_BYTES, MAX_META_CACHE_ENTRIES,
};
use crate::util::{
    append_diag_log, atomic_write_bytes, detect_media_kind, encode_base64, file_mtime_secs,
    find_ffprobe_bin, find_matching_file_in_dir, load_app_settings, open_file_in_os,
    reveal_file_in_os, sanitize_filename, sanitize_project, unique_dest_path, unique_tmp_path,
    validate_existing_filename,
};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// 下载归集的来源只可能是：默认下载目录、工作区归档目录，或自定义下载目录下由扩展创建的
/// `GoogleAIWorkspace/` 子目录。其余用户文件一律拒绝，避免被用来挪走任意媒体文件。
pub(crate) fn is_allowed_download_source(source: &Path, home: &Path, archive_root: &Path) -> bool {
    let Ok(canon_source) = fs::canonicalize(source) else {
        return false;
    };
    let under = |root: PathBuf| {
        fs::canonicalize(root)
            .map(|canon_root| canon_source.starts_with(canon_root))
            .unwrap_or(false)
    };
    if under(home.join("Downloads")) || under(archive_root.to_path_buf()) {
        return true;
    }
    let Ok(canon_home) = fs::canonicalize(home) else {
        return false;
    };
    canon_source
        .strip_prefix(canon_home)
        .ok()
        .and_then(Path::parent)
        .map(|dirs| dirs.components().any(|c| c.as_os_str() == "GoogleAIWorkspace"))
        .unwrap_or(false)
}

pub(crate) fn handle_sync_download_media(
    archive_root: &Path,
    app_data_root: &Path,
    home: &Path,
    payload: SyncMediaFilePayload,
) -> NativeResponse {
    let source = PathBuf::from(payload.source_path.trim());
    if !source.is_file() {
        return NativeResponse::err("源媒体文件不存在");
    }
    if !is_allowed_download_source(&source, home, archive_root) {
        return NativeResponse::err("拒绝同步下载目录与工作区之外的文件");
    }
    handle_sync_media_file(archive_root, app_data_root, home, payload)
}

pub(crate) fn handle_sync_media_file(
    archive_root: &Path,
    app_data_root: &Path,
    allowed_source_root: &Path,
    payload: SyncMediaFilePayload,
) -> NativeResponse {
    let source = PathBuf::from(payload.source_path.trim());
    if !source.is_file() {
        return NativeResponse::err("源媒体文件不存在");
    }

    let canon_allowed = match fs::canonicalize(allowed_source_root) {
        Ok(p) => p,
        Err(e) => return NativeResponse::err(format!("校验用户目录失败: {}", e)),
    };
    let canon_source = match fs::canonicalize(&source) {
        Ok(p) => p,
        Err(e) => return NativeResponse::err(format!("校验源文件路径失败: {}", e)),
    };
    if !canon_source.starts_with(&canon_allowed) {
        return NativeResponse::err("拒绝同步用户目录之外的文件");
    }

    let raw_name = canon_source
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("media.bin");
    if detect_media_kind(raw_name).is_none() {
        return NativeResponse::err("不支持的媒体文件扩展名");
    }

    let safe_name = sanitize_filename(raw_name);
    let project_opt = payload.project.as_deref().and_then(sanitize_project);
    let target_dir = match project_opt {
        Some(ref proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };
    if let Err(e) = fs::create_dir_all(&target_dir) {
        return NativeResponse::err(format!("创建目标目录失败: {}", e));
    }

    if let Ok(canon_target_dir) = fs::canonicalize(&target_dir) {
        if canon_source.parent() == Some(canon_target_dir.as_path()) {
            return NativeResponse::ok_with_data(
                "素材已在目标工作区目录中",
                serde_json::json!({ "path": canon_source.display().to_string() }),
            );
        }
    }

    let dest = unique_dest_path(&target_dir, &safe_name);
    let settings = load_app_settings(app_data_root);
    let should_move = payload
        .move_file
        .unwrap_or(settings.move_downloads_to_workspace);

    let copy_atomic = |src: &Path, dst: &Path| -> Result<(), String> {
        let tmp = unique_tmp_path(&target_dir, &safe_name, "part");
        if let Err(e) = fs::copy(src, &tmp) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("复制素材失败: {}", e));
        }
        if let Err(e) = fs::rename(&tmp, dst) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("提交素材文件失败: {}", e));
        }
        Ok(())
    };

    if should_move {
        if fs::rename(&canon_source, &dest).is_err() {
            if let Err(msg) = copy_atomic(&canon_source, &dest) {
                append_diag_log(app_data_root, "ERROR", &msg);
                return NativeResponse::err(msg);
            }
            let _ = fs::remove_file(&canon_source);
        }
    } else if let Err(msg) = copy_atomic(&canon_source, &dest) {
        append_diag_log(app_data_root, "ERROR", &msg);
        return NativeResponse::err(msg);
    }

    NativeResponse::ok_with_data(
        format!("已同步素材：{}", dest.display()),
        serde_json::json!({
            "path": dest.display().to_string(),
            "filename": dest.file_name().and_then(|s| s.to_str()).unwrap_or(&safe_name)
        }),
    )
}

fn load_media_meta_cache(app_data_root: &Path) -> HashMap<String, MediaMetaCacheEntry> {
    let cache_file = app_data_root.join("media-meta-cache.json");
    fs::read_to_string(cache_file)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, MediaMetaCacheEntry>>(&s).ok())
        .unwrap_or_default()
}

fn save_media_meta_cache(
    app_data_root: &Path,
    cache: &mut HashMap<String, MediaMetaCacheEntry>,
) {
    if cache.len() > MAX_META_CACHE_ENTRIES {
        let mut entries: Vec<(String, MediaMetaCacheEntry)> = cache.drain().collect();
        entries.sort_by_key(|e| std::cmp::Reverse(e.1.updated_at));
        entries.truncate(MAX_META_CACHE_ENTRIES);
        *cache = entries.into_iter().collect();
    }
    if let Ok(json) = serde_json::to_string(cache) {
        let _ = atomic_write_bytes(&app_data_root.join("media-meta-cache.json"), json.as_bytes());
    }
}

fn collect_media_from_dir(
    dir: &Path,
    source_label: &str,
    ffprobe_bin: Option<&Path>,
    cache: &mut HashMap<String, MediaMetaCacheEntry>,
    cache_dirty: &mut bool,
    seen_names: &mut HashSet<String>,
    out: &mut Vec<ProjectMediaEntry>,
) {
    if !dir.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let dedup_key = sanitize_filename(&name);
        if name.starts_with('.') || seen_names.contains(&dedup_key) {
            continue;
        }
        let Some(kind) = detect_media_kind(&name) else {
            continue;
        };
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let size_bytes = meta.len();
        let updated_at = file_mtime_secs(&meta);
        let cache_key = path.display().to_string();
        let cached = cache
            .get(&cache_key)
            .filter(|c| c.size_bytes == size_bytes && c.updated_at == updated_at)
            .cloned();

        let (duration_sec, width, height) = if let Some(hit) = cached {
            (hit.duration_sec, hit.width, hit.height)
        } else {
            let probed = match kind {
                "video" => {
                    if let Some(info) = probe_video_meta_opt(ffprobe_bin, &path) {
                        (
                            Some((info.duration * 10.0).round() / 10.0),
                            Some(info.width),
                            Some(info.height),
                        )
                    } else {
                        (None, None, None)
                    }
                }
                "audio" => (
                    probe_audio_duration(ffprobe_bin, &path).map(|d| (d * 10.0).round() / 10.0),
                    None,
                    None,
                ),
                "image" => {
                    if let Some(info) = probe_video_meta_opt(ffprobe_bin, &path) {
                        (None, Some(info.width), Some(info.height))
                    } else {
                        (None, None, None)
                    }
                }
                _ => (None, None, None),
            };
            if ffprobe_bin.is_some()
                && (probed.0.is_some() || probed.1.is_some() || probed.2.is_some())
            {
                cache.insert(
                    cache_key,
                    MediaMetaCacheEntry {
                        size_bytes,
                        updated_at,
                        duration_sec: probed.0,
                        width: probed.1,
                        height: probed.2,
                    },
                );
                *cache_dirty = true;
            }
            probed
        };
        seen_names.insert(dedup_key);
        out.push(ProjectMediaEntry {
            is_output: name.starts_with("final-") || name.starts_with("colab_"),
            filename: name,
            kind: kind.to_string(),
            path: path.display().to_string(),
            size_bytes,
            updated_at,
            source: source_label.to_string(),
            duration_sec,
            width,
            height,
        });
    }
}

pub(crate) fn handle_list_project_media(
    archive_root: &Path,
    downloads_ws_root: &Path,
    app_data_root: &Path,
    payload: ListProjectMediaPayload,
) -> NativeResponse {
    let proj_opt = payload.project.as_deref().and_then(sanitize_project);
    let ws_dir = match proj_opt {
        Some(ref proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };
    let dl_dir = match proj_opt {
        Some(ref proj) => downloads_ws_root.join(proj),
        None => downloads_ws_root.to_path_buf(),
    };

    let ffprobe_bin = find_ffprobe_bin();
    let mut cache = load_media_meta_cache(app_data_root);
    let mut cache_dirty = false;
    let mut seen = HashSet::new();
    let mut media = Vec::new();
    collect_media_from_dir(
        &ws_dir,
        "workspace",
        ffprobe_bin.as_deref(),
        &mut cache,
        &mut cache_dirty,
        &mut seen,
        &mut media,
    );
    collect_media_from_dir(
        &dl_dir,
        "downloads",
        ffprobe_bin.as_deref(),
        &mut cache,
        &mut cache_dirty,
        &mut seen,
        &mut media,
    );
    if cache_dirty {
        save_media_meta_cache(app_data_root, &mut cache);
    }

    // 默认按时间顺序排列（方便分镜按先后拼接），成片也保留在列表中标记 isOutput
    media.sort_by(|a, b| a.updated_at.cmp(&b.updated_at).then(a.filename.cmp(&b.filename)));

    NativeResponse::ok_with_data(
        format!("共 {} 个项目素材", media.len()),
        serde_json::json!({
            "media": media,
            "activeDir": archive_root.display().to_string()
        }),
    )
}

pub(crate) fn find_safe_project_file(
    archive_root: &Path,
    downloads_ws_root: &Path,
    payload: &ReadArchivePayload,
) -> Result<(String, PathBuf), String> {
    let Some(exact_name) = validate_existing_filename(&payload.filename) else {
        return Err("文件名格式无效".to_string());
    };
    let project_opt = payload.project.as_deref().and_then(sanitize_project);

    let mut roots_to_check = vec![archive_root];
    if downloads_ws_root != archive_root {
        roots_to_check.push(downloads_ws_root);
    }

    for root in roots_to_check {
        let dir = match project_opt {
            Some(ref proj) => root.join(proj),
            None => root.to_path_buf(),
        };
        if let Some(found) =
            find_matching_file_in_dir(&dir, exact_name, "拒绝访问归档目录之外的文件")?
        {
            return Ok((exact_name.to_string(), found));
        }
    }

    Err("未找到目标文件".to_string())
}

pub(crate) fn handle_open_archive_file(
    archive_root: &Path,
    downloads_ws_root: &Path,
    payload: ReadArchivePayload,
) -> NativeResponse {
    match find_safe_project_file(archive_root, downloads_ws_root, &payload) {
        Ok((safe_name, canon_file)) => match open_file_in_os(&canon_file) {
            Ok(_) => NativeResponse::ok(format!("已打开文件：{}", safe_name)),
            Err(e) => NativeResponse::err(format!("打开文件失败: {}", e)),
        },
        Err(msg) => NativeResponse::err(msg),
    }
}

pub(crate) fn handle_reveal_archive_file(
    archive_root: &Path,
    downloads_ws_root: &Path,
    payload: ReadArchivePayload,
) -> NativeResponse {
    match find_safe_project_file(archive_root, downloads_ws_root, &payload) {
        Ok((safe_name, canon_file)) => match reveal_file_in_os(&canon_file, archive_root) {
            Ok(_) => NativeResponse::ok(format!("已在文件夹中定位：{}", safe_name)),
            Err(e) => NativeResponse::err(format!("定位文件失败: {}", e)),
        },
        Err(msg) => NativeResponse::err(msg),
    }
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn handle_delete_media_file(
    archive_root: &Path,
    downloads_ws_root: &Path,
    payload: DeleteArchivePayload,
) -> NativeResponse {
    let Some(exact_name) = validate_existing_filename(&payload.filename) else {
        return NativeResponse::err("文件名格式无效");
    };
    if detect_media_kind(exact_name).is_none() {
        return NativeResponse::err("仅支持删除受支持的音视频或图片素材");
    }

    let project_opt = payload.project.as_deref().and_then(sanitize_project);
    let target_sanitized = sanitize_filename(exact_name);

    let mut dirs_to_check = Vec::new();
    let ws_dir = match project_opt {
        Some(ref proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };
    dirs_to_check.push(ws_dir);

    if downloads_ws_root != archive_root {
        let dl_dir = match project_opt {
            Some(ref proj) => downloads_ws_root.join(proj),
            None => downloads_ws_root.to_path_buf(),
        };
        dirs_to_check.push(dl_dir);
    }

    let mut deleted_count = 0usize;
    for dir in dirs_to_check {
        if !dir.is_dir() {
            continue;
        }
        let Ok(canon_dir) = fs::canonicalize(&dir) else {
            continue;
        };
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let entry_name = entry.file_name().to_string_lossy().to_string();
            if entry_name.starts_with('.') || detect_media_kind(&entry_name).is_none() {
                continue;
            }
            if entry_name == exact_name || sanitize_filename(&entry_name) == target_sanitized {
                let Ok(canon_file) = fs::canonicalize(&path) else {
                    return NativeResponse::err("校验目标素材路径失败");
                };
                if !canon_file.starts_with(&canon_dir) {
                    return NativeResponse::err("拒绝删除项目目录之外的文件");
                }
                match fs::remove_file(&canon_file) {
                    Ok(_) => deleted_count += 1,
                    Err(e) => return NativeResponse::err(format!("删除素材失败: {}", e)),
                }
            }
        }
    }

    if deleted_count > 0 {
        NativeResponse::ok(format!("已删除素材：{}", exact_name))
    } else {
        NativeResponse::err("未找到指定的素材文件")
    }
}

fn collect_sanitized_filenames_in(dir: &Path, out: &mut HashSet<String>) {
    if !dir.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        out.insert(sanitize_filename(&name));
    }
}

pub(crate) fn scan_recent_downloads_in(
    downloads_dir: &Path,
    archive_root: &Path,
    downloads_ws_root: &Path,
    project: Option<&str>,
    now_secs: u64,
) -> NativeResponse {
    if !downloads_dir.is_dir() {
        return NativeResponse::ok_with_data(
            "下载目录为空",
            serde_json::json!({ "items": [] }),
        );
    }

    let proj_opt = project.and_then(sanitize_project);
    let ws_dir = match proj_opt {
        Some(ref proj) => archive_root.join(proj),
        None => archive_root.to_path_buf(),
    };
    let dl_dir = match proj_opt {
        Some(ref proj) => downloads_ws_root.join(proj),
        None => downloads_ws_root.to_path_buf(),
    };

    let mut existing = HashSet::new();
    collect_sanitized_filenames_in(&ws_dir, &mut existing);
    collect_sanitized_filenames_in(&dl_dir, &mut existing);

    let cutoff = now_secs.saturating_sub(72 * 3600);
    let mut items = Vec::new();

    if let Ok(entries) = fs::read_dir(downloads_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            let Some(kind) = detect_media_kind(&name) else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let updated_at = file_mtime_secs(&meta);
            if updated_at < cutoff {
                continue;
            }
            let safe_name = sanitize_filename(&name);
            let suffix = format!("-{}", safe_name);
            if existing.contains(&safe_name) || existing.iter().any(|e| e.ends_with(&suffix)) {
                continue;
            }
            items.push(RecentDownloadCandidate {
                filename: name,
                kind: kind.to_string(),
                path: path.display().to_string(),
                size_bytes: meta.len(),
                updated_at,
            });
        }
    }

    items.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.filename.cmp(&b.filename))
    });
    items.truncate(30);

    NativeResponse::ok_with_data(
        format!("扫描到 {} 个可导入下载素材", items.len()),
        serde_json::json!({ "items": items }),
    )
}

fn audio_mime_for_filename(filename: &str) -> Option<&'static str> {
    let ext = Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())?;
    match ext.as_str() {
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "m4a" => Some("audio/mp4"),
        "aac" => Some("audio/aac"),
        "ogg" => Some("audio/ogg"),
        "flac" => Some("audio/flac"),
        "webm" => Some("audio/webm"),
        _ => None,
    }
}

pub(crate) fn handle_read_media_chunk(
    archive_root: &Path,
    downloads_ws_root: &Path,
    payload: ReadMediaChunkPayload,
) -> NativeResponse {
    let Some(mime) = audio_mime_for_filename(&payload.filename) else {
        return NativeResponse::err("仅支持音频文件内置试听（mp3 / wav / m4a / aac / ogg / flac）");
    };

    let (_, canon_file) = match find_safe_project_file(
        archive_root,
        downloads_ws_root,
        &ReadArchivePayload {
            project: payload.project,
            filename: payload.filename,
        },
    ) {
        Ok(found) => found,
        Err(msg) => return NativeResponse::err(msg),
    };

    let mut file = match fs::File::open(&canon_file) {
        Ok(f) => f,
        Err(e) => return NativeResponse::err(format!("读取音频文件失败: {}", e)),
    };
    let total_bytes = match file.metadata() {
        Ok(m) => m.len(),
        Err(e) => return NativeResponse::err(format!("获取音频大小失败: {}", e)),
    };
    if total_bytes > MAX_AUDIO_PREVIEW_BYTES {
        return NativeResponse::err("音频文件超过 25MB 内置试听上限，请点击打开外部播放器");
    }

    let offset = payload.offset_bytes.unwrap_or(0).min(total_bytes);
    if offset > 0 {
        if let Err(e) = file.seek(SeekFrom::Start(offset)) {
            return NativeResponse::err(format!("定位音频读取偏移失败: {}", e));
        }
    }

    let chunk_cap = payload
        .chunk_bytes
        .unwrap_or(MAX_MEDIA_CHUNK_BYTES)
        .clamp(1024, MAX_MEDIA_CHUNK_BYTES);
    let remaining = (total_bytes - offset) as usize;
    let to_read = chunk_cap.min(remaining);
    let mut buf = vec![0u8; to_read];
    let mut read_total = 0usize;
    while read_total < to_read {
        match file.read(&mut buf[read_total..]) {
            Ok(0) => break,
            Ok(n) => read_total += n,
            Err(e) => return NativeResponse::err(format!("读取音频分片失败: {}", e)),
        }
    }
    buf.truncate(read_total);

    let done = offset.saturating_add(read_total as u64) >= total_bytes;
    let base64 = encode_base64(&buf);

    NativeResponse::ok_with_data(
        "已读取音频分片",
        serde_json::json!({
            "mimeType": mime,
            "base64": base64,
            "offsetBytes": offset,
            "chunkLength": read_total,
            "totalBytes": total_bytes,
            "done": done
        }),
    )
}
