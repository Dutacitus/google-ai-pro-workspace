use crate::protocol::{
    ComposeImageVideoPayload, ComposeVideoPayload, NativeResponse, ProcessAudioPayload,
    FFMPEG_TIMEOUT, FFPROBE_TIMEOUT, MAX_STDERR_TAIL_BYTES,
};
use crate::util::{
    append_diag_log, atomic_write_bytes, current_timestamp_label, detect_media_kind,
    find_ffmpeg_bin, find_ffprobe_bin, find_matching_file_in_dir, read_tail_stream,
    run_command_with_timeout, sanitize_project, unique_dest_path, unique_tmp_path,
    validate_existing_filename, CommandRunOutput,
};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub(crate) struct VideoClipMeta {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) duration: f64,
    pub(crate) has_audio: bool,
}

fn run_ffprobe_json(ffprobe: &Path, path: &Path) -> Option<serde_json::Value> {
    let args = vec![
        "-v".to_string(),
        "quiet".to_string(),
        "-print_format".to_string(),
        "json".to_string(),
        "-show_streams".to_string(),
        "-show_format".to_string(),
        path.display().to_string(),
    ];
    let out = run_command_with_timeout(ffprobe, &args, FFPROBE_TIMEOUT).ok()?;
    if !out.status.success() {
        return None;
    }
    serde_json::from_slice::<serde_json::Value>(&out.stdout).ok()
}

pub(crate) fn probe_video_meta_opt(ffprobe_bin: Option<&Path>, path: &Path) -> Option<VideoClipMeta> {
    let ffprobe = ffprobe_bin?;
    let info = run_ffprobe_json(ffprobe, path)?;
    let streams = info
        .get("streams")
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();
    let v_stream = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(|t| t.as_str()) == Some("video"))?;
    let has_audio = streams
        .iter()
        .any(|s| s.get("codec_type").and_then(|t| t.as_str()) == Some("audio"));

    let width = v_stream
        .get("width")
        .and_then(|v| v.as_u64())
        .unwrap_or(1280) as u32;
    let height = v_stream
        .get("height")
        .and_then(|v| v.as_u64())
        .unwrap_or(720) as u32;
    let duration = v_stream
        .get("duration")
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .or_else(|| {
            info.get("format")
                .and_then(|f| f.get("duration").and_then(|d| d.as_str()))
                .and_then(|s| s.parse::<f64>().ok())
        })
        .unwrap_or(5.0);

    Some(VideoClipMeta {
        width: width.max(64),
        height: height.max(64),
        duration: if duration.is_finite() && duration > 0.2 {
            duration
        } else {
            5.0
        },
        has_audio,
    })
}

fn probe_video_clip(ffprobe_bin: Option<&Path>, path: &Path) -> VideoClipMeta {
    probe_video_meta_opt(ffprobe_bin, path).unwrap_or(VideoClipMeta {
        width: 1280,
        height: 720,
        duration: 5.0,
        has_audio: false,
    })
}

pub(crate) fn probe_audio_duration(ffprobe_bin: Option<&Path>, path: &Path) -> Option<f64> {
    let ffprobe = ffprobe_bin?;
    let info = run_ffprobe_json(ffprobe, path)?;
    let dur = info
        .get("format")
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .or_else(|| {
            info.get("streams")
                .and_then(|s| s.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .find(|st| st.get("codec_type").and_then(|t| t.as_str()) == Some("audio"))
                })
                .and_then(|st| st.get("duration").and_then(|d| d.as_str()))
                .and_then(|s| s.parse::<f64>().ok())
        })?;
    if dur.is_finite() && dur > 0.05 {
        Some(dur)
    } else {
        None
    }
}

fn probe_image_dimensions(ffprobe_bin: Option<&Path>, path: &Path) -> (u32, u32) {
    if let Some(meta) = probe_video_meta_opt(ffprobe_bin, path) {
        return (meta.width, meta.height);
    }
    (1280, 720)
}

fn even_dim(n: u32, fallback: u32) -> u32 {
    let clamped = n.min(1920);
    let even = clamped - (clamped % 2);
    if even < 2 {
        fallback
    } else {
        even
    }
}

pub(crate) fn normalize_transition(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim).unwrap_or("fade") {
        "fade" => "fade",
        "fadeblack" => "fadeblack",
        "dissolve" => "dissolve",
        "smoothleft" => "smoothleft",
        "zoomin" => "zoomin",
        "slideleft" => "slideleft",
        "wipeleft" => "wipeleft",
        "none" => "none",
        _ => "fade",
    }
}

