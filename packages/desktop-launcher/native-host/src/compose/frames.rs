use super::probe::probe_video_clip;
use super::resolve_media_in_project;
use crate::protocol::{GenerateContactSheetPayload, NativeResponse, FFMPEG_BASE_TIMEOUT};
use crate::util::{
    encode_base64, find_ffmpeg_bin, find_ffprobe_bin, run_command_with_timeout, sanitize_filename,
    sanitize_project, unique_tmp_path, validate_existing_filename,
};
use std::fs;
use std::path::Path;

const MAX_INLINE_JPEG_BYTES: usize = 550 * 1024;

struct SheetRenderSpec {
    total_frames: u32,
    duration_sec: f64,
    cols: u32,
    rows: u32,
    thumb_width: u32,
    quality: u8,
}

fn render_sheet_jpeg(
    ffmpeg_bin: &Path,
    video_path: &Path,
    tmp_path: &Path,
    spec: &SheetRenderSpec,
) -> Result<Vec<u8>, String> {
    let filter = format!(
        "fps={}/{:.6}:round=near,scale={}:-2:flags=fast_bilinear,tile={}x{}:padding=4:margin=4:color=black",
        spec.total_frames, spec.duration_sec, spec.thumb_width, spec.cols, spec.rows
    );
    let args = vec![
        "-y".to_string(),
        "-i".to_string(),
        video_path.display().to_string(),
        "-vf".to_string(),
        filter,
        "-frames:v".to_string(),
        "1".to_string(),
        "-q:v".to_string(),
        spec.quality.to_string(),
        tmp_path.display().to_string(),
    ];
    let out = run_command_with_timeout(ffmpeg_bin, &args, FFMPEG_BASE_TIMEOUT)
        .map_err(|e| format!("执行抽帧接触表失败: {}", e))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let tail: String = stderr.lines().rev().take(4).collect::<Vec<_>>().join(" | ");
        let _ = fs::remove_file(tmp_path);
        return Err(format!("生成接触表失败：{}", tail));
    }
    let bytes = fs::read(tmp_path).map_err(|e| format!("读取接触表失败: {}", e))?;
    if bytes.is_empty() {
        let _ = fs::remove_file(tmp_path);
        return Err("生成的接触表为空文件".to_string());
    }
    Ok(bytes)
}

/// 为指定视频抽取均匀多帧接触表（默认 4x3 = 12 帧，成片终审可传 3x3 = 9 帧）
pub(crate) fn handle_generate_contact_sheet(
    archive_root: &Path,
    downloads_ws_root: &Path,
    _app_data_root: &Path,
    payload: GenerateContactSheetPayload,
) -> NativeResponse {
    let Some(ffmpeg_bin) = find_ffmpeg_bin() else {
        return NativeResponse::err("未检测到 ffmpeg，请安装后使用抽帧接触表功能");
    };
    let Some(clean_filename) = validate_existing_filename(&payload.filename) else {
        return NativeResponse::err("视频文件名格式无效");
    };

    let proj_name = sanitize_project(&payload.project).unwrap_or_else(|| "默认项目".to_string());
    let ws_dir = archive_root.join(&proj_name);
    let dl_dir = downloads_ws_root.join(&proj_name);
    let video_path = match resolve_media_in_project(&ws_dir, &dl_dir, clean_filename) {
        Ok(p) => p,
        Err(e) => return NativeResponse::err(e),
    };

    let ffprobe_bin = find_ffprobe_bin();
    let meta = probe_video_clip(ffprobe_bin.as_deref(), &video_path);
    let dur = meta.duration.max(0.2);

    let cols = payload.cols.unwrap_or(4).clamp(2, 6);
    let rows = payload.rows.unwrap_or(3).clamp(2, 5);
    let mut thumb_w = payload.thumb_width.unwrap_or(220).clamp(120, 480);
    thumb_w -= thumb_w % 2;
    let total_frames = cols * rows;

    let frame_timestamps: Vec<f64> = (0..total_frames)
        .map(|k| {
            let t = ((dur * (k as f64 + 0.5)) / (total_frames as f64)).min((dur - 0.05).max(0.0));
            (t * 100.0).round() / 100.0
        })
        .collect();

    let preview_dir = ws_dir.join(".previews");
    if let Err(e) = fs::create_dir_all(&preview_dir) {
        return NativeResponse::err(format!("创建预览缓存目录失败: {}", e));
    }

    let raw_stem = Path::new(clean_filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("clip");
    let safe_stem = sanitize_filename(raw_stem);
    let out_path = preview_dir.join(format!("{}-{}x{}.jpg", safe_stem, cols, rows));
    let tmp_path = unique_tmp_path(&preview_dir, "sheet", "jpg");

    let mut bytes = match render_sheet_jpeg(
        &ffmpeg_bin,
        &video_path,
        &tmp_path,
        &SheetRenderSpec {
            total_frames,
            duration_sec: dur,
            cols,
            rows,
            thumb_width: thumb_w,
            quality: 5,
        },
    ) {
        Ok(b) => b,
        Err(e) => return NativeResponse::err(e),
    };

    if bytes.len() > MAX_INLINE_JPEG_BYTES {
        let smaller_w = (thumb_w * 3 / 4).max(120);
        let even_smaller = smaller_w - (smaller_w % 2);
        if let Ok(compressed) = render_sheet_jpeg(
            &ffmpeg_bin,
            &video_path,
            &tmp_path,
            &SheetRenderSpec {
                total_frames,
                duration_sec: dur,
                cols,
                rows,
                thumb_width: even_smaller,
                quality: 8,
            },
        ) {
            bytes = compressed;
        }
    }

    if let Err(e) = fs::rename(&tmp_path, &out_path) {
        let _ = fs::remove_file(&tmp_path);
        return NativeResponse::err(format!("保存接触表文件失败: {}", e));
    }

    let b64 = encode_base64(&bytes);
    NativeResponse::ok_with_data(
        format!("已生成 {}×{} 抽帧接触表（{} 帧）", cols, rows, total_frames),
        serde_json::json!({
            "project": proj_name,
            "filename": clean_filename,
            "cols": cols,
            "rows": rows,
            "durationSec": (dur * 100.0).round() / 100.0,
            "width": meta.width,
            "height": meta.height,
            "frameTimestamps": frame_timestamps,
            "mimeType": "image/jpeg",
            "base64": b64,
            "savedPath": out_path.display().to_string(),
        }),
    )
}
