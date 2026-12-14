use crate::chrome_prefs::{
    ensure_profile_allow_multi_downloads, is_extension_installed_in_profile,
    is_multi_downloads_allowed_in_profile, read_extension_version_label,
    read_profile_extension_path, resolve_launch_urls,
};
use crate::doctor::{
    build_launcher_doctor_report_in, build_mcp_config_snippet, default_chrome_manifest_path,
    DoctorEnvSnapshot, DoctorReport, McpConfigSnippet,
};
use crate::models::{
    AppSettings, DashboardState, GoogleDriveStatus, Profile, ProfileDashboardItem,
    ProfileRuntimeItem, RuntimeStatus,
};
use crate::native_sync::{
    do_register_native_host, is_native_host_registered, resolve_expected_extension_dir_readonly,
    resolve_extension_dir, resolve_native_host_bin,
};
use crate::process::{
    capture_process_snapshot, find_chrome_path, focus_running_chrome, get_env_probe,
    is_profile_lock_active, open_folder_in_os, ProcessSnapshot, ProfileRunState,
};
use crate::storage::{
    app_data_path, atomic_write_bytes, backup_corrupt_json, build_drive_status_with_probe,
    detect_google_drive_mount, is_valid_profile_id, load_quota_snapshots, read_profiles_from_dir,
    resolve_active_archive_root_with, save_profiles, save_profiles_to_dir, save_settings,
};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::AppHandle;

pub(crate) fn resolve_active_archive_root(settings: &AppSettings) -> PathBuf {
    let drive_running = capture_process_snapshot().is_google_drive_running();
    let (_, _, detected_mount) = get_env_probe(false);
    resolve_active_archive_root_with(settings, drive_running, detected_mount.as_deref())
}

pub(crate) fn build_drive_status(settings: &AppSettings) -> GoogleDriveStatus {
    let drive_running = capture_process_snapshot().is_google_drive_running();
    let (_, _, detected_mount) = get_env_probe(true);
    build_drive_status_with_probe(settings, drive_running, detected_mount)
}

#[tauri::command]
pub fn list_profiles(app: AppHandle) -> Result<Vec<Profile>, String> {
    read_profiles_from_dir(&app_data_path(&app)?)
}

pub(crate) fn build_runtime_status_in(
    app_data_root: &Path,
    proc_snapshot: &ProcessSnapshot,
) -> Result<RuntimeStatus, String> {
    let profiles = read_profiles_from_dir(app_data_root)?;
    let snapshots = load_quota_snapshots(app_data_root);
    let items = profiles
        .into_iter()
        .map(|p| {
            let run_state = proc_snapshot.profile_state(&p.id);
            ProfileRuntimeItem {
                id: p.id.clone(),
                running: run_state.is_running(),
                running_state: run_state.as_str().to_string(),
                snapshot: snapshots.get(&p.id).cloned(),
            }
        })
        .collect();
    Ok(RuntimeStatus {
        profiles: items,
        drive_running: proc_snapshot.is_google_drive_running(),
    })
}

#[tauri::command]
pub fn get_runtime_status(app: AppHandle) -> Result<RuntimeStatus, String> {
    let app_data_root = app_data_path(&app)?;
    let proc_snapshot = capture_process_snapshot();
    build_runtime_status_in(&app_data_root, &proc_snapshot)
}

#[tauri::command]
pub fn get_dashboard_state(
    app: AppHandle,
    force_env_refresh: Option<bool>,
) -> Result<DashboardState, String> {
    let profiles = list_profiles(app.clone())?;
    let settings = get_settings(app.clone())?;
    let app_data_root = app_data_path(&app)?;
    let profiles_root = app_data_root.join("chrome-profiles");

    let proc_snapshot = capture_process_snapshot();
    let (chrome_installed, ffmpeg_available, detected_mount) =
        get_env_probe(force_env_refresh.unwrap_or(false));
    let snapshots = load_quota_snapshots(&app_data_root);
    let expected_ext_dir = resolve_expected_extension_dir_readonly(&app);
    let expected_extension_version = expected_ext_dir
        .as_deref()
        .and_then(read_extension_version_label);

    let items = profiles
        .into_iter()
        .map(|p| {
            let run_state = proc_snapshot.profile_state(&p.id);
            let data_dir = profiles_root.join(&p.id);
            let extension_installed =
                is_extension_installed_in_profile(&data_dir, &settings.extension_id);
            let loaded_extension_path = if extension_installed {
                read_profile_extension_path(&data_dir, &settings.extension_id)
            } else {
                None
            };
            let loaded_extension_version = loaded_extension_path
                .as_deref()
                .map(Path::new)
                .and_then(read_extension_version_label);
            let extension_version_mismatch = matches!(
                (&expected_extension_version, &loaded_extension_version),
                (Some(expected), Some(loaded)) if expected != loaded
            );
            let multi_downloads_allowed = is_multi_downloads_allowed_in_profile(&data_dir);
            let snapshot = snapshots.get(&p.id).cloned();
            ProfileDashboardItem {
                id: p.id,
                name: p.name,
                created_at: p.created_at,
                running: run_state.is_running(),
                running_state: run_state.as_str().to_string(),
                data_dir: data_dir.display().to_string(),
                extension_installed,
                loaded_extension_path,
                loaded_extension_version,
                extension_version_mismatch,
                multi_downloads_allowed,
                snapshot,
            }
        })
        .collect();

    let native_host_registered = is_native_host_registered(&app, &settings.extension_id);
    let drive_status = build_drive_status_with_probe(
        &settings,
        proc_snapshot.is_google_drive_running(),
        detected_mount,
    );

    Ok(DashboardState {
        profiles: items,
        settings,
        native_host_registered,
        chrome_installed,
        ffmpeg_available,
        extension_dir: expected_ext_dir.map(|p| p.display().to_string()),
        expected_extension_version,
        drive_status,
    })
}

