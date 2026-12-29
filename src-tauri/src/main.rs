#![windows_subsystem = "windows"]
mod crypto;
mod migration;
mod vault;
use crypto::Result;
use serde_json::{json, Value as V};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
        Mutex, OnceLock,
    },
    time::Duration,
};
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use vault::Vault;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};
use windows_core::Interface;
use winreg::{enums::*, RegKey};
static APP: OnceLock<AppHandle> = OnceLock::new();
static GENERATION: AtomicU64 = AtomicU64::new(0);
static MODAL: AtomicBool = AtomicBool::new(false);
static ASK: AtomicBool = AtomicBool::new(false);
static BOUNDS: Mutex<Option<(tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>, bool)>> =
    Mutex::new(None);
extern "C" {
    fn desktop_init(callback: extern "C" fn(i32), file: *const u16);
    fn desktop_update(visible: bool, theme: i32, auto_fill: bool) -> bool;
    fn desktop_menu();
    fn desktop_close();
    fn desktop_activate(file: *const u16);
}
fn sync(settings: &V) {
    let visible = settings["miniWidget"] == true;
    let theme = match settings["themeMode"].as_str() {
        Some("dark") => 1,
        Some("light") => 0,
        _ => 2,
    };
    static TRAY_HIDDEN: AtomicBool = AtomicBool::new(false);
    let mini_ready = unsafe { desktop_update(visible, theme, settings["autoFill"] == true) };
    let hidden = mini_ready && settings["hideTray"] == true;
    if TRAY_HIDDEN.load(SeqCst) != hidden {
        if let Some(tray) = APP.get().and_then(|app| app.tray_by_id("main")) {
            if tray.set_visible(!hidden).is_ok() {
                TRAY_HIDDEN.store(hidden, SeqCst);
            }
        }
    }
}
fn set_background_memory(win: &tauri::WebviewWindow, background: bool) {
    let _ = win.with_webview(move |webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        if let Ok(view) = core.cast::<ICoreWebView2_19>() {
            let target = if background {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = view.SetMemoryUsageTargetLevel(target);
        }
    });
}
fn show(app: &AppHandle, page: &str) {
    GENERATION.fetch_add(1, SeqCst);
    if let Some(win) = app.get_webview_window("main") {
        set_background_memory(&win, false);
        if !page.is_empty() {
            let _ = win.emit("navigate", page);
        }
        if win.is_minimized().unwrap_or(false) {
            let _ = win.unminimize();
        }
        let _ = win.show();
        let _ = win.set_focus();
        return;
    }
    MODAL.store(false, SeqCst);
    ASK.store(false, SeqCst);
    let url = WebviewUrl::App(format!("index.html?page={page}").into());
    let mut builder = WebviewWindowBuilder::new(app, "main", url)
        .title("PassKeeper")
        .inner_size(1180., 780.)
        .min_inner_size(940., 620.)
        .decorations(false)
        .visible(false)
        .center()
        .incognito(true)
        .general_autofill_enabled(false)
        .devtools(cfg!(dev))
        .disable_drag_drop_handler()
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(|url| {
            if cfg!(dev) {
                return url.origin().ascii_serialization() == "http://127.0.0.1:1420";
            }
            matches!(url.host_str(), Some("tauri.localhost"))
                && matches!(url.scheme(), "http" | "https" | "tauri")
        });
    if let Some((pos, size, max)) = *BOUNDS.lock().unwrap() {
        if let Ok(monitors) = app.available_monitors() {
            if let Some(m) = monitors.iter().find(|m| {
                let p = m.position();
                pos.x + size.width as i32 > p.x
                    && pos.x < p.x + m.size().width as i32
                    && pos.y >= p.y
                    && pos.y < p.y + m.size().height as i32
            }) {
                let scale = m.scale_factor();
                builder = builder
                    .position(pos.x as f64 / scale, pos.y as f64 / scale)
                    .inner_size(size.width as f64 / scale, size.height as f64 / scale);
            }
        }
        builder = builder.maximized(max);
    }
    match builder.build() {
        Ok(win) => {
            let handle = app.clone();
            win.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let action = handle.state::<Mutex<Vault>>().lock().unwrap().settings
                        ["closeAction"]
                        .clone();
                    match action.as_str() {
                        Some("quit") => handle.exit(0),
                        Some("tray") => hide(&handle),
                        _ => {
                            if !ASK.swap(true, SeqCst) {
                                let _ = handle.emit("close-requested", ());
                            }
                        }
                    }
                }
            });
        }
        Err(_) => {
            rfd::MessageDialog::new()
                .set_title("无法打开 PassKeeper")
                .set_description("应用界面初始化失败，请重新启动程序。")
                .show();
        }
    }
}
fn hide(app: &AppHandle) {
    ASK.store(false, SeqCst);
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
        *BOUNDS.lock().unwrap() = Some((pos, size, win.is_maximized().unwrap_or(false)));
    }
    if win.hide().is_err() {
        return;
    }
    set_background_memory(&win, true);
    let id = GENERATION.fetch_add(1, SeqCst) + 1;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        if GENERATION.load(SeqCst) != id {
            return;
        }
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if GENERATION.load(SeqCst) != id || MODAL.load(SeqCst) || ASK.load(SeqCst) {
                return;
            }
            if let Some(win) = app.get_webview_window("main") {
                if matches!(win.is_visible(), Ok(false)) {
                    let _ = win.destroy();
                }
            }
        });
    });
}
extern "C" fn action(code: i32) {
    let Some(handle) = APP.get() else { return };
    let app = handle.clone();
    let _ = handle.run_on_main_thread(move || match code {
        1 => show(&app, "vault"),
        2 => show(&app, "cards"),
        3 => show(&app, "settings"),
        4 => app.exit(0),
        5 => {
            let state = app.state::<Mutex<Vault>>();
            let result = state
                .lock()
                .unwrap()
                .configure(&json!({"miniWidget":false}));
            if let Ok(data) = result {
                sync(&data["settings"]);
                let _ = app.emit("mini-hidden", ());
            }
        }
        _ => show(&app, ""),
    });
}
fn startup(enabled: Option<bool>) -> Result<bool> {
    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            if enabled.is_some() {
                KEY_READ | KEY_SET_VALUE
            } else {
                KEY_READ
            },
        )
        .map_err(|_| "STARTUP_FAILED")?;
    let name = if cfg!(dev) {
        "PassKeeper.Dev"
    } else {
        "PassKeeper"
    };
    let exe = std::env::current_exe().map_err(|_| "STARTUP_FAILED")?;
    let cmd = format!("\"{}\" --passkeeper-background", exe.display());
    if let Some(on) = enabled {
        if on {
            key.set_value(name, &cmd).map_err(|_| "STARTUP_FAILED")?
        } else if key.get_value::<String, _>(name).is_ok() {
            key.delete_value(name).map_err(|_| "STARTUP_FAILED")?
        }
    }
    Ok(key.get_value::<String, _>(name).ok() == Some(cmd))
}
fn dispatch(app: &AppHandle, op: &str, args: &V) -> Result<V> {
    let state = app.state::<Mutex<Vault>>();
    match op {
        "ready" => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
        "exit" => app.exit(0),
        "hide" => hide(app),
        "cancel" => ASK.store(false, SeqCst),
        "modal" => MODAL.store(args[0] == true, SeqCst),
        "auto" => return Ok(json!(startup(None)?)),
        "startup" => {
            return Ok(json!(startup(Some(
                args[0].as_bool().ok_or("INVALID_INPUT")?
            ))?))
        }
        "folder" => {
            let path = state.lock().unwrap().dir.clone();
            std::process::Command::new("explorer.exe")
                .arg(path)
                .spawn()
                .map_err(|_| "OPEN_FAILED")?;
        }
        "select_import" => {
            let parent = app.get_webview_window("main").ok_or("OPEN_FAILED")?;
            let Some(path) = rfd::FileDialog::new()
                .set_parent(&parent)
                .set_title("选择 Edge 或 Chrome 导出的密码文件")
                .add_filter("CSV 文件", &["csv"])
                .pick_file()
            else {
                return Ok(json!({"ok":false,"canceled":true}));
            };
            return state.lock().unwrap().import_csv(&path);
        }
        "select" => {
            let choice = rfd::FileDialog::new()
                .set_parent(&app.get_webview_window("main").ok_or("OPEN_FAILED")?)
                .set_title("选择保存位置")
                .pick_folder();
            state.lock().unwrap().selected = choice.clone();
            return Ok(json!({"ok":choice.is_some(),"canceled":choice.is_none(),"path":choice}));
        }
        "move" => {
            state
                .lock()
                .unwrap()
                .relocate(args[0].as_str().ok_or("INVALID_INPUT")?)?;
            return Ok(json!({"ok":true}));
        }
        "settings" => {
            let data = state.lock().unwrap().configure(&args[0])?;
            let settings = data["settings"].clone();
            let _ = app.run_on_main_thread(move || sync(&settings));
            return Ok(data);
        }
        _ => return state.lock().unwrap().request(op, args),
    }
    Ok(json!({"ok":true}))
}
#[tauri::command]
async fn request(window: tauri::WebviewWindow, op: String, args: V) -> V {
    if window.label() != "main" {
        return V::Null;
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        dispatch(&app, &op, &args).unwrap_or_else(|e| json!({"ok":false,"error":e}))
    })
    .await
    .unwrap_or(V::Null)
}
fn main() {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap());
    let custom = if cfg!(dev) {
        Some(local.join("PassKeeper-Dev"))
    } else {
        std::env::var_os("PASSKEEPER_DATA")
            .or_else(|| std::env::var_os("PASSKEEPER_TAURI_DATA"))
            .map(PathBuf::from)
    };
    let use_default = custom.is_none();
    let anchor = custom.unwrap_or_else(|| local.join("PassKeeper"));
    let path = anchor
        .join("mini.ini")
        .to_string_lossy()
        .encode_utf16()
        .chain(Some(0))
        .collect::<Vec<_>>();
    let _lock = match std::fs::create_dir_all(&anchor).and_then(|_| {
        std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(anchor.join("instance.lock"))
    }) {
        Ok(f) => {
            if f.try_lock().is_err() {
                if !std::env::args().any(|a| a == "--passkeeper-background") {
                    unsafe { desktop_activate(path.as_ptr()) }
                }
                return;
            }
            f
        }
        Err(_) => {
            rfd::MessageDialog::new()
                .set_title("PassKeeper")
                .set_description("无法访问数据目录")
                .show();
            return;
        }
    };
    if use_default {
        if let Err(message) = migration::migrate(&local, &anchor) {
            rfd::MessageDialog::new()
                .set_title("PassKeeper")
                .set_description(message)
                .show();
            return;
        }
    }
    let vault = match Vault::new(anchor.clone()) {
        Ok(v) => v,
        Err(_) => {
            rfd::MessageDialog::new()
                .set_title("PassKeeper")
                .set_description("无法打开数据目录，请检查保存位置")
                .show();
            return;
        }
    };
    let settings = vault.settings.clone();
    let app = tauri::Builder::default()
        .manage(Mutex::new(vault))
        .invoke_handler(tauri::generate_handler![request])
        .setup(move |app| {
            let _ = APP.set(app.handle().clone());
            unsafe { desktop_init(action, path.as_ptr()) };
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("PassKeeper")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle().clone();
                        let _ = tray.app_handle().run_on_main_thread(move || match button {
                            MouseButton::Left => show(&app, ""),
                            MouseButton::Right => unsafe { desktop_menu() },
                            _ => (),
                        });
                    }
                })
                .build(app)?;
            sync(&settings);
            if !std::env::args().any(|a| a == "--passkeeper-background") {
                show(app.handle(), "")
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("PassKeeper");
    app.run(|_, event| match event {
        RunEvent::ExitRequested {
            api, code: None, ..
        } => api.prevent_exit(),
        RunEvent::Exit => unsafe { desktop_close() },
        _ => (),
    })
}
