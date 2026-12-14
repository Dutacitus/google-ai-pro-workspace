use crate::chrome_prefs::{
    is_extension_installed_in_profile, is_multi_downloads_allowed_in_profile,
    read_extension_version_label, read_profile_extension_path,
};
use crate::models::{AppSettings, Profile, NATIVE_HOST_NAME};
use crate::process::find_chrome_path;
use crate::storage::{is_valid_extension_id, load_quota_snapshots};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

const MAX_LOG_TAIL_LINES: usize = 50;
const STALE_SNAPSHOT_SECS: u64 = 24 * 60 * 60;

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DoctorCheckItem {
    pub id: String,
    pub label: String,
    pub status: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix_hint: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DoctorSummary {
    pub ok_count: usize,
    pub warn_count: usize,
    pub error_count: usize,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DoctorReport {
    pub checked_at: u64,
    pub os: String,
    pub arch: String,
    pub native_host_version: String,
    pub native_host_path: String,
    pub checks: Vec<DoctorCheckItem>,
    pub summary: DoctorSummary,
    pub recent_logs: Vec<String>,
    pub markdown_report: String,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpConfigSnippet {
    pub command: String,
    pub args: Vec<String>,
    pub binary_exists: bool,
    pub json_snippet: String,
    pub note: String,
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'~' | b'+' | b'/' | b'=' | b'-')
}

fn is_path_sep_or_end(b: u8) -> bool {
    matches!(
        b,
        b'/' | b'\\' | b' ' | b'\t' | b'\r' | b'\n' | b'"' | b'\'' | b'`' | b'>' | b'<'
    )
}

fn is_key_boundary(prev: Option<u8>) -> bool {
    match prev {
        None => true,
        Some(b) => !b.is_ascii_alphanumeric() && b != b'_',
    }
}

fn redact_home_paths(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;

    while i < bytes.len() {
        let rem = &input[i..];
        let unix_prefix = if rem.starts_with("/Users/") {
            Some("/Users/")
        } else if rem.starts_with("/home/") {
            Some("/home/")
        } else {
            None
        };

        if let Some(prefix) = unix_prefix {
            let user_start = i + prefix.len();
            let mut j = user_start;
            while j < bytes.len() && !is_path_sep_or_end(bytes[j]) {
                j += 1;
            }
            if j > user_start {
                out.push_str(prefix);
                out.push('~');
                i = j;
                continue;
            }
        }

        if rem.len() >= 10
            && bytes[i].is_ascii_alphabetic()
            && &bytes[i + 1..i + 9] == b":\\Users\\"
        {
            let user_start = i + 9;
            let mut j = user_start;
            while j < bytes.len() && !is_path_sep_or_end(bytes[j]) {
                j += 1;
            }
            if j > user_start {
                out.push_str(&input[i..i + 9]);
                out.push('~');
                i = j;
                continue;
            }
        }

        let ch = rem.chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

fn redact_secrets_in_line(input: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0usize;

    while i < bytes.len() {
        let rem_lower = &lower[i..];
        let prev = i.checked_sub(1).map(|idx| bytes[idx]);

        let header_hit = ["authorization:", "set-cookie:", "cookie:", "x-api-key:"]
            .into_iter()
            .find(|h| rem_lower.starts_with(h) && is_key_boundary(prev));
        if let Some(h) = header_hit {
            out.push_str(&input[i..i + h.len()]);
            out.push_str(" [REDACTED]");
            while i < bytes.len() && !matches!(bytes[i], b'\r' | b'\n') {
                i += 1;
            }
            continue;
        }

        if rem_lower.starts_with("bearer ") && is_key_boundary(prev) {
            let tok_start = i + 7;
            let mut j = tok_start;
            while j < bytes.len() && bytes[j] == b' ' {
                j += 1;
            }
            let val_start = j;
            while j < bytes.len() && is_token_char(bytes[j]) {
                j += 1;
            }
            if j > val_start {
                out.push_str(&input[i..i + 6]);
                out.push_str(" [REDACTED]");
                i = j;
                continue;
            }
        }

        if input[i..].starts_with("AIza") || input[i..].starts_with("ya29.") {
            let mut j = i + 4;
            while j < bytes.len()
                && (bytes[j].is_ascii_alphanumeric() || matches!(bytes[j], b'_' | b'-' | b'.'))
            {
                j += 1;
            }
            if j - i >= 16 {
                let marker = if input[i..].starts_with("AIza") {
                    "[REDACTED_KEY]"
                } else {
                    "[REDACTED_TOKEN]"
                };
                out.push_str(marker);
                i = j;
                continue;
            }
        }

        let secret_keys = [
            "access_token=",
            "refresh_token=",
            "id_token=",
            "api_key=",
            "apikey=",
            "token=",
            "sapisid=",
            "apisid=",
            "hsid=",
            "ssid=",
            "sid=",
            "__secure-1psid=",
            "__secure-3psid=",
        ];
        if let Some(sk) = secret_keys
            .into_iter()
            .find(|k| rem_lower.starts_with(k) && is_key_boundary(prev))
        {
            let val_start = i + sk.len();
            let mut j = val_start;
            while j < bytes.len()
                && !matches!(
                    bytes[j],
                    b'&' | b' ' | b'\t' | b'\r' | b'\n' | b';' | b'"' | b'\''
                )
            {
                j += 1;
            }
            out.push_str(&input[i..val_start]);
            out.push_str("[REDACTED]");
            i = j;
            continue;
        }

        if bytes[i] == b'@' && !out.is_empty() {
            let mut local_start = out.len();
            let out_bytes = out.as_bytes();
            while local_start > 0 {
                let b = out_bytes[local_start - 1];
                if b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'%' | b'+' | b'-') {
                    local_start -= 1;
                } else {
                    break;
                }
            }
            let domain_start = i + 1;
            let mut domain_end = domain_start;
            let mut has_dot = false;
            while domain_end < bytes.len()
                && (bytes[domain_end].is_ascii_alphanumeric()
                    || matches!(bytes[domain_end], b'.' | b'-'))
            {
                if bytes[domain_end] == b'.' {
                    has_dot = true;
                }
                domain_end += 1;
            }
            if local_start < out.len() && has_dot && domain_end > domain_start + 2 {
                out.truncate(local_start);
                out.push_str("***@");
                out.push_str(&input[domain_start..domain_end]);
                i = domain_end;
                continue;
            }
        }

        let ch = input[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

pub(crate) fn sanitize_diagnostic_text(input: &str, extra_home: Option<&str>) -> String {
    let mut step1 = input.to_string();
    if let Some(home_raw) = extra_home.map(str::trim).filter(|s| s.len() > 1 && *s != ".") {
        step1 = step1.replace(home_raw, "~");
    }
    let step2 = redact_home_paths(&step1);
    redact_secrets_in_line(&step2)
}

pub(crate) fn default_chrome_manifest_path(home: &Path, app_data_root: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let _ = app_data_root;
        Some(
            home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts")
                .join(format!("{}.json", NATIVE_HOST_NAME)),
        )
    }
    #[cfg(target_os = "windows")]
    {
        let _ = home;
        Some(app_data_root.join(format!("{}.json", NATIVE_HOST_NAME)))
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (home, app_data_root);
        None
    }
}

fn check_manifest_item(
    manifest_path: Option<&Path>,
    expected_ext_id: &str,
    home_str: &str,
) -> (DoctorCheckItem, Option<String>) {
    let Some(path) = manifest_path else {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "warn".to_string(),
                summary: "当前平台未配置 Chrome NativeMessagingHosts 清单探测路径".to_string(),
                fix_hint: None,
            },
            None,
        );
    };

    if !path.is_file() {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "error".to_string(),
                summary: sanitize_diagnostic_text(
                    &format!("未找到清单文件：{}", path.display()),
                    Some(home_str),
                ),
                fix_hint: Some("请在「首次配置 / 高级」点击「保存并绑定通道」".to_string()),
            },
            None,
        );
    }

    let Ok(raw) = fs::read_to_string(path) else {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "error".to_string(),
                summary: "无法读取 NativeMessagingHosts 清单文件".to_string(),
                fix_hint: Some("检查文件权限后重新点击「保存并绑定通道」".to_string()),
            },
            None,
        );
    };

    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "error".to_string(),
                summary: "清单 JSON 格式损坏".to_string(),
                fix_hint: Some("重新点击「保存并绑定通道」重写清单".to_string()),
            },
            None,
        );
    };

    let host_bin = val.get("path").and_then(|v| v.as_str()).unwrap_or("").trim();
    if host_bin.is_empty() || !Path::new(host_bin).exists() {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "error".to_string(),
                summary: sanitize_diagnostic_text(
                    &format!("清单指向的宿主程序不存在：{}", host_bin),
                    Some(home_str),
                ),
                fix_hint: Some("重新点击「保存并绑定通道」重新写入稳定宿主路径".to_string()),
            },
            None,
        );
    }

    let host_clean = sanitize_diagnostic_text(host_bin, Some(home_str));
    if host_bin.contains("AppTranslocation") || host_bin.starts_with("/Volumes/") {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "warn".to_string(),
                summary: "宿主路径位于临时挂载或 AppTranslocation 目录，重启后可能失效".to_string(),
                fix_hint: Some("将应用拖入 /Applications 后重新打开并绑定通道".to_string()),
            },
            Some(host_clean),
        );
    }

    let expected_origin = format!("chrome-extension://{}/", expected_ext_id.trim());
    let origins: Vec<String> = val
        .get("allowed_origins")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    if !is_valid_extension_id(expected_ext_id) || !origins.iter().any(|o| o == &expected_origin) {
        return (
            DoctorCheckItem {
                id: "native_host_manifest".to_string(),
                label: "Native Messaging 通道清单".to_string(),
                status: "warn".to_string(),
                summary: "清单存在，但 allowed_origins 未匹配当前配置的扩展 ID".to_string(),
                fix_hint: Some("核对扩展 ID 后点击「保存并绑定通道」".to_string()),
            },
            Some(host_clean),
        );
    }

    (
        DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "ok".to_string(),
            summary: format!("已绑定当前扩展 ID，宿主路径：{}", host_clean),
            fix_hint: None,
        },
        Some(host_clean),
    )
}

