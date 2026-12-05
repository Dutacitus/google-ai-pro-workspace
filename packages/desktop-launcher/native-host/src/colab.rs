//! 生成预填了项目与工作台合成设置的 Colab 笔记本，并写到归档目录（云盘可用时即云盘）。

use crate::backfill::{backfill_to_drive, drive_name_of, locate_local_media};
use crate::compose::normalize_transition;
use crate::protocol::{ColabPlanPayload, ExportColabPayload, NativeResponse, COLAB_NOTEBOOK_TEMPLATE};
use crate::util::{atomic_write_bytes, sanitize_project, DriveState};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

const NOTEBOOK_FILENAME: &str = "GoogleAIWorkspace_Composer.ipynb";

/// 笔记本里要合成的文件名（云盘可用时已换算成云盘中的实际文件名）
struct PlanFiles {
    videos: Vec<String>,
    voiceover: Option<String>,
    bgm: Option<String>,
    unresolved: usize,
}

fn resolve_plan_files(plan: &ColabPlanPayload, resolve: impl Fn(&str) -> Option<String>) -> PlanFiles {
    let mut unresolved = 0;
    let mut map = |name: &str| {
        resolve(name).unwrap_or_else(|| {
            unresolved += 1;
            name.to_string()
        })
    };
    let videos = plan.video_filenames.iter().map(|n| map(n)).collect();
    let mut optional = |name: &Option<String>| {
        name.as_deref()
            .filter(|n| !n.trim().is_empty())
            .map(&mut map)
    };
    let voiceover = optional(&plan.voiceover_filename);
    let bgm = optional(&plan.audio_filename);
    PlanFiles {
        videos,
        voiceover,
        bgm,
        unresolved,
    }
}

/// 把源码里第一处 `name = …  # 注释` 的取值换掉，保留行尾注释（Colab 表单声明写在注释里）
fn set_assignment(notebook: &mut Value, name: &str, literal: &str) -> bool {
    let prefix = format!("{name} = ");
    let Some(cells) = notebook.get_mut("cells").and_then(Value::as_array_mut) else {
        return false;
    };
    for cell in cells {
        let Some(lines) = cell.get_mut("source").and_then(Value::as_array_mut) else {
            continue;
        };
        for line in lines {
            let replaced = line.as_str().and_then(|text| {
                let rest = text.strip_prefix(&prefix)?;
                let comment = &rest[rest.rfind("  #")?..];
                Some(format!("{prefix}{literal}{comment}"))
            });
            if let Some(new_line) = replaced {
                *line = Value::String(new_line);
                return true;
            }
        }
    }
    false
}

/// JSON 字符串字面量同时是合法的 Python 字符串字面量
fn python_str(raw: &str) -> String {
    Value::String(raw.to_string()).to_string()
}

fn safe_time_zone(raw: Option<&str>) -> Option<&str> {
    raw.map(str::trim).filter(|zone| {
        !zone.is_empty()
            && zone.len() <= 64
            && zone
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '_' | '-' | '+'))
    })
}

fn render_notebook(
    project: Option<&str>,
    time_zone: Option<&str>,
    plan: Option<(&ColabPlanPayload, &PlanFiles)>,
) -> Result<String, String> {
    let mut notebook: Value = serde_json::from_str(COLAB_NOTEBOOK_TEMPLATE)
        .map_err(|e| format!("笔记本模板无法解析: {}", e))?;
    let mut assignments = Vec::new();
    if let Some(project) = project {
        assignments.push(("PROJECT_NAME", python_str(project)));
    }
    if let Some(zone) = safe_time_zone(time_zone) {
        assignments.push(("TIME_ZONE", python_str(zone)));
    }
    if let Some((settings, files)) = plan {
        let plan_json = serde_json::json!({
            "videos": files.videos,
            "voiceover": files.voiceover,
            "bgm": files.bgm,
        });
        let crossfade = settings.crossfade_sec.unwrap_or(0.5).clamp(0.0, 2.0);
        let volume = settings.bgm_volume.unwrap_or(0.45).clamp(0.05, 1.5);
        let aspect = settings
            .aspect_ratio
            .as_deref()
            .map(str::trim)
            .filter(|a| matches!(*a, "16:9" | "9:16" | "1:1"))
            .unwrap_or("original");
        assignments.push(("WORKBENCH_PLAN_JSON", python_str(&plan_json.to_string())));
        assignments.push(("CROSSFADE_SEC", format!("{crossfade}")));
        assignments.push(("BGM_VOLUME", format!("{volume}")));
        assignments.push((
            "TRANSITION",
            python_str(normalize_transition(settings.transition.as_deref())),
        ));
        assignments.push(("ASPECT_RATIO", python_str(aspect)));
    }
    for (name, literal) in assignments {
        if !set_assignment(&mut notebook, name, &literal) {
            return Err(format!("笔记本模板缺少可填写的 {name}"));
        }
    }
    serde_json::to_string_pretty(&notebook).map_err(|e| format!("生成笔记本失败: {}", e))
}

