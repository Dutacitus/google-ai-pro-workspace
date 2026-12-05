//! 云盘未运行期间落在本机的归档与素材，在云盘可用后补传过去；以及 Colab 交接所需的本机素材统计。

use crate::protocol::BackfillReport;
use crate::util::{copy_file_atomic, detect_media_kind, sanitize_project, unique_dest_path};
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

/// 同名（含此前补传时追加的 `-N` 后缀）且大小一致即视为已在云盘
fn already_present(dest_dir: &Path, name: &str, size: u64) -> bool {
    let same_size = |p: &Path| fs::metadata(p).map(|m| m.len() == size).unwrap_or(false);
    if same_size(&dest_dir.join(name)) {
        return true;
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    (1..1000)
        .map(|idx| match ext {
            "" => dest_dir.join(format!("{}-{}", stem, idx)),
            e => dest_dir.join(format!("{}-{}.{}", stem, idx, e)),
        })
        .take_while(|p| p.exists())
        .any(|p| same_size(&p))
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
        if already_present(dest_dir, &name, size) {
            report.skipped += 1;
            continue;
        }
        let copied = fs::create_dir_all(dest_dir)
            .map_err(|e| e.to_string())
            .and_then(|_| copy_file_atomic(&path, &unique_dest_path(dest_dir, &name)));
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
