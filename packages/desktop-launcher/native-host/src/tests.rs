use super::*;
use crate::compose::{
    build_ffmpeg_compose_args, build_ffmpeg_image_compose_args, build_srt_content,
    handle_compose_image_video, handle_compose_project_video, normalize_transition,
    probe_video_meta_opt, resolve_media_in_project, ComposeRenderOptions, VideoClipMeta,
};
use crate::archive::handle_backfill_drive;
use crate::colab::{
    handle_export_colab_notebook, handle_get_colab_status, handle_save_colab_plan, PLAN_FILENAME,
};
use crate::media::{find_safe_project_file, handle_delete_media_file};
use crate::protocol::{ExportColabPayload, MediaMetaCacheEntry, ProfileQuotaSnapshot, MAX_MSG_LEN};
use crate::quota::{
    extract_profile_id_from_cmdline, extract_profile_id_from_win_proc_table,
    parse_win_proc_chain_json, WinProcInfo,
};
use crate::util::{
    DriveState, atomic_write_bytes, find_ffmpeg_bin, find_ffprobe_bin, run_command_with_timeout,
    sanitize_filename, sanitize_project,
};
use std::collections::HashMap;
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

fn temp_dir(label: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!("gaw-nh-{}-{}", label, nanos))
}

#[test]
fn sanitize_keeps_chinese_and_blocks_traversal() {
    assert_eq!(sanitize_filename("prompt-123.md"), "prompt-123.md");
    assert_eq!(sanitize_filename("分镜脚本-v1.md"), "分镜脚本-v1.md");
    assert_eq!(sanitize_filename("../../.zshrc"), "zshrc");
    assert_eq!(sanitize_filename("..\\..\\evil.txt"), "evil.txt");
    assert_eq!(sanitize_filename(".."), "archive.md");
    assert_eq!(sanitize_project("../../短片A"), Some("短片A".to_string()));
    assert_eq!(sanitize_project("根目录"), None);

    let long_flow = format!("{}_1080p.mp4", "Cyberpunk_neon_rain_camera_dolly".repeat(8));
    let truncated = sanitize_filename(&long_flow);
    assert!(truncated.len() <= 200);
    assert!(truncated.ends_with(".mp4"));
}

#[test]
fn extract_profile_id_works_for_macos_and_windows() {
    assert_eq!(
        extract_profile_id_from_cmdline(
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/u/Library/Application Support/ai.workspace.launcher/chrome-profiles/default-pro --no-first-run"
        ),
        Some("default-pro".to_string())
    );
    assert_eq!(
        extract_profile_id_from_cmdline(
            r"C:\Program Files\Google\Chrome\chrome.exe --user-data-dir=C:\Users\u\AppData\Roaming\ai.workspace.launcher\chrome-profiles\profile-12345"
        ),
        Some("profile-12345".to_string())
    );
    assert_eq!(extract_profile_id_from_cmdline("chrome --no-first-run"), None);
}

#[test]
fn archive_list_and_read_roundtrip() {
    let root = temp_dir("arch");
    let app_data = temp_dir("appdata");

    let resp = dispatch_request(
        r#"{"action":"ARCHIVE_TEXT","payload":{"project":"短片A","filename":"../../镜头1.md","content":"hello 分镜"}}"#,
        &root,
        &app_data,
        None,
    );
    assert!(resp.ok, "{}", resp.message);
    assert!(root.join("短片A/镜头1.md").is_file());

    let list = dispatch_request(r#"{"action":"LIST_ARCHIVES"}"#, &root, &app_data, None);
    assert!(list.ok);
    let data = list.data.unwrap();
    assert_eq!(data["projects"], serde_json::json!(["短片A"]));
    assert_eq!(data["files"][0]["filename"], "镜头1.md");
    assert_eq!(data["files"][0]["project"], "短片A");

    let read = dispatch_request(
        r#"{"action":"READ_ARCHIVE","payload":{"project":"短片A","filename":"镜头1.md"}}"#,
        &root,
        &app_data,
        None,
    );
    assert!(read.ok);
    assert_eq!(read.data.unwrap()["content"], "hello 分镜");

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&app_data);
}

