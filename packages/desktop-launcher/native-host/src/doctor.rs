use crate::protocol::{NativeResponse, ProfileQuotaSnapshot, NATIVE_HOST_NAME};
use crate::util::{
    drive_state, find_ffmpeg_bin, find_ffprobe_bin, home_dir, load_app_settings,
    run_command_with_timeout,
};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

const MAX_LOG_TAIL_LINES: usize = 50;
const STALE_SNAPSHOT_SECS: u64 = 24 * 60 * 60;

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DoctorCheckItem {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) status: String,
    pub(crate) summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) fix_hint: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DoctorSummary {
    pub(crate) ok_count: usize,
    pub(crate) warn_count: usize,
    pub(crate) error_count: usize,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DoctorReport {
    pub(crate) checked_at: u64,
    pub(crate) os: String,
    pub(crate) arch: String,
    pub(crate) native_host_version: String,
    pub(crate) native_host_path: String,
    pub(crate) checks: Vec<DoctorCheckItem>,
    pub(crate) summary: DoctorSummary,
    pub(crate) recent_logs: Vec<String>,
    pub(crate) markdown_report: String,
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'~' | b'+' | b'/' | b'=' | b'-')
}

fn is_path_sep_or_end(b: u8) -> bool {
    matches!(b, b'/' | b'\\' | b' ' | b'\t' | b'\r' | b'\n' | b'"' | b'\'' | b'`' | b'>' | b'<')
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

        // Match /Users/<name> or /home/<name>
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

        // Match X:\Users\<name>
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

        // Header-style lines: Cookie:, Set-Cookie:, Authorization:, X-Api-Key:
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

        // Bearer <token>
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

        // Google API key (AIza...) or OAuth token (ya29....)
        if input[i..].starts_with("AIza") || input[i..].starts_with("ya29.") {
            let mut j = i + 4;
            while j < bytes.len() && (bytes[j].is_ascii_alphanumeric() || matches!(bytes[j], b'_' | b'-' | b'.')) {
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

        // key=value secrets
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
            while j < bytes.len() && !matches!(bytes[j], b'&' | b' ' | b'\t' | b'\r' | b'\n' | b';' | b'"' | b'\'') {
                j += 1;
            }
            out.push_str(&input[i..val_start]);
            out.push_str("[REDACTED]");
            i = j;
            continue;
        }

        // Email address: mask local part before @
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
                && (bytes[domain_end].is_ascii_alphanumeric() || matches!(bytes[domain_end], b'.' | b'-'))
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

/// 脱敏诊断文本：替换显式用户目录、Unix/Windows Home 用户名、Token、Cookie、API Key 与邮箱
pub(crate) fn sanitize_diagnostic_text(input: &str, extra_home: Option<&str>) -> String {
    let mut step1 = input.to_string();
    if let Some(home_raw) = extra_home.map(str::trim).filter(|s| s.len() > 1 && *s != ".") {
        step1 = step1.replace(home_raw, "~");
    }
    let step2 = redact_home_paths(&step1);
    redact_secrets_in_line(&step2)
}

fn read_manifest_version(manifest_path: &Path) -> Option<String> {
    let raw = fs::read_to_string(manifest_path).ok()?;
    let val = serde_json::from_str::<serde_json::Value>(&raw).ok()?;
    val.get("version_name")
        .or_else(|| val.get("version"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn probe_bin_first_line(bin: &Path) -> Option<String> {
    let args = vec!["-version".to_string()];
    let out = run_command_with_timeout(bin, &args, Duration::from_secs(3)).ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|l| l.trim().to_string())
}

fn load_quota_snapshot_map(app_data_root: &Path) -> BTreeMap<String, ProfileQuotaSnapshot> {
    let mut map = BTreeMap::new();
    let snap_dir = app_data_root.join("quota-snapshots");
    if let Ok(entries) = fs::read_dir(&snap_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(snap) = serde_json::from_str::<ProfileQuotaSnapshot>(&raw) {
                    map.insert(snap.profile_id.clone(), snap);
                }
            }
        }
    }
    map
}

fn check_native_host_manifest(
    manifest_path: Option<&Path>,
    extension_id: &str,
    home_str: &str,
) -> DoctorCheckItem {
    let Some(path) = manifest_path else {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "warn".to_string(),
            summary: "当前平台未配置 Chrome NativeMessagingHosts 清单探测路径".to_string(),
            fix_hint: None,
        };
    };

    if !path.is_file() {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "error".to_string(),
            summary: sanitize_diagnostic_text(
                &format!("未找到清单文件：{}", path.display()),
                Some(home_str),
            ),
            fix_hint: Some("请在桌面启动器「扩展加载与原生通道绑定」中点击「绑定通道」".to_string()),
        };
    }

    let Ok(raw) = fs::read_to_string(path) else {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "error".to_string(),
            summary: "无法读取 NativeMessagingHosts 清单文件".to_string(),
            fix_hint: Some("检查文件权限后重新在启动器绑定通道".to_string()),
        };
    };

    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "error".to_string(),
            summary: "清单 JSON 格式损坏".to_string(),
            fix_hint: Some("在启动器重新点击「绑定通道」重写清单".to_string()),
        };
    };

    let host_bin = val.get("path").and_then(|v| v.as_str()).unwrap_or("").trim();
    if host_bin.is_empty() || !Path::new(host_bin).exists() {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "error".to_string(),
            summary: sanitize_diagnostic_text(
                &format!("清单指向的宿主程序不存在：{}", host_bin),
                Some(home_str),
            ),
            fix_hint: Some("打开已安装的桌面启动器或重新绑定通道".to_string()),
        };
    }

    if host_bin.contains("AppTranslocation") || host_bin.starts_with("/Volumes/") {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "warn".to_string(),
            summary: "宿主路径位于临时挂载或 AppTranslocation 目录，重启后可能失效".to_string(),
            fix_hint: Some("将应用拖入 /Applications 后重新启动并绑定通道".to_string()),
        };
    }

    let expected_origin = format!("chrome-extension://{}/", extension_id.trim());
    let origin_ok = val
        .get("allowed_origins")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().any(|x| x.as_str() == Some(expected_origin.as_str())))
        .unwrap_or(false);

    if !origin_ok {
        return DoctorCheckItem {
            id: "native_host_manifest".to_string(),
            label: "Native Messaging 通道清单".to_string(),
            status: "error".to_string(),
            summary: format!("allowed_origins 未包含当前扩展 ID ({})", extension_id.trim()),
            fix_hint: Some("在启动器核对扩展 ID 后点击「绑定通道」".to_string()),
        };
    }

    DoctorCheckItem {
        id: "native_host_manifest".to_string(),
        label: "Native Messaging 通道清单".to_string(),
        status: "ok".to_string(),
        summary: sanitize_diagnostic_text(
            &format!("已绑定（{}）", host_bin),
            Some(home_str),
        ),
        fix_hint: None,
    }
}

