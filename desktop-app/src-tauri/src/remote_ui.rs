//! Decides whether the main window shows the bundled web build or the one GitHub Pages serves
//! (the same static copy the iPhone/Safari PWA already pairs with over iroh) — see lib.rs's module
//! doc. Pure decision logic is separated from the network probe so it can be unit tested without a
//! socket.

use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

/// The Agentbox server this Mac already runs (launchd `io.github.hermes-ui`, server/src/page.mjs
/// serves the live `web/dist` on a plain browser visit — exactly what a hard-reloaded browser tab or
/// the iPhone/Safari PWA already shows): fixed and known at compile time, so
/// `capabilities/remote.json` can grant it this app's IPC without trusting anything a config file
/// supplies. Works offline (no internet needed, it's 127.0.0.1) and reflects whatever is live on that
/// backend right now — merge to `eve/local` + one restart, same as every other client.
pub const DEFAULT_UI_URL: &str = "http://127.0.0.1:8787/";

/// TCP-reachable within `timeout` (HTTPS port of the URL's host). Not a full HTTP round trip: good
/// enough to tell "offline/DNS down" from "up", which is all the fallback decision needs, and avoids
/// pulling in an HTTP client crate for one reachability probe.
pub fn reachable(url: &str, timeout: Duration) -> bool {
    let Ok(parsed) = url::Url::parse(url) else { return false };
    let Some(host) = parsed.host_str() else { return false };
    let port = parsed.port_or_known_default().unwrap_or(443);
    let Ok(addrs) = (host, port).to_socket_addrs() else { return false };
    addrs.collect::<Vec<SocketAddr>>().into_iter().any(|a| TcpStream::connect_timeout(&a, timeout).is_ok())
}

/// Pure: what the window should load, given the setting and whether `ui_url` answered. `None` means
/// "use the bundled build" (the config's `remote_ui` is off, the URL doesn't parse, or it's
/// unreachable right now); `Some(url)` means "load this instead".
pub fn choose(remote_ui: bool, ui_url: &str, is_reachable: impl FnOnce(&str) -> bool) -> Option<url::Url> {
    if !remote_ui { return None }
    if !is_reachable(ui_url) { return None }
    url::Url::parse(ui_url).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_url_is_the_local_agentbox_server() {
        assert_eq!(DEFAULT_UI_URL, "http://127.0.0.1:8787/");
        assert!(url::Url::parse(DEFAULT_UI_URL).is_ok());
    }

    #[test]
    fn remote_ui_off_never_loads_remote_even_if_reachable() {
        assert_eq!(choose(false, DEFAULT_UI_URL, |_| true), None);
    }

    #[test]
    fn remote_ui_on_and_reachable_loads_it() {
        let got = choose(true, DEFAULT_UI_URL, |_| true);
        assert_eq!(got.map(|u| u.to_string()), Some(DEFAULT_UI_URL.to_string()));
    }

    #[test]
    fn remote_ui_on_but_unreachable_falls_back_to_bundled() {
        assert_eq!(choose(true, DEFAULT_UI_URL, |_| false), None);
    }

    #[test]
    fn a_bad_url_falls_back_to_bundled_instead_of_panicking() {
        assert_eq!(choose(true, "not a url", |_| true), None);
    }

    #[test]
    fn reachable_is_false_for_an_unresolvable_host() {
        assert!(!reachable("https://this-host-does-not-exist.invalid/", Duration::from_millis(500)));
    }

    #[test]
    fn reachable_is_false_for_a_closed_local_port() {
        // 1 is a privileged/closed port on 127.0.0.1 in every CI/dev sandbox used here.
        assert!(!reachable("http://127.0.0.1:1/", Duration::from_millis(200)));
    }
}
