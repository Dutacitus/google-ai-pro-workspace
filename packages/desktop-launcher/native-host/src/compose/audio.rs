use super::probe::probe_audio_duration;
use super::resolve_media_in_project;
use super::runner::{execute_ffmpeg_compose, FfmpegComposeJob};
use crate::protocol::{NativeResponse, ProcessAudioPayload};
use crate::util::{
    current_timestamp_label, detect_media_kind, find_ffmpeg_bin, find_ffprobe_bin,
    sanitize_project, unique_dest_path, unique_tmp_path,
};
use std::fs;
use std::path::Path;

pub(crate) fn build_ffmpeg_process_audio_args(
    input_path: &Path,
    output_path: &Path,
    start_sec: f64,
    clip_dur: Option<f64>,
    fade_in_sec: f64,
    fade_out_sec: f64,
    format: &str,
) -> Vec<String> {
    let mut args = vec!["-y".to_string()];
    if start_sec > 0.01 {
        args.push("-ss".to_string());
        args.push(format!("{start_sec:.3}"));
    }
    args.push("-i".to_string());
    args.push(input_path.display().to_string());
    if let Some(dur) = clip_dur.filter(|d| d.is_finite() && *d >= 0.1) {
        args.push("-t".to_string());
        args.push(format!("{dur:.3}"));
    }

    let mut af = Vec::new();
    let max_fade = clip_dur.map(|d| (d * 0.45).max(0.05)).unwrap_or(10.0);
    if fade_in_sec > 0.01 {
        let d = fade_in_sec.min(max_fade);
        af.push(format!("afade=t=in:st=0:d={d:.3}"));
    }
    if fade_out_sec > 0.01 {
        if let Some(dur) = clip_dur.filter(|d| d.is_finite() && *d > 0.1) {
            let d = fade_out_sec.min(max_fade);
            let st = (dur - d).max(0.0);
            af.push(format!("afade=t=out:st={st:.3}:d={d:.3}"));
        }
    }
    if !af.is_empty() {
        args.push("-af".to_string());
        args.push(af.join(","));
    }

    args.push("-vn".to_string());
    if format.eq_ignore_ascii_case("wav") {
        args.extend(["-c:a".to_string(), "pcm_s16le".to_string()]);
    } else {
        args.extend([
            "-c:a".to_string(),
            "libmp3lame".to_string(),
            "-q:a".to_string(),
            "2".to_string(),
        ]);
    }
    args.push(output_path.display().to_string());
    args
}

pub(crate) fn handle_process_audio(
    archive_root: &Path,
    downloads_ws_root: &Path,
    app_data_root: &Path,
    payload: ProcessAudioPayload,
) -> NativeResponse {
    let Some(ffmpeg_bin) = find_ffmpeg_bin() else {
        return NativeResponse::err("未检测到 ffmpeg，可运行 brew install ffmpeg 安装后重试");
    };
    if detect_media_kind(&payload.filename) != Some("audio") {
        return NativeResponse::err("仅支持处理音频文件（mp3 / wav / m4a / aac / ogg / flac）");
    }

    let proj_name = sanitize_project(&payload.project).unwrap_or_else(|| "默认项目".to_string());
    let ws_dir = archive_root.join(&proj_name);
    let dl_dir = downloads_ws_root.join(&proj_name);
    if let Err(e) = fs::create_dir_all(&ws_dir) {
        return NativeResponse::err(format!("创建项目输出目录失败: {}", e));
    }

    let in_path = match resolve_media_in_project(&ws_dir, &dl_dir, &payload.filename) {
        Ok(p) => p,
        Err(e) => return NativeResponse::err(e),
    };

    let ffprobe_bin = find_ffprobe_bin();
    let source_dur = probe_audio_duration(ffprobe_bin.as_deref(), &in_path);
    let start_sec = payload.start_sec.unwrap_or(0.0).max(0.0);
    if let Some(sd) = source_dur {
        if start_sec >= sd - 0.1 {
            return NativeResponse::err(format!(
                "起始时间（{start_sec:.1}s）已超出音频总时长（{sd:.1}s）"
            ));
        }
    }

    let end_opt = payload
        .end_sec
        .filter(|e| e.is_finite() && *e > start_sec + 0.1)
        .map(|e| match source_dur {
            Some(sd) => e.min(sd),
            None => e,
        });

    let clip_dur = match (end_opt, source_dur) {
        (Some(end), _) => Some((end - start_sec).max(0.1)),
        (None, Some(sd)) => Some((sd - start_sec).max(0.1)),
        (None, None) => None,
    };

    let fade_in_sec = payload.fade_in_sec.unwrap_or(0.0).clamp(0.0, 15.0);
    let fade_out_sec = payload.fade_out_sec.unwrap_or(0.0).clamp(0.0, 15.0);
    let fmt = match payload.format.as_deref().map(str::trim) {
        Some(f) if f.eq_ignore_ascii_case("wav") => "wav",
        _ => "mp3",
    };

    let stem = in_path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("audio");
    let short_stem: String = stem.chars().take(48).collect();
    let out_name = format!("{}-edited-{}.{}", short_stem, current_timestamp_label(), fmt);
    let out_path = unique_dest_path(&ws_dir, &out_name);
    let tmp_out_path = unique_tmp_path(&ws_dir, "audio-edit", fmt);
    let final_filename = out_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&out_name)
        .to_string();

    let args = build_ffmpeg_process_audio_args(
        &in_path,
        &tmp_out_path,
        start_sec,
        clip_dur,
        fade_in_sec,
        fade_out_sec,
        fmt,
    );

    let size_bytes = match execute_ffmpeg_compose(
        FfmpegComposeJob {
            app_data_root,
            ffmpeg_bin: &ffmpeg_bin,
            args: &args,
            tmp_out_path: &tmp_out_path,
            final_out_path: &out_path,
            srt_file_path: None,
            err_prefix: "音频处理失败：",
            total_dur: clip_dur.unwrap_or(10.0),
        },
        None,
        None,
    ) {
        Ok(sz) => sz,
        Err(msg) => return NativeResponse::err(msg),
    };

    let final_dur = probe_audio_duration(ffprobe_bin.as_deref(), &out_path).or(clip_dur);

    NativeResponse::ok_with_data(
        format!("已导出处理后音频：{}", final_filename),
        serde_json::json!({
            "filename": final_filename,
            "path": out_path.display().to_string(),
            "sizeBytes": size_bytes,
            "durationSec": final_dur,
            "project": proj_name
        }),
    )
}
