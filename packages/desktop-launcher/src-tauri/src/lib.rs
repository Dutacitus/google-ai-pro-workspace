mod chrome_prefs;
mod commands;
mod doctor;
mod models;
mod native_sync;
mod process;
mod storage;
mod tray;

pub use doctor::{DoctorCheckItem, DoctorReport, DoctorSummary, McpConfigSnippet};
pub use models::{
    AppSettings, DashboardState, GoogleDriveStatus, Profile, ProfileDashboardItem,
    ProfileRuntimeItem, RuntimeStatus,
};

use commands::{
    create_profile, delete_profile, get_dashboard_state, get_extension_dir_path,
    get_mcp_config_snippet, get_runtime_status, get_settings, launch_workspace, list_profiles,
    open_archive_dir, open_extension_dir, rename_profile, run_workspace_doctor,
    save_and_bind_extension, update_launcher_preferences, update_storage_settings,
};
use native_sync::{do_register_native_host, resolve_extension_dir};
use tray::setup_tray_and_shortcuts;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = resolve_extension_dir(&handle);
            if let Ok(settings) = get_settings(handle.clone()) {
                if !settings.extension_id.is_empty() {
                    let _ = do_register_native_host(&handle, &settings.extension_id);
                }
            }
            setup_tray_and_shortcuts(app);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            get_dashboard_state,
            get_runtime_status,
            create_profile,
            rename_profile,
            delete_profile,
            get_settings,
            save_and_bind_extension,
            update_storage_settings,
            update_launcher_preferences,
            get_extension_dir_path,
            open_extension_dir,
            open_archive_dir,
            launch_workspace,
            run_workspace_doctor,
            get_mcp_config_snippet
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chrome_prefs::{
        ensure_profile_allow_multi_downloads, is_extension_installed_in_profile,
        is_multi_downloads_allowed_in_profile, read_extension_version_label,
        read_profile_extension_path, resolve_launch_urls,
    };
    use crate::commands::{build_runtime_status_in, delete_profile_core, launch_success_message};
    use crate::models::{AUTO_DOWNLOAD_ORIGINS, DEFAULT_EXTENSION_ID, NATIVE_HOST_NAME};
    use crate::native_sync::{
        is_unstable_host_path, sync_dir_incremental, sync_native_host_binary,
        validate_native_host_manifest_content,
    };
    use crate::process::{
        parse_running_pid_from_ps_output, parse_windows_process_json, ProcessSnapshot,
        ProfileRunState,
    };
    use crate::storage::{
        backup_corrupt_json, is_valid_extension_id, is_valid_profile_id, load_quota_snapshots,
        save_profiles_to_dir,
    };
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn profile_id_validation() {
        assert!(is_valid_profile_id("default-pro"));
        assert!(is_valid_profile_id("profile_123456"));
        assert!(!is_valid_profile_id(""));
        assert!(!is_valid_profile_id("../escape"));
        assert!(!is_valid_profile_id("bad/slash"));
        assert!(!is_valid_profile_id(&"a".repeat(65)));
    }

    #[test]
    fn parse_running_pid_ignores_helpers_and_respects_boundaries() {
        let ps_out = "\
33890 /Applications/Google Chrome.app/... --type=gpu-process --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/default-pro
34001 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/profile-10 --no-first-run
33882 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/default-pro --no-first-run
";
        assert_eq!(parse_running_pid_from_ps_output(ps_out, "default-pro"), Some(33882));
        assert_eq!(parse_running_pid_from_ps_output(ps_out, "profile-1"), None);
        assert_eq!(parse_running_pid_from_ps_output(ps_out, "profile-10"), Some(34001));
    }

    #[test]
    fn incremental_sync_updates_and_prunes() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-sync-test-{}", nanos));
        let src = base.join("src");
        let dst = base.join("dst");

        fs::create_dir_all(src.join("chunks")).unwrap();
        fs::create_dir_all(dst.join("old-dir")).unwrap();
        fs::write(src.join("manifest.json"), b"{\"v\":1}").unwrap();
        fs::write(src.join("chunks/app.js"), b"console.log(1)").unwrap();
        fs::write(dst.join("manifest.json"), b"{\"v\":0}").unwrap();
        fs::write(dst.join("stale.txt"), b"remove-me").unwrap();
        fs::write(dst.join("old-dir/x.js"), b"remove-dir").unwrap();

        sync_dir_incremental(&src, &dst).unwrap();

        assert_eq!(fs::read(dst.join("manifest.json")).unwrap(), b"{\"v\":1}");
        assert_eq!(fs::read(dst.join("chunks/app.js")).unwrap(), b"console.log(1)");
        assert!(!dst.join("stale.txt").exists());
        assert!(!dst.join("old-dir").exists());

        sync_dir_incremental(&src, &dst).unwrap();
        assert_eq!(fs::read(dst.join("manifest.json")).unwrap(), b"{\"v\":1}");

        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn manifest_validation_checks_origin_and_path() {
        let valid = serde_json::json!({
            "name": NATIVE_HOST_NAME,
            "path": "/Applications/Google AI Workspace.app/Contents/MacOS/native_host",
            "type": "stdio",
            "allowed_origins": [format!("chrome-extension://{}/", DEFAULT_EXTENSION_ID)]
        })
        .to_string();

        assert!(validate_native_host_manifest_content(&valid, DEFAULT_EXTENSION_ID));
        assert!(!validate_native_host_manifest_content(&valid, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));

        let missing_path = serde_json::json!({
            "path": "  ",
            "allowed_origins": [format!("chrome-extension://{}/", DEFAULT_EXTENSION_ID)]
        })
        .to_string();
        assert!(!validate_native_host_manifest_content(&missing_path, DEFAULT_EXTENSION_ID));
        assert!(!validate_native_host_manifest_content("not json", DEFAULT_EXTENSION_ID));
    }

    #[test]
    fn ensure_multi_downloads_updates_and_is_idempotent() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let data_dir = std::env::temp_dir().join(format!("gaw-pref-test-{}", nanos));
        let default_dir = data_dir.join("Default");
        fs::create_dir_all(&default_dir).unwrap();

        assert!(!ensure_profile_allow_multi_downloads(&data_dir).unwrap());

        let pref_file = default_dir.join("Preferences");
        fs::write(&pref_file, r#"{"homepage":"https://example.com","profile":{"name":"P1"}}"#)
            .unwrap();

        assert!(ensure_profile_allow_multi_downloads(&data_dir).unwrap());
        assert!(is_multi_downloads_allowed_in_profile(&data_dir));

        let updated: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&pref_file).unwrap()).unwrap();
        assert_eq!(updated["homepage"], "https://example.com");
        assert_eq!(updated["profile"]["name"], "P1");
        for origin in AUTO_DOWNLOAD_ORIGINS {
            assert_eq!(
                updated["profile"]["content_settings"]["exceptions"]["automatic_downloads"]
                    [*origin]["setting"],
                1
            );
        }

        assert!(!ensure_profile_allow_multi_downloads(&data_dir).unwrap());

        fs::remove_dir_all(&data_dir).unwrap();
    }

    #[test]
    fn detects_extension_installed_in_secure_preferences() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let data_dir = std::env::temp_dir().join(format!("gaw-ext-detect-{}", nanos));
        let default_dir = data_dir.join("Default");
        fs::create_dir_all(&default_dir).unwrap();

        assert!(!is_extension_installed_in_profile(&data_dir, DEFAULT_EXTENSION_ID));

        let sec_pref = serde_json::json!({
            "extensions": {
                "settings": {
                    DEFAULT_EXTENSION_ID: { "path": "/tmp/ext" }
                }
            }
        });
        fs::write(default_dir.join("Secure Preferences"), sec_pref.to_string()).unwrap();

        assert!(is_extension_installed_in_profile(&data_dir, DEFAULT_EXTENSION_ID));
        assert_eq!(
            read_profile_extension_path(&data_dir, DEFAULT_EXTENSION_ID).as_deref(),
            Some("/tmp/ext")
        );
        assert!(!is_extension_installed_in_profile(&data_dir, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));

        fs::remove_dir_all(&data_dir).unwrap();
    }

    #[test]
    fn reads_extension_version_label_with_version_name_priority() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gaw-ext-ver-{}", nanos));
        fs::create_dir_all(&dir).unwrap();

        fs::write(
            dir.join("manifest.json"),
            r#"{"version":"3.0.0","version_name":"3.0.0 (20261201-1900)"}"#,
        )
        .unwrap();
        assert_eq!(
            read_extension_version_label(&dir).as_deref(),
            Some("3.0.0 (20261201-1900)")
        );

        fs::write(dir.join("manifest.json"), r#"{"version":"3.0.0"}"#).unwrap();
        assert_eq!(read_extension_version_label(&dir).as_deref(), Some("3.0.0"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_launch_urls_covers_single_all_and_default_mode() {
        assert_eq!(
            resolve_launch_urls(Some("notebooklm"), false),
            vec!["https://notebook.google.com/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("whisk"), false),
            vec!["https://whisk.google/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("flow"), false),
            vec!["https://flow.google.com/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("flowmusic"), false),
            vec!["https://www.flowmusic.app/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("aistudio"), false),
            vec!["https://aistudio.google.com/"]
        );
        assert_eq!(
            resolve_launch_urls(Some("aistudio-tts"), false),
            vec!["https://aistudio.google.com/generate-speech"]
        );
        assert_eq!(resolve_launch_urls(Some("all"), false).len(), 4);
        assert_eq!(resolve_launch_urls(None, true).len(), 4);
        assert_eq!(
            resolve_launch_urls(None, false),
            vec!["https://gemini.google.com/app"]
        );
    }

    #[test]
    fn sync_native_host_binary_copies_sets_exec_and_is_idempotent() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-bin-sync-{}", nanos));
        fs::create_dir_all(&base).unwrap();
        let src = base.join("src_host");
        let dst = base.join("bin/native_host");

        fs::write(&src, b"#!/bin/sh\necho ok\n").unwrap();
        let res = sync_native_host_binary(&src, &dst).unwrap();
        assert_eq!(res, dst);
        assert_eq!(fs::read(&dst).unwrap(), b"#!/bin/sh\necho ok\n");
        #[cfg(unix)]
        {
            let mode = fs::metadata(&dst).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode & 0o111, 0o111);
        }

        sync_native_host_binary(&src, &dst).unwrap();
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn detects_unstable_translocated_or_dmg_host_paths() {
        assert!(is_unstable_host_path(
            "/Volumes/Google AI Workspace/Google AI Workspace.app/Contents/MacOS/native_host"
        ));
        assert!(is_unstable_host_path(
            "/private/var/folders/xx/AppTranslocation/abc/d/Google AI Workspace.app/Contents/MacOS/native_host"
        ));
        assert!(!is_unstable_host_path(
            "/Users/demo/Library/Application Support/ai.workspace.launcher/bin/native_host"
        ));

        let dmg_manifest = serde_json::json!({
            "name": NATIVE_HOST_NAME,
            "path": "/Volumes/Google AI Workspace/Google AI Workspace.app/Contents/MacOS/native_host",
            "allowed_origins": [format!("chrome-extension://{}/", DEFAULT_EXTENSION_ID)]
        })
        .to_string();
        assert!(!validate_native_host_manifest_content(
            &dmg_manifest,
            DEFAULT_EXTENSION_ID
        ));
    }

    #[test]
    fn corrupt_json_backup_helper_recovers_safely() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-corrupt-bak-{}", nanos));
        fs::create_dir_all(&base).unwrap();
        let cfg = base.join("settings.json");
        fs::write(&cfg, b"{broken json").unwrap();

        backup_corrupt_json(&cfg);
        assert!(!cfg.exists());

        let has_backup = fs::read_dir(&base)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with("settings.json.corrupt."));
        assert!(has_backup);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn windows_process_snapshot_parses_single_array_and_matches_profiles_and_drive() {
        let single_json = r#"{"ProcessId":4100,"Name":"chrome.exe","CommandLine":"\"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\" --user-data-dir=\"C:\\Users\\u\\AppData\\Roaming\\ai.workspace.launcher\\chrome-profiles\\profile-1\""}"#;
        let single_snap =
            ProcessSnapshot::Available(parse_windows_process_json(single_json).unwrap());
        assert_eq!(single_snap.profile_state("profile-1"), ProfileRunState::Running(4100));
        assert_eq!(single_snap.profile_state("profile-10"), ProfileRunState::Stopped);
        assert!(!single_snap.is_google_drive_running());

        let array_json = serde_json::json!([
            {
                "ProcessId": 5001,
                "Name": "chrome.exe",
                "CommandLine": r"C:\Chrome\chrome.exe --type=gpu-process --user-data-dir=C:\Data\chrome-profiles\profile-10"
            },
            {
                "ProcessId": 5002,
                "Name": "chrome.exe",
                "CommandLine": r#"C:\Chrome\chrome.exe --user-data-dir="C:\Data\chrome-profiles\profile-10" --no-first-run"#
            },
            {
                "ProcessId": 6001,
                "Name": "GoogleDriveFS.exe",
                "CommandLine": r"C:\Program Files\Google\Drive File Stream\GoogleDriveFS.exe"
            }
        ])
        .to_string();
        let array_snap =
            ProcessSnapshot::Available(parse_windows_process_json(&array_json).unwrap());
        assert_eq!(array_snap.profile_state("profile-10"), ProfileRunState::Running(5002));
        assert_eq!(array_snap.profile_state("profile-1"), ProfileRunState::Stopped);
        assert!(array_snap.is_google_drive_running());

        assert!(parse_windows_process_json("   ").unwrap().is_empty());
        assert_eq!(ProcessSnapshot::Unavailable.profile_state("profile-1"), ProfileRunState::Unknown);
    }

    #[test]
    fn delete_profile_core_preserves_entry_on_error_and_guards_running_or_unknown() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-del-profile-{}", nanos));
        let profiles_dir = base.join("chrome-profiles").join("profile-x");
        let snaps_dir = base.join("quota-snapshots");
        fs::create_dir_all(&profiles_dir).unwrap();
        fs::create_dir_all(&snaps_dir).unwrap();
        fs::write(profiles_dir.join("marker.txt"), b"keep").unwrap();
        fs::write(snaps_dir.join("profile-x.json"), br#"{"profileId":"profile-x"}"#).unwrap();

        let profiles = vec![
            Profile {
                id: "default-pro".into(),
                name: "主账号".into(),
                created_at: 1,
            },
            Profile {
                id: "profile-x".into(),
                name: "副号 X".into(),
                created_at: 2,
            },
        ];
        save_profiles_to_dir(&base, &profiles).unwrap();

        let running_err = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Running(1234),
            false,
            |p| fs::remove_dir_all(p),
        )
        .unwrap_err();
        assert!(running_err.contains("正在运行"));

        let unknown_err = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Unknown,
            false,
            |p| fs::remove_dir_all(p),
        )
        .unwrap_err();
        assert!(unknown_err.contains("无法可靠检测"));

        let lock_err = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Stopped,
            true,
            |p| fs::remove_dir_all(p),
        )
        .unwrap_err();
        assert!(lock_err.contains("配置锁活跃"));

        let fail_remove = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Stopped,
            false,
            |_| Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "locked")),
        )
        .unwrap_err();
        assert!(fail_remove.contains("已保留在列表中"));
        let persisted_after_fail: Vec<Profile> =
            serde_json::from_str(&fs::read_to_string(base.join("profiles.json")).unwrap()).unwrap();
        assert!(persisted_after_fail.iter().any(|p| p.id == "profile-x"));
        assert!(profiles_dir.exists());

        let ok_msg = delete_profile_core(
            &base,
            "profile-x",
            true,
            ProfileRunState::Stopped,
            false,
            |p| fs::remove_dir_all(p),
        )
        .unwrap();
        assert!(ok_msg.contains("全部本地浏览器数据"));
        assert!(!profiles_dir.exists());
        assert!(!snaps_dir.join("profile-x.json").exists());
        let persisted_after_ok: Vec<Profile> =
            serde_json::from_str(&fs::read_to_string(base.join("profiles.json")).unwrap()).unwrap();
        assert_eq!(persisted_after_ok.len(), 1);
        assert_eq!(persisted_after_ok[0].id, "default-pro");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn load_quota_snapshots_reads_per_profile_with_legacy_fallback() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-snap-read-{}", nanos));
        fs::create_dir_all(base.join("quota-snapshots")).unwrap();

        fs::write(
            base.join("quota-snapshots.json"),
            serde_json::json!({
                "default-pro": { "profileId": "default-pro", "updatedAt": 10 },
                "legacy-only": { "profileId": "legacy-only", "updatedAt": 5 }
            })
            .to_string(),
        )
        .unwrap();
        fs::write(
            base.join("quota-snapshots/default-pro.json"),
            serde_json::json!({ "profileId": "default-pro", "updatedAt": 99 }).to_string(),
        )
        .unwrap();

        let loaded = load_quota_snapshots(&base);
        assert_eq!(loaded["default-pro"]["updatedAt"], 99);
        assert_eq!(loaded["legacy-only"]["updatedAt"], 5);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn runtime_status_captures_snapshots_and_states_without_full_env_probe() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-rt-status-{}", nanos));
        fs::create_dir_all(base.join("quota-snapshots")).unwrap();

        save_profiles_to_dir(
            &base,
            &[
                Profile {
                    id: "default-pro".into(),
                    name: "主账号".into(),
                    created_at: 1,
                },
                Profile {
                    id: "profile-2".into(),
                    name: "副账号".into(),
                    created_at: 2,
                },
            ],
        )
        .unwrap();
        fs::write(
            base.join("quota-snapshots/default-pro.json"),
            serde_json::json!({ "updatedAt": 123, "quotas": {} }).to_string(),
        )
        .unwrap();

        let snap = ProcessSnapshot::Available(vec![
            crate::process::ProcessEntry {
                pid: 800,
                name: "Google Chrome".into(),
                cmdline: "--user-data-dir=/tmp/chrome-profiles/default-pro --no-first-run".into(),
            },
            crate::process::ProcessEntry {
                pid: 801,
                name: "Google Drive".into(),
                cmdline: "/Applications/Google Drive.app/Contents/MacOS/Google Drive".into(),
            },
        ]);

        let rt = build_runtime_status_in(&base, &snap).unwrap();
        assert!(rt.drive_running);
        assert_eq!(rt.profiles.len(), 2);
        assert!(rt.profiles[0].running);
        assert_eq!(rt.profiles[0].running_state, "running");
        assert_eq!(rt.profiles[0].snapshot.as_ref().unwrap()["updatedAt"], 123);
        assert!(!rt.profiles[1].running);
        assert_eq!(rt.profiles[1].running_state, "stopped");
        assert!(rt.profiles[1].snapshot.is_none());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extension_id_only_accepts_chrome_alphabet() {
        assert!(is_valid_extension_id(DEFAULT_EXTENSION_ID));
        assert!(!is_valid_extension_id("abcdefghijklmnopabcdefghijklmnoz"));
        assert!(!is_valid_extension_id("abc"));
    }

    #[test]
    fn launch_message_guides_manual_load_only_when_extension_missing() {
        let dir = std::path::Path::new("/tmp/extension-dist");
        let missing = launch_success_message("default-pro", false, dir);
        assert!(missing.contains("chrome://extensions"));
        assert!(missing.contains("/tmp/extension-dist"));
        assert!(!launch_success_message("default-pro", true, dir).contains("chrome://extensions"));
    }

    #[test]
    fn launcher_doctor_report_and_mcp_snippet_redact_secrets_and_format_json() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gaw-tauri-doctor-{}", nanos));
        let app_data = base.join("app-data");
        let logs = app_data.join("logs");
        let archive = base.join("archive");
        let home = base.join("Users/bob");
        let ext_dir = base.join("extension-dist");
        let manifest = app_data.join("ai.workspace.native_host.json");
        fs::create_dir_all(&logs).unwrap();
        fs::create_dir_all(&archive).unwrap();
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(&ext_dir).unwrap();
        fs::write(ext_dir.join("manifest.json"), r#"{"version":"3.1.0"}"#).unwrap();
        fs::write(
            logs.join("native_host.log"),
            "warn: token=secret123 at /Users/bob/project\n",
        )
        .unwrap();
        fs::write(
            &manifest,
            r#"{"name":"ai.workspace.native_host","path":"/tmp/nonexistent-bin","allowed_origins":[]}"#,
        )
        .unwrap();

        let settings = AppSettings::default();
        let report = crate::doctor::build_launcher_doctor_report_in(&crate::doctor::DoctorEnvSnapshot {
            app_data_root: &app_data,
            archive_root: &archive,
            home: &home,
            manifest_path: Some(&manifest),
            expected_ext_dir: Some(&ext_dir),
            settings: &settings,
            chrome_installed: true,
            ffmpeg_available: false,
            drive_running: false,
            fallback_host_bin: None,
        });
        assert!(report.summary.error_count >= 1);
        assert!(!report.markdown_report.contains("/Users/bob"));
        assert!(!report.markdown_report.contains("secret123"));

        let snippet = crate::doctor::build_mcp_config_snippet(Some(std::path::Path::new("/tmp/native_host")));
        assert_eq!(snippet.args, vec!["--mcp".to_string()]);
        assert!(snippet.json_snippet.contains("google-ai-workspace"));

        let _ = fs::remove_dir_all(&base);
    }
}