fn plan_summary(plan: &ColabPlanPayload, files: &PlanFiles) -> String {
    let mut note = if files.videos.is_empty() {
        "。注意：工作台当前没有选中任何视频，勾选或恢复素材后请再点一次".to_string()
    } else {
        format!("。笔记本将按工作台列表合成 {} 段视频", files.videos.len())
    };
    if files.unresolved > 0 {
        note.push_str(&format!("，{} 个素材未能在云盘中找到", files.unresolved));
    }
    if plan
        .subtitle_text
        .as_deref()
        .is_some_and(|t| !t.trim().is_empty())
    {
        note.push_str("；工作台里填写的字幕文本不会带到 Colab");
    }
    note
}

pub(crate) fn handle_export_colab_notebook(
    archive_root: &Path,
    drive: DriveState,
    local_roots: &[PathBuf],
    payload: ExportColabPayload,
) -> NativeResponse {
    if let Err(e) = fs::create_dir_all(archive_root) {
        return NativeResponse::err(format!("创建目录失败: {}", e));
    }
    let project = payload.project.as_deref().and_then(sanitize_project);
    let drive_ready = drive == DriveState::Ready;
    // 先补传，再按补传后的云盘文件名填写笔记本
    let backfill = project
        .as_deref()
        .filter(|_| drive_ready)
        .map(|p| backfill_to_drive(local_roots, archive_root, Some(p)));

    let plan = project.as_deref().zip(payload.plan.as_ref()).map(|(p, plan)| {
        let files = resolve_plan_files(plan, |name| {
            if drive_ready {
                drive_name_of(local_roots, archive_root, p, name)
            } else {
                Some(name.to_string())
            }
        });
        (plan, files)
    });

    let content = match render_notebook(
        project.as_deref(),
        payload.time_zone.as_deref(),
        plan.as_ref().map(|(settings, files)| (*settings, files)),
    ) {
        Ok(content) => content,
        Err(e) => return NativeResponse::err(e),
    };
    let target = archive_root.join(NOTEBOOK_FILENAME);
    if let Err(e) = atomic_write_bytes(&target, content.as_bytes()) {
        return NativeResponse::err(format!("导出 Colab 模板失败: {}", e));
    }

    let mut data = serde_json::json!({
        "filename": NOTEBOOK_FILENAME,
        "path": target.display().to_string(),
        "activeDir": archive_root.display().to_string(),
        "driveReady": drive_ready,
        "planApplied": plan.is_some()
    });
    let mut message = match drive.unavailable_reason() {
        None => {
            let mut message = "笔记本已写入云盘 GoogleAIWorkspace".to_string();
            if let Some(report) = backfill {
                if report.copied > 0 {
                    message.push_str(&format!("，补传素材 {} 个", report.copied));
                }
                if report.failed > 0 {
                    message.push_str(&format!("，{} 个补传失败", report.failed));
                }
                data["backfill"] = serde_json::to_value(report).unwrap_or_default();
            }
            message.push_str("；请在 Google 云盘中用 Colab 打开它");
            message
        }
        Some(reason) => {
            let (count, dir) = project
                .as_deref()
                .map(|p| locate_local_media(local_roots, p))
                .unwrap_or((0, None));
            let mut message = format!(
                "{}：请在 Colab「文件 → 上传笔记本」选择刚定位的 {}",
                reason, NOTEBOOK_FILENAME
            );
            if let Some(dir) = dir {
                message.push_str(&format!(
                    "，运行第 1 步时上传素材（本机 {} 个，位于 {}）",
                    count,
                    dir.display()
                ));
                data["localMediaDir"] = Value::String(dir.display().to_string());
            }
            data["localMediaCount"] = serde_json::json!(count);
            message
        }
    };
    if let Some((settings, files)) = plan.as_ref() {
        message.push_str(&plan_summary(settings, files));
    }
    NativeResponse::ok_with_data(message, data)
}
