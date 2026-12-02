use serde_json::Value;
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Arc, Barrier};
use std::time::UNIX_EPOCH;

fn temp_dir(label: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!("gaw-nh-int-{}-{}", label, nanos))
}

fn write_framed(w: &mut impl Write, payload: &Value) {
    let json = serde_json::to_string(payload).unwrap();
    let len = (json.len() as u32).to_le_bytes();
    w.write_all(&len).unwrap();
    w.write_all(json.as_bytes()).unwrap();
    w.flush().unwrap();
}

fn read_framed(r: &mut impl Read) -> Option<Value> {
    let mut len_buf = [0u8; 4];
    match r.read_exact(&mut len_buf) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return None,
        Err(e) => panic!("failed reading framed length: {}", e),
    }
    let len = u32::from_le_bytes(len_buf) as usize;
    let mut msg_buf = vec![0u8; len];
    r.read_exact(&mut msg_buf).unwrap();
    Some(serde_json::from_slice(&msg_buf).unwrap())
}

fn run_sync_worker(
    bin: PathBuf,
    app_data_root: PathBuf,
    profile_id: &str,
    rounds: usize,
    barrier: Arc<Barrier>,
) -> Vec<Value> {
    barrier.wait();
    let mut child = Command::new(bin)
        .env("GAW_APP_DATA_ROOT", &app_data_root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("failed to spawn native_host");

    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = child.stdout.take().unwrap();

    for step in 1..=rounds {
        let req = serde_json::json!({
            "action": "SYNC_QUOTA_SNAPSHOT",
            "payload": {
                "profile_id": profile_id,
                "quotas": {
                    "flow": {
                        "text": format!("{}-step-{}", profile_id, step),
                        "updatedAt": step,
                        "status": "ok"
                    }
                }
            }
        });
        write_framed(&mut stdin, &req);
    }
    drop(stdin);

    let mut responses = Vec::new();
    while let Some(resp) = read_framed(&mut stdout) {
        responses.push(resp);
    }
    let status = child.wait().unwrap();
    assert!(status.success(), "native_host exited with {:?}", status);
    responses
}

#[test]
fn two_concurrent_processes_never_lose_profile_snapshots() {
    let bin = PathBuf::from(env!("CARGO_BIN_EXE_native_host"));
    let app_data = temp_dir("concurrent");
    fs::create_dir_all(&app_data).unwrap();

    let barrier = Arc::new(Barrier::new(2));
    let bin_a = bin.clone();
    let app_a = app_data.clone();
    let b_a = Arc::clone(&barrier);
    let h_a = std::thread::spawn(move || run_sync_worker(bin_a, app_a, "default-pro", 8, b_a));

    let bin_b = bin.clone();
    let app_b = app_data.clone();
    let b_b = Arc::clone(&barrier);
    let h_b = std::thread::spawn(move || run_sync_worker(bin_b, app_b, "profile-2", 8, b_b));

    let res_a = h_a.join().unwrap();
    let res_b = h_b.join().unwrap();
    assert_eq!(res_a.len(), 8);
    assert_eq!(res_b.len(), 8);
    assert!(res_a.iter().all(|r| r["ok"] == Value::Bool(true)));
    assert!(res_b.iter().all(|r| r["ok"] == Value::Bool(true)));

    let snap_a: Value = serde_json::from_str(
        &fs::read_to_string(app_data.join("quota-snapshots/default-pro.json")).unwrap(),
    )
    .unwrap();
    let snap_b: Value = serde_json::from_str(
        &fs::read_to_string(app_data.join("quota-snapshots/profile-2.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(snap_a["profileId"], "default-pro");
    assert_eq!(snap_a["quotas"]["flow"]["text"], "default-pro-step-8");
    assert_eq!(snap_b["profileId"], "profile-2");
    assert_eq!(snap_b["quotas"]["flow"]["text"], "profile-2-step-8");

    // 额外验证未提供 profile_id 且无匹配父进程时拒绝写入且不产生 default-chrome.json
    let mut unknown_child = Command::new(&bin)
        .env("GAW_APP_DATA_ROOT", &app_data)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    {
        let mut stdin = unknown_child.stdin.take().unwrap();
        write_framed(
            &mut stdin,
            &serde_json::json!({
                "action": "SYNC_QUOTA_SNAPSHOT",
                "payload": { "quotas": { "flow": { "text": "999", "updatedAt": 1, "status": "ok" } } }
            }),
        );
    }
    let mut stdout = unknown_child.stdout.take().unwrap();
    let unknown_resp = read_framed(&mut stdout).unwrap();
    assert!(unknown_child.wait().unwrap().success());
    assert_eq!(unknown_resp["ok"], Value::Bool(false));
    assert_eq!(unknown_resp["data"]["code"], "UNKNOWN_PROFILE");
    assert!(!app_data.join("quota-snapshots/default-chrome.json").exists());

    let _ = fs::remove_dir_all(&app_data);
}
