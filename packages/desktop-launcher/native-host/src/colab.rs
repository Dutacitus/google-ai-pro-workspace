//! 生成预填了项目与工作台合成设置的 Colab 笔记本，并写到归档目录（云盘可用时即云盘）。
//! 工作台设置另存一份到项目目录，笔记本运行时读取，改完列表不用重新导出。

use crate::backfill::{backfill_to_drive, drive_name_of, locate_local_media};
use crate::compose::normalize_transition;
use crate::protocol::{
    ColabPlanPayload, ColabStatusPayload, ExportColabPayload, NativeResponse, SaveColabPlanPayload,
    COLAB_NOTEBOOK_TEMPLATE,
};
use crate::util::{atomic_write_bytes, file_mtime_secs, sanitize_project, DriveState};
use serde_json::Value;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const NOTEBOOK_FILENAME: &str = "GoogleAIWorkspace_Composer.ipynb";
pub(crate) const PLAN_FILENAME: &str = ".workbench_plan.json";
const LINK_CACHE_FILENAME: &str = "colab_notebook.json";
/// Google Drive 桌面版给已同步文件打的扩展属性，值即云端文件 ID
pub(crate) const DRIVE_ITEM_ID_XATTR: &str = "com.google.drivefs.item-id#S";
/// 刚写入的文件要过几秒才会拿到云端 ID；超过这个时间还没有，才认定属性已经丢失
const ITEM_ID_GRACE: Duration = Duration::from_secs(120);
const MAX_LISTED_OUTPUTS: usize = 50;

/// 笔记本里要合成的文件名（云盘可用时已换算成云盘中的实际文件名）
struct PlanFiles {
    videos: Vec<String>,
    voiceover: Option<String>,
    bgm: Option<String>,
    clip_trims: serde_json::Map<String, Value>,
    muted_videos: Vec<String>,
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
    let mut resolved_by_orig = std::collections::HashMap::new();
    let videos: Vec<String> = plan
        .video_filenames
        .iter()
        .map(|n| {
            let r = map(n);
            resolved_by_orig.insert(n.as_str(), r.clone());
            r
        })
        .collect();
    let mut optional = |name: &Option<String>| {
        name.as_deref()
            .filter(|n| !n.trim().is_empty())
            .map(&mut map)
    };
    let voiceover = optional(&plan.voiceover_filename);
    let bgm = optional(&plan.audio_filename);

    let mut clip_trims = serde_json::Map::new();
    for (orig, range) in &plan.clip_trims {
        let key = resolved_by_orig
            .get(orig.as_str())
            .cloned()
            .or_else(|| resolve(orig))
            .unwrap_or_else(|| orig.clone());
        if range.start_sec.is_some() || range.end_sec.is_some() {
            clip_trims.insert(key, serde_json::json!(range));
        }
    }
    let muted_videos: Vec<String> = plan
        .muted_videos
        .iter()
        .map(|orig| {
            resolved_by_orig
                .get(orig.as_str())
                .cloned()
                .or_else(|| resolve(orig))
                .unwrap_or_else(|| orig.clone())
        })
        .collect();