fn check_ffmpeg_version_hint() -> Option<String> {
    #[cfg(not(target_os = "windows"))]
    let bin = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
        .unwrap_or("ffmpeg");
    #[cfg(target_os = "windows")]
    let bin = [r"C:\ffmpeg\bin\ffmpeg.exe", r"C:\ProgramData\chocolatey\bin\ffmpeg.exe"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
        .unwrap_or("ffmpeg");

    let out = Command::new(bin).arg("-version").output().ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .next()
        .map(|l| l.trim().to_string())
}

pub(crate) struct DoctorEnvSnapshot<'a> {
    pub app_data_root: &'a Path,
    pub archive_root: &'a Path,
    pub home: &'a Path,
    pub manifest_path: Option<&'a Path>,
    pub expected_ext_dir: Option<&'a Path>,
    pub settings: &'a AppSettings,
    pub chrome_installed: bool,
    pub ffmpeg_available: bool,
    pub drive_running: bool,
    pub fallback_host_bin: Option<&'a Path>,
}

pub(crate) fn build_launcher_doctor_report_in(env: &DoctorEnvSnapshot<'_>) -> DoctorReport {
    let now_secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let home_str = env.home.to_string_lossy().to_string();
    let mut checks = Vec::new();

    // 1. Chrome
    checks.push(if env.chrome_installed {
        let chrome_desc = find_chrome_path()
            .map(|p| sanitize_diagnostic_text(&p.display().to_string(), Some(&home_str)))
            .unwrap_or_else(|_| "Google Chrome".to_string());
        DoctorCheckItem {
            id: "chrome_browser".to_string(),
            label: "Google Chrome 浏览器".to_string(),
            status: "ok".to_string(),
            summary: format!("已安装：{}", chrome_desc),
            fix_hint: None,
        }
    } else {
        DoctorCheckItem {
            id: "chrome_browser".to_string(),
            label: "Google Chrome 浏览器".to_string(),
            status: "error".to_string(),
            summary: "未检测到标准版 Google Chrome".to_string(),
            fix_hint: Some("请安装官方 Google Chrome 至系统应用目录".to_string()),
        }
    });

    // 2. FFmpeg
    checks.push(if env.ffmpeg_available {
        let ver = check_ffmpeg_version_hint().unwrap_or_else(|| "已就绪".to_string());
        DoctorCheckItem {
            id: "ffmpeg".to_string(),
            label: "FFmpeg 本机视频引擎".to_string(),
            status: "ok".to_string(),
            summary: ver,
            fix_hint: None,
        }
    } else {
        DoctorCheckItem {
            id: "ffmpeg".to_string(),
            label: "FFmpeg 本机视频引擎".to_string(),
            status: "warn".to_string(),
            summary: "未检测到本机 ffmpeg；侧边栏多段合并与音频剪辑不可用".to_string(),
            fix_hint: Some("macOS 可执行 brew install ffmpeg，或使用 Colab AI 云端剪辑".to_string()),
        }
    });

    // 3. Native Host manifest
    let (manifest_check, manifest_host_clean) = check_manifest_item(
        env.manifest_path,
        &env.settings.extension_id,
        &home_str,
    );
    checks.push(manifest_check);

    // 4. Extension build & profile installation consistency
    let expected_ver = env
        .expected_ext_dir
        .and_then(read_extension_version_label);
    let profiles: Vec<Profile> = fs::read_to_string(env.app_data_root.join("profiles.json"))
        .ok()
        .and_then(|raw| serde_json::from_str::<Vec<Profile>>(&raw).ok())
        .unwrap_or_default();

    let profiles_root = env.app_data_root.join("chrome-profiles");
    let mut missing_ext = Vec::new();
    let mut mismatch_ext = Vec::new();
    let mut missing_dl_perm = Vec::new();
    for p in &profiles {
        let data_dir = profiles_root.join(&p.id);
        let installed = is_extension_installed_in_profile(&data_dir, &env.settings.extension_id);
        if !installed {
            missing_ext.push(p.name.clone());
        } else if let (Some(exp), Some(loaded_path)) = (
            expected_ver.as_deref(),
            read_profile_extension_path(&data_dir, &env.settings.extension_id),
        ) {
            if let Some(loaded_ver) = read_extension_version_label(Path::new(&loaded_path)) {
                if loaded_ver != exp {
                    mismatch_ext.push(format!("{}({})", p.name, loaded_ver));
                }
            }
        }
        if data_dir.join("Default/Preferences").is_file()
            && !is_multi_downloads_allowed_in_profile(&data_dir)
        {
            missing_dl_perm.push(p.name.clone());
        }
    }

    checks.push(if expected_ver.is_none() {
        DoctorCheckItem {
            id: "extension_sync".to_string(),
            label: "扩展目录与账号加载一致性".to_string(),
            status: "warn".to_string(),
            summary: "未检测到 extension-dist 构建清单".to_string(),
            fix_hint: Some("先执行 pnpm build:ext 并重启启动器".to_string()),
        }
    } else if !missing_ext.is_empty() || !mismatch_ext.is_empty() {
        let mut parts = Vec::new();
        if !missing_ext.is_empty() {
            parts.push(format!("未加载扩展：{}", missing_ext.join("、")));
        }
        if !mismatch_ext.is_empty() {
            parts.push(format!("版本不一致：{}", mismatch_ext.join("、")));
        }
        DoctorCheckItem {
            id: "extension_sync".to_string(),
            label: "扩展目录与账号加载一致性".to_string(),
            status: "warn".to_string(),
            summary: parts.join("；"),
            fix_hint: Some("在对应 Chrome 工作区 chrome://extensions 点击刷新或重新加载扩展目录".to_string()),
        }
    } else {
        DoctorCheckItem {
            id: "extension_sync".to_string(),
            label: "扩展目录与账号加载一致性".to_string(),
            status: "ok".to_string(),
            summary: format!(
                "扩展版本 {}，{} 个工作区已加载一致",
                expected_ver.as_deref().unwrap_or("未知"),
                profiles.len()
            ),
            fix_hint: None,
        }
    });

    if !missing_dl_perm.is_empty() {
        checks.push(DoctorCheckItem {
            id: "multi_downloads".to_string(),
            label: "自动多文件下载权限".to_string(),
            status: "warn".to_string(),
            summary: format!("以下工作区尚未写入多文件下载白名单：{}", missing_dl_perm.join("、")),
            fix_hint: Some("关闭对应 Chrome 窗口后重新通过启动器启动即可自动写入".to_string()),
        });
    }

    // 5. Profiles & snapshots
    let snapshots = load_quota_snapshots(env.app_data_root);
    let stale_count = snapshots
        .values()
        .filter(|val| {
            val.get("updatedAt")
                .and_then(|v| v.as_u64())
                .map(|ts| now_secs.saturating_sub(ts) > STALE_SNAPSHOT_SECS)
                .unwrap_or(false)
        })
        .count();
    checks.push(if profiles.is_empty() {
        DoctorCheckItem {
            id: "profiles".to_string(),
            label: "工作区账号与额度快照".to_string(),
            status: "warn".to_string(),
            summary: "尚未检测到工作区记录".to_string(),
            fix_hint: None,
        }
    } else if snapshots.is_empty() || stale_count > 0 {
        DoctorCheckItem {
            id: "profiles".to_string(),
            label: "工作区账号与额度快照".to_string(),
            status: "warn".to_string(),
            summary: format!(
                "共 {} 个工作区，已同步 {} 份快照（{} 份超过 24 小时未更新）",
                profiles.len(),
                snapshots.len(),
                stale_count
            ),
            fix_hint: Some("打开工作区并访问 Flow / Flow Music 即可刷新额度快照".to_string()),
        }
    } else {
        DoctorCheckItem {
            id: "profiles".to_string(),
            label: "工作区账号与额度快照".to_string(),
            status: "ok".to_string(),
            summary: format!("共 {} 个工作区，{} 份快照均在 24 小时内同步", profiles.len(), snapshots.len()),
            fix_hint: None,
        }
    });

    // 6. Storage & Drive
    let archive_writable = fs::create_dir_all(env.archive_root).is_ok();
    let archive_clean = sanitize_diagnostic_text(&env.archive_root.display().to_string(), Some(&home_str));
    checks.push(if !archive_writable {
        DoctorCheckItem {
            id: "storage_drive".to_string(),
            label: "归档存储与 Google 云盘".to_string(),
            status: "error".to_string(),
            summary: format!("归档目录不可写：{}", archive_clean),
            fix_hint: Some("检查目录写入权限或切换归档目录".to_string()),
        }
    } else if env.settings.google_drive_sync_enabled && !env.drive_running {
        DoctorCheckItem {
            id: "storage_drive".to_string(),
            label: "归档存储与 Google 云盘".to_string(),
            status: "warn".to_string(),
            summary: format!("已启用云盘同步但 Google Drive 未运行，暂存本地：{}", archive_clean),
            fix_hint: Some("启动 Google Drive 桌面版后会自动恢复云盘同步".to_string()),
        }
    } else {
        DoctorCheckItem {
            id: "storage_drive".to_string(),
            label: "归档存储与 Google 云盘".to_string(),
            status: "ok".to_string(),
            summary: format!("归档目录可写：{}", archive_clean),
            fix_hint: None,
        }
    });

    // 7. Sanitized recent native host logs
    let log_path = env.app_data_root.join("logs").join("native_host.log");
    let recent_logs: Vec<String> = fs::read_to_string(&log_path)
        .map(|raw| {
            let lines: Vec<&str> = raw.lines().collect();
            let start = lines.len().saturating_sub(MAX_LOG_TAIL_LINES);
            lines[start..]
                .iter()
                .map(|l| sanitize_diagnostic_text(l, Some(&home_str)))
                .collect()
        })
        .unwrap_or_default();

    let warn_err_lines = recent_logs
        .iter()
        .filter(|l| l.contains("[ERROR]") || l.contains("[WARN]"))
        .count();
    checks.push(DoctorCheckItem {
        id: "recent_logs".to_string(),
        label: "近期原生宿主日志".to_string(),
        status: if warn_err_lines > 5 { "warn" } else { "ok" }.to_string(),
        summary: if recent_logs.is_empty() {
            "暂无近期错误或警告日志".to_string()
        } else {
            format!("已收集最近 {} 行（含 {} 行 WARN/ERROR）", recent_logs.len(), warn_err_lines)
        },
        fix_hint: if warn_err_lines > 5 {
            Some("展开脱敏日志查看近期报错堆栈".to_string())
        } else {
            None
        },
    });

    let ok_count = checks.iter().filter(|c| c.status == "ok").count();
    let warn_count = checks.iter().filter(|c| c.status == "warn").count();
    let error_count = checks.iter().filter(|c| c.status == "error").count();
    let summary = DoctorSummary {
        ok_count,
        warn_count,
        error_count,
    };

    let native_host_path = manifest_host_clean
        .or_else(|| {
            env.fallback_host_bin
                .map(|p| sanitize_diagnostic_text(&p.display().to_string(), Some(&home_str)))
        })
        .unwrap_or_else(|| "native_host".to_string());

    let mut md = Vec::new();
    md.push("# Google AI Pro 桌面启动器体检报告".to_string());
    md.push(format!("- 平台: {} / {}", std::env::consts::OS, std::env::consts::ARCH));
    md.push(format!("- 启动器版本: {}", env!("CARGO_PKG_VERSION")));
    md.push(format!("- 宿主路径: {}", native_host_path));
    md.push(format!(
        "- 统计: OK {} / WARN {} / ERROR {}",
        summary.ok_count, summary.warn_count, summary.error_count
    ));
    md.push(String::new());
    md.push("## 检查明细".to_string());
    for c in &checks {
        md.push(format!("- [{}] **{}**: {}", c.status.to_uppercase(), c.label, c.summary));
        if let Some(ref hint) = c.fix_hint {
            md.push(format!("  - 建议: {}", hint));
        }
    }
    if !recent_logs.is_empty() {
        md.push(String::new());
        md.push(format!("## 最近脱敏日志（{} 行）", recent_logs.len()));
        md.push("```text".to_string());
        for line in &recent_logs {
            md.push(line.clone());
        }
        md.push("```".to_string());
    }
    let markdown_report = sanitize_diagnostic_text(&md.join("\n"), Some(&home_str));

    DoctorReport {
        checked_at: now_secs,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        native_host_version: env!("CARGO_PKG_VERSION").to_string(),
        native_host_path,
        checks,
        summary,
        recent_logs,
        markdown_report,
    }
}

pub(crate) fn build_mcp_config_snippet(native_host_bin: Option<&Path>) -> McpConfigSnippet {
    let binary_exists = native_host_bin.map(|p| p.exists()).unwrap_or(false);
    let command = native_host_bin
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| {
            if cfg!(target_os = "windows") {
                "native_host.exe".to_string()
            } else {
                "/Applications/Google AI Workspace.app/Contents/MacOS/native_host".to_string()
            }
        });
    let args = vec!["--mcp".to_string()];
    let snippet_val = serde_json::json!({
        "mcpServers": {
            "google-ai-workspace": {
                "command": command,
                "args": args
            }
        }
    });
    let json_snippet =
        serde_json::to_string_pretty(&snippet_val).unwrap_or_else(|_| "{}".to_string());
    let note = if binary_exists {
        "可将该配置片段加入 Claude Desktop / Cursor / Codex MCP 配置文件，让外部 Agent 通过 stdio 管理素材、额度与分镜推送。"
            .to_string()
    } else {
        "尚未找到已构建的 native_host 二进制，请先执行 pnpm prepare:sidecar 或点击一次「绑定通道」。"
            .to_string()
    };

    McpConfigSnippet {
        command,
        args,
        binary_exists,
        json_snippet,
        note,
    }
}
