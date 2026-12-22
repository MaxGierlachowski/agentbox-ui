//! HTML artifacts with their scripts (ADR 0044): the preview's sandboxed frame loads its document from
//! `agentbox-frame://localhost/<id>` instead of `srcdoc`.
//!
//! Why not `srcdoc`: a `srcdoc` (or `blob:` / `data:`) document inherits the app's own CSP
//! (`script-src 'self'`), so a page's inline scripts never ran in the desktop app. A document with its
//! own URL gets its own policy, sent here as a response header.
//!
//! Why not a Tauri URI scheme (`register_uri_scheme_protocol`): Tauri counts every URL of a scheme
//! registered through it as a *local* IPC origin, and WebKit offers `window.webkit.messageHandlers.ipc`
//! to every frame. Such a frame would only be kept from the app's commands by the invoke key. This
//! scheme is registered on the WKWebViewConfiguration directly, Tauri does not know it: a frame on it
//! is a *remote* origin, which no capability grants anything (and it has no invoke key either; Tauri's
//! scripts run in the main frame only).
//!
//! The rest:
//! - The page arrives over IPC from the app's own page (`html_frame_open`) and stays in memory under a
//!   random 128-bit id. It is served once and then dropped (`html_frame_close` drops one that was not
//!   loaded); at most `MAX_DOCS` wait, the oldest goes first. No file path is ever involved.
//! - Served only into the app's own page (the request's main document is the app), never as a window.
//! - Response header CSP: the page's policy (the same one `sandboxDoc` puts first into the document,
//!   app/src/lib/html-sandbox.ts) plus `sandbox allow-scripts`, so even a top-level load would be an
//!   opaque origin. The frame element keeps `sandbox="allow-scripts"`.
//! - The app's own policy allows frames from this scheme only (`frame-src agentbox-frame:`).
//!
//! Other platforms: `html_frame_open` returns None and the app keeps `srcdoc` (scripts do not run).
use std::sync::Mutex;

pub const SCHEME: &str = "agentbox-frame";
const HOST: &str = "localhost";

/// The page's own policy; app/test/html-sandbox.test.ts checks it equals `SANDBOX_CSP` there.
pub const PAGE_CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'";
/// What the frame's response sends: the page policy and the sandbox (`SANDBOX_FLAGS`).
pub fn header_csp() -> String { format!("{PAGE_CSP}; sandbox allow-scripts") }

const MAX_DOCS: usize = 16;
const MAX_BYTES: usize = 32 * 1024 * 1024;

static DOCS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

fn new_id() -> Option<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).ok()?;
    Some(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// The id in `agentbox-frame://localhost/<id>` (32 lower-case hex digits), or None.
pub fn id_of(url: &str) -> Option<&str> {
    let rest = url.strip_prefix(SCHEME)?.strip_prefix("://")?.strip_prefix(HOST)?.strip_prefix('/')?;
    (rest.len() == 32 && rest.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))).then_some(rest)
}

fn put(html: String) -> Option<String> {
    if html.len() > MAX_BYTES { return None }
    let id = new_id()?;
    let mut docs = DOCS.lock().unwrap();
    while docs.len() >= MAX_DOCS { docs.remove(0); }
    docs.push((id.clone(), html));
    Some(format!("{SCHEME}://{HOST}/{id}"))
}

/// Takes the document out: it is served once.
fn take(id: &str) -> Option<String> {
    let mut docs = DOCS.lock().unwrap();
    let i = docs.iter().position(|(k, _)| k == id)?;
    Some(docs.remove(i).1)
}

/// The app's page hands over the sandboxed document (`sandboxDoc`) and gets the URL for its frame.
/// None where this is not available (then the frame keeps `srcdoc`).
#[tauri::command]
pub fn html_frame_open(html: String) -> Option<String> {
    if cfg!(target_os = "macos") { put(html) } else { let _ = html; None }
}

/// The preview closed (or shows another page): drop the document if it was never loaded.
#[tauri::command]
pub fn html_frame_close(url: String) {
    if let Some(id) = id_of(&url) { take(id); }
}

#[cfg(target_os = "macos")]
pub use mac::webview_configuration;

