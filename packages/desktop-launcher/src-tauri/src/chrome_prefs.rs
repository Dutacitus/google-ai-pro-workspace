use crate::models::AUTO_DOWNLOAD_ORIGINS;
use crate::storage::{atomic_write_bytes, is_valid_extension_id};
use std::fs;
use std::path::Path;

fn ensure_object_field<'a>(
    map: &'a mut serde_json::Map<String, serde_json::Value>,
    key: &str,
) -> Option<&'a mut serde_json::Map<String, serde_json::Value>> {
    if !map.contains_key(key) {
        map.insert(key.to_string(), serde_json::Value::Object(serde_json::Map::new()));
    }
    map.get_mut(key).and_then(|v| v.as_object_mut())
}

pub(crate) fn ensure_profile_allow_multi_downloads(data_dir: &Path) -> Result<bool, String> {
    let pref_path = data_dir.join("Default").join("Preferences");
    if !pref_path.is_file() {
        return Ok(false);
    }

    let raw = fs::read_to_string(&pref_path).map_err(|e| e.to_string())?;
    let mut root: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    let Some(root_obj) = root.as_object_mut() else {
        return Ok(false);
    };

    let Some(profile_obj) = ensure_object_field(root_obj, "profile") else {
        return Ok(false);
    };
    let Some(cs_obj) = ensure_object_field(profile_obj, "content_settings") else {
        return Ok(false);
    };
    let Some(exc_obj) = ensure_object_field(cs_obj, "exceptions") else {
        return Ok(false);
    };
    let Some(ad_obj) = ensure_object_field(exc_obj, "automatic_downloads") else {
        return Ok(false);
    };

    let mut changed = false;
    for origin in AUTO_DOWNLOAD_ORIGINS {
        let already_allowed = ad_obj
            .get(*origin)
            .and_then(|v| v.get("setting"))
            .and_then(|s| s.as_i64())
            == Some(1);
        if !already_allowed {
            if let Some(existing) = ad_obj.get_mut(*origin).and_then(|v| v.as_object_mut()) {
                existing.insert("setting".to_string(), serde_json::json!(1));
            } else {
                ad_obj.insert((*origin).to_string(), serde_json::json!({ "setting": 1 }));
            }
            changed = true;
        }
    }

    if changed {
        let json = serde_json::to_string(&root).map_err(|e| e.to_string())?;
        atomic_write_bytes(&pref_path, json.as_bytes())?;
    }

    Ok(changed)
}

pub(crate) fn is_multi_downloads_allowed_in_profile(data_dir: &Path) -> bool {
    let pref_path = data_dir.join("Default").join("Preferences");
    let Ok(raw) = fs::read_to_string(pref_path) else {
        return false;
    };
    let Ok(root) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return false;
    };
    root.get("profile")
        .and_then(|v| v.get("content_settings"))
        .and_then(|v| v.get("exceptions"))
        .and_then(|v| v.get("automatic_downloads"))
        .and_then(|v| v.get("https://flow.google.com:443,*"))
        .and_then(|v| v.get("setting"))
        .and_then(|v| v.as_i64())
        == Some(1)
}

pub(crate) fn read_profile_extension_entry(
    data_dir: &Path,
    extension_id: &str,
) -> Option<serde_json::Value> {
    let ext_id = extension_id.trim();
    if !is_valid_extension_id(ext_id) {
        return None;
    }
    let default_dir = data_dir.join("Default");
    for filename in ["Secure Preferences", "Preferences"] {
        let path = default_dir.join(filename);
        let Ok(raw) = fs::read_to_string(path) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        if let Some(entry) = val
            .get("extensions")
            .and_then(|v| v.get("settings"))
            .and_then(|v| v.get(ext_id))
        {
            return Some(entry.clone());
        }
    }
    None
}

pub(crate) fn is_extension_installed_in_profile(data_dir: &Path, extension_id: &str) -> bool {
    read_profile_extension_entry(data_dir, extension_id).is_some()
}

pub(crate) fn read_profile_extension_path(data_dir: &Path, extension_id: &str) -> Option<String> {
    read_profile_extension_entry(data_dir, extension_id)?
        .get("path")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub(crate) fn read_extension_version_label(ext_dir: &Path) -> Option<String> {
    let manifest_path = ext_dir.join("manifest.json");
    let raw = fs::read_to_string(manifest_path).ok()?;
    let val = serde_json::from_str::<serde_json::Value>(&raw).ok()?;
    val.get("version_name")
        .or_else(|| val.get("version"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub(crate) fn resolve_launch_urls(
    target_tool: Option<&str>,
    open_all_default: bool,
) -> Vec<&'static str> {
    let normalized = target_tool.map(str::trim).filter(|s| !s.is_empty());
    match normalized {
        Some("gemini") => vec!["https://gemini.google.com/app"],
        Some("notebooklm") => vec!["https://notebook.google.com/"],
        Some("flow") => vec!["https://flow.google.com/"],
        Some("flowmusic") => vec!["https://www.flowmusic.app/"],
        Some("aistudio") => vec!["https://aistudio.google.com/"],
        Some("aistudio-tts") => vec!["https://aistudio.google.com/generate-speech"],
        Some("whisk") => vec!["https://whisk.google/"],
        Some("colab") => vec!["https://colab.research.google.com/"],
        Some("all") => vec![
            "https://gemini.google.com/app",
            "https://notebook.google.com/",
            "https://flow.google.com/",
            "https://www.flowmusic.app/",
        ],
        _ if open_all_default => vec![
            "https://gemini.google.com/app",
            "https://notebook.google.com/",
            "https://flow.google.com/",
            "https://www.flowmusic.app/",
        ],
        _ => vec!["https://gemini.google.com/app"],
    }
}
