use crate::protocol::{
    FFMPEG_BASE_TIMEOUT, FFMPEG_MAX_TIMEOUT, FFMPEG_TIMEOUT_SECS_PER_OUTPUT_SEC,
    MAX_STDERR_TAIL_BYTES,
};
use crate::util::{append_diag_log, read_tail_stream, CommandRunOutput};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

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

/// 按成片时长放宽超时，避免长视频 / 多段高分辨率转场被固定上限强杀
pub(crate) fn compose_timeout(total_dur: f64) -> Duration {
    let extra = if total_dur.is_finite() && total_dur > 0.0 {
        (total_dur * FFMPEG_TIMEOUT_SECS_PER_OUTPUT_SEC).min(FFMPEG_MAX_TIMEOUT.as_secs_f64())
    } else {
        0.0
    };
    (FFMPEG_BASE_TIMEOUT + Duration::from_secs_f64(extra)).min(FFMPEG_MAX_TIMEOUT)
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

pub(crate) struct FfmpegComposeJob<'a> {
    pub(super) app_data_root: &'a Path,
    pub(super) ffmpeg_bin: &'a Path,
    pub(super) args: &'a [String],
    pub(super) tmp_out_path: &'a Path,
    pub(super) final_out_path: &'a Path,
    pub(super) srt_file_path: Option<&'a Path>,
    pub(super) err_prefix: &'a str,
    pub(super) total_dur: f64,
}

pub(crate) fn execute_ffmpeg_compose(
    job: FfmpegComposeJob<'_>,
    should_cancel: Option<CancelCheck<'_>>,
    on_progress: Option<ProgressCallback<'_>>,
) -> Result<u64, String> {
    let run_res = match run_ffmpeg_with_progress(
        job.ffmpeg_bin,
        job.args,
        compose_timeout(job.total_dur),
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