#[tauri::command]
pub fn create_profile(app: AppHandle, name: String) -> Result<Profile, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("工作区名称不能为空".into());
    }

    let mut profiles = list_profiles(app.clone())?;
    let now_dur = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let now_secs = now_dur.as_secs();
    let now_millis = now_dur.as_millis();

    let mut candidate_id = format!("profile-{}", now_millis);
    let mut seq = 1u32;
    while profiles.iter().any(|p| p.id == candidate_id) {
        candidate_id = format!("profile-{}-{}", now_millis, seq);
        seq += 1;
    }

    let new_profile = Profile {
        id: candidate_id,
        name: trimmed.to_string(),
        created_at: now_secs,
    };
    profiles.push(new_profile.clone());

    save_profiles(&app, &profiles)?;
    Ok(new_profile)
}

#[tauri::command]
pub fn rename_profile(app: AppHandle, profile_id: String, new_name: String) -> Result<Profile, String> {
    if !is_valid_profile_id(&profile_id) {
        return Err("工作区 ID 格式无效".into());
    }
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err("工作区名称不能为空".into());
    }

    let mut profiles = list_profiles(app.clone())?;
    let target = profiles
        .iter_mut()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| "未找到指定工作区".to_string())?;
    target.name = trimmed.to_string();
    let updated = target.clone();

    save_profiles(&app, &profiles)?;
    Ok(updated)
}

pub(crate) fn delete_profile_core<F>(
    app_data_root: &Path,
    profile_id: &str,
    delete_data: bool,
    run_state: ProfileRunState,
    lock_active: bool,
    remove_dir_fn: F,
) -> Result<String, String>
where
    F: FnOnce(&Path) -> std::io::Result<()>,
{
    if !is_valid_profile_id(profile_id) {
        return Err("工作区 ID 格式无效".into());
    }
    if profile_id == "default-pro" {
        return Err("默认主账号工作区不可删除".into());
    }

    let profiles_file = app_data_root.join("profiles.json");
    let raw = fs::read_to_string(&profiles_file).map_err(|e| e.to_string())?;
    let mut profiles: Vec<Profile> =
        serde_json::from_str(&raw).map_err(|e| format!("读取工作区列表失败: {}", e))?;
    if !profiles.iter().any(|p| p.id == profile_id) {
        return Err("未找到指定工作区".into());
    }

    if delete_data {
        if run_state.is_running() || lock_active {
            return Err(
                "该工作区 Chrome 正在运行或配置锁活跃，请先完全关闭窗口后再删除本地浏览器数据"
                    .into(),
            );
        }
        if run_state == ProfileRunState::Unknown {
            return Err(
                "无法可靠检测该工作区运行状态，已禁止删除本地浏览器数据；请确认关闭 Chrome 后重试或选择「仅从列表移除」"
                    .into(),
            );
        }

        let data_dir = app_data_root.join("chrome-profiles").join(profile_id);
        if data_dir.exists() {
            remove_dir_fn(&data_dir).map_err(|e| {
                format!(
                    "删除本地浏览器数据目录失败（工作区已保留在列表中，关闭占用程序后可重试）：{}",
                    e
                )
            })?;
        }

        let per_profile_snap = app_data_root
            .join("quota-snapshots")
            .join(format!("{}.json", profile_id));
        if per_profile_snap.is_file() {
            let _ = fs::remove_file(&per_profile_snap);
        }
        let legacy_snap_file = app_data_root.join("quota-snapshots.json");
        if let Ok(legacy_raw) = fs::read_to_string(&legacy_snap_file) {
            if let Ok(mut map) =
                serde_json::from_str::<HashMap<String, serde_json::Value>>(&legacy_raw)
            {
                if map.remove(profile_id).is_some() {
                    if let Ok(updated) = serde_json::to_string_pretty(&map) {
                        let _ = atomic_write_bytes(&legacy_snap_file, updated.as_bytes());
                    }
                }
            }
        }
    }

    profiles.retain(|p| p.id != profile_id);
    save_profiles_to_dir(app_data_root, &profiles)?;

    if delete_data {
        Ok(format!(
            "已删除工作区 {} 及全部本地浏览器数据（再次使用需重新新建并登录）",
            profile_id
        ))
    } else {
        Ok(format!(
            "已将工作区 {} 从列表移除（本地浏览器数据仍保留在磁盘）",
            profile_id
        ))
    }
}

