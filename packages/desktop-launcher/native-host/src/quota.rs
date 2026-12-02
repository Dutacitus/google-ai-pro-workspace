use crate::protocol::{NativeResponse, ProfileQuotaSnapshot, SyncSnapshotPayload};
use crate::util::atomic_write_bytes;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::UNIX_EPOCH;

pub(crate) fn is_valid_profile_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

pub(crate) fn extract_profile_id_from_cmdline(cmdline: &str) -> Option<String> {
    let marker = "chrome-profiles";
    let idx = cmdline.find(marker)?;
    let rest = &cmdline[idx + marker.len()..];
    let rest = rest.trim_start_matches(['/', '\\']);
    let id: String = rest
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .collect();
    if is_valid_profile_id(&id) {
        Some(id)
    } else {
        None
    }
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
#[derive(Debug, Clone)]
pub(crate) struct WinProcInfo {
    pub(crate) pid: u32,
    pub(crate) parent_pid: u32,
    pub(crate) command_line: String,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
#[derive(Deserialize)]
struct RawWinProcRow {
    #[serde(alias = "ProcessId", alias = "pid")]
    pid: u32,
    #[serde(alias = "ParentProcessId", alias = "parentPid", alias = "parent_pid", default)]
    parent_pid: u32,
    #[serde(alias = "CommandLine", alias = "commandLine", alias = "command_line", default)]
    command_line: Option<String>,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn parse_win_proc_chain_json(json_str: &str) -> Vec<WinProcInfo> {
    let trimmed = json_str.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let rows: Vec<RawWinProcRow> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else if let Ok(single) = serde_json::from_str::<RawWinProcRow>(trimmed) {
        vec![single]
    } else {
        Vec::new()
    };
    rows.into_iter()
        .map(|r| WinProcInfo {
            pid: r.pid,
            parent_pid: r.parent_pid,
            command_line: r.command_line.unwrap_or_default(),
        })
        .collect()
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn extract_profile_id_from_win_proc_table(
    start_pid: u32,
    procs: &[WinProcInfo],
) -> Option<String> {
    let by_pid: HashMap<u32, &WinProcInfo> = procs.iter().map(|p| (p.pid, p)).collect();
    let mut visited = HashSet::new();
    let mut cur_pid = start_pid;
    // 最多检查自身 + 向上 4 层父进程（兼容 cmd/helper 中间层）
    for _ in 0..=4 {
        if cur_pid == 0 || !visited.insert(cur_pid) {
            break;
        }
        let Some(info) = by_pid.get(&cur_pid) else {
            break;
        };
        if let Some(id) = extract_profile_id_from_cmdline(&info.command_line) {
            return Some(id);
        }
        if info.parent_pid == 0 || info.parent_pid == cur_pid {
            break;
        }
        cur_pid = info.parent_pid;
    }
    None
}

pub(crate) fn detect_profile_id_from_parent() -> Option<String> {
    #[cfg(unix)]
    {
        let mut pid = std::process::id().to_string();
        // 最多向上追溯 4 层父进程（Chrome native host 可能经由 helper 启动）
        for _ in 0..4 {
            let ppid_out = Command::new("ps")
                .args(["-o", "ppid=", "-p", &pid])
                .output()
                .ok()?;
            let ppid = String::from_utf8_lossy(&ppid_out.stdout).trim().to_string();
            if ppid.is_empty() || ppid == "0" || ppid == "1" {
                break;
            }
            let args_out = Command::new("ps")
                .args(["-o", "args=", "-p", &ppid])
                .output()
                .ok()?;
            let cmdline = String::from_utf8_lossy(&args_out.stdout);
            if let Some(id) = extract_profile_id_from_cmdline(&cmdline) {
                return Some(id);
            }
            pid = ppid;
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let self_pid = std::process::id();
        let ps_script = format!(
            "$cur = {}; $out = @(); for ($i = 0; $i -lt 5 -and $cur -gt 0; $i++) {{ $p = Get-CimInstance Win32_Process -Filter \"ProcessId=$cur\" -ErrorAction SilentlyContinue | Select-Object ProcessId, ParentProcessId, CommandLine; if (-not $p) {{ break }}; $out += $p; if ($p.ParentProcessId -le 0 -or $p.ParentProcessId -eq $cur) {{ break }}; $cur = $p.ParentProcessId }}; if ($out.Count -gt 0) {{ $out | ConvertTo-Json -Compress }}",
            self_pid
        );
        if let Ok(out) = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let stdout = String::from_utf8_lossy(&out.stdout);
                let procs = parse_win_proc_chain_json(&stdout);
                if let Some(id) = extract_profile_id_from_win_proc_table(self_pid, &procs) {
                    return Some(id);
                }
            }
        }
    }
    None
}

pub(crate) fn handle_sync_quota_snapshot(
    app_data_root: &Path,
    payload: SyncSnapshotPayload,
    detected_profile: Option<String>,
) -> NativeResponse {
    let resolved_profile = detected_profile
        .as_deref()
        .map(str::trim)
        .filter(|s| is_valid_profile_id(s))
        .map(str::to_string)
        .or_else(|| {
            payload
                .profile_id
                .as_deref()
                .map(str::trim)
                .filter(|s| is_valid_profile_id(s))
                .map(str::to_string)
        });

    let Some(profile_id) = resolved_profile else {
        return NativeResponse::err_with_data(
            "无法识别当前浏览器所属工作区，请通过桌面启动器启动以同步额度快照",
            serde_json::json!({ "code": "UNKNOWN_PROFILE" }),
        );
    };

    let snapshots_dir = app_data_root.join("quota-snapshots");
    if let Err(e) = fs::create_dir_all(&snapshots_dir) {
        return NativeResponse::err(format!("创建快照目录失败: {}", e));
    }

    let now_secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    let snapshot = ProfileQuotaSnapshot {
        profile_id: profile_id.clone(),
        updated_at: now_secs,
        quotas: payload.quotas,
        usage: payload.usage,
    };

    let json = match serde_json::to_string_pretty(&snapshot) {
        Ok(j) => j,
        Err(e) => return NativeResponse::err(e.to_string()),
    };
    let snapshot_file = snapshots_dir.join(format!("{}.json", profile_id));
    if let Err(e) = atomic_write_bytes(&snapshot_file, json.as_bytes()) {
        return NativeResponse::err(e.to_string());
    }

    NativeResponse::ok_with_data(
        format!("已同步工作区快照 ({})", profile_id),
        serde_json::json!({
            "profileId": profile_id,
            "updatedAt": now_secs
        }),
    )
}