#[test]
fn quota_snapshot_per_profile_and_rejects_unidentified() {
    let root = temp_dir("snap_arch");
    let app_data = temp_dir("snap_data");

    let r1 = dispatch_request(
        r#"{"action":"SYNC_QUOTA_SNAPSHOT","payload":{"quotas":{"flow":{"text":"剩余: 800 积分","updatedAt":1,"status":"ok"}}}}"#,
        &root,
        &app_data,
        Some("default-pro".to_string()),
    );
    assert!(r1.ok, "{}", r1.message);
    assert_eq!(r1.data.as_ref().unwrap()["profileId"], "default-pro");

    let r2 = dispatch_request(
        r#"{"action":"SYNC_QUOTA_SNAPSHOT","payload":{"quotas":{"flow":{"text":"剩余: 1200 积分","updatedAt":2,"status":"ok"}}}}"#,
        &root,
        &app_data,
        Some("profile-2".to_string()),
    );
    assert!(r2.ok, "{}", r2.message);
    assert_eq!(r2.data.as_ref().unwrap()["profileId"], "profile-2");

    // 无有效归属且无有效 payload.profile_id 时必须显式拒绝，绝不静默写入 default-chrome
    let r_unknown = dispatch_request(
        r#"{"action":"SYNC_QUOTA_SNAPSHOT","payload":{"quotas":{"flow":{"text":"剩余: 100 积分","updatedAt":3,"status":"ok"}}}}"#,
        &root,
        &app_data,
        None,
    );
    assert!(!r_unknown.ok);
    assert_eq!(
        r_unknown
            .data
            .as_ref()
            .and_then(|d| d.get("code"))
            .and_then(|c| c.as_str()),
        Some("UNKNOWN_PROFILE")
    );
    assert!(!app_data.join("quota-snapshots/default-chrome.json").exists());

    let snap1: ProfileQuotaSnapshot = serde_json::from_str(
        &fs::read_to_string(app_data.join("quota-snapshots/default-pro.json")).unwrap(),
    )
    .unwrap();
    let snap2: ProfileQuotaSnapshot = serde_json::from_str(
        &fs::read_to_string(app_data.join("quota-snapshots/profile-2.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(snap1.quotas["flow"]["text"], "剩余: 800 积分");
    assert_eq!(snap2.quotas["flow"]["text"], "剩余: 1200 积分");

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&app_data);
}

#[test]
fn windows_parent_process_chain_extraction_handles_helpers_and_cycles() {
    let single_json = r#"{"ProcessId":400,"ParentProcessId":300,"CommandLine":"\"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\" --user-data-dir=\"C:\\Users\\demo\\AppData\\Roaming\\ai.workspace.launcher\\chrome-profiles\\profile-win-1\""}"#;
    let single = parse_win_proc_chain_json(single_json);
    assert_eq!(single.len(), 1);
    assert_eq!(
        extract_profile_id_from_win_proc_table(400, &single),
        Some("profile-win-1".to_string())
    );

    let chain_json = serde_json::json!([
        {
            "ProcessId": 1000,
            "ParentProcessId": 900,
            "CommandLine": "native_host.exe chrome-extension://kbadebomkplhalnhfgolijmdfajopieo/"
        },
        {
            "ProcessId": 900,
            "ParentProcessId": 800,
            "CommandLine": "cmd.exe /c helper"
        },
        {
            "ProcessId": 800,
            "ParentProcessId": 100,
            "CommandLine": r"C:\Chrome\chrome.exe --user-data-dir=C:\Data\chrome-profiles\profile-win-2 --no-first-run"
        }
    ])
    .to_string();
    let chain = parse_win_proc_chain_json(&chain_json);
    assert_eq!(
        extract_profile_id_from_win_proc_table(1000, &chain),
        Some("profile-win-2".to_string())
    );

    // 环形 PPID 不会死循环
    let cycle = vec![
        WinProcInfo {
            pid: 10,
            parent_pid: 20,
            command_line: "a.exe".to_string(),
        },
        WinProcInfo {
            pid: 20,
            parent_pid: 10,
            command_line: "b.exe".to_string(),
        },
    ];
    assert_eq!(extract_profile_id_from_win_proc_table(10, &cycle), None);
    assert!(parse_win_proc_chain_json("  ").is_empty());
}

#[test]
fn stdio_binary_framing_roundtrip_and_bounds() {
    let resp = NativeResponse::ok("已归档");
    let mut buf = Vec::new();
    write_message_to(&mut buf, &resp).unwrap();

    let mut cursor = Cursor::new(buf);
    let decoded_str = read_message_from(&mut cursor).unwrap().unwrap();
    let decoded: NativeResponse = serde_json::from_str(&decoded_str).unwrap();
    assert_eq!(decoded, resp);
    assert_eq!(read_message_from(&mut cursor).unwrap(), None);

    let oversized = ((MAX_MSG_LEN as u32) + 1).to_le_bytes();
    let mut bad_cursor = Cursor::new(oversized.to_vec());
    assert!(read_message_from(&mut bad_cursor).is_err());
}

#[test]
fn delete_archive_works_and_blocks_traversal() {
    let base = temp_dir("del_base");
    let root = base.join("archive");
    let app_data = base.join("appdata");
    fs::create_dir_all(root.join("短片B")).unwrap();
    fs::write(root.join("短片B/shot1.md"), "shot body").unwrap();
    let sibling = base.join("outside.txt");
    fs::write(&sibling, "keep me").unwrap();

    let del_ok = dispatch_request(
        r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"shot1.md"}}"#,
        &root,
        &app_data,
        None,
    );
    assert!(del_ok.ok, "{}", del_ok.message);
    assert!(!root.join("短片B/shot1.md").exists());

    let del_missing = dispatch_request(
        r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"shot1.md"}}"#,
        &root,
        &app_data,
        None,
    );
    assert!(!del_missing.ok);

    let del_traversal = dispatch_request(
        r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"../../outside.txt"}}"#,
        &root,
        &app_data,
        None,
    );
    assert!(!del_traversal.ok);
    assert!(sibling.is_file());

    #[cfg(unix)]
    {
        let link_path = root.join("短片B/escape.md");
        std::os::unix::fs::symlink(&sibling, &link_path).unwrap();
        let del_sym = dispatch_request(
            r#"{"action":"DELETE_ARCHIVE","payload":{"project":"短片B","filename":"escape.md"}}"#,
            &root,
            &app_data,
            None,
        );
        assert!(!del_sym.ok);
        assert_eq!(del_sym.message, "拒绝删除归档目录之外的文件");
        assert!(sibling.is_file());
    }

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn sync_media_file_copies_and_moves_safely() {
    let base = temp_dir("sync_media");
    let root = base.join("archive");
    let app_data = base.join("appdata");
    let downloads = base.join("downloads");
    fs::create_dir_all(&downloads).unwrap();

    let src_vid = downloads.join("clip1.mp4");
    fs::write(&src_vid, b"fake-mp4-bytes").unwrap();

    let copy_res = handle_sync_media_file(
        &root,
        &app_data,
        &base,
        SyncMediaFilePayload {
            source_path: src_vid.display().to_string(),
            project: Some("短片C".to_string()),
            move_file: Some(false),
        },
    );
    assert!(copy_res.ok, "{}", copy_res.message);
    assert!(src_vid.is_file());
    assert!(root.join("短片C/clip1.mp4").is_file());

    // 第二次同步同名文件应自动避免覆盖
    let copy_dup = handle_sync_media_file(
        &root,
        &app_data,
        &base,
        SyncMediaFilePayload {
            source_path: src_vid.display().to_string(),
            project: Some("短片C".to_string()),
            move_file: Some(true),
        },
    );
    assert!(copy_dup.ok, "{}", copy_dup.message);
    assert!(!src_vid.exists());
    assert!(root.join("短片C/clip1-1.mp4").is_file());

    // 不支持的扩展名必须拒绝
    let bad_ext = downloads.join("script.exe");
    fs::write(&bad_ext, b"nope").unwrap();
    let bad_res = handle_sync_media_file(
        &root,
        &app_data,
        &base,
        SyncMediaFilePayload {
            source_path: bad_ext.display().to_string(),
            project: Some("短片C".to_string()),
            move_file: Some(false),
        },
    );
    assert!(!bad_res.ok);

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn colab_handoff_backfills_project_media_when_drive_is_ready() {
    let drive = temp_dir("handoff_drive");
    let archive = temp_dir("handoff_archive");
    let downloads = temp_dir("handoff_downloads");
    fs::create_dir_all(downloads.join("短片X")).unwrap();
    fs::create_dir_all(downloads.join("别的项目")).unwrap();
    fs::write(downloads.join("短片X/shot.mp4"), b"video").unwrap();
    fs::write(downloads.join("别的项目/other.mp4"), b"other").unwrap();
    let roots = [archive.clone(), downloads.clone()];
    let payload = || ExportColabPayload {
        project: Some("短片X".into()),
        ..Default::default()
    };

    let resp = handle_export_colab_notebook(&temp_dir("colab_app"), &drive, DriveState::Ready, &roots, payload());
    assert!(resp.ok, "{}", resp.message);
    let data = resp.data.unwrap();
    assert_eq!(data["driveReady"], true);
    assert_eq!(data["backfill"]["copied"], 1);
    assert_eq!(fs::read(drive.join("短片X/shot.mp4")).unwrap(), b"video");
    assert!(!drive.join("别的项目").exists());
    assert!(downloads.join("短片X/shot.mp4").is_file());

    let again = handle_export_colab_notebook(&temp_dir("colab_app"), &drive, DriveState::Ready, &roots, payload());
    assert_eq!(again.data.unwrap()["backfill"]["copied"], 0);

    for dir in [drive, archive, downloads] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn colab_handoff_points_at_local_media_when_drive_is_unavailable() {
    let archive = temp_dir("offline_archive");
    let downloads = temp_dir("offline_downloads");
    fs::create_dir_all(downloads.join("短片X")).unwrap();
    fs::write(downloads.join("短片X/shot.mp4"), b"video").unwrap();
    fs::write(downloads.join("短片X/bgm.mp3"), b"audio").unwrap();
    let roots = [archive.clone(), downloads.clone()];
    let payload = ExportColabPayload {
        project: Some("短片X".into()),
        ..Default::default()
    };

    let resp = handle_export_colab_notebook(&temp_dir("colab_app"), &archive, DriveState::Unavailable, &roots, payload);
    assert!(resp.ok, "{}", resp.message);
    assert!(resp.message.contains("上传笔记本"), "{}", resp.message);
    let data = resp.data.unwrap();
    assert_eq!(data["driveReady"], false);
    assert_eq!(data["localMediaCount"], 2);
    assert_eq!(
        data["localMediaDir"],
        downloads.join("短片X").display().to_string()
    );
    assert!(!archive.join("短片X").exists());

    let refused = handle_backfill_drive(
        &archive,
        DriveState::Unavailable,
        &roots,
        ExportColabPayload::default(),
    );
    assert!(!refused.ok);

    for dir in [archive, downloads] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn drive_backfill_is_idempotent_and_never_overwrites() {
    let drive = temp_dir("backfill_drive");
    let archive = temp_dir("backfill_archive");
    let downloads = temp_dir("backfill_downloads");
    fs::create_dir_all(archive.join("甲")).unwrap();
    fs::create_dir_all(downloads.join("甲")).unwrap();
    fs::create_dir_all(drive.join("甲")).unwrap();
    fs::write(archive.join("root-note.md"), b"note").unwrap();
    fs::write(archive.join("甲/prompt.txt"), b"prompt").unwrap();
    fs::write(downloads.join("甲/clip.mp4"), b"local-version").unwrap();
    fs::write(downloads.join("甲/.hidden.mp4"), b"x").unwrap();
    fs::write(downloads.join("甲/setup.exe"), b"x").unwrap();
    fs::write(drive.join("甲/clip.mp4"), b"cloud").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("/etc/hosts", downloads.join("甲/link.txt")).unwrap();
    let old = std::time::SystemTime::now() - Duration::from_secs(86_400);
    fs::OpenOptions::new()
        .write(true)
        .open(downloads.join("甲/clip.mp4"))
        .unwrap()
        .set_modified(old)
        .unwrap();
    let roots = [archive.clone(), downloads.clone()];

    let first = handle_backfill_drive(
        &drive,
        DriveState::Ready,
        &roots,
        ExportColabPayload::default(),
    );
    assert!(first.ok, "{}", first.message);
    assert_eq!(first.data.unwrap()["copied"], 3);
    assert_eq!(fs::read(drive.join("甲/clip.mp4")).unwrap(), b"cloud");
    assert_eq!(fs::read(drive.join("甲/clip-1.mp4")).unwrap(), b"local-version");
    let copied_at = fs::metadata(drive.join("甲/clip-1.mp4"))
        .unwrap()
        .modified()
        .unwrap();
    assert!(copied_at.duration_since(old).unwrap_or_default() < Duration::from_secs(2));
    assert!(drive.join("root-note.md").is_file());
    assert!(!drive.join("甲/.hidden.mp4").exists());
    assert!(!drive.join("甲/setup.exe").exists());
    assert!(!drive.join("甲/link.txt").exists());

    let second = handle_backfill_drive(
        &drive,
        DriveState::Ready,
        &roots,
        ExportColabPayload::default(),
    );
    let report = second.data.unwrap();
    assert_eq!(report["copied"], 0);
    assert_eq!(report["skipped"], 3);

    for dir in [drive, archive, downloads] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn drive_backfill_treats_sanitized_and_original_names_as_one_file() {
    let drive = temp_dir("dedup_drive");
    let archive = temp_dir("dedup_archive");
    let downloads = temp_dir("dedup_downloads");
    fs::create_dir_all(archive.join("甲")).unwrap();
    fs::create_dir_all(downloads.join("甲")).unwrap();
    // 归集过的副本文件名经过净化，浏览器下载目录里保留原名
    fs::write(archive.join("甲/shot__a.mp4"), b"same-video").unwrap();
    fs::write(downloads.join("甲/shot…_a.mp4"), b"same-video").unwrap();
    fs::write(downloads.join("甲/only…here.mp4"), b"only").unwrap();
    let roots = [archive.clone(), downloads.clone()];
    let run = || {
        handle_backfill_drive(
            &drive,
            DriveState::Ready,
            &roots,
            ExportColabPayload::default(),
        )
        .data
        .unwrap()
    };

    assert_eq!(run()["copied"], 2);
    let mut names: Vec<String> = fs::read_dir(drive.join("甲"))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
        .collect();
    names.sort();
    assert_eq!(names, ["only_here.mp4", "shot__a.mp4"]);
    assert_eq!(run()["copied"], 0);

    for dir in [drive, archive, downloads] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn export_colab_notebook_writes_valid_json() {
    let root = temp_dir("colab_nb");
    let resp = handle_export_colab_notebook(
        &temp_dir("colab_app"),
        &root,
        DriveState::Disabled,
        &[],
        ExportColabPayload {
            project: Some("短片X".into()),
            ..Default::default()
        },
    );
    assert!(resp.ok, "{}", resp.message);
    let nb_path = root.join("GoogleAIWorkspace_Composer.ipynb");
    assert!(nb_path.is_file());

    let raw = fs::read_to_string(&nb_path).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(parsed["nbformat"], 4);
    assert!(parsed["cells"].as_array().unwrap().len() >= 5);
    assert!(raw.contains("PROJECT_NAME = \\\"短片X\\\""));

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn delete_media_file_validates_extension_and_traversal() {
    let base = temp_dir("del_media");
    let root = base.join("archive");
    let dl = base.join("downloads");
    fs::create_dir_all(root.join("项目1")).unwrap();
    fs::create_dir_all(dl.join("项目1")).unwrap();
    fs::write(root.join("项目1/clip.mp4"), b"vid").unwrap();
    fs::write(root.join("项目1/notes.md"), b"doc").unwrap();
    let outside = base.join("outside.mp4");
    fs::write(&outside, b"keep").unwrap();

    let ok_res = handle_delete_media_file(
        &root,
        &dl,
        DeleteArchivePayload {
            project: Some("项目1".to_string()),
            filename: "clip.mp4".to_string(),
        },
    );
    assert!(ok_res.ok, "{}", ok_res.message);
    assert!(!root.join("项目1/clip.mp4").exists());

    let non_media = handle_delete_media_file(
        &root,
        &dl,
        DeleteArchivePayload {
            project: Some("项目1".to_string()),
            filename: "notes.md".to_string(),
        },
    );
    assert!(!non_media.ok);
    assert!(root.join("项目1/notes.md").is_file());

    let trav = handle_delete_media_file(
        &root,
        &dl,
        DeleteArchivePayload {
            project: Some("项目1".to_string()),
            filename: "../../outside.mp4".to_string(),
        },
    );
    assert!(!trav.ok);
    assert!(outside.is_file());

    #[cfg(unix)]
    {
        let link_path = root.join("项目1/sym.mp4");
        std::os::unix::fs::symlink(&outside, &link_path).unwrap();
        let sym_res = handle_delete_media_file(
            &root,
            &dl,
            DeleteArchivePayload {
                project: Some("项目1".to_string()),
                filename: "sym.mp4".to_string(),
            },
        );
        assert!(!sym_res.ok);
        assert!(outside.is_file());
    }

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn scan_recent_downloads_filters_media_and_existing() {
    let base = temp_dir("scan_dl");
    let root = base.join("archive");
    let dl_ws = base.join("dl_ws");
    let raw_dl = base.join("Downloads");
    fs::create_dir_all(root.join("短片A")).unwrap();
    fs::create_dir_all(&dl_ws).unwrap();
    fs::create_dir_all(&raw_dl).unwrap();

    fs::write(root.join("短片A/already.mp4"), b"1").unwrap();
    fs::write(raw_dl.join("already.mp4"), b"1").unwrap();
    fs::write(raw_dl.join("fresh_clip.mp4"), b"22").unwrap();
    fs::write(raw_dl.join("fresh_bgm.mp3"), b"333").unwrap();
    fs::write(raw_dl.join("ignored.txt"), b"txt").unwrap();

    let now_secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let resp = scan_recent_downloads_in(&raw_dl, &root, &dl_ws, Some("短片A"), now_secs);
    assert!(resp.ok, "{}", resp.message);
    let items = resp.data.unwrap()["items"].as_array().unwrap().clone();
    let names: Vec<&str> = items
        .iter()
        .filter_map(|v| v["filename"].as_str())
        .collect();
    assert!(names.contains(&"fresh_clip.mp4"));
    assert!(names.contains(&"fresh_bgm.mp3"));
    assert!(!names.contains(&"already.mp4"));
    assert!(!names.contains(&"ignored.txt"));

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn build_ffmpeg_args_handles_single_multi_xfade_and_bgm() {
    let v1 = PathBuf::from("/tmp/a.mp4");
    let v2 = PathBuf::from("/tmp/b.mp4");
    let vo = PathBuf::from("/tmp/vo.wav");
    let bgm = PathBuf::from("/tmp/bgm.mp3");
    let srt = PathBuf::from("/tmp/sub.srt");
    let out = PathBuf::from("/tmp/final.mp4");

    // 1. 单视频无音频
    let single_args = build_ffmpeg_compose_args(
        std::slice::from_ref(&v1),
        &[VideoClipMeta {
            width: 1280,
            height: 720,
            duration: 4.0,
            has_audio: false,
        }],
        ComposeRenderOptions {
            voiceover_path: None,
            audio_path: None,
            srt_path: None,
            output_path: &out,
            crossfade_sec: 0.5,
            bgm_volume: 0.45,
            transition: None,
            aspect_ratio: None,
            clip_trims: None,
            duck_bgm: false,
        },
    );
    assert!(single_args.contains(&"-an".to_string()));

    // 2. 双视频 + xfade + BGM
    let xfade_args = build_ffmpeg_compose_args(
        &[v1.clone(), v2.clone()],
        &[
            VideoClipMeta {
                width: 1281,
                height: 721,
                duration: 3.0,
                has_audio: false,
            },
            VideoClipMeta {
                width: 1920,
                height: 1080,
                duration: 3.0,
                has_audio: false,
            },
        ],
        ComposeRenderOptions {
            voiceover_path: None,
            audio_path: Some(&bgm),
            srt_path: None,
            output_path: &out,
            crossfade_sec: 0.5,
            bgm_volume: 0.45,
            transition: None,
            aspect_ratio: None,
            clip_trims: None,
            duck_bgm: false,
        },
    );
    let fc_idx = xfade_args
        .iter()
        .position(|a| a == "-filter_complex")
        .unwrap();
    let fc = &xfade_args[fc_idx + 1];
    assert!(fc.contains("scale=1280:720"));
    assert!(fc.contains("xfade=transition=fade:duration=0.500:offset=2.500"));
    assert!(fc.contains("afade=t=out"));
    assert!(xfade_args.contains(&"-c:a".to_string()));

    // 3. dissolve 转场 + 9:16 竖屏裁剪 + 双轨配音/配乐 + 字幕
    let vertical_args = build_ffmpeg_compose_args(
        &[v1, v2],
        &[
            VideoClipMeta {
                width: 1280,
                height: 720,
                duration: 3.0,
                has_audio: false,
            },
            VideoClipMeta {
                width: 1280,
                height: 720,
                duration: 3.0,
                has_audio: false,
            },
        ],
        ComposeRenderOptions {
            voiceover_path: Some(&vo),
            audio_path: Some(&bgm),
            srt_path: Some(&srt),
            output_path: &out,
            crossfade_sec: 0.5,
            bgm_volume: 0.25,
            transition: Some("dissolve"),
            aspect_ratio: Some("9:16"),
            clip_trims: None,
            duck_bgm: false,
        },
    );
    let vfc_idx = vertical_args
        .iter()
        .position(|a| a == "-filter_complex")
        .unwrap();
    let vfc = &vertical_args[vfc_idx + 1];
    assert!(vfc.contains("crop=720:1280"));
    assert!(vfc.contains("xfade=transition=dissolve:duration=0.500:offset=2.500"));
    assert!(vfc.contains("[voa][bgma]amix=inputs=2"));
    assert!(vfc.contains("subtitles="));

    // 4. 新电影转场枚举（fadeblack / smoothleft / zoomin）与自定义 0.8s 时长
    assert_eq!(normalize_transition(Some("fadeblack")), "fadeblack");
    assert_eq!(normalize_transition(Some("smoothleft")), "smoothleft");
    assert_eq!(normalize_transition(Some("zoomin")), "zoomin");

    let smooth_video_args = build_ffmpeg_compose_args(
        &[PathBuf::from("/tmp/a.mp4"), PathBuf::from("/tmp/b.mp4")],
        &[
            VideoClipMeta {
                width: 1280,
                height: 720,
                duration: 3.0,
                has_audio: false,
            },
            VideoClipMeta {
                width: 1280,
                height: 720,
                duration: 3.0,
                has_audio: false,
            },
        ],
        ComposeRenderOptions {
            voiceover_path: None,
            audio_path: None,
            srt_path: None,
            output_path: &out,
            crossfade_sec: 0.8,
            bgm_volume: 0.45,
            transition: Some("smoothleft"),
            aspect_ratio: None,
            clip_trims: None,
            duck_bgm: false,
        },
    );
    let svfc_idx = smooth_video_args
        .iter()
        .position(|a| a == "-filter_complex")
        .unwrap();
    assert!(smooth_video_args[svfc_idx + 1]
        .contains("xfade=transition=smoothleft:duration=0.800:offset=2.200"));

    let smooth_img_args = build_ffmpeg_image_compose_args(
        &[PathBuf::from("/tmp/1.png"), PathBuf::from("/tmp/2.png")],
        (1280, 720),
        4.0,
        ComposeRenderOptions {
            voiceover_path: None,
            audio_path: None,
            srt_path: None,
            output_path: &out,
            crossfade_sec: 0.8,
            bgm_volume: 0.45,
            transition: Some("zoomin"),
            aspect_ratio: None,
            clip_trims: None,
            duck_bgm: false,
        },
    );
    let sifc_idx = smooth_img_args
        .iter()
        .position(|a| a == "-filter_complex")
        .unwrap();
    assert!(smooth_img_args[sifc_idx + 1]
        .contains("xfade=transition=zoomin:duration=0.800:offset=3.200"));
}

#[test]
fn srt_generation_formats_plain_lines_and_preserves_existing_srt() {
    let plain = "第一句旁白\n第二句旁白";
    let srt = build_srt_content(plain, 6.0).unwrap();
    assert!(srt.contains("1\n00:00:00,000 --> 00:00:02,960\n第一句旁白"));
    assert!(srt.contains("2\n00:00:03,000 --> 00:00:06,000\n第二句旁白"));

    let existing = "1\n00:00:00,000 --> 00:00:01,500\nHello";
    assert_eq!(build_srt_content(existing, 10.0).as_deref(), Some(existing));
    assert_eq!(build_srt_content("   ", 5.0), None);
}

#[test]
fn compose_video_real_ffmpeg_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };

    let base = temp_dir("ffmpeg_e2e");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj_dir = root.join("测试短片");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let clip1 = proj_dir.join("shot1.mp4");
    let clip2 = proj_dir.join("shot2.mp4");
    let bgm = proj_dir.join("bgm.wav");

    let s1 = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=1.5", "-pix_fmt", "yuv420p",
        ])
        .arg(&clip1)
        .output()
        .unwrap();
    assert!(s1.status.success());

    let s2 = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "color=c=red:s=320x240:d=1.5", "-pix_fmt", "yuv420p",
        ])
        .arg(&clip2)
        .output()
        .unwrap();
    assert!(s2.status.success());

    let sa = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=4.0"])
        .arg(&bgm)
        .output()
        .unwrap();
    assert!(sa.status.success());

    let resp = handle_compose_project_video(
        &root,
        &dl,
        &base,
        ComposeVideoPayload {
            project: "测试短片".to_string(),
            video_filenames: vec!["shot1.mp4".to_string(), "shot2.mp4".to_string()],
            voiceover_filename: None,
            audio_filename: Some("bgm.wav".to_string()),
            crossfade_sec: Some(0.4),
            bgm_volume: Some(0.4),
            transition: Some("dissolve".to_string()),
            aspect_ratio: Some("9:16".to_string()),
            subtitle_text: None,
            stream_progress: None,
            ..Default::default()
        },
    );
    assert!(resp.ok, "{}", resp.message);
    let data = resp.data.unwrap();
    let out_path = PathBuf::from(data["path"].as_str().unwrap());
    assert!(out_path.is_file());
    assert!(fs::metadata(&out_path).unwrap().len() > 1000);

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn compose_image_video_with_audio_and_subtitles_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };

    let base = temp_dir("ffmpeg_img_e2e");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj_dir = root.join("图文测试");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let img1 = proj_dir.join("slide1.png");
    let img2 = proj_dir.join("slide2.png");
    let vo = proj_dir.join("voice.wav");

    for (color, img) in [("green", &img1), ("purple", &img2)] {
        let out = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                &format!("color=c={color}:s=320x240:d=1"),
                "-frames:v",
                "1",
            ])
            .arg(img)
            .output()
            .unwrap();
        assert!(out.status.success());
    }

    let sv = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "sine=frequency=520:duration=4.5"])
        .arg(&vo)
        .output()
        .unwrap();
    assert!(sv.status.success());

    let resp = handle_compose_image_video(
        &root,
        &dl,
        &base,
        ComposeImageVideoPayload {
            project: "图文测试".to_string(),
            image_filenames: vec!["slide1.png".to_string(), "slide2.png".to_string()],
            voiceover_filename: Some("voice.wav".to_string()),
            audio_filename: None,
            seconds_per_image: None,
            crossfade_sec: None,
            bgm_volume: Some(0.3),
            transition: Some("fade".to_string()),
            aspect_ratio: Some("1:1".to_string()),
            subtitle_text: Some("第一张画面旁白\n第二张画面旁白".to_string()),
            stream_progress: None,
        },
    );
    assert!(resp.ok, "{}", resp.message);
    let data = resp.data.unwrap();
    let out_path = PathBuf::from(data["path"].as_str().unwrap());
    assert!(out_path.is_file());
    assert!(out_path.with_extension("srt").is_file());
    assert!(fs::metadata(&out_path).unwrap().len() > 1000);

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn ping_and_unknown_action_handling() {
    let root = temp_dir("ping_root");
    let app_data = temp_dir("ping_data");

    let ping_resp = dispatch_request(r#"{"action":"PING"}"#, &root, &app_data, None);
    assert!(ping_resp.ok);
    assert_eq!(ping_resp.message, "PONG");

    let unknown_resp =
        dispatch_request(r#"{"action":"FUTURE_ACTION_XYZ"}"#, &root, &app_data, None);
    assert!(!unknown_resp.ok);
    assert!(unknown_resp.message.contains("FUTURE_ACTION_XYZ"));
}

#[test]
fn media_ellipsis_and_parens_dedup_open_and_delete() {
    let base = temp_dir("ellipsis_media");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let ws_proj = root.join("默认项目");
    let dl_proj = dl.join("默认项目");
    fs::create_dir_all(&ws_proj).unwrap();
    fs::create_dir_all(&dl_proj).unwrap();

    let raw_ellipsis =
        "flow-20261130-215243-Hover-car_roaring_past_cyberpunk…_4cf1a50b_1080p.mp4";
    let sanitized_ellipsis =
        "flow-20261130-215243-Hover-car_roaring_past_cyberpunk__4cf1a50b_1080p.mp4";
    let dup_parens = "clip (1).mp4";

    fs::write(dl_proj.join(raw_ellipsis), b"vid-dl").unwrap();
    fs::write(ws_proj.join(sanitized_ellipsis), b"vid-ws").unwrap();
    fs::write(dl_proj.join(dup_parens), b"vid-dup").unwrap();

    // 1. LIST_PROJECT_MEDIA 应去重为 2 个条目（ellipsis 与 sanitized 版本合并）
    let listed = handle_list_project_media(
        &root,
        &dl,
        &base,
        ListProjectMediaPayload {
            project: Some("默认项目".to_string()),
        },
    );
    assert!(listed.ok, "{}", listed.message);
    let media = listed.data.unwrap()["media"].as_array().unwrap().clone();
    assert_eq!(media.len(), 2);

    // 2. resolve_media_in_project 与 find_safe_project_file 可精确匹配带 … 与 (1) 的文件
    assert!(resolve_media_in_project(&ws_proj, &dl_proj, raw_ellipsis).is_ok());
    assert!(resolve_media_in_project(&ws_proj, &dl_proj, dup_parens).is_ok());
    assert!(find_safe_project_file(
        &root,
        &dl,
        &ReadArchivePayload {
            project: Some("默认项目".to_string()),
            filename: raw_ellipsis.to_string(),
        },
    )
    .is_ok());
    assert!(find_safe_project_file(
        &root,
        &dl,
        &ReadArchivePayload {
            project: Some("默认项目".to_string()),
            filename: dup_parens.to_string(),
        },
    )
    .is_ok());

    // 3. 删除带 … 的文件应同时清除 ws_dir 和 dl_dir 中的对应副本
    let del_ellipsis = handle_delete_media_file(
        &root,
        &dl,
        DeleteArchivePayload {
            project: Some("默认项目".to_string()),
            filename: raw_ellipsis.to_string(),
        },
    );
    assert!(del_ellipsis.ok, "{}", del_ellipsis.message);
    assert!(!dl_proj.join(raw_ellipsis).exists());
    assert!(!ws_proj.join(sanitized_ellipsis).exists());

    // 4. 删除带 (1) 的文件也应成功
    let del_parens = handle_delete_media_file(
        &root,
        &dl,
        DeleteArchivePayload {
            project: Some("默认项目".to_string()),
            filename: dup_parens.to_string(),
        },
    );
    assert!(del_parens.ok, "{}", del_parens.message);
    assert!(!dl_proj.join(dup_parens).exists());

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn atomic_write_bytes_overwrites_without_leaving_tmp() {
    let base = temp_dir("atomic_write");
    let target = base.join("nested/config.json");
    atomic_write_bytes(&target, br#"{"v":1}"#).unwrap();
    assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":1}"#);

    atomic_write_bytes(&target, br#"{"v":2}"#).unwrap();
    assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":2}"#);

    let entries: Vec<String> = fs::read_dir(target.parent().unwrap())
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    assert_eq!(entries, vec!["config.json".to_string()]);
    let _ = fs::remove_dir_all(&base);
}

#[cfg(unix)]
#[test]
fn run_command_with_timeout_kills_stalled_process() {
    let err = match run_command_with_timeout(
        Path::new("/bin/sleep"),
        &["5".to_string()],
        Duration::from_millis(150),
    ) {
        Ok(_) => panic!("expected sleep command to time out"),
        Err(e) => e,
    };
    assert!(err.contains("超时"), "unexpected error: {}", err);
}

#[test]
fn list_project_media_caches_ffprobe_metadata() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };
    if find_ffprobe_bin().is_none() {
        return;
    }
    let base = temp_dir("meta_cache");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let app_data = base.join("appdata");
    let proj_dir = root.join("缓存项目");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let clip = proj_dir.join("cached_clip.mp4");
    let gen = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "color=c=navy:s=320x180:d=1.2", "-pix_fmt", "yuv420p",
        ])
        .arg(&clip)
        .output()
        .unwrap();
    assert!(gen.status.success());

    let first = handle_list_project_media(
        &root,
        &dl,
        &app_data,
        ListProjectMediaPayload {
            project: Some("缓存项目".to_string()),
        },
    );
    assert!(first.ok, "{}", first.message);
    let cache_file = app_data.join("media-meta-cache.json");
    assert!(cache_file.is_file());

    let media = first.data.unwrap()["media"].as_array().unwrap().clone();
    assert_eq!(media[0]["width"].as_u64(), Some(320));
    assert_eq!(media[0]["height"].as_u64(), Some(180));

    // 写入篡改后的缓存值以验证第二次命中缓存而不重新调用 ffprobe
    let mut cache_map: HashMap<String, MediaMetaCacheEntry> =
        serde_json::from_str(&fs::read_to_string(&cache_file).unwrap()).unwrap();
    let entry = cache_map.values_mut().next().unwrap();
    entry.duration_sec = Some(99.9);
    atomic_write_bytes(&cache_file, serde_json::to_string(&cache_map).unwrap().as_bytes())
        .unwrap();

    let second = handle_list_project_media(
        &root,
        &dl,
        &app_data,
        ListProjectMediaPayload {
            project: Some("缓存项目".to_string()),
        },
    );
    assert!(second.ok);
    let second_media = second.data.unwrap()["media"].as_array().unwrap().clone();
    assert_eq!(second_media[0]["durationSec"].as_f64(), Some(99.9));

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn compose_video_mixed_timebase_xfade_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };

    let base = temp_dir("ffmpeg_mixed_tb");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let app_data = base.join("appdata");
    let proj_dir = root.join("混帧测试");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let clip1 = proj_dir.join("tb1.mp4");
    let clip2 = proj_dir.join("tb2.mp4");

    let s1 = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=teal:s=320x240:d=1.4",
            "-r",
            "24",
            "-video_track_timescale",
            "15360",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip1)
        .output()
        .unwrap();
    assert!(s1.status.success());

    let s2 = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=orange:s=640x360:d=1.4",
            "-r",
            "30",
            "-video_track_timescale",
            "90000",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip2)
        .output()
        .unwrap();
    assert!(s2.status.success());

    let resp = handle_compose_project_video(
        &root,
        &dl,
        &app_data,
        ComposeVideoPayload {
            project: "混帧测试".to_string(),
            video_filenames: vec!["tb1.mp4".to_string(), "tb2.mp4".to_string()],
            voiceover_filename: None,
            audio_filename: None,
            crossfade_sec: Some(0.4),
            bgm_volume: None,
            transition: Some("slideleft".to_string()),
            aspect_ratio: Some("16:9".to_string()),
            subtitle_text: None,
            stream_progress: None,
            ..Default::default()
        },
    );
    assert!(resp.ok, "{}", resp.message);
    let data = resp.data.unwrap();
    let out_path = PathBuf::from(data["path"].as_str().unwrap());
    assert!(out_path.is_file());
    assert!(fs::metadata(&out_path).unwrap().len() > 1000);

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn base64_and_read_media_chunk_roundtrip() {
    use crate::util::encode_base64;

    assert_eq!(encode_base64(b""), "");
    assert_eq!(encode_base64(b"f"), "Zg==");
    assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");

    let base = temp_dir("audio_chunk");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj = root.join("音乐项目");
    fs::create_dir_all(&proj).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let payload_bytes = vec![0x41u8; 2500];
    fs::write(proj.join("track.mp3"), &payload_bytes).unwrap();

    let c1 = handle_read_media_chunk(
        &root,
        &dl,
        ReadMediaChunkPayload {
            project: Some("音乐项目".to_string()),
            filename: "track.mp3".to_string(),
            offset_bytes: Some(0),
            chunk_bytes: Some(1500),
        },
    );
    assert!(c1.ok, "{}", c1.message);
    let d1 = c1.data.unwrap();
    assert_eq!(d1["mimeType"], "audio/mpeg");
    assert_eq!(d1["chunkLength"], 1500);
    assert_eq!(d1["totalBytes"], 2500);
    assert_eq!(d1["done"], false);

    let c2 = handle_read_media_chunk(
        &root,
        &dl,
        ReadMediaChunkPayload {
            project: Some("音乐项目".to_string()),
            filename: "track.mp3".to_string(),
            offset_bytes: Some(1500),
            chunk_bytes: Some(1500),
        },
    );
    assert!(c2.ok, "{}", c2.message);
    let d2 = c2.data.unwrap();
    assert_eq!(d2["chunkLength"], 1000);
    assert_eq!(d2["done"], true);

    let non_audio = handle_read_media_chunk(
        &root,
        &dl,
        ReadMediaChunkPayload {
            project: Some("音乐项目".to_string()),
            filename: "clip.mp4".to_string(),
            offset_bytes: Some(0),
            chunk_bytes: Some(1024),
        },
    );
    assert!(!non_audio.ok);

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn ffmpeg_progress_parse_and_percent_clamp() {
    use crate::compose::{compute_progress_percent, parse_ffmpeg_progress_line};

    assert_eq!(parse_ffmpeg_progress_line("out_time_us=2500000\n"), Some(2.5));
    assert_eq!(parse_ffmpeg_progress_line("out_time=00:01:05.500000"), Some(65.5));
    assert_eq!(parse_ffmpeg_progress_line("bitrate=1200kbits/s"), None);
    assert_eq!(compute_progress_percent(2.5, 10.0), 25);
    assert_eq!(compute_progress_percent(12.0, 10.0), 99);
    assert_eq!(compute_progress_percent(1.0, 0.0), 0);
}

#[test]
fn process_audio_trim_and_fade_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };

    let base = temp_dir("audio_proc_e2e");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj = root.join("音乐工坊");
    fs::create_dir_all(&proj).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let src_wav = proj.join("raw_song.wav");
    let gen = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=4.0"])
        .arg(&src_wav)
        .output()
        .unwrap();
    assert!(gen.status.success());

    let res = handle_process_audio(
        &root,
        &dl,
        &base,
        ProcessAudioPayload {
            project: "音乐工坊".to_string(),
            filename: "raw_song.wav".to_string(),
            start_sec: Some(0.5),
            end_sec: Some(2.5),
            fade_in_sec: Some(0.3),
            fade_out_sec: Some(0.4),
            format: Some("wav".to_string()),
        },
    );
    assert!(res.ok, "{}", res.message);
    let data = res.data.unwrap();
    let out_path = PathBuf::from(data["path"].as_str().unwrap());
    assert!(out_path.is_file());
    if let Some(dur) = data["durationSec"].as_f64() {
        assert!(dur > 1.7 && dur < 2.3, "unexpected durationSec: {}", dur);
    }

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn streaming_compose_progress_and_cancel_cleanup() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };

    let base = temp_dir("stream_cancel");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj = root.join("流式测试");
    fs::create_dir_all(&proj).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let clip = proj.join("s1.mp4");
    let gen = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "color=c=cyan:s=320x240:d=2.0", "-pix_fmt", "yuv420p"])
        .arg(&clip)
        .output()
        .unwrap();
    assert!(gen.status.success());

    let mut progress_points: Vec<u8> = Vec::new();
    let mut no_cancel = || false;
    let mut capture = |pct: u8, _e: f64, _out: f64, _tot: f64| {
        progress_points.push(pct);
    };
    let ok_res = handle_compose_project_video_with_progress(
        &root,
        &dl,
        &base,
        ComposeVideoPayload {
            project: "流式测试".to_string(),
            video_filenames: vec!["s1.mp4".to_string()],
            voiceover_filename: None,
            audio_filename: None,
            crossfade_sec: Some(0.0),
            bgm_volume: None,
            transition: Some("none".to_string()),
            aspect_ratio: Some("original".to_string()),
            subtitle_text: None,
            stream_progress: Some(true),
            ..Default::default()
        },
        Some(&mut no_cancel),
        Some(&mut capture),
    );
    assert!(ok_res.ok, "{}", ok_res.message);
    assert!(!progress_points.is_empty());

    let mut immediate_cancel = || true;
    let cancel_res = handle_compose_project_video_with_progress(
        &root,
        &dl,
        &base,
        ComposeVideoPayload {
            project: "流式测试".to_string(),
            video_filenames: vec!["s1.mp4".to_string()],
            voiceover_filename: None,
            audio_filename: None,
            crossfade_sec: Some(0.0),
            bgm_volume: None,
            transition: Some("none".to_string()),
            aspect_ratio: Some("original".to_string()),
            subtitle_text: None,
            stream_progress: Some(true),
            ..Default::default()
        },
        Some(&mut immediate_cancel),
        None,
    );
    assert!(!cancel_res.ok);
    assert!(cancel_res.message.contains("取消"));

    let leftover_tmp: Vec<String> = fs::read_dir(&proj)
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.ends_with(".tmp"))
        .collect();
    assert!(leftover_tmp.is_empty());

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn download_sync_rejects_files_outside_downloads_and_workspace() {
    let home = temp_dir("sync_scope");
    let archive = home.join("GoogleAIWorkspaceArchive");
    let cases = [
        ("Downloads/a.mp4", true),
        ("Downloads/GoogleAIWorkspace/短片A/b.mp4", true),
        ("CustomDownloads/GoogleAIWorkspace/短片A/c.mp4", true),
        ("GoogleAIWorkspaceArchive/短片A/d.mp4", true),
        ("Pictures/family.jpg", false),
        ("Music/GoogleAIWorkspace.mp3", false),
    ];
    for (rel, expected) in cases {
        let path = home.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, b"x").unwrap();
        assert_eq!(
            crate::media::is_allowed_download_source(&path, &home, &archive),
            expected,
            "{rel}"
        );
    }

    let denied = crate::media::handle_sync_download_media(
        &archive,
        &home,
        &home,
        SyncMediaFilePayload {
            source_path: home.join("Pictures/family.jpg").display().to_string(),
            project: Some("短片A".to_string()),
            move_file: Some(true),
        },
    );
    assert!(!denied.ok);
    assert!(home.join("Pictures/family.jpg").is_file());
    let _ = fs::remove_dir_all(&home);
}