#[tauri::command]
pub fn delete_profile(
    app: AppHandle,
    profile_id: String,
    delete_data: Option<bool>,
) -> Result<String, String> {
    let _ = list_profiles(app.clone())?;
    let app_data_root = app_data_path(&app)?;
    let should_delete_data = delete_data.unwrap_or(false);
    let (run_state, lock_active) = if should_delete_data {
        let snap = capture_process_snapshot();
        let data_dir = app_data_root.join("chrome-profiles").join(&profile_id);
        (snap.profile_state(&profile_id), is_profile_lock_active(&data_dir))
    } else {
        (ProfileRunState::Stopped, false)
    };
    delete_profile_core(
        &app_data_root,
        &profile_id,
        should_delete_data,
        run_state,
        lock_active,
        |p| fs::remove_dir_all(p),
    )
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<AppSettings, String> {
    let file = app_data_path(&app)?.join("settings.json");
    if !file.exists() {
        return Ok(AppSettings::default());
    }
    let content = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    match serde_json::from_str::<AppSettings>(&content) {
        Ok(parsed) => Ok(parsed),
        Err(_) => {
            backup_corrupt_json(&file);
            let defaults = AppSettings::default();
            let _ = save_settings(&app, &defaults);
            Ok(defaults)
        }
    }
}

#[tauri::command]
pub fn save_and_bind_extension(app: AppHandle, extension_id: String) -> Result<String, String> {
    let reg_msg = do_register_native_host(&app, &extension_id)?;
    let mut settings = get_settings(app.clone()).unwrap_or_default();
    settings.extension_id = extension_id.trim().to_string();
    save_settings(&app, &settings)?;
    Ok(reg_msg)
}

#[tauri::command]
pub fn update_storage_settings(
    app: AppHandle,
    google_drive_sync_enabled: bool,
    move_downloads_to_workspace: bool,
) -> Result<GoogleDriveStatus, String> {
    let mut settings = get_settings(app.clone()).unwrap_or_default();
    settings.google_drive_sync_enabled = google_drive_sync_enabled;
    settings.move_downloads_to_workspace = move_downloads_to_workspace;
    if google_drive_sync_enabled {
        if let Some(mount) = detect_google_drive_mount() {
            settings.google_drive_root = Some(mount.join("GoogleAIWorkspace").display().to_string());
        }
    }
    save_settings(&app, &settings)?;
    Ok(build_drive_status(&settings))
}

#[tauri::command]
pub fn update_launcher_preferences(
    app: AppHandle,
    open_all_on_launch: bool,
) -> Result<AppSettings, String> {
    let mut settings = get_settings(app.clone()).unwrap_or_default();
    settings.open_all_on_launch = open_all_on_launch;
    save_settings(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn get_extension_dir_path(app: AppHandle) -> Result<String, String> {
    let ext_dir = resolve_extension_dir(&app)?;
    if !ext_dir.exists() {
        return Err(format!(
            "扩展产物目录不存在：{}，请先执行 pnpm build:ext",
            ext_dir.display()
        ));
    }
    Ok(ext_dir.display().to_string())
}

#[tauri::command]
pub fn open_extension_dir(app: AppHandle) -> Result<String, String> {
    let ext_dir = resolve_extension_dir(&app)?;
    if !ext_dir.exists() {
        return Err(format!(
            "扩展产物目录不存在：{}，请先执行 pnpm build:ext",
            ext_dir.display()
        ));
    }
    open_folder_in_os(&ext_dir)?;
    Ok(ext_dir.display().to_string())
}

#[tauri::command]
pub fn open_archive_dir(app: AppHandle) -> Result<String, String> {
    let settings = get_settings(app).unwrap_or_default();
    let archive_dir = resolve_active_archive_root(&settings);
    fs::create_dir_all(&archive_dir).map_err(|e| e.to_string())?;
    open_folder_in_os(&archive_dir)?;
    Ok(archive_dir.display().to_string())
}

#[tauri::command]
pub fn launch_workspace(
    app: AppHandle,
    profile_id: String,
    target_tool: Option<String>,
) -> Result<String, String> {
    if !is_valid_profile_id(&profile_id) {
        return Err("工作区 ID 格式无效".into());
    }

    let data_dir = app_data_path(&app)?.join("chrome-profiles").join(&profile_id);

    let run_state = capture_process_snapshot().profile_state(&profile_id);
    if let ProfileRunState::Running(pid) = run_state {
        if let Some(ref tool) = target_tool {
            let trimmed = tool.trim();
            if !trimmed.is_empty() {
                let chrome_path = find_chrome_path()?;
                let urls = resolve_launch_urls(Some(trimmed), false);
                let mut cmd = Command::new(chrome_path);
                cmd.arg(format!("--user-data-dir={}", data_dir.display()));
                for url in urls {
                    cmd.arg(url);
                }
                cmd.spawn().map_err(|e| format!("打开工具页面失败: {}", e))?;
                let _ = focus_running_chrome(pid);
                return Ok(format!("已在工作区打开目标工具（{}）", profile_id));
            }
        }
        let _ = focus_running_chrome(pid);
        return Ok(format!("已聚焦运行中的工作区窗口（{}）", profile_id));
    }

    let chrome_path = find_chrome_path()?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    if run_state == ProfileRunState::Stopped && !is_profile_lock_active(&data_dir) {
        let _ = ensure_profile_allow_multi_downloads(&data_dir);
    }

    let settings = get_settings(app.clone()).unwrap_or_default();
    if !settings.extension_id.is_empty() {
        let _ = do_register_native_host(&app, &settings.extension_id);
    }

    let urls = resolve_launch_urls(target_tool.as_deref(), settings.open_all_on_launch);
    let ext_dir = resolve_extension_dir(&app)?;
    let mut cmd = Command::new(chrome_path);
    cmd.arg(format!("--user-data-dir={}", data_dir.display()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check");

    if ext_dir.exists() {
        cmd.arg(format!("--load-extension={}", ext_dir.display()));
    }

    for url in urls {
        cmd.arg(url);
    }
    cmd.spawn().map_err(|e| format!("启动 Chrome 失败: {}", e))?;

    let installed = is_extension_installed_in_profile(&data_dir, &settings.extension_id);
    Ok(launch_success_message(&profile_id, installed, &ext_dir))
}

/// 正式版 Google Chrome 137+ 忽略 `--load-extension`，未装过扩展的工作区必须手动加载一次
pub(crate) fn launch_success_message(
    profile_id: &str,
    extension_installed: bool,
    ext_dir: &Path,
) -> String {
    if extension_installed {
        return format!("已启动工作台（{}）", profile_id);
    }
    format!(
        "已启动工作台（{}）。该工作区尚未加载扩展（正式版 Chrome 137+ 不支持命令行自动加载）：请在新窗口打开 chrome://extensions → 开启开发者模式 → 加载已解压的扩展程序 → 选择 {}",
        profile_id,
        ext_dir.display()
    )
}

fn resolve_preferred_native_host_bin(app: &AppHandle) -> Option<PathBuf> {
    let bin_name = if cfg!(target_os = "windows") {
        "native_host.exe"
    } else {
        "native_host"
    };
    if let Ok(app_data_root) = app_data_path(app) {
        let stable_bin = app_data_root.join("bin").join(bin_name);
        if stable_bin.exists() {
            return Some(stable_bin);
        }
    }
    resolve_native_host_bin().ok()
}

#[tauri::command]
pub fn run_workspace_doctor(app: AppHandle) -> Result<DoctorReport, String> {
    let app_data_root = app_data_path(&app)?;
    let settings = get_settings(app.clone())?;
    let proc_snapshot = capture_process_snapshot();
    let drive_running = proc_snapshot.is_google_drive_running();
    let (chrome_installed, ffmpeg_available, detected_mount) = get_env_probe(true);
    let archive_root =
        resolve_active_archive_root_with(&settings, drive_running, detected_mount.as_deref());
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let manifest_path = default_chrome_manifest_path(&home, &app_data_root);
    let expected_ext_dir = resolve_expected_extension_dir_readonly(&app);
    let fallback_host_bin = resolve_preferred_native_host_bin(&app);

    Ok(build_launcher_doctor_report_in(&DoctorEnvSnapshot {
        app_data_root: &app_data_root,
        archive_root: &archive_root,
        home: &home,
        manifest_path: manifest_path.as_deref(),
        expected_ext_dir: expected_ext_dir.as_deref(),
        settings: &settings,
        chrome_installed,
        ffmpeg_available,
        drive_running,
        fallback_host_bin: fallback_host_bin.as_deref(),
    }))
}

#[tauri::command]
pub fn get_mcp_config_snippet(app: AppHandle) -> Result<McpConfigSnippet, String> {
    let host_bin = resolve_preferred_native_host_bin(&app);
    Ok(build_mcp_config_snippet(host_bin.as_deref()))
}
