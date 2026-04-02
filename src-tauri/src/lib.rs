use serde_json::{json, Value};

fn chrono_now() -> String {
    use std::time::SystemTime;
    let d = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}s", d.as_secs())
}
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

/// Manages the Node.js sidecar process and JSON-line IPC.
struct SidecarBridge {
    child: Mutex<Option<Child>>,
    child_stdin: Mutex<Option<std::process::ChildStdin>>,
    pending: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    counter: AtomicU64,
}

impl SidecarBridge {
    fn new() -> Self {
        Self {
            child: Mutex::new(None),
            child_stdin: Mutex::new(None),
            pending: Arc::new(Mutex::new(HashMap::new())),
            counter: AtomicU64::new(1),
        }
    }

    fn next_id(&self) -> String {
        self.counter.fetch_add(1, Ordering::SeqCst).to_string()
    }

    fn send(&self, method: &str, params: Value) -> Result<oneshot::Receiver<Result<Value, String>>, String> {
        let id = self.next_id();
        let (tx, rx) = oneshot::channel();

        {
            self.pending.lock().unwrap().insert(id.clone(), tx);
        }

        let msg = json!({ "id": id, "method": method, "params": params });
        let line = format!("{}\n", serde_json::to_string(&msg).unwrap());

        {
            let mut stdin_lock = self.child_stdin.lock().unwrap();
            if let Some(ref mut stdin) = *stdin_lock {
                stdin
                    .write_all(line.as_bytes())
                    .map_err(|e| format!("Failed to write to sidecar: {}", e))?;
                stdin
                    .flush()
                    .map_err(|e| format!("Failed to flush sidecar stdin: {}", e))?;
            } else {
                return Err("Sidecar not running".to_string());
            }
        }

        Ok(rx)
    }

    async fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let rx = self.send(method, params)?;
        rx.await
            .map_err(|_| "Sidecar response channel closed".to_string())?
    }
}

impl Drop for SidecarBridge {
    fn drop(&mut self) {
        // Drop stdin first to signal EOF
        drop(self.child_stdin.lock().unwrap().take());
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Spawn the sidecar and start the stdout reader thread.
fn spawn_sidecar(bridge: &SidecarBridge, app_handle: &AppHandle) -> Result<(), String> {
    // CARGO_MANIFEST_DIR is src-tauri at compile time; sidecar is at ../sidecar
    // For bundled distribution, try resource_dir/sidecar first, then fall back.
    let project_sidecar = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("sidecar");

    let sidecar_dir = if !cfg!(debug_assertions) {
        // In release, check these locations in order:
        // 1. Next to the exe (portable mode)
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("sidecar")))
            .filter(|d| d.join("dist").join("index.js").exists());
        // 2. Tauri resource_dir
        let res_dir = app_handle
            .path()
            .resource_dir()
            .ok()
            .map(|d| d.join("sidecar"))
            .filter(|d| d.join("dist").join("index.js").exists());
        // 3. Compile-time project path (fallback for dev machine)
        exe_dir.or(res_dir).unwrap_or(project_sidecar)
    } else {
        project_sidecar
    };

    // In development, use npx tsx with TS source; otherwise use node with compiled JS
    let (program, sidecar_entry) = if cfg!(debug_assertions) {
        ("npx".to_string(), sidecar_dir.join("src").join("index.ts"))
    } else {
        // In release, prefer bundled node.exe next to the app exe, then fall back to PATH
        let bundled_node = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("node.exe")))
            .filter(|p| p.exists());
        let node_program = bundled_node
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "node".to_string());
        (node_program, sidecar_dir.join("dist").join("index.js"))
    };

    let args: Vec<String> = if cfg!(debug_assertions) {
        vec!["tsx".to_string(), sidecar_entry.to_string_lossy().to_string()]
    } else {
        vec![sidecar_entry.to_string_lossy().to_string()]
    };

    // Set INK_DB_PATH to app data directory
    let app_data_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app data dir: {}", e))?;
    std::fs::create_dir_all(&app_data_dir)
        .map_err(|e| format!("Cannot create app data dir: {}", e))?;
    let db_path = app_data_dir.join("ink-workshop.db");

    // Log to file for debugging (stderr not visible for GUI apps on Windows)
    let log_path = app_data_dir.join("sidecar-launch.log");
    let log = |msg: &str| {
        use std::fs::OpenOptions;
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&log_path) {
            let _ = writeln!(f, "[{}] {}", chrono_now(), msg);
        }
        eprintln!("[tauri] {}", msg);
    };

    log(&format!("Sidecar dir: {}", sidecar_dir.display()));
    log(&format!("Sidecar entry: {}", sidecar_entry.display()));
    log(&format!("Entry exists: {}", sidecar_entry.exists()));
    log(&format!("Program: {} {:?}", program, args));
    log(&format!("DB path: {}", db_path.display()));

    let mut cmd = Command::new(&program);
    cmd.args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("INK_DB_PATH", db_path.to_string_lossy().to_string())
        .current_dir(&sidecar_dir);

    // Hide console window on Windows
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    let mut child = match cmd.spawn() {
        Ok(c) => {
            log("Sidecar process spawned successfully");
            c
        }
        Err(e) => {
            let msg = format!("Failed to spawn sidecar: {}", e);
            log(&msg);
            return Err(msg);
        }
    };

    let stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();

    *bridge.child_stdin.lock().unwrap() = Some(stdin);
    *bridge.child.lock().unwrap() = Some(child);

    // Stdout reader: dispatch responses and events
    let pending = bridge.pending.clone();
    let handle = app_handle.clone();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            let line = match line {
                Ok(l) => l,
                Err(_) => break,
            };
            if line.trim().is_empty() {
                continue;
            }
            let msg: Value = match serde_json::from_str(&line) {
                Ok(v) => v,
                Err(e) => {
                    eprintln!("[tauri] Failed to parse sidecar output: {} — line: {}", e, line);
                    continue;
                }
            };

            // Response to a request: { id, result } or { id, error }
            if let Some(id) = msg.get("id").and_then(|v| v.as_str()) {
                if let Some(tx) = pending.lock().unwrap().remove(id) {
                    if let Some(error) = msg.get("error").and_then(|v| v.as_str()) {
                        let _ = tx.send(Err(error.to_string()));
                    } else {
                        let result = msg.get("result").cloned().unwrap_or(Value::Null);
                        let _ = tx.send(Ok(result));
                    }
                }
            }
            // Event from sidecar: { event, data }
            else if let Some(event) = msg.get("event").and_then(|v| v.as_str()) {
                let data = msg.get("data").cloned().unwrap_or(Value::Null);
                let _ = handle.emit(event, data);
            }
        }
    });

    // Stderr reader: just log
    std::thread::spawn(move || {
        let reader = BufReader::new(stderr);
        for line in reader.lines() {
            match line {
                Ok(l) => eprintln!("[sidecar] {}", l),
                Err(_) => break,
            }
        }
    });

    Ok(())
}