fn resolve_target_dimensions(
    metas: &[VideoClipMeta],
    aspect_ratio: Option<&str>,
) -> (u32, u32, bool) {
    let src_w = metas.first().map(|m| m.width).unwrap_or(1280);
    let src_h = metas.first().map(|m| m.height).unwrap_or(720);
    let max_dim = src_w.max(src_h);
    match aspect_ratio.map(str::trim).unwrap_or("original") {
        "16:9" => {
            if max_dim <= 1280 {
                (1280, 720, true)
            } else {
                (1920, 1080, true)
            }
        }
        "9:16" => {
            if max_dim <= 1280 {
                (720, 1280, true)
            } else {
                (1080, 1920, true)
            }
        }
        "1:1" => {
            if max_dim <= 720 {
                (720, 720, true)
            } else {
                (1080, 1080, true)
            }
        }
        _ => (even_dim(src_w, 1280), even_dim(src_h, 720), false),
    }
}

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

fn escape_ffmpeg_subtitles_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace(',', "\\,")
        .replace(';', "\\;")
        .replace('=', "\\=")
        .replace('%', "\\%")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

fn compute_effective_xfade(
    metas: &[VideoClipMeta],
    crossfade_sec: f64,
    transition: Option<&str>,
) -> (&'static str, f64) {
    let norm_transition = normalize_transition(transition);
    let xf = if norm_transition != "none"
        && metas.len() >= 2
        && crossfade_sec > 0.05
        && metas.iter().all(|m| m.duration >= crossfade_sec + 0.5)
    {
        crossfade_sec
    } else {
        0.0
    };
    (norm_transition, xf)
}

fn compute_video_total_duration(metas: &[VideoClipMeta], xf: f64) -> f64 {
    if metas.is_empty() {
        return 0.5;
    }
    let sum: f64 = metas.iter().map(|m| m.duration).sum();
    let total = if metas.len() >= 2 && xf > 0.0 {
        sum - xf * ((metas.len() - 1) as f64)
    } else {
        sum
    };
    total.max(0.5)
}

struct AudioSubtitleOutputConfig<'a> {
    v_out: String,
    clip_audio_label: Option<String>,
    vo_idx: Option<usize>,
    bgm_idx: Option<usize>,
    srt_path: Option<&'a Path>,
    output_path: &'a Path,
    total_dur: f64,
    bgm_volume: f64,
}

pub(crate) struct ComposeRenderOptions<'a> {
    pub(crate) voiceover_path: Option<&'a Path>,
    pub(crate) audio_path: Option<&'a Path>,
    pub(crate) srt_path: Option<&'a Path>,
    pub(crate) output_path: &'a Path,
    pub(crate) crossfade_sec: f64,
    pub(crate) bgm_volume: f64,
    pub(crate) transition: Option<&'a str>,
    pub(crate) aspect_ratio: Option<&'a str>,
}

fn append_audio_subtitle_and_output_args(
    args: &mut Vec<String>,
    filters: &mut Vec<String>,
    cfg: AudioSubtitleOutputConfig<'_>,
) {
    let mut v_out = cfg.v_out;
    if let Some(srt) = cfg.srt_path {
        let escaped = escape_ffmpeg_subtitles_path(srt);
        filters.push(format!(
            "{v_out}subtitles='{escaped}':force_style='FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=1.5,MarginV=22'[vsub]"
        ));
        v_out = "[vsub]".to_string();
    }

    let total_dur = cfg.total_dur;
    let mut audio_labels = Vec::new();
    if let Some(clip_lbl) = cfg.clip_audio_label {
        audio_labels.push(clip_lbl);
    }
    if let Some(vi) = cfg.vo_idx {
        filters.push(format!(
            "[{vi}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS[voa]"
        ));
        audio_labels.push("[voa]".to_string());
    }
    if let Some(bi) = cfg.bgm_idx {
        let vol = cfg.bgm_volume.clamp(0.05, 1.5);
        let fade_dur = 1.5_f64.min(total_dur / 3.0).max(0.1);
        let fade_st = (total_dur - fade_dur).max(0.0);
        filters.push(format!(
            "[{bi}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS,volume={vol:.2},afade=t=out:st={fade_st:.3}:d={fade_dur:.3}[bgma]"
        ));
        audio_labels.push("[bgma]".to_string());
    }

    let a_out = match audio_labels.len() {
        0 => None,
        1 => Some(audio_labels.remove(0)),
        n => {
            let joined = audio_labels.join("");
            filters.push(format!(
                "{joined}amix=inputs={n}:duration=longest:dropout_transition=2:normalize=0,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS[aout]"
            ));
            Some("[aout]".to_string())
        }
    };

    args.push("-filter_complex".to_string());
    args.push(filters.join(";"));
    args.push("-map".to_string());
    args.push(v_out);

    if let Some(a_lbl) = a_out {
        args.push("-map".to_string());
        args.push(a_lbl);
        args.push("-c:a".to_string());
        args.push("aac".to_string());
        args.push("-b:a".to_string());
        args.push("192k".to_string());
        args.push("-shortest".to_string());
    } else {
        args.push("-an".to_string());
    }

    args.extend([
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "veryfast".to_string(),
        "-crf".to_string(),
        "20".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
        "-movflags".to_string(),
        "+faststart".to_string(),
        cfg.output_path.display().to_string(),
    ]);
}