    PlanFiles {
        videos,
        voiceover,
        bgm,
        clip_trims,
        muted_videos,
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

/// 工作台合成设置的归一化形式：既嵌进笔记本，也写到项目目录供运行时读取
fn plan_value(project: &str, plan: &ColabPlanPayload, files: &PlanFiles) -> Value {
    let aspect = plan
        .aspect_ratio
        .as_deref()
        .map(str::trim)
        .filter(|a| matches!(*a, "16:9" | "9:16" | "1:1"))
        .unwrap_or("original");
    serde_json::json!({
        "version": 1,
        "project": project,
        "videos": files.videos,
        "voiceover": files.voiceover,
        "bgm": files.bgm,
        "crossfadeSec": plan.crossfade_sec.unwrap_or(0.5).clamp(0.0, 2.0),
        "bgmVolume": plan.bgm_volume.unwrap_or(0.45).clamp(0.05, 1.5),
        "transition": normalize_transition(plan.transition.as_deref()),
        "aspectRatio": aspect,
        "subtitleText": plan.subtitle_text.as_deref().map(str::trim).unwrap_or(""),
        "clipTrims": files.clip_trims,
        "mutedVideos": files.muted_videos,
        "duckBgm": plan.duck_bgm.unwrap_or(false),
    })
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 内容没变时沿用原时间戳（笔记本靠它判断工作台在导出之后有没有改过），否则写入新文件
fn save_plan_file(project_dir: &Path, mut plan: Value) -> io::Result<Value> {
    let target = project_dir.join(PLAN_FILENAME);
    let existing = fs::read_to_string(&target)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok());
    if let Some(existing) = existing {
        if let Some(stamp) = existing.get("updatedAt").and_then(Value::as_u64) {
            plan["updatedAt"] = serde_json::json!(stamp);
            if existing == plan {
                return Ok(plan);
            }
        }
    }
    plan["updatedAt"] = serde_json::json!(now_millis());
    atomic_write_bytes(&target, plan.to_string().as_bytes())?;
    Ok(plan)
}

fn valid_item_id(id: &str) -> bool {
    (20..=128).contains(&id.len())
        && !id.starts_with("local-")
        && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

#[cfg(target_os = "macos")]
fn read_drive_item_id(path: &Path) -> Option<String> {
    let output = std::process::Command::new("/usr/bin/xattr")
        .arg("-p")
        .arg(DRIVE_ITEM_ID_XATTR)
        .arg(path)
        .output()
        .ok()
        .filter(|o| o.status.success())?;
    let id = String::from_utf8(output.stdout).ok()?.trim().to_string();
    valid_item_id(&id).then_some(id)
}

#[cfg(not(target_os = "macos"))]
fn read_drive_item_id(_path: &Path) -> Option<String> {
    None
}

fn cached_item_id(app_data_root: &Path, notebook: &Path) -> Option<String> {
    let text = fs::read_to_string(app_data_root.join(LINK_CACHE_FILENAME)).ok()?;
    let cache: Value = serde_json::from_str(&text).ok()?;
    if cache.get("path")?.as_str()? != notebook.display().to_string() {
        return None;
    }
    let id = cache.get("id")?.as_str()?;
    valid_item_id(id).then(|| id.to_string())
}

fn forget_item_id(app_data_root: &Path) {
    let _ = fs::remove_file(app_data_root.join(LINK_CACHE_FILENAME));
}

/// 优先读文件上的云端 ID 并记下来：之后即使属性丢失，旧链接依然指向同一份云端文件
fn resolve_item_id(app_data_root: &Path, notebook: &Path) -> Option<String> {
    if !notebook.is_file() {
        return None;
    }
    let Some(id) = read_drive_item_id(notebook) else {
        return cached_item_id(app_data_root, notebook);
    };
    if cached_item_id(app_data_root, notebook).as_deref() != Some(id.as_str()) {
        let cache = serde_json::json!({ "path": notebook.display().to_string(), "id": id });
        let _ = atomic_write_bytes(
            &app_data_root.join(LINK_CACHE_FILENAME),
            cache.to_string().as_bytes(),
        );
    }
    Some(id)
}

fn notebook_url(id: &str) -> String {
    format!("https://colab.research.google.com/drive/{id}")
}

fn older_than(path: &Path, age: Duration) -> bool {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|elapsed| elapsed > age)
}

/// 原地覆盖：改名替换会丢掉云端 ID 属性，之后就拿不到笔记本链接了
fn write_notebook(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = fs::File::create(target)?;
    file.write_all(bytes)?;
    file.sync_all()
}

/// 云盘项目目录里 Colab 产出的成片，最新的在前
fn list_colab_outputs(project_dir: &Path) -> Vec<Value> {
    let Ok(entries) = fs::read_dir(project_dir) else {
        return Vec::new();
    };
    let mut found: Vec<(u64, String, u64)> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("colab_") || !name.to_ascii_lowercase().ends_with(".mp4") {
                return None;
            }
            let meta = entry.metadata().ok().filter(|m| m.is_file() && m.len() > 0)?;
            Some((file_mtime_secs(&meta), name, meta.len()))
        })
        .collect();
    found.sort_by(|a, b| b.cmp(a));
    found
        .into_iter()
        .take(MAX_LISTED_OUTPUTS)
        .map(|(updated_at, filename, size_bytes)| {
            serde_json::json!({ "filename": filename, "sizeBytes": size_bytes, "updatedAt": updated_at })
        })
        .collect()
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
    plan: Option<&Value>,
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
    if let Some(plan) = plan {
        assignments.push(("WORKBENCH_PLAN_JSON", python_str(&plan.to_string())));
        assignments.push(("CROSSFADE_SEC", plan["crossfadeSec"].to_string()));
        assignments.push(("BGM_VOLUME", plan["bgmVolume"].to_string()));
        assignments.push(("TRANSITION", plan["transition"].to_string()));
        assignments.push(("ASPECT_RATIO", plan["aspectRatio"].to_string()));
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
        note.push_str("；工作台填写的字幕会一并烧录");
    }
    note
}