// ---- Tauri Commands (forwarding to sidecar) ----

#[tauri::command]
async fn test_connection(
    bridge: tauri::State<'_, SidecarBridge>,
    provider: String,
    api_key: String,
) -> Result<Value, String> {
    bridge
        .call("test_connection", json!({ "provider": provider, "apiKey": api_key }))
        .await
}

#[tauri::command]
async fn get_config(
    bridge: tauri::State<'_, SidecarBridge>,
    key: String,
) -> Result<Value, String> {
    bridge.call("get_config", json!({ "key": key })).await
}

#[tauri::command]
async fn set_config(
    bridge: tauri::State<'_, SidecarBridge>,
    key: String,
    value: String,
) -> Result<Value, String> {
    bridge
        .call("set_config", json!({ "key": key, "value": value }))
        .await
}

#[tauri::command]
async fn get_all_config_masked(
    bridge: tauri::State<'_, SidecarBridge>,
) -> Result<Value, String> {
    bridge.call("get_all_config_masked", json!({})).await
}

#[tauri::command]
async fn import_file(
    bridge: tauri::State<'_, SidecarBridge>,
    file_path: String,
) -> Result<Value, String> {
    bridge
        .call("import_file", json!({ "filePath": file_path }))
        .await
}

#[tauri::command]
async fn export_novel(
    bridge: tauri::State<'_, SidecarBridge>,
    novel_id: String,
    output_path: String,
    mode: String,
) -> Result<Value, String> {
    bridge
        .call(
            "export_novel",
            json!({ "novelId": novel_id, "outputPath": output_path, "mode": mode }),
        )
        .await
}

#[tauri::command]
async fn get_chapter_content(
    bridge: tauri::State<'_, SidecarBridge>,
    chapter_id: String,
) -> Result<Value, String> {
    bridge
        .call("get_chapter_content", json!({ "chapterId": chapter_id }))
        .await
}

#[tauri::command]
async fn list_novel_chapters(
    bridge: tauri::State<'_, SidecarBridge>,
    novel_id: String,
) -> Result<Value, String> {
    bridge
        .call("list_novel_chapters", json!({ "novelId": novel_id }))
        .await
}

#[tauri::command]
async fn create_batch(
    bridge: tauri::State<'_, SidecarBridge>,
    novels: Value,
) -> Result<Value, String> {
    bridge
        .call("create_batch", json!({ "novels": novels }))
        .await
}

#[tauri::command]
async fn start_batch(
    bridge: tauri::State<'_, SidecarBridge>,
    batch_id: String,
) -> Result<Value, String> {
    bridge
        .call("start_batch", json!({ "batchId": batch_id }))
        .await
}

#[tauri::command]
async fn pause_novel(
    bridge: tauri::State<'_, SidecarBridge>,
    novel_id: String,
) -> Result<Value, String> {
    bridge
        .call("pause_novel", json!({ "novelId": novel_id }))
        .await
}

#[tauri::command]
async fn resume_novel(
    bridge: tauri::State<'_, SidecarBridge>,
    novel_id: String,
) -> Result<Value, String> {
    bridge
        .call("resume_novel", json!({ "novelId": novel_id }))
        .await
}

#[tauri::command]
async fn stop_novel(
    bridge: tauri::State<'_, SidecarBridge>,
    novel_id: String,
) -> Result<Value, String> {
    bridge
        .call("stop_novel", json!({ "novelId": novel_id }))
        .await
}

#[tauri::command]
async fn list_resumable_batches(
    bridge: tauri::State<'_, SidecarBridge>,
) -> Result<Value, String> {
    bridge.call("list_resumable_batches", json!({})).await
}

#[tauri::command]
async fn dismiss_batch(
    bridge: tauri::State<'_, SidecarBridge>,
    batch_id: String,
) -> Result<Value, String> {
    bridge
        .call("dismiss_batch", json!({ "batchId": batch_id }))
        .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(SidecarBridge::new())
        .setup(|app| {
            let bridge = app.state::<SidecarBridge>();
            let handle = app.handle();
            if let Err(e) = spawn_sidecar(&bridge, handle) {
                eprintln!("[tauri] Failed to start sidecar: {}", e);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            test_connection,
            get_config,
            set_config,
            get_all_config_masked,
            import_file,
            export_novel,
            get_chapter_content,
            list_novel_chapters,
            create_batch,
            start_batch,
            pause_novel,
            resume_novel,
            stop_novel,
            list_resumable_batches,
            dismiss_batch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
