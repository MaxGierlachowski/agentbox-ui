//! Live dictation through Apple's on-device recognizer (macOS 26): the helper `dictation` (desktop-app/dictation)
//! records and recognizes in its own process, its lines go to the page as they come. One take at a time.
//! macOS counts the helper as part of this app: the microphone permission and its text are the app's own.
use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_shell::{process::{CommandChild, CommandEvent}, ShellExt};

#[derive(Default)]
pub struct Take(Mutex<Option<CommandChild>>);

/// False where there is no helper (other systems, a build without it).
#[tauri::command]
pub fn dictation_start(app: AppHandle, take: State<Take>, lang: String, events: Channel<Value>) -> bool {
    dictation_cancel(take.clone());
    let helper = app.shell().sidecar("dictation").and_then(|c| c.args(["--lang", &lang]).spawn());
    let Ok((mut lines, child)) = helper else { return false };
    *take.0.lock().unwrap() = Some(child);
    tauri::async_runtime::spawn(async move {
        while let Some(event) = lines.recv().await {
            if let CommandEvent::Stdout(line) = event {
                if let Ok(message) = serde_json::from_slice::<Value>(&line) { let _ = events.send(message); }
            }
        }
        let _ = events.send(json!({ "type": "closed" }));
    });
    true
}

/// Ends the take; its last words and "end" still arrive.
#[tauri::command]
pub fn dictation_stop(take: State<Take>) {
    if let Some(child) = take.0.lock().unwrap().as_mut() { let _ = child.write(b"stop\n"); }
}

#[tauri::command]
pub fn dictation_cancel(take: State<Take>) {
    if let Some(child) = take.0.lock().unwrap().take() { let _ = child.kill(); }
}