pub(crate) fn handle_export_colab_notebook(
    app_data_root: &Path,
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
    let mut embedded = project
        .as_deref()
        .zip(plan.as_ref())
        .map(|(p, (settings, files))| plan_value(p, settings, files));

    let mut plan_saved = false;
    if let Some(p) = project.as_deref().filter(|_| drive_ready) {
        let project_dir = archive_root.join(p);
        match embedded.take() {
            Some(value) => {
                let saved = fs::create_dir_all(&project_dir)
                    .and_then(|()| save_plan_file(&project_dir, value.clone()));
                plan_saved = saved.is_ok();
                // 写不进项目目录时仍带上当前时间戳，避免旧的计划文件盖过这次导出
                embedded = Some(saved.unwrap_or_else(|_| {
                    let mut value = value;
                    value["updatedAt"] = serde_json::json!(now_millis());
                    value
                }));
            }
            // 没有计划时笔记本按目录内容合成，残留的旧计划必须清掉
            None => {
                let _ = fs::remove_file(project_dir.join(PLAN_FILENAME));
            }
        }
    } else if let Some(value) = embedded.as_mut() {
        value["updatedAt"] = serde_json::json!(now_millis());
    }

    let content = match render_notebook(
        project.as_deref(),
        payload.time_zone.as_deref(),
        embedded.as_ref(),
    ) {
        Ok(content) => content,
        Err(e) => return NativeResponse::err(e),
    };
    let target = archive_root.join(NOTEBOOK_FILENAME);
    if drive_ready
        && target.is_file()
        && resolve_item_id(app_data_root, &target).is_none()
        && older_than(&target, ITEM_ID_GRACE)
    {
        // 早期版本改名覆盖过的笔记本再也拿不到云端 ID，删掉重建一次
        let _ = fs::remove_file(&target);
    }
    if !target.is_file() {
        forget_item_id(app_data_root);
    }
    if let Err(e) = write_notebook(&target, content.as_bytes()) {
        return NativeResponse::err(format!("导出 Colab 模板失败: {}", e));
    }

    let mut data = serde_json::json!({
        "filename": NOTEBOOK_FILENAME,
        "path": target.display().to_string(),
        "activeDir": archive_root.display().to_string(),
        "driveReady": drive_ready,
        "planApplied": plan.is_some(),
        "planSaved": plan_saved
    });
    if drive_ready {
        if let Some(id) = resolve_item_id(app_data_root, &target) {
            data["notebookUrl"] = Value::String(notebook_url(&id));
        }
        if let Some(p) = project.as_deref() {
            data["outputs"] = Value::Array(list_colab_outputs(&archive_root.join(p)));
        }
    }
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

/// 工作台改动勾选、顺序或配乐后刷新计划文件；只在已经用过 Colab 的云盘项目里写
pub(crate) fn handle_save_colab_plan(
    archive_root: &Path,
    drive: DriveState,
    local_roots: &[PathBuf],
    payload: SaveColabPlanPayload,
) -> NativeResponse {
    let skipped = |reason: &str| {
        NativeResponse::ok_with_data(reason, serde_json::json!({ "saved": false }))
    };
    let Some(project) = sanitize_project(&payload.project) else {
        return NativeResponse::err("项目名称无效");
    };
    if drive != DriveState::Ready {
        return skipped("云盘不可用，未写入 Colab 计划");
    }
    let project_dir = archive_root.join(&project);
    if !archive_root.join(NOTEBOOK_FILENAME).is_file() || !project_dir.is_dir() {
        return skipped("该项目还没有导出过 Colab 笔记本");
    }
    let resolve = || {
        resolve_plan_files(&payload.plan, |name| {
            drive_name_of(local_roots, archive_root, &project, name)
        })
    };
    let mut files = resolve();
    if files.unresolved > 0 {
        backfill_to_drive(local_roots, archive_root, Some(&project));
        files = resolve();
    }
    match save_plan_file(&project_dir, plan_value(&project, &payload.plan, &files)) {
        Ok(_) => NativeResponse::ok_with_data(
            "已同步到 Colab 计划",
            serde_json::json!({ "saved": true, "unresolved": files.unresolved }),
        ),
        Err(e) => NativeResponse::err(format!("写入 Colab 计划失败: {}", e)),
    }
}

/// 笔记本直达链接与项目里已经同步回本机的 Colab 成片
pub(crate) fn handle_get_colab_status(
    app_data_root: &Path,
    archive_root: &Path,
    drive: DriveState,
    payload: ColabStatusPayload,
) -> NativeResponse {
    let ready = drive == DriveState::Ready;
    let mut data = serde_json::json!({ "driveReady": ready, "outputs": [] });
    if ready {
        if let Some(id) = resolve_item_id(app_data_root, &archive_root.join(NOTEBOOK_FILENAME)) {
            data["notebookUrl"] = Value::String(notebook_url(&id));
        }
        if let Some(project) = sanitize_project(&payload.project) {
            data["outputs"] = Value::Array(list_colab_outputs(&archive_root.join(project)));
        }
    }
    NativeResponse::ok_with_data("Colab 状态", data)
}
