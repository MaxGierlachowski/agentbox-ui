//! Tauri updater wiring (gap J3): the app checks a GitHub Releases `latest.json` feed and, when a
//! newer signed build exists, downloads + installs it and restarts - no manual DMG reinstall, and
//! independent of whether the backend the UI talks to is local or reached over iroh (the updater
//! never touches that connection: it is a plain HTTPS fetch against GitHub, which every Mac reaches
//! directly, unlike the private Agentbox backend).
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

/// `AGENTBOX_UI_DESKTOP_UPDATE_URL` overrides the one endpoint baked into `tauri.conf.json` at
/// build time. Used only to point an already-built app at a throwaway test update server
/// (simulating a remote feed over plain HTTP) without rebuilding; unset in every real install.
pub fn endpoint_override(env_var: Option<String>) -> Option<url::Url> {
    env_var.and_then(|s| url::Url::parse(s.trim()).ok())
}

/// Checks for an update and, if one is available and signature-valid, downloads and installs it,
/// then restarts the app. `manual` only changes whether "already up to date" is reported back.
pub async fn check_and_install(app: AppHandle, manual: bool) -> Result<Option<String>, String> {
    let mut builder = app.updater_builder();
    if let Some(url) = endpoint_override(std::env::var("AGENTBOX_UI_DESKTOP_UPDATE_URL").ok()) {
        builder = builder.endpoints(vec![url]).map_err(|e| e.to_string())?;
    }
    let updater = builder.build().map_err(|e| e.to_string())?;
    match updater.check().await.map_err(|e| e.to_string())? {
        Some(update) => {
            update
                .download_and_install(|_chunk, _total| {}, || {})
                .await
                .map_err(|e| e.to_string())?;
            app.restart();
        }
        None => {
            if manual {
                return Ok(None);
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle) -> Result<Option<String>, String> {
    check_and_install(app, true).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_override_without_env_var() {
        assert!(endpoint_override(None).is_none());
    }

    #[test]
    fn override_parses_a_valid_url() {
        let u = endpoint_override(Some("http://127.0.0.1:38787/latest.json".into()));
        assert_eq!(u.unwrap().as_str(), "http://127.0.0.1:38787/latest.json");
    }

    #[test]
    fn override_ignores_garbage_instead_of_panicking() {
        assert!(endpoint_override(Some("not a url".into())).is_none());
    }

    #[test]
    fn override_trims_whitespace_from_env() {
        let u = endpoint_override(Some("  http://127.0.0.1:38787/latest.json  \n".into()));
        assert_eq!(u.unwrap().as_str(), "http://127.0.0.1:38787/latest.json");
    }
}
