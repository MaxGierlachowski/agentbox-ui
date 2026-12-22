//! Updates of the app itself (docs/desktop-app-updates.md): tauri-plugin-updater against the signed
//! archive that `latest.json` of the release `desktop-latest` points to.
//!
//! The page asks through three commands and gets no updater permission of its own:
//!
//! - `update_check` → `{ state: "off" }` (this build has no update key yet), `{ state: "none" }` or
//!   `{ state: "available", version, currentVersion, notes, date }`;
//! - `update_download` downloads and verifies that update (signature + signed version) and sends `update-progress`
//!   events (`{ downloaded, total }`);
//! - `update_install` replaces the app with the download, then restarts it (the exit path stops the sidecar).
//!   Separate, so the page can ask about unsent work right before the restart, not before a long download.
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// `plugins.updater.pubkey` in tauri.conf.json until the maintainer puts in his own key.
const PLACEHOLDER: &str = "PLACEHOLDER";

/// False while tauri.conf.json carries the placeholder (or no key): then the app never asks for updates.
pub fn is_configured(pubkey: &str) -> bool {
    let key = pubkey.trim();
    !key.is_empty() && !key.starts_with(PLACEHOLDER)
}

fn configured(app: &AppHandle) -> bool {
    let pubkey = app.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str());
    is_configured(pubkey.unwrap_or_default())
}

/// Between the commands: each works on what the one before found, never on a newer release published meanwhile.
#[derive(Default)]
pub struct Updates {
    /// What the last `update_check` answered, so what the page offers.
    offered: Mutex<Option<Update>>,
    /// What `update_download` verified, waiting for `update_install`.
    downloaded: Mutex<Option<(Update, Vec<u8>)>>,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Check {
    Off,
    None,
    #[serde(rename_all = "camelCase")]
    Available { version: String, current_version: String, notes: Option<String>, date: Option<String> },
}

#[derive(Serialize, Clone)]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Check, String> {
    if !configured(&app) { return Ok(Check::Off) }
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    *app.state::<Updates>().offered.lock().unwrap() = update.clone();
    Ok(match update {
        Some(u) => Check::Available {
            version: u.version,
            current_version: u.current_version,
            notes: u.body.filter(|b| !b.trim().is_empty()),
            date: u.date.map(|d| d.to_string()),
        },
        None => Check::None,
    })
}

#[tauri::command]
pub async fn update_download(app: AppHandle) -> Result<(), String> {
    let updates = app.state::<Updates>();
    let update = updates.offered.lock().unwrap().clone().ok_or("no update available")?;
    // Already here (the user put the restart off): the signature is that of exactly this archive.
    if updates.downloaded.lock().unwrap().as_ref().is_some_and(|(held, _)| held.signature == update.signature) { return Ok(()) }
    let mut received = 0u64;
    let progress = app.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                received += chunk as u64;
                let _ = progress.emit("update-progress", Progress { downloaded: received, total });
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    *updates.downloaded.lock().unwrap() = Some((update, bytes));
    Ok(())
}

#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let (update, bytes) = app.state::<Updates>().downloaded.lock().unwrap().take().ok_or("no update downloaded")?;
    update.install(bytes).map_err(|e| e.to_string())?;
    // Through the normal exit (RunEvent::Exit stops the built-in backend), then the new version starts.
    if let Some(w) = app.get_webview_window("main") { let _ = w.hide(); }
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placeholder_or_missing_key_means_off() {
        assert!(!is_configured(""));
        assert!(!is_configured("  "));
        assert!(!is_configured("PLACEHOLDER: replace with your own key, see docs/desktop-app-updates.md"));
    }

    #[test]
    fn a_real_key_turns_updates_on() {
        // The shape `tauri signer generate` prints (base64 of a minisign public key file).
        assert!(is_configured("dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEFCQ0RFRgpSV1RFU1RLRVkK"));
    }

    #[test]
    fn the_shipped_config_is_the_placeholder_or_a_key() {
        // tauri.conf.json must parse and carry plugins.updater with pubkey + one https endpoint.
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &conf["plugins"]["updater"];
        assert!(updater["pubkey"].is_string());
        let endpoints = updater["endpoints"].as_array().unwrap();
        assert!(!endpoints.is_empty() && endpoints.iter().all(|e| e.as_str().unwrap().starts_with("https://")));
        assert_eq!(updater["requireSignedVersion"], serde_json::Value::Bool(true));
    }

    #[test]
    fn check_result_is_tagged_for_the_page() {
        let json = serde_json::to_value(Check::Available { version: "0.17.0".into(), current_version: "0.16.0".into(), notes: None, date: None }).unwrap();
        assert_eq!(json["state"], "available");
        assert_eq!(json["currentVersion"], "0.16.0");
        assert_eq!(serde_json::to_value(Check::Off).unwrap()["state"], "off");
    }
}