pub(crate) fn build_ffmpeg_compose_args(
    video_paths: &[PathBuf],
    metas: &[VideoClipMeta],
    opts: ComposeRenderOptions<'_>,
) -> Vec<String> {
    let mut args = vec!["-y".to_string()];
    for p in video_paths {
        args.push("-i".to_string());
        args.push(p.display().to_string());
    }
    let mut next_idx = video_paths.len();
    let vo_idx = opts.voiceover_path.map(|vo| {
        args.push("-i".to_string());
        args.push(vo.display().to_string());
        let idx = next_idx;
        next_idx += 1;
        idx
    });
    let bgm_idx = opts.audio_path.map(|bgm| {
        args.push("-stream_loop".to_string());
        args.push("-1".to_string());
        args.push("-i".to_string());
        args.push(bgm.display().to_string());
        let idx = next_idx;
        next_idx += 1;
        idx
    });
    let _ = next_idx;

    let (tw, th, crop_mode) = resolve_target_dimensions(metas, opts.aspect_ratio);
    let (norm_transition, xf) =
        compute_effective_xfade(metas, opts.crossfade_sec, opts.transition);
    let total_dur = compute_video_total_duration(metas, xf);

    let mut filters = Vec::new();
    for i in 0..video_paths.len() {
        if crop_mode {
            filters.push(format!(
                "[{i}:v]scale={tw}:{th}:force_original_aspect_ratio=increase,crop={tw}:{th},setsar=1,fps=30,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
            ));
        } else {
            filters.push(format!(
                "[{i}:v]scale={tw}:{th}:force_original_aspect_ratio=decrease,pad={tw}:{th}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
            ));
        }
    }

    let v_out = if video_paths.len() == 1 {
        "[v0]".to_string()
    } else if xf > 0.0 {
        let mut prev = "[v0]".to_string();
        let mut offset = (metas[0].duration - xf).max(0.0);
        let clip_count = video_paths.len();
        for (i, meta) in metas.iter().enumerate().take(clip_count).skip(1) {
            let out_lbl = if i + 1 == clip_count {
                "[vout]".to_string()
            } else {
                format!("[vx{i}]")
            };
            filters.push(format!(
                "{prev}[v{i}]xfade=transition={norm_transition}:duration={xf:.3}:offset={offset:.3}{out_lbl}"
            ));
            prev = out_lbl;
            offset += (meta.duration - xf).max(0.0);
        }
        "[vout]".to_string()
    } else {
        let concat_in: String = (0..video_paths.len()).map(|i| format!("[v{i}]")).collect();
        filters.push(format!(
            "{}concat=n={}:v=1:a=0[vout]",
            concat_in,
            video_paths.len()
        ));
        "[vout]".to_string()
    };

    let any_clip_audio = metas.iter().any(|m| m.has_audio);
    let clip_audio_label = if any_clip_audio {
        for (i, meta) in metas.iter().enumerate() {
            if meta.has_audio {
                filters.push(format!(
                    "[{i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:{:.3},asetpts=PTS-STARTPTS[a{i}]",
                    meta.duration
                ));
            } else {
                filters.push(format!(
                    "anullsrc=r=48000:cl=stereo,atrim=duration={:.3},asetpts=PTS-STARTPTS[a{i}]",
                    meta.duration
                ));
            }
        }
        if video_paths.len() == 1 {
            Some("[a0]".to_string())
        } else if xf > 0.0 {
            let mut prev_a = "[a0]".to_string();
            for i in 1..video_paths.len() {
                let out_a = if i + 1 == video_paths.len() {
                    "[clipa]".to_string()
                } else {
                    format!("[ax{i}]")
                };
                filters.push(format!(
                    "{prev_a}[a{i}]acrossfade=d={xf:.3}:c1=tri:c2=tri{out_a}"
                ));
                prev_a = out_a;
            }
            Some("[clipa]".to_string())
        } else {
            let concat_a: String = (0..video_paths.len()).map(|i| format!("[a{i}]")).collect();
            filters.push(format!(
                "{}concat=n={}:v=0:a=1[clipa]",
                concat_a,
                video_paths.len()
            ));
            Some("[clipa]".to_string())
        }
    } else {
        None
    };

    append_audio_subtitle_and_output_args(
        &mut args,
        &mut filters,
        AudioSubtitleOutputConfig {
            v_out,
            clip_audio_label,
            vo_idx,
            bgm_idx,
            srt_path: opts.srt_path,
            output_path: opts.output_path,
            total_dur,
            bgm_volume: opts.bgm_volume,
        },
    );

    args
}

