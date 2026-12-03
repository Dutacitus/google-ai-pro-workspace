use crate::commands::{launch_workspace, open_archive_dir};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub(crate) fn setup_tray_and_shortcuts(app: &tauri::App) {
    // 1. 注册系统托盘菜单
    if let (
        Ok(show_item),
        Ok(launch_item),
        Ok(gemini_item),
        Ok(notebook_item),
        Ok(flow_item),
        Ok(music_item),
        Ok(aistudio_item),
        Ok(colab_item),
        Ok(all_item),
        Ok(archive_item),
        Ok(quit_item),
    ) = (
        MenuItem::with_id(app, "show", "显示启动器", true, None::<&str>),
        MenuItem::with_id(app, "launch_default", "启动 / 聚焦主账号", true, None::<&str>),
        MenuItem::with_id(app, "open_gemini", "打开 Gemini", true, None::<&str>),
        MenuItem::with_id(app, "open_notebooklm", "打开 NotebookLM", true, None::<&str>),
        MenuItem::with_id(app, "open_flow", "打开 Flow (图/视频)", true, None::<&str>),
        MenuItem::with_id(app, "open_flowmusic", "打开 Flow Music", true, None::<&str>),
        MenuItem::with_id(app, "open_aistudio", "打开 AI Studio (配音)", true, None::<&str>),
        MenuItem::with_id(app, "open_colab", "打开 Colab (剪辑)", true, None::<&str>),
        MenuItem::with_id(app, "open_all", "一键全开核心工具", true, None::<&str>),
        MenuItem::with_id(app, "open_archive", "打开归档目录", true, None::<&str>),
        MenuItem::with_id(app, "quit", "退出", true, None::<&str>),
    ) {
        if let Ok(menu) = Menu::with_items(
            app,
            &[
                &show_item,
                &launch_item,
                &gemini_item,
                &notebook_item,
                &flow_item,
                &music_item,
                &aistudio_item,
                &colab_item,
                &all_item,
                &archive_item,
                &quit_item,
            ],
        ) {
            let mut builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("Google AI Pro 工作台")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "launch_default" => {
                        let _ = launch_workspace(app.clone(), "default-pro".to_string(), None);
                    }
                    "open_gemini" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("gemini".to_string()),
                        );
                    }
                    "open_notebooklm" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("notebooklm".to_string()),
                        );
                    }
                    "open_flow" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("flow".to_string()),
                        );
                    }
                    "open_flowmusic" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("flowmusic".to_string()),
                        );
                    }
                    "open_aistudio" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("aistudio".to_string()),
                        );
                    }
                    "open_colab" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("colab".to_string()),
                        );
                    }
                    "open_all" => {
                        let _ = launch_workspace(
                            app.clone(),
                            "default-pro".to_string(),
                            Some("all".to_string()),
                        );
                    }
                    "open_archive" => {
                        let _ = open_archive_dir(app.clone());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                builder = builder.icon(icon);
            }
            let _ = builder.build(app);
        }
    }

    // 2. 注册全局快捷键 Cmd/Ctrl + Shift + G 随时呼出工作台启动器
    let _ = app.global_shortcut().on_shortcut(
        "CommandOrControl+Shift+G",
        |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                show_main_window(app);
            }
        },
    );
}
