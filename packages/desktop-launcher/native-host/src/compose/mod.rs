mod audio;
mod frames;
mod probe;
mod runner;
mod srt;

pub(crate) use audio::handle_process_audio;
pub(crate) use frames::handle_generate_contact_sheet;
pub(crate) use probe::{
    normalize_transition, probe_audio_duration, probe_video_meta_opt, VideoClipMeta,
};
use probe::{probe_image_dimensions, probe_video_clip, resolve_target_dimensions};
#[cfg(test)]
pub(crate) use runner::{compose_timeout, compute_progress_percent, parse_ffmpeg_progress_line};
pub(crate) use runner::{execute_ffmpeg_compose, CancelCheck, FfmpegComposeJob, ProgressCallback};
#[cfg(test)]
pub(crate) use srt::build_srt_content;
use srt::{escape_ffmpeg_subtitles_path, write_optional_srt_file};

use crate::protocol::{
    ClipTrimRange, ComposeImageVideoPayload, ComposeVideoPayload, NativeResponse,
};
use crate::util::{
    current_timestamp_label, find_ffmpeg_bin, find_ffprobe_bin, find_matching_file_in_dir,
    sanitize_project, unique_dest_path, unique_tmp_path, validate_existing_filename,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

fn sanitize_clip_trim(raw: Option<&ClipTrimRange>, raw_dur: f64) -> Option<(f64, f64)> {
    let r = raw?;
    if r.start_sec.is_none() && r.end_sec.is_none() {
        return None;
    }
    let start = r
        .start_sec
        .filter(|v| v.is_finite() && *v >= 0.0)
        .unwrap_or(0.0)
        .min((raw_dur - 0.3).max(0.0));
    let end = r
        .end_sec
        .filter(|v| v.is_finite() && *v > start + 0.25)
        .unwrap_or(raw_dur)
        .min(raw_dur);
    if end - start < 0.3 {
        return None;
    }
    if start <= 0.01 && end >= raw_dur - 0.01 {
        return None;
    }
    Some((start, end))
}

fn compute_effective_xfade(
    metas: &[VideoClipMeta],
    crossfade_sec: f64,
    transition: Option<&str>,
) -> (&'static str, f64) {
    let norm_transition = probe::normalize_transition(transition);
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
    duck_bgm: bool,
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
    pub(crate) clip_trims: Option<&'a [Option<(f64, f64)>]>,
    pub(crate) duck_bgm: bool,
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
    let mut fg_labels = Vec::new();
    if let Some(clip_lbl) = cfg.clip_audio_label {
        fg_labels.push(clip_lbl);
    }
    if let Some(vi) = cfg.vo_idx {
        filters.push(format!(
            "[{vi}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS[voa]"
        ));
        fg_labels.push("[voa]".to_string());
    }
    let has_bgm = if let Some(bi) = cfg.bgm_idx {
        let vol = cfg.bgm_volume.clamp(0.05, 1.5);
        let fade_dur = 1.5_f64.min(total_dur / 3.0).max(0.1);
        let fade_st = (total_dur - fade_dur).max(0.0);
        filters.push(format!(
            "[{bi}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS,volume={vol:.2},afade=t=out:st={fade_st:.3}:d={fade_dur:.3}[bgma]"
        ));
        true
    } else {
        false
    };

    let a_out = if has_bgm && cfg.duck_bgm && !fg_labels.is_empty() {
        if fg_labels.len() == 1 {
            filters.push(format!("{}asplit=2[fg_mix][fg_sc]", fg_labels[0]));
        } else {
            let joined = fg_labels.join("");
            filters.push(format!(
                "{joined}amix=inputs={}:duration=longest:dropout_transition=2:normalize=0,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS,asplit=2[fg_mix][fg_sc]",
                fg_labels.len()
            ));
        }
        filters.push(
            "[bgma][fg_sc]sidechaincompress=threshold=0.04:ratio=6:attack=30:release=250:makeup=1[bgmd]".to_string(),
        );
        filters.push(format!(
            "[fg_mix][bgmd]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS[aout]"
        ));
        Some("[aout]".to_string())
    } else {
        let mut audio_labels = fg_labels;
        if has_bgm {
            audio_labels.push("[bgma]".to_string());
        }
        match audio_labels.len() {
            0 => None,
            1 => Some(audio_labels.remove(0)),
            n => {
                let joined = audio_labels.join("");
                filters.push(format!(
                    "{joined}amix=inputs={n}:duration=longest:dropout_transition=2:normalize=0,atrim=0:{total_dur:.3},asetpts=PTS-STARTPTS[aout]"
                ));
                Some("[aout]".to_string())
            }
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
        let trim_prefix = match opts.clip_trims.and_then(|t| t.get(i)).copied().flatten() {
            Some((st, en)) => format!("trim=start={st:.3}:end={en:.3},setpts=PTS-STARTPTS,"),
            None => String::new(),
        };
        if crop_mode {
            filters.push(format!(
                "[{i}:v]{trim_prefix}scale={tw}:{th}:force_original_aspect_ratio=increase,crop={tw}:{th},setsar=1,fps=30,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
            ));
        } else {
            filters.push(format!(
                "[{i}:v]{trim_prefix}scale={tw}:{th}:force_original_aspect_ratio=decrease,pad={tw}:{th}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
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
                let atrim_prefix = match opts.clip_trims.and_then(|t| t.get(i)).copied().flatten() {
                    Some((st, en)) => format!("atrim=start={st:.3}:end={en:.3},asetpts=PTS-STARTPTS,"),
                    None => String::new(),
                };
                filters.push(format!(
                    "[{i}:a]{atrim_prefix}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:{:.3},asetpts=PTS-STARTPTS[a{i}]",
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
            duck_bgm: opts.duck_bgm,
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
            duck_bgm: opts.duck_bgm,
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

    let mut metas: Vec<VideoClipMeta> = video_paths
        .iter()
        .map(|p| probe_video_clip(ffprobe_bin.as_deref(), p))
        .collect();

    let muted_set: HashSet<&str> = payload.muted_videos.iter().map(|s| s.as_str()).collect();
    let resolved_trims: Vec<Option<(f64, f64)>> = payload
        .video_filenames
        .iter()
        .enumerate()
        .map(|(i, name)| {
            if muted_set.contains(name.as_str()) {
                metas[i].has_audio = false;
            }
            let raw_dur = metas[i].duration;
            let trimmed = sanitize_clip_trim(payload.clip_trims.get(name), raw_dur);
            if let Some((st, en)) = trimmed {
                metas[i].duration = en - st;
            }
            trimmed
        })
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
    let duck_bgm = payload.duck_bgm.unwrap_or(false);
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
            clip_trims: Some(&resolved_trims),
            duck_bgm,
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

    let norm_transition = probe::normalize_transition(payload.transition.as_deref());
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
            clip_trims: None,
            duck_bgm: false,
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