pub(crate) fn build_ffmpeg_image_compose_args(
    image_paths: &[PathBuf],
    first_dims: (u32, u32),
    per_img_dur: f64,
    opts: ComposeRenderOptions<'_>,
) -> Vec<String> {
    let mut args = vec!["-y".to_string()];
    for p in image_paths {
        args.push("-loop".to_string());
        args.push("1".to_string());
        args.push("-t".to_string());
        args.push(format!("{per_img_dur:.3}"));
        args.push("-i".to_string());
        args.push(p.display().to_string());
    }

    let mut next_idx = image_paths.len();
    let vo_idx = opts.voiceover_path.map(|vo| {
        args.push("-i".to_string());
        args.push(vo.display().to_string());
        let idx = next_idx;
        next_idx += 1;
        idx
    });
    let bgm_idx = opts.audio_path.map(|bgm| {
        args.push("-stream_loop".to_string());
        args.push("-1".to_string());
        args.push("-i".to_string());
        args.push(bgm.display().to_string());
        let idx = next_idx;
        next_idx += 1;
        idx
    });
    let _ = next_idx;

    let synth_metas: Vec<VideoClipMeta> = (0..image_paths.len())
        .map(|_| VideoClipMeta {
            width: first_dims.0,
            height: first_dims.1,
            duration: per_img_dur,
            has_audio: false,
        })
        .collect();
    let (tw, th, crop_mode) = resolve_target_dimensions(&synth_metas, opts.aspect_ratio);
    let (norm_transition, xf) =
        compute_effective_xfade(&synth_metas, opts.crossfade_sec, opts.transition);
    let total_dur = compute_video_total_duration(&synth_metas, xf);

    let mut filters = Vec::new();
    for i in 0..image_paths.len() {
        if crop_mode {
            filters.push(format!(
                "[{i}:v]scale={tw}:{th}:force_original_aspect_ratio=increase,crop={tw}:{th},setsar=1,fps=30,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
            ));
        } else {
            filters.push(format!(
                "[{i}:v]scale={tw}:{th}:force_original_aspect_ratio=decrease,pad={tw}:{th}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
            ));
        }
    }

    let v_out = if image_paths.len() == 1 {
        "[v0]".to_string()
    } else if xf > 0.0 {
        let mut prev = "[v0]".to_string();
        let mut offset = (per_img_dur - xf).max(0.0);
        for i in 1..image_paths.len() {
            let out_lbl = if i + 1 == image_paths.len() {
                "[vout]".to_string()
            } else {
                format!("[vx{i}]")
            };
            filters.push(format!(
                "{prev}[v{i}]xfade=transition={norm_transition}:duration={xf:.3}:offset={offset:.3}{out_lbl}"
            ));
            prev = out_lbl;
            offset += (per_img_dur - xf).max(0.0);
        }
        "[vout]".to_string()
    } else {
        let concat_in: String = (0..image_paths.len()).map(|i| format!("[v{i}]")).collect();
        filters.push(format!(
            "{}concat=n={}:v=1:a=0[vout]",
            concat_in,
            image_paths.len()
        ));
        "[vout]".to_string()
    };

    append_audio_subtitle_and_output_args(
        &mut args,
        &mut filters,
        AudioSubtitleOutputConfig {
            v_out,
            clip_audio_label: None,
            vo_idx,
            bgm_idx,
            srt_path: opts.srt_path,
            output_path: opts.output_path,
            total_dur,
            bgm_volume: opts.bgm_volume,
        },
    );

    args
}

pub(crate) fn resolve_media_in_project(
    ws_dir: &Path,
    dl_dir: &Path,
    raw_filename: &str,
) -> Result<PathBuf, String> {
    let Some(exact_name) = validate_existing_filename(raw_filename) else {
        return Err("素材文件名格式无效".to_string());
    };
    for dir in [ws_dir, dl_dir] {
        if let Some(found) =
            find_matching_file_in_dir(dir, exact_name, "拒绝访问项目目录之外的文件")?
        {
            return Ok(found);
        }
    }
    Err(format!("未找到素材文件：{}", exact_name))
}

fn resolve_optional_media(
    ws_dir: &Path,
    dl_dir: &Path,
    raw: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => resolve_media_in_project(ws_dir, dl_dir, name).map(Some),
        None => Ok(None),
    }
}

fn validate_audio_tracks_ready(
    ffprobe_bin: Option<&Path>,
    voiceover_path: Option<&Path>,
    audio_path: Option<&Path>,
) -> Result<(), String> {
    if ffprobe_bin.is_none() {
        return Ok(());
    }
    for (label, opt_path) in [("旁白音频", voiceover_path), ("配乐音频", audio_path)] {
        if let Some(p) = opt_path {
            if probe_audio_duration(ffprobe_bin, p).is_none() {
                let name = p
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("audio");
                return Err(format!("所选{}文件不含有效音轨或已损坏：{}", label, name));
            }
        }
    }
    Ok(())
}