#[test]
fn compose_timeout_scales_with_output_duration_and_is_capped() {
    use crate::compose::compose_timeout;
    assert_eq!(compose_timeout(0.0), Duration::from_secs(600));
    assert_eq!(compose_timeout(f64::NAN), Duration::from_secs(600));
    assert_eq!(compose_timeout(120.0), Duration::from_secs(1800));
    assert_eq!(compose_timeout(1.0e12), Duration::from_secs(4 * 60 * 60));
}

#[test]
fn drive_running_cache_is_reused_until_expired() {
    let app_data = temp_dir("drive_cache");
    assert_eq!(crate::util::read_cached_drive_running(&app_data), None);
    let fresh = crate::util::refresh_google_drive_running(&app_data);
    assert_eq!(crate::util::read_cached_drive_running(&app_data), Some(fresh));
    atomic_write_bytes(
        &app_data.join("drive-running-cache.json"),
        br#"{"running":true,"checked_at_ms":1}"#,
    )
    .unwrap();
    assert_eq!(crate::util::read_cached_drive_running(&app_data), None);
    let _ = fs::remove_dir_all(&app_data);
}

#[test]
fn compose_subtitles_survive_special_characters_in_path_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };
    let filters = Command::new(&ffmpeg)
        .args(["-hide_banner", "-filters"])
        .output()
        .unwrap();
    if !String::from_utf8_lossy(&filters.stdout).contains(" subtitles ") {
        return;
    }

    let base = temp_dir("srt_quote_e2e");
    let root = base.join("O'Brien's [a], b; c=d %e");
    let dl = base.join("downloads");
    let proj_dir = root.join("字幕测试");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();
    let clip = proj_dir.join("shot.mp4");
    let generated = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=1.5", "-pix_fmt", "yuv420p",
        ])
        .arg(&clip)
        .output()
        .unwrap();
    assert!(generated.status.success());

    let resp = handle_compose_project_video(
        &root,
        &dl,
        &base,
        ComposeVideoPayload {
            project: "字幕测试".to_string(),
            video_filenames: vec!["shot.mp4".to_string()],
            voiceover_filename: None,
            audio_filename: None,
            crossfade_sec: None,
            bgm_volume: None,
            transition: None,
            aspect_ratio: None,
            subtitle_text: Some("第一句\n第二句".to_string()),
            stream_progress: None,
            ..Default::default()
        },
    );
    assert!(resp.ok, "{}", resp.message);
    let _ = fs::remove_dir_all(&base);
}

