use crate::models::NATIVE_HOST_NAME;
use crate::storage::{app_data_path, atomic_write_bytes, is_valid_extension_id};
use std::collections::HashSet;
use std::fs;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
#[cfg(target_os = "windows")]
use std::process::Command;
use tauri::{AppHandle, Manager};

#[cfg_attr(not(any(target_os = "macos", target_os = "windows", test)), allow(dead_code))]
pub(crate) fn is_unstable_host_path(path: &str) -> bool {
    path.contains("AppTranslocation") || path.starts_with("/Volumes/")
}

#[cfg_attr(not(any(target_os = "macos", target_os = "windows", test)), allow(dead_code))]
pub(crate) fn sync_native_host_binary(src: &Path, dst: &Path) -> Result<PathBuf, String> {
    let src_bytes = fs::read(src).map_err(|e| format!("读取 native_host 失败: {}", e))?;
    let needs_write = match fs::read(dst) {
        Ok(dst_bytes) => dst_bytes != src_bytes,
        Err(_) => true,
    };
    if needs_write {
        atomic_write_bytes(dst, &src_bytes)?;
    }
    #[cfg(unix)]
    {
        let _ = fs::set_permissions(dst, fs::Permissions::from_mode(0o755));
    }
    Ok(dst.to_path_buf())
}

#[cfg_attr(not(any(target_os = "macos", target_os = "windows", test)), allow(dead_code))]
pub(crate) fn validate_native_host_manifest_content(content: &str, ext_id: &str) -> bool {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(content) else {
        return false;
    };
    let has_valid_path = val
        .get("path")
        .and_then(|v| v.as_str())
        .map(|s| {
            let trimmed = s.trim();
            !trimmed.is_empty() && !is_unstable_host_path(trimmed)
        })
        .unwrap_or(false);
    if !has_valid_path {
        return false;
    }
    let expected_origin = format!("chrome-extension://{}/", ext_id.trim());
    val.get("allowed_origins")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().any(|item| item.as_str() == Some(expected_origin.as_str())))
        .unwrap_or(false)
}

#[allow(unused_variables)]
pub(crate) fn is_native_host_registered(app: &AppHandle, extension_id: &str) -> bool {
    if !is_valid_extension_id(extension_id) {
        return false;
    }

    #[cfg(target_os = "macos")]
    let manifest_path = match std::env::var("HOME") {
        Ok(home) => PathBuf::from(home)
            .join("Library/Application Support/Google/Chrome/NativeMessagingHosts")
            .join(format!("{}.json", NATIVE_HOST_NAME)),
        Err(_) => return false,
    };

    #[cfg(target_os = "windows")]
    let manifest_path = match app_data_path(app) {
        Ok(dir) => dir.join(format!("{}.json", NATIVE_HOST_NAME)),
        Err(_) => return false,
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        return false;
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let Ok(content) = fs::read_to_string(&manifest_path) else {
            return false;
        };
        if !validate_native_host_manifest_content(&content, extension_id) {
            return false;
        }
        serde_json::from_str::<serde_json::Value>(&content)
            .ok()
            .and_then(|v| v.get("path").and_then(|p| p.as_str()).map(|s| Path::new(s).exists()))
            .unwrap_or(false)
    }
}

pub(crate) fn resolve_expected_extension_dir_readonly(app: &AppHandle) -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../extension/.output/chrome-mv3");
        return dev_dir.exists().then_some(dev_dir);
    }
    if let Ok(app_data) = app_data_path(app) {
        let synced = app_data.join("extension-dist");
        if synced.exists() {
            return Some(synced);
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("extension-dist");
        if bundled.exists() {
            return Some(bundled);
        }
    }
    None
}

/// 增量同步目录：仅覆盖有变化的文件并清理多余旧文件，避免运行时整目录删空导致扩展中断
pub(crate) fn sync_dir_incremental(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    let mut expected_names = HashSet::new();

    for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        expected_names.insert(name.clone());

        let src_path = entry.path();
        let dst_path = dst.join(&name);
        let ty = entry.file_type().map_err(|e| e.to_string())?;

        if ty.is_dir() {
            if dst_path.is_file() {
                fs::remove_file(&dst_path).map_err(|e| e.to_string())?;
            }
            sync_dir_incremental(&src_path, &dst_path)?;
        } else {
            if dst_path.is_dir() {
                fs::remove_dir_all(&dst_path).map_err(|e| e.to_string())?;
            }
            let src_bytes = fs::read(&src_path).map_err(|e| e.to_string())?;
            let needs_write = match fs::read(&dst_path) {
                Ok(dst_bytes) => dst_bytes != src_bytes,
                Err(_) => true,
            };
            if needs_write {
                atomic_write_bytes(&dst_path, &src_bytes)?;
            }
        }
    }

    for entry in fs::read_dir(dst).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !expected_names.contains(&entry.file_name()) {
            let path = entry.path();
            if path.is_dir() {
                fs::remove_dir_all(&path).map_err(|e| e.to_string())?;
            } else {
                fs::remove_file(&path).map_err(|e| e.to_string())?;
            }
        }
    }

    Ok(())
}