fn write_optional_srt_file(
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

pub(crate) type ProgressCallback<'a> = &'a mut dyn FnMut(u8, f64, f64, f64);
pub(crate) type CancelCheck<'a> = &'a mut dyn FnMut() -> bool;

pub(crate) fn parse_ffmpeg_progress_line(line: &str) -> Option<f64> {
    let trimmed = line.trim();
    if let Some(rest) = trimmed.strip_prefix("out_time_us=") {
        if let Ok(us) = rest.trim().parse::<f64>() {
            if us.is_finite() && us >= 0.0 {
                return Some(us / 1_000_000.0);
            }
        }
    }
    if let Some(rest) = trimmed.strip_prefix("out_time=") {
        let mut parts = rest.trim().split(':');
        let h = parts.next()?.parse::<f64>().ok()?;
        let m = parts.next()?.parse::<f64>().ok()?;
        let s = parts.next()?.parse::<f64>().ok()?;
        let total = h * 3600.0 + m * 60.0 + s;
        if total.is_finite() && total >= 0.0 {
            return Some(total);
        }
    }
    None
}

pub(crate) fn compute_progress_percent(out_sec: f64, total_sec: f64) -> u8 {
    if !out_sec.is_finite() || !total_sec.is_finite() || total_sec <= 0.0 {
        return 0;
    }
    ((out_sec / total_sec) * 100.0).floor().clamp(0.0, 99.0) as u8
}

pub(crate) fn run_ffmpeg_with_progress(
    ffmpeg_bin: &Path,
    args: &[String],
    timeout: Duration,
    total_dur: f64,
    mut should_cancel: Option<CancelCheck<'_>>,
    mut on_progress: Option<ProgressCallback<'_>>,
) -> Result<CommandRunOutput, String> {
    let mut full_args = Vec::with_capacity(args.len() + 3);
    full_args.push("-progress".to_string());
    full_args.push("pipe:1".to_string());
    full_args.push("-nostats".to_string());
    full_args.extend(args.iter().cloned());

    let mut child = Command::new(ffmpeg_bin)
        .args(&full_args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动 FFmpeg 失败: {}", e))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let (line_tx, line_rx) = mpsc::channel::<String>();
    let stdout_handle = std::thread::spawn(move || {
        if let Some(pipe) = stdout_pipe {
            let reader = BufReader::new(pipe);
            for line in reader.lines().map_while(Result::ok) {
                if line_tx.send(line).is_err() {
                    break;
                }
            }
        }
    });
    let stderr_handle = std::thread::spawn(move || {
        stderr_pipe
            .map(|r| read_tail_stream(r, MAX_STDERR_TAIL_BYTES))
            .unwrap_or_default()
    });

    let start = Instant::now();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut last_pct: Option<u8> = None;
    let mut latest_out_sec = 0.0f64;

    if let Some(ref mut cb) = on_progress {
        cb(0, 0.0, 0.0, total_dur);
        last_pct = Some(0);
    }

    loop {
        if should_cancel.as_mut().map(|f| f()).unwrap_or(false) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = stdout_handle.join();
            let _ = stderr_handle.join();
            return Err("CANCELLED: 已取消视频合成".to_string());
        }

        if start.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            let _ = stdout_handle.join();
            let _ = stderr_handle.join();
            return Err(format!("命令执行超时（>{}s）", timeout.as_secs()));
        }

        match line_rx.recv_timeout(Duration::from_millis(80)) {
            Ok(line) => {
                if let Some(out_sec) = parse_ffmpeg_progress_line(&line) {
                    latest_out_sec = latest_out_sec.max(out_sec);
                    let pct = compute_progress_percent(latest_out_sec, total_dur);
                    let elapsed = start.elapsed().as_secs_f64();
                    let pct_changed = last_pct.map(|p| pct >= p.saturating_add(2)).unwrap_or(true);
                    if pct_changed || last_emit.elapsed() >= Duration::from_millis(250) {
                        if let Some(ref mut cb) = on_progress {
                            cb(pct, elapsed, latest_out_sec, total_dur);
                        }
                        last_pct = Some(pct);
                        last_emit = Instant::now();
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) | Err(mpsc::RecvTimeoutError::Disconnected) => {}
        }

        match child.try_wait() {
            Ok(Some(status)) => {
                while let Ok(line) = line_rx.try_recv() {
                    if let Some(out_sec) = parse_ffmpeg_progress_line(&line) {
                        latest_out_sec = latest_out_sec.max(out_sec);
                    }
                }
                let _ = stdout_handle.join();
                let stderr = stderr_handle.join().unwrap_or_default();
                return Ok(CommandRunOutput {
                    status,
                    stdout: Vec::new(),
                    stderr,
                });
            }
            Ok(None) => {}
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_handle.join();
                let _ = stderr_handle.join();
                return Err(format!("等待 FFmpeg 状态失败: {}", e));
            }
        }
    }
}

struct FfmpegComposeJob<'a> {
    app_data_root: &'a Path,
    ffmpeg_bin: &'a Path,
    args: &'a [String],
    tmp_out_path: &'a Path,
    final_out_path: &'a Path,
    srt_file_path: Option<&'a Path>,
    err_prefix: &'a str,
    total_dur: f64,
}

