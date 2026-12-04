use crate::util::atomic_write_bytes;
use std::path::{Path, PathBuf};

fn fmt_srt_timestamp(secs: f64) -> String {
    let total_ms = (secs.max(0.0) * 1000.0).round() as u64;
    let h = total_ms / 3_600_000;
    let rem = total_ms % 3_600_000;
    let m = rem / 60_000;
    let rem = rem % 60_000;
    let s = rem / 1_000;
    let ms = rem % 1_000;
    format!("{:02}:{:02}:{:02},{:03}", h, m, s, ms)
}

fn split_subtitle_sentences(raw: &str) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    for ch in raw.chars() {
        current.push(ch);
        if matches!(ch, '。' | '！' | '？' | '!' | '?' | '；' | ';') {
            let trimmed = current.trim().to_string();
            if !trimmed.is_empty() {
                chunks.push(trimmed);
            }
            current.clear();
        }
    }
    let tail = current.trim().to_string();
    if !tail.is_empty() {
        chunks.push(tail);
    }
    chunks
}

pub(crate) fn build_srt_content(raw: &str, total_dur: f64) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.contains("-->") {
        return Some(trimmed.to_string());
    }

    let mut lines: Vec<String> = trimmed
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(|s| s.to_string())
        .collect();

    if lines.len() == 1 {
        let split = split_subtitle_sentences(&lines[0]);
        if split.len() >= 2 {
            lines = split;
        }
    }
    if lines.is_empty() {
        return None;
    }

    let usable_dur = total_dur.max(1.0);
    let step = usable_dur / (lines.len() as f64);
    let mut out = String::new();
    for (idx, line) in lines.iter().enumerate() {
        let start = (idx as f64) * step;
        let end = if idx + 1 == lines.len() {
            usable_dur
        } else {
            ((idx + 1) as f64) * step - 0.04
        }
        .max(start + 0.1);
        out.push_str(&format!(
            "{}\n{} --> {}\n{}\n\n",
            idx + 1,
            fmt_srt_timestamp(start),
            fmt_srt_timestamp(end),
            line
        ));
    }
    Some(out)
}

/// 结果需放在单引号内。滤镜图层的引号内没有转义，单引号只能“闭合 → 转义 → 重新打开”。
pub(super) fn escape_ffmpeg_subtitles_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "'\\\\\\''")
        .replace(',', "\\,")
        .replace(';', "\\;")
        .replace('=', "\\=")
        .replace('%', "\\%")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

pub(super) fn write_optional_srt_file(
    subtitle_text: Option<&str>,
    total_dur: f64,
    out_path: &Path,
) -> Result<Option<PathBuf>, String> {
    match subtitle_text.and_then(|t| build_srt_content(t, total_dur)) {
        Some(srt_body) => {
            let srt_target = out_path.with_extension("srt");
            atomic_write_bytes(&srt_target, srt_body.as_bytes())
                .map_err(|e| format!("写入字幕文件失败: {}", e))?;
            Ok(Some(srt_target))
        }
        None => Ok(None),
    }
}