pub(crate) fn resolve_extension_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../extension/.output/chrome-mv3"))
    } else {
        let src = app
            .path()
            .resource_dir()
            .map_err(|e| e.to_string())?
            .join("extension-dist");
        let dst = app_data_path(app)?.join("extension-dist");
        sync_dir_incremental(&src, &dst)?;
        Ok(dst)
    }
}

#[cfg_attr(not(any(target_os = "macos", target_os = "windows", test)), allow(dead_code))]
pub(crate) fn resolve_native_host_bin() -> Result<PathBuf, String> {
    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_dir = current_exe.parent().ok_or("无法定位可执行文件目录")?;
    let bin_name = if cfg!(target_os = "windows") {
        "native_host.exe"
    } else {
        "native_host"
    };
    let candidate = exe_dir.join(bin_name);
    if candidate.exists() {
        return Ok(candidate);
    }
    Err(format!(
        "未找到 native_host 程序（{}），请先执行 pnpm prepare:sidecar",
        candidate.display()
    ))
}

#[allow(unused_variables)]
pub(crate) fn do_register_native_host(app: &AppHandle, extension_id: &str) -> Result<String, String> {
    let ext_id = extension_id.trim();
    if !is_valid_extension_id(ext_id) {
        return Err("扩展 ID 格式无效（应为 32 位小写字母）".into());
    }

    let bundled_host_bin = resolve_native_host_bin()?;
    let bin_name = if cfg!(target_os = "windows") {
        "native_host.exe"
    } else {
        "native_host"
    };
    let stable_dst = app_data_path(app)?.join("bin").join(bin_name);
    let host_bin = sync_native_host_binary(&bundled_host_bin, &stable_dst)?;
    let manifest = serde_json::json!({
        "name": NATIVE_HOST_NAME,
        "description": "Google AI Workspace Native Bridge",
        "path": host_bin.display().to_string(),
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{}/", ext_id)]
    });
    let manifest_str = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").map_err(|e| e.to_string())?;
        let default_dir = PathBuf::from(home)
            .join("Library/Application Support/Google/Chrome/NativeMessagingHosts");
        fs::create_dir_all(&default_dir).map_err(|e| e.to_string())?;
        let default_file = default_dir.join(format!("{}.json", NATIVE_HOST_NAME));
        atomic_write_bytes(&default_file, manifest_str.as_bytes())?;

        let mut registered_profiles = 0usize;
        let profiles_root = app_data_path(app)?.join("chrome-profiles");
        if profiles_root.exists() {
            if let Ok(entries) = fs::read_dir(&profiles_root) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        let nm_dir = path.join("NativeMessagingHosts");
                        fs::create_dir_all(&nm_dir).map_err(|e| e.to_string())?;
                        let nm_file = nm_dir.join(format!("{}.json", NATIVE_HOST_NAME));
                        atomic_write_bytes(&nm_file, manifest_str.as_bytes())?;
                        registered_profiles += 1;
                    }
                }
            }
        }

        Ok(format!(
            "已注册 macOS 原生通道：{}（并同步至 {} 个隔离工作区）",
            default_file.display(),
            registered_profiles
        ))
    }

    #[cfg(target_os = "windows")]
    {
        let manifest_file = app_data_path(app)?.join(format!("{}.json", NATIVE_HOST_NAME));
        atomic_write_bytes(&manifest_file, manifest_str.as_bytes())?;
        let reg_key = format!(
            r"HKCU\Software\Google\Chrome\NativeMessagingHosts\{}",
            NATIVE_HOST_NAME
        );
        let status = Command::new("reg")
            .args([
                "add",
                &reg_key,
                "/ve",
                "/t",
                "REG_SZ",
                "/d",
                &manifest_file.display().to_string(),
                "/f",
            ])
            .status()
            .map_err(|e| format!("写入注册表失败: {}", e))?;

        if !status.success() {
            return Err("Windows 注册表写入返回非零状态".into());
        }
        Ok(format!("已注册 Windows 原生通道：{}", reg_key))
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    Err("暂不支持当前操作系统自动注册".into())
}