pub(crate) fn build_doctor_report_in(
    app_data_root: &Path,
    archive_root: &Path,
    home: &Path,
    native_host_manifest: Option<&Path>,
    installed_app_ext_dir: Option<&Path>,
) -> DoctorReport {
    let now_secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let home_str = home.display().to_string();
    let settings = load_app_settings(app_data_root);
    let mut checks = Vec::new();

    // 1. FFmpeg & FFprobe
    let ffmpeg_bin = find_ffmpeg_bin();
    let ffprobe_bin = find_ffprobe_bin();
    match (ffmpeg_bin, ffprobe_bin) {
        (Some(ff), Some(_fp)) => {
            let ver = probe_bin_first_line(&ff).unwrap_or_else(|| "可用".to_string());
            checks.push(DoctorCheckItem {
                id: "ffmpeg".to_string(),
                label: "FFmpeg / FFprobe 本机合成引擎".to_string(),
                status: "ok".to_string(),
                summary: sanitize_diagnostic_text(&ver, Some(&home_str)),
                fix_hint: None,
            });
        }
        (Some(_), None) => {
            checks.push(DoctorCheckItem {
                id: "ffmpeg".to_string(),
                label: "FFmpeg / FFprobe 本机合成引擎".to_string(),
                status: "warn".to_string(),
                summary: "找到 ffmpeg，但缺少 ffprobe（无法探测真实时长与分辨率）".to_string(),
                fix_hint: Some("请安装完整 FFmpeg 套件（macOS: brew install ffmpeg）".to_string()),
            });
        }
        (None, _) => {
            checks.push(DoctorCheckItem {
                id: "ffmpeg".to_string(),
                label: "FFmpeg / FFprobe 本机合成引擎".to_string(),
                status: "warn".to_string(),
                summary: "未检测到本机 ffmpeg（不影响其他功能，仅本机成片不可用）".to_string(),
                fix_hint: Some("macOS 运行 brew install ffmpeg，或改用「Colab AI 剪辑」".to_string()),
            });
        }
    }

    // 2. Native Host manifest
    checks.push(check_native_host_manifest(
        native_host_manifest,
        &settings.extension_id,
        &home_str,
    ));

    // 3. Extension artifact sync (appData extension-dist vs installed app bundle)
    let app_data_ext_manifest = app_data_root.join("extension-dist").join("manifest.json");
    let app_data_ver = read_manifest_version(&app_data_ext_manifest);
    let bundle_ver = installed_app_ext_dir.and_then(|d| read_manifest_version(&d.join("manifest.json")));
    match (app_data_ver, bundle_ver) {
        (Some(v1), Some(v2)) if v1 != v2 => {
            checks.push(DoctorCheckItem {
                id: "extension_sync".to_string(),
                label: "扩展目录版本一致性".to_string(),
                status: "warn".to_string(),
                summary: format!("运行目录版本 ({}) 与已安装应用内版本 ({}) 不一致", v1, v2),
                fix_hint: Some("重新运行 pnpm install:macos 或重启桌面启动器以同步 extension-dist".to_string()),
            });
        }
        (Some(v1), _) => {
            checks.push(DoctorCheckItem {
                id: "extension_sync".to_string(),
                label: "扩展目录版本一致性".to_string(),
                status: "ok".to_string(),
                summary: format!("运行目录已就绪（{}）", v1),
                fix_hint: None,
            });
        }
        (None, Some(v2)) => {
            checks.push(DoctorCheckItem {
                id: "extension_sync".to_string(),
                label: "扩展目录版本一致性".to_string(),
                status: "warn".to_string(),
                summary: format!("尚未同步到 appData/extension-dist，应用内置版本为 {}", v2),
                fix_hint: Some("打开一次桌面启动器主界面即可自动同步扩展目录".to_string()),
            });
        }
        (None, None) => {
            checks.push(DoctorCheckItem {
                id: "extension_sync".to_string(),
                label: "扩展目录版本一致性".to_string(),
                status: "warn".to_string(),
                summary: "未检测到 extension-dist 构建清单".to_string(),
                fix_hint: Some("执行 pnpm build:ext 并重启桌面启动器".to_string()),
            });
        }
    }

    // 4. Profiles & quota snapshot freshness
    let profiles_file = app_data_root.join("profiles.json");
    let profile_count = fs::read_to_string(&profiles_file)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<serde_json::Value>>(&s).ok())
        .map(|v| v.len())
        .unwrap_or(0);
    let snapshots = load_quota_snapshot_map(app_data_root);
    let stale_count = snapshots
        .values()
        .filter(|s| now_secs.saturating_sub(s.updated_at) > STALE_SNAPSHOT_SECS)
        .count();
    if profile_count == 0 {
        checks.push(DoctorCheckItem {
            id: "profiles".to_string(),
            label: "工作区账号与额度快照".to_string(),
            status: "warn".to_string(),
            summary: "尚未检测到工作区配置文件（profiles.json）".to_string(),
            fix_hint: Some("启动一次桌面启动器会自动创建默认工作区".to_string()),
        });
    } else if snapshots.is_empty() || stale_count > 0 {
        checks.push(DoctorCheckItem {
            id: "profiles".to_string(),
            label: "工作区账号与额度快照".to_string(),
            status: "warn".to_string(),
            summary: format!(
                "共 {} 个工作区，已同步 {} 份快照（{} 份超过 24 小时未更新）",
                profile_count,
                snapshots.len(),
                stale_count
            ),
            fix_hint: Some("打开 Flow / Flow Music 账号菜单即可自动刷新额度快照".to_string()),
        });
    } else {
        checks.push(DoctorCheckItem {
            id: "profiles".to_string(),
            label: "工作区账号与额度快照".to_string(),
            status: "ok".to_string(),
            summary: format!(
                "共 {} 个工作区，{} 份快照均在 24 小时内有效同步",
                profile_count,
                snapshots.len()
            ),
            fix_hint: None,
        });
    }

    // 5. Storage / Google Drive status
    let d_state = drive_state(app_data_root, archive_root);
    let archive_writable = fs::create_dir_all(archive_root).is_ok();
    let mut storage_status_level = "ok";
    let mut storage_fix = None;
    let mut storage_summary = format!("当前归档目录：{}", archive_root.display());
    if !archive_writable {
        storage_status_level = "error";
        storage_summary = format!("归档目录不可写：{}", archive_root.display());
        storage_fix = Some("检查磁盘权限或确认云盘挂载目录有效".to_string());
    } else if let Some(reason) = d_state.unavailable_reason() {
        if settings.google_drive_sync_enabled {
            storage_status_level = "warn";
            storage_summary = format!("{}，当前暂存本地：{}", reason, archive_root.display());
            storage_fix = Some("启动 Google Drive 桌面版后云盘同步会自动恢复".to_string());
        } else {
            storage_summary = format!("本地模式（未开启云盘同步）：{}", archive_root.display());
        }
    } else {
        storage_summary = format!("Google 云盘已连接：{}", archive_root.display());
    }
    checks.push(DoctorCheckItem {
        id: "storage_drive".to_string(),
        label: "归档存储与 Google 云盘".to_string(),
        status: storage_status_level.to_string(),
        summary: sanitize_diagnostic_text(&storage_summary, Some(&home_str)),
        fix_hint: storage_fix,
    });

    // 6. Recent logs tail (sanitized)
    let log_path = app_data_root.join("logs").join("native_host.log");
    let recent_logs: Vec<String> = fs::read_to_string(&log_path)
        .map(|raw| {
            let lines: Vec<&str> = raw.lines().collect();
            let start = lines.len().saturating_sub(MAX_LOG_TAIL_LINES);
            lines[start..]
                .iter()
                .map(|line| sanitize_diagnostic_text(line, Some(&home_str)))
                .collect()
        })
        .unwrap_or_default();

    let err_lines = recent_logs
        .iter()
        .filter(|l| l.contains("[ERROR]") || l.contains("[WARN]"))
        .count();
    checks.push(DoctorCheckItem {
        id: "recent_logs".to_string(),
        label: "近期原生宿主日志".to_string(),
        status: if err_lines > 5 { "warn" } else { "ok" }.to_string(),
        summary: if recent_logs.is_empty() {
            "暂无历史错误或警告日志".to_string()
        } else {
            format!("已收集最近 {} 行（含 {} 行 WARN/ERROR）", recent_logs.len(), err_lines)
        },
        fix_hint: if err_lines > 5 {
            Some("建议展开脱敏日志详情定位近期异常".to_string())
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

    let raw_exe = std::env::current_exe()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|_| "native_host".to_string());
    let native_host_path = sanitize_diagnostic_text(&raw_exe, Some(&home_str));

    let mut md = Vec::new();
    md.push("# Google AI Pro Workspace 原生环境体检报告".to_string());
    md.push(format!("- 平台: {} / {}", std::env::consts::OS, std::env::consts::ARCH));
    md.push(format!("- Native Host 版本: {}", env!("CARGO_PKG_VERSION")));
    md.push(format!("- 宿主路径: {}", native_host_path));
    md.push(format!(
        "- 结果统计: OK {} / WARN {} / ERROR {}",
        summary.ok_count, summary.warn_count, summary.error_count
    ));
    md.push(String::new());
    md.push("## 检查项".to_string());
    for c in &checks {
        md.push(format!("- [{}] **{}**: {}", c.status.to_uppercase(), c.label, c.summary));
        if let Some(ref hint) = c.fix_hint {
            md.push(format!("  - 建议: {}", hint));
        }
    }
    if !recent_logs.is_empty() {
        md.push(String::new());
        md.push(format!("## 最近日志（已脱敏，{} 行）", recent_logs.len()));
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

fn default_chrome_manifest_path(home: &Path, _app_data_root: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        Some(
            home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts")
                .join(format!("{}.json", NATIVE_HOST_NAME)),
        )
    }
    #[cfg(target_os = "windows")]
    {
        Some(_app_data_root.join(format!("{}.json", NATIVE_HOST_NAME)))
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = home;
        None
    }
}

fn default_installed_app_ext_dir() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let p = PathBuf::from("/Applications/Google AI Workspace.app/Contents/Resources/extension-dist");
        p.is_dir().then_some(p)
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

pub(crate) fn build_default_doctor_report(app_data_root: &Path, archive_root: &Path) -> DoctorReport {
    let home = home_dir();
    let manifest_path = default_chrome_manifest_path(&home, app_data_root);
    let installed_ext = default_installed_app_ext_dir();
    build_doctor_report_in(
        app_data_root,
        archive_root,
        &home,
        manifest_path.as_deref(),
        installed_ext.as_deref(),
    )
}

pub(crate) fn handle_get_doctor_report(app_data_root: &Path, archive_root: &Path) -> NativeResponse {
    let report = build_default_doctor_report(app_data_root, archive_root);
    let summary_msg = format!(
        "体检完成：{} 项正常，{} 项警告，{} 项异常",
        report.summary.ok_count, report.summary.warn_count, report.summary.error_count
    );
    NativeResponse::ok_with_data(
        summary_msg,
        serde_json::to_value(&report).unwrap_or(serde_json::Value::Null),
    )
}