fn execute_ffmpeg_compose(
    job: FfmpegComposeJob<'_>,
    should_cancel: Option<CancelCheck<'_>>,
    on_progress: Option<ProgressCallback<'_>>,
) -> Result<u64, String> {
    let run_res = match run_ffmpeg_with_progress(
        job.ffmpeg_bin,
        job.args,
        FFMPEG_TIMEOUT,
        job.total_dur,
        should_cancel,
        on_progress,
    ) {
        Ok(o) => o,
        Err(e) => {
            let _ = fs::remove_file(job.tmp_out_path);
            if let Some(sp) = job.srt_file_path {
                let _ = fs::remove_file(sp);
            }
            let msg = if e.starts_with("CANCELLED:") {
                e
            } else {
                format!("{}{}", job.err_prefix, e)
            };
            append_diag_log(job.app_data_root, "ERROR", &msg);
            return Err(msg);
        }
    };

    if !run_res.status.success() {
        let stderr = String::from_utf8_lossy(&run_res.stderr);
        let tail: String = stderr
            .lines()
            .rev()
            .take(4)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join(" | ");
        let _ = fs::remove_file(job.tmp_out_path);
        if let Some(sp) = job.srt_file_path {
            let _ = fs::remove_file(sp);
        }
        let msg = format!("{}{}", job.err_prefix, tail);
        append_diag_log(job.app_data_root, "ERROR", &msg);
        return Err(msg);
    }

    let tmp_size = fs::metadata(job.tmp_out_path).map(|m| m.len()).unwrap_or(0);
    if tmp_size == 0 {
        let _ = fs::remove_file(job.tmp_out_path);
        if let Some(sp) = job.srt_file_path {
            let _ = fs::remove_file(sp);
        }
        let msg = format!("{}输出文件为空", job.err_prefix);
        append_diag_log(job.app_data_root, "ERROR", &msg);
        return Err(msg);
    }

    if let Err(e) = fs::rename(job.tmp_out_path, job.final_out_path) {
        let _ = fs::remove_file(job.tmp_out_path);
        if let Some(sp) = job.srt_file_path {
            let _ = fs::remove_file(sp);
        }
        let msg = format!("{}提交成片文件失败: {}", job.err_prefix, e);
        append_diag_log(job.app_data_root, "ERROR", &msg);
        return Err(msg);
    }

    Ok(fs::metadata(job.final_out_path).map(|m| m.len()).unwrap_or(tmp_size))
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn handle_compose_project_video(
    archive_root: &Path,
    downloads_ws_root: &Path,
    app_data_root: &Path,
    payload: ComposeVideoPayload,
) -> NativeResponse {
    handle_compose_project_video_with_progress(
        archive_root,
        downloads_ws_root,
        app_data_root,
        payload,
        None,
        None,
    )
}

pub(crate) fn handle_compose_project_video_with_progress(
    archive_root: &Path,
    downloads_ws_root: &Path,
    app_data_root: &Path,
    payload: ComposeVideoPayload,
    should_cancel: Option<CancelCheck<'_>>,
    on_progress: Option<ProgressCallback<'_>>,
) -> NativeResponse {
    let Some(ffmpeg_bin) = find_ffmpeg_bin() else {
        return NativeResponse::err(
            "未检测到 ffmpeg，可运行 brew install ffmpeg 安装后重试，或点击「Colab AI 剪辑」使用云端合成",
        );
    };
    if payload.video_filenames.is_empty() || payload.video_filenames.len() > 30 {
        return NativeResponse::err("请选择 1 到 30 段视频后再合成");
    }

    let proj_name = sanitize_project(&payload.project).unwrap_or_else(|| "默认项目".to_string());
    let ws_dir = archive_root.join(&proj_name);
    let dl_dir = downloads_ws_root.join(&proj_name);
    if let Err(e) = fs::create_dir_all(&ws_dir) {
        return NativeResponse::err(format!("创建项目输出目录失败: {}", e));
    }

    let mut video_paths = Vec::with_capacity(payload.video_filenames.len());
    for name in &payload.video_filenames {
        match resolve_media_in_project(&ws_dir, &dl_dir, name) {
            Ok(p) => video_paths.push(p),
            Err(e) => return NativeResponse::err(e),
        }
    }

    let voiceover_path =
        match resolve_optional_media(&ws_dir, &dl_dir, payload.voiceover_filename.as_deref()) {
            Ok(p) => p,
            Err(e) => return NativeResponse::err(e),
        };
    let audio_path =
        match resolve_optional_media(&ws_dir, &dl_dir, payload.audio_filename.as_deref()) {
            Ok(p) => p,
            Err(e) => return NativeResponse::err(e),
        };

    let ffprobe_bin = find_ffprobe_bin();
    if let Err(e) = validate_audio_tracks_ready(
        ffprobe_bin.as_deref(),
        voiceover_path.as_deref(),
        audio_path.as_deref(),
    ) {
        return NativeResponse::err(e);
    }

    let metas: Vec<VideoClipMeta> = video_paths
        .iter()
        .map(|p| probe_video_clip(ffprobe_bin.as_deref(), p))
        .collect();

    let out_name = format!("final-{}.mp4", current_timestamp_label());
    let out_path = unique_dest_path(&ws_dir, &out_name);
    let tmp_out_path = unique_tmp_path(&ws_dir, "compose", "mp4");
    let final_filename = out_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&out_name)
        .to_string();

    let crossfade_sec = payload.crossfade_sec.unwrap_or(0.5).clamp(0.0, 2.0);
    let bgm_volume = payload.bgm_volume.unwrap_or(0.45);
    let (_, effective_xf) =
        compute_effective_xfade(&metas, crossfade_sec, payload.transition.as_deref());
    let total_dur = compute_video_total_duration(&metas, effective_xf);

    let srt_file_path =
        match write_optional_srt_file(payload.subtitle_text.as_deref(), total_dur, &out_path) {
            Ok(p) => p,
            Err(e) => return NativeResponse::err(e),
        };

    let args = build_ffmpeg_compose_args(
        &video_paths,
        &metas,
        ComposeRenderOptions {
            voiceover_path: voiceover_path.as_deref(),
            audio_path: audio_path.as_deref(),
            srt_path: srt_file_path.as_deref(),
            output_path: &tmp_out_path,
            crossfade_sec,
            bgm_volume,
            transition: payload.transition.as_deref(),
            aspect_ratio: payload.aspect_ratio.as_deref(),
        },
    );

    let size_bytes = match execute_ffmpeg_compose(
        FfmpegComposeJob {
            app_data_root,
            ffmpeg_bin: &ffmpeg_bin,
            args: &args,
            tmp_out_path: &tmp_out_path,
            final_out_path: &out_path,
            srt_file_path: srt_file_path.as_deref(),
            err_prefix: "视频合成失败：",
            total_dur,
        },
        should_cancel,
        on_progress,
    ) {
        Ok(sz) => sz,
        Err(msg) => {
            return NativeResponse::err(
                msg.strip_prefix("CANCELLED: ").unwrap_or(&msg).to_string(),
            );
        }
    };

    NativeResponse::ok_with_data(
        format!("已合成成片：{}", final_filename),
        serde_json::json!({
            "filename": final_filename,
            "path": out_path.display().to_string(),
            "sizeBytes": size_bytes,
            "project": proj_name
        }),
    )
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn handle_compose_image_video(
    archive_root: &Path,
    downloads_ws_root: &Path,
    app_data_root: &Path,
    payload: ComposeImageVideoPayload,
) -> NativeResponse {
    handle_compose_image_video_with_progress(
        archive_root,
        downloads_ws_root,
        app_data_root,
        payload,
        None,
        None,
    )
}

pub(crate) fn handle_compose_image_video_with_progress(
    archive_root: &Path,
    downloads_ws_root: &Path,
    app_data_root: &Path,
    payload: ComposeImageVideoPayload,
    should_cancel: Option<CancelCheck<'_>>,
    on_progress: Option<ProgressCallback<'_>>,
) -> NativeResponse {
    let Some(ffmpeg_bin) = find_ffmpeg_bin() else {
        return NativeResponse::err(
            "未检测到 ffmpeg，可运行 brew install ffmpeg 安装后重试，或点击「Colab AI 剪辑」使用云端合成",
        );
    };
    if payload.image_filenames.is_empty() || payload.image_filenames.len() > 30 {
        return NativeResponse::err("请选择 1 到 30 张图片后再合成");
    }

    let proj_name = sanitize_project(&payload.project).unwrap_or_else(|| "默认项目".to_string());
    let ws_dir = archive_root.join(&proj_name);
    let dl_dir = downloads_ws_root.join(&proj_name);
    if let Err(e) = fs::create_dir_all(&ws_dir) {
        return NativeResponse::err(format!("创建项目输出目录失败: {}", e));
    }

    let mut image_paths = Vec::with_capacity(payload.image_filenames.len());
    for name in &payload.image_filenames {
        match resolve_media_in_project(&ws_dir, &dl_dir, name) {
            Ok(p) => image_paths.push(p),
            Err(e) => return NativeResponse::err(e),
        }
    }

    let voiceover_path =
        match resolve_optional_media(&ws_dir, &dl_dir, payload.voiceover_filename.as_deref()) {
            Ok(p) => p,
            Err(e) => return NativeResponse::err(e),
        };
    let audio_path =
        match resolve_optional_media(&ws_dir, &dl_dir, payload.audio_filename.as_deref()) {
            Ok(p) => p,
            Err(e) => return NativeResponse::err(e),
        };

    let ffprobe_bin = find_ffprobe_bin();
    if let Err(e) = validate_audio_tracks_ready(
        ffprobe_bin.as_deref(),
        voiceover_path.as_deref(),
        audio_path.as_deref(),
    ) {
        return NativeResponse::err(e);
    }

    let first_dims = probe_image_dimensions(ffprobe_bin.as_deref(), &image_paths[0]);

    let norm_transition = normalize_transition(payload.transition.as_deref());
    let raw_xf = if norm_transition == "none" || image_paths.len() < 2 {
        0.0
    } else {
        payload.crossfade_sec.unwrap_or(0.5).clamp(0.0, 2.0)
    };

    let target_audio_dur = voiceover_path
        .as_deref()
        .and_then(|p| probe_audio_duration(ffprobe_bin.as_deref(), p))
        .or_else(|| {
            audio_path
                .as_deref()
                .and_then(|p| probe_audio_duration(ffprobe_bin.as_deref(), p))
        });

    let count = image_paths.len() as f64;
    let per_img_dur = if let Some(explicit_sec) = payload.seconds_per_image {
        explicit_sec.clamp(1.5, 600.0)
    } else if let Some(ador) = target_audio_dur {
        ((ador + raw_xf * (count - 1.0)) / count).clamp(2.5, 600.0)
    } else {
        4.0
    };

    let synth_metas: Vec<VideoClipMeta> = (0..image_paths.len())
        .map(|_| VideoClipMeta {
            width: first_dims.0,
            height: first_dims.1,
            duration: per_img_dur,
            has_audio: false,
        })
        .collect();
    let (_, effective_xf) =
        compute_effective_xfade(&synth_metas, raw_xf, payload.transition.as_deref());
    let total_dur = compute_video_total_duration(&synth_metas, effective_xf);

    let out_name = format!("final-slides-{}.mp4", current_timestamp_label());
    let out_path = unique_dest_path(&ws_dir, &out_name);
    let tmp_out_path = unique_tmp_path(&ws_dir, "compose-slides", "mp4");
    let final_filename = out_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&out_name)
        .to_string();

    let srt_file_path =
        match write_optional_srt_file(payload.subtitle_text.as_deref(), total_dur, &out_path) {
            Ok(p) => p,
            Err(e) => return NativeResponse::err(e),
        };

    let bgm_volume = payload.bgm_volume.unwrap_or(0.45);
    let args = build_ffmpeg_image_compose_args(
        &image_paths,
        first_dims,
        per_img_dur,
        ComposeRenderOptions {
            voiceover_path: voiceover_path.as_deref(),
            audio_path: audio_path.as_deref(),
            srt_path: srt_file_path.as_deref(),
            output_path: &tmp_out_path,
            crossfade_sec: effective_xf,
            bgm_volume,
            transition: payload.transition.as_deref(),
            aspect_ratio: payload.aspect_ratio.as_deref(),
        },
    );

    let size_bytes = match execute_ffmpeg_compose(
        FfmpegComposeJob {
            app_data_root,
            ffmpeg_bin: &ffmpeg_bin,
            args: &args,
            tmp_out_path: &tmp_out_path,
            final_out_path: &out_path,
            srt_file_path: srt_file_path.as_deref(),
            err_prefix: "图文视频合成失败：",
            total_dur,
        },
        should_cancel,
        on_progress,
    ) {
        Ok(sz) => sz,
        Err(msg) => {
            return NativeResponse::err(
                msg.strip_prefix("CANCELLED: ").unwrap_or(&msg).to_string(),
            );
        }
    };

    NativeResponse::ok_with_data(
        format!("已合成图文成片：{}", final_filename),
        serde_json::json!({
            "filename": final_filename,
            "path": out_path.display().to_string(),
            "sizeBytes": size_bytes,
            "project": proj_name
        }),
    )
}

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
        args.extend(["-c:a".to_string(), "libmp3lame".to_string(), "-q:a".to_string(), "2".to_string()]);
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
            return NativeResponse::err(format!("起始时间（{start_sec:.1}s）已超出音频总时长（{sd:.1}s）"));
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
