use crate::protocol::FFPROBE_TIMEOUT;
use crate::util::run_command_with_timeout;
use std::path::Path;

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

pub(super) fn probe_video_clip(ffprobe_bin: Option<&Path>, path: &Path) -> VideoClipMeta {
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

pub(super) fn probe_image_dimensions(ffprobe_bin: Option<&Path>, path: &Path) -> (u32, u32) {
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

pub(super) fn resolve_target_dimensions(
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
