//! 云盘未运行期间落在本机的归档与素材，在云盘可用后补传过去；以及 Colab 交接所需的本机素材统计。

use crate::protocol::BackfillReport;
use crate::util::{
    copy_file_atomic, detect_media_kind, sanitize_filename, sanitize_project, unique_dest_path,
    validate_existing_filename,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const TEXT_EXTENSIONS: [&str; 4] = ["md", "txt", "srt", "json"];

fn is_workspace_file(name: &str) -> bool {
    if detect_media_kind(name).is_some() {
        return true;
    }
    Path::new(name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|ext| TEXT_EXTENSIONS.iter().any(|t| ext.eq_ignore_ascii_case(t)))
        .unwrap_or(false)
}

/// 列出目录下可见的普通文件或子目录；不跟随符号链接
fn visible_entries(dir: &Path, want_dirs: bool) -> Vec<(String, PathBuf)> {
    let is_real_dir = fs::symlink_metadata(dir)
        .map(|m| m.is_dir())
        .unwrap_or(false);
    if !is_real_dir {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter(|e| {
            e.file_type()
                .map(|t| if want_dirs { t.is_dir() } else { t.is_file() })
                .unwrap_or(false)
        })
        .map(|e| (e.file_name().to_string_lossy().to_string(), e.path()))
        .filter(|(name, _)| !name.starts_with('.'))
        .collect();
    found.sort();
    found
}

/// `candidate` 是否为 `name` 本身或其追加 `-N` 后缀的副本
fn is_name_or_copy(candidate: &str, name: &str) -> bool {
    if candidate == name {
        return true;
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let suffix = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|e| format!(".{}", e))
        .unwrap_or_default();
    candidate
        .strip_prefix(stem)
        .and_then(|rest| rest.strip_prefix('-'))
        .and_then(|rest| rest.strip_suffix(suffix.as_str()))
        .map(|idx| !idx.is_empty() && idx.chars().all(|c| c.is_ascii_digit()))
        .unwrap_or(false)
}

/// 按净化后的文件名比较（浏览器原名里的 `…` 与归集后的 `_` 是同一素材），大小一致即视为已在云盘
fn already_present(dest_dir: &Path, safe_name: &str, size: u64) -> bool {
    visible_entries(dest_dir, false).iter().any(|(name, path)| {
        is_name_or_copy(&sanitize_filename(name), safe_name)
            && fs::metadata(path).map(|m| m.len() == size).unwrap_or(false)
    })
}

fn backfill_dir(source_dir: &Path, dest_dir: &Path, report: &mut BackfillReport) {
    if let (Ok(a), Ok(b)) = (fs::canonicalize(source_dir), fs::canonicalize(dest_dir)) {
        if a == b {
            return;
        }
    }
    for (name, path) in visible_entries(source_dir, false) {
        if !is_workspace_file(&name) {
            continue;
        }
        let Ok(size) = fs::metadata(&path).map(|m| m.len()) else {
            report.failed += 1;
            continue;
        };
        let safe_name = sanitize_filename(&name);
        if already_present(dest_dir, &safe_name, size) {
            report.skipped += 1;
            continue;
        }
        let copied = fs::create_dir_all(dest_dir)
            .map_err(|e| e.to_string())
            .and_then(|_| copy_file_atomic(&path, &unique_dest_path(dest_dir, &safe_name)));
        match copied {
            Ok(()) => {
                report.copied += 1;
                report.copied_bytes += size;
            }
            Err(msg) => {
                report.failed += 1;
                report.last_error = Some(format!("{}：{}", name, msg));
            }
        }
    }
}

/// 工作台素材列表里的文件名在云盘项目目录中对应的实际文件名（补传时可能净化过或追加了 `-N`）
pub(crate) fn drive_name_of(
    local_roots: &[PathBuf],
    drive_root: &Path,
    project: &str,
    name: &str,
) -> Option<String> {
    let name = validate_existing_filename(name)?;
    let dest_dir = drive_root.join(project);
    if dest_dir.join(name).is_file() {
        return Some(name.to_string());
    }
    let size = local_roots.iter().find_map(|root| {
        fs::metadata(root.join(project).join(name))
            .ok()
            .filter(|m| m.is_file())
            .map(|m| m.len())
    })?;
    let safe_name = sanitize_filename(name);
    let mut matches: Vec<String> = visible_entries(&dest_dir, false)
        .into_iter()
        .filter(|(candidate, path)| {
            is_name_or_copy(&sanitize_filename(candidate), &safe_name)
                && fs::metadata(path).map(|m| m.len() == size).unwrap_or(false)
        })
        .map(|(candidate, _)| candidate)
        .collect();
    matches.sort_by_key(|candidate| sanitize_filename(candidate) != safe_name);
    matches.into_iter().next()
}

/// 只复制不删除本机文件。`project` 为空时补传全部项目及根目录归档。
pub(crate) fn backfill_to_drive(
    local_roots: &[PathBuf],
    drive_root: &Path,
    project: Option<&str>,
) -> BackfillReport {
    let mut report = BackfillReport::default();
    for root in local_roots {
        match project {
            Some(name) => backfill_dir(&root.join(name), &drive_root.join(name), &mut report),
            None => {
                backfill_dir(root, drive_root, &mut report);
                for (name, path) in visible_entries(root, true) {
                    if let Some(safe) = sanitize_project(&name) {
                        backfill_dir(&path, &drive_root.join(safe), &mut report);
                    }
                }
            }
        }
    }
    report
}

/// 返回本机该项目的素材数量（跨目录按文件名去重）与素材最多的那个目录
pub(crate) fn locate_local_media(local_roots: &[PathBuf], project: &str) -> (usize, Option<PathBuf>) {
    let mut names = HashSet::new();
    let mut best: Option<(usize, PathBuf)> = None;
    for root in local_roots {
        let dir = root.join(project);
        let media: Vec<String> = visible_entries(&dir, false)
            .into_iter()
            .map(|(name, _)| name)
            .filter(|name| matches!(detect_media_kind(name), Some("video" | "audio")))
            .collect();
        if media.len() > best.as_ref().map(|(n, _)| *n).unwrap_or(0) {
            best = Some((media.len(), dir));
        }
        names.extend(media);
    }
    (names.len(), best.map(|(_, dir)| dir))
}