fn exported_source_line(root: &Path, prefix: &str) -> String {
    let raw = fs::read_to_string(root.join("GoogleAIWorkspace_Composer.ipynb")).unwrap();
    let notebook: serde_json::Value = serde_json::from_str(&raw).unwrap();
    notebook["cells"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|cell| cell["source"].as_array().unwrap())
        .filter_map(|line| line.as_str())
        .find(|line| line.starts_with(prefix))
        .unwrap_or_else(|| panic!("笔记本里没有 {prefix}"))
        .trim_end()
        .to_string()
}

fn exported_plan(root: &Path) -> serde_json::Value {
    let line = exported_source_line(root, "WORKBENCH_PLAN_JSON = ");
    let literal = &line["WORKBENCH_PLAN_JSON = ".len()..line.rfind("  #").unwrap()];
    let text: String = serde_json::from_str(literal).unwrap();
    serde_json::from_str(&text).unwrap()
}

#[test]
fn colab_notebook_carries_the_workbench_plan_with_drive_filenames() {
    let drive = temp_dir("plan_drive");
    let downloads = temp_dir("plan_downloads");
    fs::create_dir_all(drive.join("甲")).unwrap();
    fs::create_dir_all(downloads.join("甲")).unwrap();
    // 云盘里已有同名但内容不同的文件，补传会追加 -1
    fs::write(drive.join("甲/b.mp4"), b"b").unwrap();
    fs::write(downloads.join("甲/shot…_a.mp4"), b"video-a").unwrap();
    fs::write(downloads.join("甲/voice\"q.wav"), b"voice").unwrap();
    fs::write(drive.join("甲/bgm.mp3"), b"bgm").unwrap();
    let payload: ExportColabPayload = serde_json::from_value(serde_json::json!({
        "project": "甲",
        "timeZone": "America/Los_Angeles",
        "plan": {
            "videoFilenames": ["b.mp4", "shot…_a.mp4", "gone.mp4"],
            "audioFilename": "bgm.mp3",
            "voiceoverFilename": "voice\"q.wav",
            "crossfadeSec": 0.4,
            "bgmVolume": 9.0,
            "transition": "dissolve",
            "aspectRatio": "9:16",
            "subtitleText": "字幕"
        }
    }))
    .unwrap();

    let resp = handle_export_colab_notebook(&temp_dir("colab_app"), &drive, DriveState::Ready, std::slice::from_ref(&downloads), payload);
    assert!(resp.ok, "{}", resp.message);
    assert!(resp.message.contains("合成 3 段视频"), "{}", resp.message);
    assert!(resp.message.contains("1 个素材未能在云盘中找到"), "{}", resp.message);
    assert!(resp.message.contains("字幕会一并烧录"), "{}", resp.message);
    assert_eq!(resp.data.unwrap()["planApplied"], true);

    let plan = exported_plan(&drive);
    assert_eq!(
        plan["videos"],
        serde_json::json!(["b.mp4", "shot__a.mp4", "gone.mp4"])
    );
    assert_eq!(plan["bgm"], "bgm.mp3");
    let voice = plan["voiceover"].as_str().unwrap();
    assert!(drive.join("甲").join(voice).is_file(), "{voice}");
    for (prefix, expected) in [
        ("PROJECT_NAME = ", "PROJECT_NAME = \"甲\"  #@param {type:\"string\"}"),
        ("CROSSFADE_SEC = ", "CROSSFADE_SEC = 0.4  #@param {type:\"number\"}"),
        ("BGM_VOLUME = ", "BGM_VOLUME = 1.5  #@param {type:\"number\"}"),
    ] {
        assert_eq!(exported_source_line(&drive, prefix), expected);
    }
    assert!(exported_source_line(&drive, "TRANSITION = ").starts_with("TRANSITION = \"dissolve\"  #@param ["));
    assert!(exported_source_line(&drive, "ASPECT_RATIO = ").starts_with("ASPECT_RATIO = \"9:16\"  #@param ["));
    assert!(exported_source_line(&drive, "TIME_ZONE = ").starts_with("TIME_ZONE = \"America/Los_Angeles\"  #"));

    for dir in [drive, downloads] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn colab_notebook_keeps_an_empty_selection_and_rejects_odd_settings() {
    let root = temp_dir("plan_empty");
    let payload: ExportColabPayload = serde_json::from_value(serde_json::json!({
        "project": "甲",
        "timeZone": "UTC\"; import os",
        "plan": { "videoFilenames": [], "transition": "x\"]", "aspectRatio": "4:3" }
    }))
    .unwrap();

    let resp = handle_export_colab_notebook(&temp_dir("colab_app"), &root, DriveState::Disabled, &[], payload);
    assert!(resp.ok, "{}", resp.message);
    assert!(resp.message.contains("没有选中任何视频"), "{}", resp.message);
    let plan = exported_plan(&root);
    assert_eq!(plan["videos"], serde_json::json!([]));
    assert!(plan["bgm"].is_null());
    assert!(exported_source_line(&root, "TIME_ZONE = ").starts_with("TIME_ZONE = \"\"  #"));
    assert!(exported_source_line(&root, "TRANSITION = ").starts_with("TRANSITION = \"fade\"  #"));
    assert!(exported_source_line(&root, "ASPECT_RATIO = ").starts_with("ASPECT_RATIO = \"original\"  #"));

    // 没有计划时保留模板默认值，笔记本回到合成目录内全部视频
    let resp = handle_export_colab_notebook(&temp_dir("colab_app"), &root, DriveState::Disabled, &[], ExportColabPayload::default());
    assert_eq!(resp.data.unwrap()["planApplied"], false);
    assert!(exported_source_line(&root, "WORKBENCH_PLAN_JSON = ").starts_with("WORKBENCH_PLAN_JSON = \"\"  #"));
    let _ = fs::remove_dir_all(root);
}

fn read_plan_file(project_dir: &std::path::Path) -> serde_json::Value {
    serde_json::from_str(&fs::read_to_string(project_dir.join(PLAN_FILENAME)).unwrap()).unwrap()
}

fn save_plan_payload(videos: &[&str], subtitle: &str) -> crate::protocol::SaveColabPlanPayload {
    serde_json::from_value(serde_json::json!({
        "project": "甲",
        "plan": { "videoFilenames": videos, "transition": "fade", "subtitleText": subtitle }
    }))
    .unwrap()
}

#[test]
fn colab_plan_file_follows_the_workbench_after_export() {
    let drive = temp_dir("planfile_drive");
    let downloads = temp_dir("planfile_downloads");
    let app = temp_dir("planfile_app");
    fs::create_dir_all(drive.join("甲")).unwrap();
    fs::create_dir_all(downloads.join("甲")).unwrap();
    fs::write(drive.join("甲/a.mp4"), b"a").unwrap();
    let roots = [downloads.clone()];
    let save = |videos: &[&str], subtitle: &str| {
        handle_save_colab_plan(&drive, DriveState::Ready, &roots, save_plan_payload(videos, subtitle))
    };

    // 还没导出过笔记本时不往项目目录里写东西
    assert_eq!(save(&["a.mp4"], "").data.unwrap()["saved"], false);
    assert!(!drive.join("甲").join(PLAN_FILENAME).exists());

    let export: ExportColabPayload = serde_json::from_value(serde_json::json!({
        "project": "甲",
        "plan": { "videoFilenames": ["a.mp4"], "transition": "fade" }
    }))
    .unwrap();
    let resp = handle_export_colab_notebook(&app, &drive, DriveState::Ready, &roots, export);
    assert!(resp.ok, "{}", resp.message);
    assert_eq!(resp.data.unwrap()["planSaved"], true);
    let exported = read_plan_file(&drive.join("甲"));
    assert_eq!(exported, exported_plan(&drive));
    assert_eq!(exported["project"], "甲");

    std::thread::sleep(Duration::from_millis(5));
    assert_eq!(save(&["a.mp4"], "").data.unwrap()["saved"], true);
    assert_eq!(read_plan_file(&drive.join("甲"))["updatedAt"], exported["updatedAt"]);

    // 只在本机的新素材先补传，计划里写云盘文件名
    fs::write(downloads.join("甲/new…clip.mp4"), b"new").unwrap();
    let saved = save(&["new…clip.mp4", "a.mp4"], " 第一句 ").data.unwrap();
    assert_eq!(saved["unresolved"], 0);
    let changed = read_plan_file(&drive.join("甲"));
    assert_eq!(changed["videos"], serde_json::json!(["new_clip.mp4", "a.mp4"]));
    assert_eq!(changed["subtitleText"], "第一句");
    assert!(changed["updatedAt"].as_u64() > exported["updatedAt"].as_u64());

    let offline = handle_save_colab_plan(&drive, DriveState::Unavailable, &roots, save_plan_payload(&[], ""));
    assert_eq!(offline.data.unwrap()["saved"], false);
    assert_eq!(read_plan_file(&drive.join("甲")), changed);

    let bare = ExportColabPayload { project: Some("甲".into()), ..Default::default() };
    assert!(handle_export_colab_notebook(&app, &drive, DriveState::Ready, &roots, bare).ok);
    assert!(!drive.join("甲").join(PLAN_FILENAME).exists());

    for dir in [drive, downloads, app] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn colab_status_lists_synced_outputs_newest_first() {
    let drive = temp_dir("status_drive");
    let app = temp_dir("status_app");
    fs::create_dir_all(drive.join("甲")).unwrap();
    for (name, body) in [
        ("colab_final_old.mp4", "1"),
        ("colab_subtitled_new.mp4", "22"),
        ("colab_final_empty.mp4", ""),
        ("colab_final_writing.mp4.part", "3"),
        ("final-local.mp4", "4"),
    ] {
        fs::write(drive.join("甲").join(name), body).unwrap();
    }
    fs::OpenOptions::new()
        .write(true)
        .open(drive.join("甲/colab_final_old.mp4"))
        .unwrap()
        .set_modified(std::time::SystemTime::now() - Duration::from_secs(3600))
        .unwrap();
    let query = || serde_json::from_value(serde_json::json!({ "project": "甲" })).unwrap();

    let data = handle_get_colab_status(&app, &drive, DriveState::Ready, query())
        .data
        .unwrap();
    let names: Vec<&str> = data["outputs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["filename"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["colab_subtitled_new.mp4", "colab_final_old.mp4"]);
    assert!(data.get("notebookUrl").is_none());

    let offline = handle_get_colab_status(&app, &drive, DriveState::Unavailable, query())
        .data
        .unwrap();
    assert_eq!(offline["driveReady"], false);
    assert_eq!(offline["outputs"], serde_json::json!([]));

    for dir in [drive, app] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[cfg(target_os = "macos")]
#[test]
fn colab_export_links_straight_to_the_synced_notebook() {
    use crate::colab::DRIVE_ITEM_ID_XATTR;
    use std::os::unix::fs::MetadataExt;

    let drive = temp_dir("link_drive");
    let app = temp_dir("link_app");
    let notebook = drive.join("GoogleAIWorkspace_Composer.ipynb");
    let export = || {
        handle_export_colab_notebook(&app, &drive, DriveState::Ready, &[], ExportColabPayload::default())
            .data
            .unwrap()
    };
    let xattr = |args: &[&str]| {
        assert!(Command::new("/usr/bin/xattr")
            .args(args)
            .arg(&notebook)
            .status()
            .unwrap()
            .success());
    };
    let id = "1AbCdEfGhIjKlMnOpQrStUvWxYz_0123";
    let url = format!("https://colab.research.google.com/drive/{id}");

    assert!(export().get("notebookUrl").is_none());
    xattr(&["-w", DRIVE_ITEM_ID_XATTR, id]);
    let inode = fs::metadata(&notebook).unwrap().ino();
    assert_eq!(export()["notebookUrl"], url.as_str());
    assert_eq!(fs::metadata(&notebook).unwrap().ino(), inode, "必须原地覆盖");

    // 属性丢失后沿用记下的 ID
    xattr(&["-d", DRIVE_ITEM_ID_XATTR]);
    assert_eq!(export()["notebookUrl"], url.as_str());
    assert_eq!(fs::metadata(&notebook).unwrap().ino(), inode);

    // 既没有属性也没记录、且早已超过同步时间：重建一次，让云盘重新分配
    fs::remove_dir_all(&app).unwrap();
    fs::hard_link(&notebook, drive.join("keep-inode")).unwrap();
    fs::OpenOptions::new()
        .write(true)
        .open(&notebook)
        .unwrap()
        .set_modified(std::time::SystemTime::now() - Duration::from_secs(600))
        .unwrap();
    assert!(export().get("notebookUrl").is_none());
    assert_ne!(fs::metadata(&notebook).unwrap().ino(), inode);

    let _ = fs::remove_dir_all(drive);
    let _ = fs::remove_dir_all(app);
}

#[test]
fn doctor_sanitize_masks_paths_tokens_cookies_and_emails() {
    let raw = "/Users/demo/Library/Application Support/test Bearer ya29.secret_token_999\nCookie: SID=abc123; raw=xyz\nAIzaSyDemoKey1234567890 ?access_token=xyz123 alice@example.com C:\\Users\\Bob\\Downloads\\file.mp4";
    let cleaned = crate::doctor::sanitize_diagnostic_text(raw, Some("/Users/demo"));
    assert!(!cleaned.contains("demo"));
    assert!(!cleaned.contains("Bob"));
    assert!(!cleaned.contains("ya29.secret_token_999"));
    assert!(!cleaned.contains("SID=abc123"));
    assert!(!cleaned.contains("AIzaSyDemoKey1234567890"));
    assert!(!cleaned.contains("xyz123"));
    assert!(!cleaned.contains("alice@example.com"));
    assert!(cleaned.contains("~/Library"));
    assert!(cleaned.contains("***@example.com"));
    assert!(cleaned.contains("C:\\Users\\~"));
}

#[test]
fn doctor_report_checks_manifest_logs_and_redacts_output() {
    let root = temp_dir("doctor");
    let app_data = root.join("app-data");
    let logs_dir = app_data.join("logs");
    let archive = root.join("archive");
    let home = root.join("Users/alice");
    let manifest = home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts/ai.workspace.native_host.json");
    fs::create_dir_all(&logs_dir).unwrap();
    fs::create_dir_all(&archive).unwrap();
    fs::create_dir_all(manifest.parent().unwrap()).unwrap();

    fs::write(
        &manifest,
        r#"{"name":"ai.workspace.native_host","path":"/tmp/definitely-missing-native-host-bin"}"#,
    )
    .unwrap();
    fs::write(
        logs_dir.join("native_host.log"),
        "info: start at /Users/alice/test\nCookie: secret=123\n",
    )
    .unwrap();

    let report = crate::doctor::build_doctor_report_in(
        &app_data,
        &archive,
        &home,
        Some(&manifest),
        None,
    );

    assert!(report.summary.error_count >= 1);
    assert!(report
        .checks
        .iter()
        .any(|c| c.id == "native_host_manifest" && c.status == "error"));
    assert!(!report.markdown_report.contains("/Users/alice"));
    assert!(!report.markdown_report.contains("secret=123"));
    assert_eq!(report.recent_logs.len(), 2);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn storyboard_inbox_push_and_pull_roundtrip_clears_queue() {
    let root = temp_dir("inbox");
    fs::create_dir_all(&root).unwrap();

    let empty_err = crate::inbox::push_storyboard_inbox(
        &root,
        "Demo",
        "append",
        vec![crate::inbox::StoryboardInboxItem {
            text: "   ".to_string(),
            kind: None,
            repeat_count: None,
        }],
        None,
    );
    assert!(empty_err.is_err());

    let pushed = crate::inbox::push_storyboard_inbox(
        &root,
        "Demo Project",
        "append",
        vec![
            crate::inbox::StoryboardInboxItem {
                text: "镜头1：霓虹雨夜开场".to_string(),
                kind: None,
                repeat_count: Some(3),
            },
            crate::inbox::StoryboardInboxItem {
                text: "合成器赛博配乐".to_string(),
                kind: Some("music".to_string()),
                repeat_count: None,
            },
        ],
        Some("mcp".to_string()),
    )
    .unwrap();
    assert_eq!(pushed.items.len(), 2);
    assert_eq!(pushed.items[0].repeat_count, Some(3));
    assert_eq!(pushed.items[1].kind.as_deref(), Some("music"));

    let pulled = crate::inbox::pull_storyboard_inbox(&root).unwrap();
    assert_eq!(pulled.len(), 1);
    assert_eq!(pulled[0].project, "Demo Project");
    assert_eq!(pulled[0].items.len(), 2);

    let second_pull = crate::inbox::pull_storyboard_inbox(&root).unwrap();
    assert!(second_pull.is_empty());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn mcp_server_handles_initialize_list_push_and_doctor() {
    let root = temp_dir("mcp");
    let app_data = root.join("app");
    let archive = root.join("archive");
    fs::create_dir_all(&app_data).unwrap();
    fs::create_dir_all(&archive).unwrap();

    let init_resp = crate::mcp::handle_mcp_request_line(
        r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}"#,
        &app_data,
        &archive,
    )
    .unwrap();
    let init_json: serde_json::Value = serde_json::from_str(&init_resp).unwrap();
    assert_eq!(init_json["result"]["serverInfo"]["name"], "google-ai-workspace");

    // Notification must not produce any response line
    assert!(crate::mcp::handle_mcp_request_line(
        r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
        &app_data,
        &archive,
    )
    .is_none());

    let list_resp = crate::mcp::handle_mcp_request_line(
        r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#,
        &app_data,
        &archive,
    )
    .unwrap();
    let list_json: serde_json::Value = serde_json::from_str(&list_resp).unwrap();
    assert_eq!(list_json["result"]["tools"].as_array().unwrap().len(), 10);

    let push_resp = crate::mcp::handle_mcp_request_line(
        r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"workspace_push_storyboard","arguments":{"project":"MCPFilm","mode":"replace","items":[{"text":"第一幕广角推镜","repeatCount":3},{"text":"环境电子配乐","kind":"music"}]}}}"#,
        &app_data,
        &archive,
    )
    .unwrap();
    let push_json: serde_json::Value = serde_json::from_str(&push_resp).unwrap();
    assert!(push_json.get("error").is_none(), "unexpected error: {:?}", push_json);

    let batches = crate::inbox::pull_storyboard_inbox(&app_data).unwrap();
    assert_eq!(batches.len(), 1);
    assert_eq!(batches[0].mode, "replace");
    assert_eq!(batches[0].items.len(), 2);
    assert_eq!(batches[0].items[0].repeat_count, Some(3));

    let doc_resp = crate::mcp::handle_mcp_request_line(
        r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"workspace_doctor","arguments":{"format":"json"}}}"#,
        &app_data,
        &archive,
    )
    .unwrap();
    let doc_json: serde_json::Value = serde_json::from_str(&doc_resp).unwrap();
    assert!(doc_json.get("error").is_none());
    let text = doc_json["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("checks"));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn generate_contact_sheet_real_ffmpeg_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };

    let base = temp_dir("contact_sheet");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj_dir = root.join("接触表测试");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let clip = proj_dir.join("sample.mp4");
    let gen = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc=size=320x240:rate=24:duration=2.4",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip)
        .output()
        .unwrap();
    assert!(gen.status.success());

    let res = crate::compose::handle_generate_contact_sheet(
        &root,
        &dl,
        &base,
        crate::protocol::GenerateContactSheetPayload {
            project: "接触表测试".to_string(),
            filename: "sample.mp4".to_string(),
            cols: Some(4),
            rows: Some(3),
            thumb_width: Some(160),
        },
    );
    assert!(res.ok, "{}", res.message);
    let data = res.data.unwrap();
    assert_eq!(data["cols"], 4);
    assert_eq!(data["rows"], 3);
    assert_eq!(data["mimeType"], "image/jpeg");
    assert_eq!(data["frameTimestamps"].as_array().unwrap().len(), 12);
    assert!(!data["base64"].as_str().unwrap().is_empty());
    let saved = PathBuf::from(data["savedPath"].as_str().unwrap());
    assert!(saved.is_file());
    let raw = fs::read(&saved).unwrap();
    assert_eq!(&raw[0..2], &[0xFF, 0xD8]); // JPEG SOI

    // Also test workspace_inspect_clip_frames via MCP
    let mcp_resp = crate::mcp::handle_mcp_request_line(
        r#"{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"workspace_inspect_clip_frames","arguments":{"project":"接触表测试","filename":"sample.mp4","cols":3,"rows":3}}}"#,
        &base,
        &root,
    )
    .unwrap();
    let mcp_json: serde_json::Value = serde_json::from_str(&mcp_resp).unwrap();
    assert_eq!(mcp_json["result"]["isError"], false);
    let content = mcp_json["result"]["content"].as_array().unwrap();
    assert_eq!(content.len(), 2);
    assert_eq!(content[1]["type"], "image");
    assert_eq!(content[1]["mimeType"], "image/jpeg");

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn compose_video_trim_mute_and_bgm_ducking_end_to_end() {
    let Some(ffmpeg) = find_ffmpeg_bin() else {
        return;
    };
    let ffprobe = find_ffprobe_bin();

    let base = temp_dir("trim_mute_duck");
    let root = base.join("archive");
    let dl = base.join("downloads");
    let proj_dir = root.join("精准剪辑");
    fs::create_dir_all(&proj_dir).unwrap();
    fs::create_dir_all(&dl).unwrap();

    let clip1 = proj_dir.join("c1.mp4");
    let clip2 = proj_dir.join("c2.mp4");
    let bgm = proj_dir.join("bgm.wav");

    let s1 = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=320x240:d=2.4",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=2.4",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip1)
        .output()
        .unwrap();
    assert!(s1.status.success());

    let s2 = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=green:s=320x240:d=2.0",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=660:duration=2.0",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(&clip2)
        .output()
        .unwrap();
    assert!(s2.status.success());

    let sb = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=4.0"])
        .arg(&bgm)
        .output()
        .unwrap();
    assert!(sb.status.success());

    let mut trims = HashMap::new();
    trims.insert(
        "c1.mp4".to_string(),
        crate::protocol::ClipTrimRange {
            start_sec: Some(0.4),
            end_sec: Some(1.4),
        },
    );
    trims.insert(
        "c2.mp4".to_string(),
        crate::protocol::ClipTrimRange {
            start_sec: Some(0.0),
            end_sec: Some(1.0),
        },
    );

    let resp = handle_compose_project_video(
        &root,
        &dl,
        &base,
        ComposeVideoPayload {
            project: "精准剪辑".to_string(),
            video_filenames: vec!["c1.mp4".to_string(), "c2.mp4".to_string()],
            voiceover_filename: None,
            audio_filename: Some("bgm.wav".to_string()),
            crossfade_sec: Some(0.0),
            bgm_volume: Some(0.5),
            transition: Some("none".to_string()),
            aspect_ratio: Some("9:16".to_string()),
            subtitle_text: None,
            clip_trims: trims,
            muted_videos: vec!["c2.mp4".to_string()],
            duck_bgm: Some(true),
            stream_progress: None,
        },
    );
    assert!(resp.ok, "{}", resp.message);
    let data = resp.data.unwrap();
    let out_path = PathBuf::from(data["path"].as_str().unwrap());
    assert!(out_path.is_file());
    if let Some(meta) = probe_video_meta_opt(ffprobe.as_deref(), &out_path) {
        // 两个裁剪为 1.0s 的片段硬切拼接 -> 总长约 2.0s（而非未裁剪的 4.4s）
        assert!(meta.duration > 1.7 && meta.duration < 2.3, "trimmed dur: {}", meta.duration);
        assert!(meta.has_audio);
    }

    let _ = fs::remove_dir_all(&base);
}