#[cfg(target_os = "macos")]
mod mac {
    use objc2::{define_class, msg_send, rc::Retained, runtime::ProtocolObject, AllocAnyThread, MainThreadMarker, MainThreadOnly};
    use objc2_foundation::{NSData, NSHTTPURLResponse, NSMutableDictionary, NSObject, NSObjectProtocol, NSString, NSURL};
    use objc2_web_kit::{WKURLSchemeHandler, WKURLSchemeTask, WKWebView, WKWebViewConfiguration};

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "AgentboxFrameSchemeHandler"]
        struct FrameScheme;

        unsafe impl NSObjectProtocol for FrameScheme {}

        unsafe impl WKURLSchemeHandler for FrameScheme {
            #[unsafe(method(webView:startURLSchemeTask:))]
            fn start(&self, _webview: &WKWebView, task: &ProtocolObject<dyn WKURLSchemeTask>) { serve(task) }

            #[unsafe(method(webView:stopURLSchemeTask:))]
            fn stop(&self, _webview: &WKWebView, _task: &ProtocolObject<dyn WKURLSchemeTask>) {}
        }
    );

    fn url_string(u: Option<Retained<NSURL>>) -> String {
        u.and_then(|u| u.absoluteString()).map(|s| s.to_string()).unwrap_or_default()
    }

    /// The document for this request: only into the app's own page, only once.
    fn document(task: &ProtocolObject<dyn WKURLSchemeTask>) -> Option<String> {
        let req = unsafe { task.request() };
        let url = url_string(req.URL());
        let main = url_string(req.mainDocumentURL());
        let into_app = tauri::Url::parse(&main).map(|u| crate::external::is_app_origin(&u)).unwrap_or(false);
        if !into_app {
            eprintln!("[agentbox-ui] html frame refused: not inside the app's page ({main:?})");
            return None;
        }
        super::take(super::id_of(&url)?)
    }

    fn serve(task: &ProtocolObject<dyn WKURLSchemeTask>) {
        let req = unsafe { task.request() };
        let Some(url) = req.URL() else { return };
        let doc = document(task);
        let (status, body) = match doc { Some(d) => (200, d.into_bytes()), None => (404, Vec::new()) };
        let headers: Retained<NSMutableDictionary<NSString, NSString>> = NSMutableDictionary::new();
        for (k, v) in [
            ("Content-Type", "text/html; charset=utf-8".to_string()),
            ("Content-Length", body.len().to_string()),
            ("Content-Security-Policy", super::header_csp()),
            ("X-Content-Type-Options", "nosniff".into()),
            ("Referrer-Policy", "no-referrer".into()),
            ("Cache-Control", "no-store".into()),
        ] {
            headers.insert(&*NSString::from_str(k), &*NSString::from_str(&v));
        }
        let Some(res) = NSHTTPURLResponse::initWithURL_statusCode_HTTPVersion_headerFields(
            NSHTTPURLResponse::alloc(), &url, status, Some(&NSString::from_str("HTTP/1.1")), Some(&headers),
        ) else { return };
        // WebKit raises if the task was stopped in the meantime; nothing to do then.
        let _ = objc2::exception::catch(std::panic::AssertUnwindSafe(|| unsafe {
            task.didReceiveResponse(&res);
            task.didReceiveData(&NSData::from_vec(body));
            task.didFinish();
        }));
    }

    /// The main window's configuration: WebKit's defaults plus this scheme. Tauri adds its own schemes,
    /// scripts and IPC handler on top, as for a configuration of its own.
    pub fn webview_configuration(mtm: MainThreadMarker) -> Retained<WKWebViewConfiguration> {
        let handler: Retained<FrameScheme> = unsafe { msg_send![FrameScheme::alloc(mtm), init] };
        let config = unsafe { WKWebViewConfiguration::new(mtm) };
        unsafe { config.setURLSchemeHandler_forURLScheme(Some(ProtocolObject::from_ref(&*handler)), &NSString::from_str(super::SCHEME)) };
        config
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // The store is one per process: tests that fill it run one after another.
    static SERIAL: Mutex<()> = Mutex::new(());

    #[test]
    fn ids_are_strict() {
        let id = "0123456789abcdef0123456789abcdef";
        assert_eq!(id_of(&format!("agentbox-frame://localhost/{id}")), Some(id));
        assert_eq!(id_of(&format!("agentbox-frame://evil/{id}")), None);
        assert_eq!(id_of(&format!("agentbox-frame://localhost/{id}/x")), None);
        assert_eq!(id_of("agentbox-frame://localhost/../../etc/passwd"), None);
        assert_eq!(id_of(&format!("tauri://localhost/{id}")), None);
        assert_eq!(id_of(&format!("agentbox-frame://localhost/{}", id.to_uppercase())), None);
    }

    #[test]
    fn a_document_is_served_once_and_dropped() {
        let _g = SERIAL.lock().unwrap();
        let url = put("<p>a</p>".into()).unwrap();
        let id = id_of(&url).unwrap().to_string();
        assert_eq!(take(&id).as_deref(), Some("<p>a</p>"));
        assert_eq!(take(&id), None);
        let url = put("<p>b</p>".into()).unwrap();
        html_frame_close(url.clone());
        assert_eq!(take(id_of(&url).unwrap()), None);
    }

    #[test]
    fn ids_are_random_and_waiting_documents_are_bounded() {
        let _g = SERIAL.lock().unwrap();
        let urls: Vec<String> = (0..MAX_DOCS + 4).map(|i| put(format!("{i}")).unwrap()).collect();
        let first = id_of(&urls[0]).unwrap();
        assert_ne!(first, id_of(&urls[1]).unwrap());
        assert_eq!(take(first), None, "the oldest went first");
        assert!(DOCS.lock().unwrap().len() <= MAX_DOCS);
        assert!(put("x".repeat(MAX_BYTES + 1)).is_none());
        for u in urls { html_frame_close(u) }
    }

    #[test]
    fn the_response_policy_sandboxes_and_blocks_the_network() {
        let csp = header_csp();
        assert!(csp.ends_with("; sandbox allow-scripts"));
        assert!(!csp.contains("allow-same-origin"));
        for d in ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'"] { assert!(csp.contains(d), "{d}") }
    }
}
