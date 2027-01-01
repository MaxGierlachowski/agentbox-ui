//! The box's own Chrome in a window of the desktop app (ADR 0059): the loopback proxy of
//! `box-browser-proxy` (app/modules/expo-iroh/rust/box-browser-proxy), reaching the box through the
//! app's *existing* connection, the iroh-fetch client (WASM) in the main window's page.
//!
//! Why not an iroh endpoint here: it would need this device's secret key, which the WASM client in the
//! main window already uses; two endpoints with one key fight over the relay. So every request and
//! WebSocket the browser page makes goes to the main page, which sends it with its client and hands the
//! answer back:
//!
//! - Rust → page: one `Channel` (ordered), raw messages `[kind u8][id u32 BE][payload]`, see `Kind`.
//! - page → Rust: the `box_browser_*` commands below; bodies and WebSocket messages as raw invoke
//!   bodies. Only the main window may call them (`from_main`); the browser window shows remote content
//!   and gets no IPC at all (Tauri refuses app commands from remote origins, and no capability names it).
//!
//! The window lives only while the session does: closing it stops the proxy, and `box_browser_stop`
//! (sign-out, account switch, the page going away) closes the window.
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc, Mutex,
    },
};

use box_browser_proxy::{BoxFuture, Frame, Headers, Proxy, Reply, Request, Socket, Upgrade, Upstream};
use bytes::Bytes;
use tauri::{
    ipc::{Channel, InvokeBody, InvokeResponseBody},
    AppHandle, Manager, Runtime, Url, Webview, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::{mpsc, oneshot};

pub const LABEL: &str = "box-browser";

/// What a raw message to the main page carries.
#[derive(Clone, Copy)]
#[repr(u8)]
enum Kind {
    /// JSON `{method, path, headers}`: fetch it and answer with head / body / end.
    Request = 1,
    /// JSON `{path, headers}`: open a WebSocket and answer with ws_opened / ws_failed.
    WsOpen = 2,
    /// The page sent a text message (UTF-8) …
    WsText = 3,
    /// … or a binary one.
    WsBinary = 4,
    /// JSON `{code, reason}`: the page closed the WebSocket.
    WsClose = 5,
    /// The page no longer wants this answer's body.
    Cancel = 6,
    /// The window closed: release everything.
    Closed = 7,
}

fn message(kind: Kind, id: u32, payload: &[u8]) -> InvokeResponseBody {
    let mut m = Vec::with_capacity(5 + payload.len());
    m.push(kind as u8);
    m.extend_from_slice(&id.to_be_bytes());
    m.extend_from_slice(payload);
    InvokeResponseBody::Raw(m)
}

type Head = Result<(u16, Headers), String>;
type Opened = Result<Option<String>, u16>;

/// The session's open requests and WebSockets, by id.
#[derive(Default)]
struct Pending {
    heads: HashMap<u32, oneshot::Sender<Head>>,
    bodies: HashMap<u32, mpsc::UnboundedSender<Result<Bytes, String>>>,
    opens: HashMap<u32, (oneshot::Sender<Opened>, mpsc::UnboundedReceiver<Frame>)>,
    sockets: HashMap<u32, mpsc::UnboundedSender<Frame>>,
    /// Frames of a WebSocket that the page answered before the open was taken up.
    early: HashMap<u32, mpsc::UnboundedSender<Frame>>,
}

struct Bridge {
    channel: Channel<InvokeResponseBody>,
    next: AtomicU32,
    pending: Mutex<Pending>,
}

impl Bridge {
    fn send(&self, kind: Kind, id: u32, payload: &[u8]) -> bool {
        self.channel.send(message(kind, id, payload)).is_ok()
    }
    fn id(&self) -> u32 {
        self.next.fetch_add(1, Ordering::Relaxed)
    }
}

/// Hands on an unbounded stream (fed by sync commands) to the proxy's bounded one; tells the page when
/// the reader went away.
fn forward<T: Send + 'static>(mut from: mpsc::UnboundedReceiver<T>, to: mpsc::Sender<T>, gone: impl FnOnce() + Send + 'static) {
    tauri::async_runtime::spawn(async move {
        while let Some(x) = from.recv().await {
            if to.send(x).await.is_err() {
                gone();
                return;
            }
        }
    });
}

struct MainPage(Arc<Bridge>);

impl Upstream for MainPage {
    fn request(&self, req: Request) -> BoxFuture<Reply> {
        let bridge = self.0.clone();
        Box::pin(async move {
            let id = bridge.id();
            let (head_tx, head_rx) = oneshot::channel();
            let (body_tx, body_rx) = mpsc::unbounded_channel();
            {
                let mut p = bridge.pending.lock().unwrap();
                p.heads.insert(id, head_tx);
                p.bodies.insert(id, body_tx);
            }
            let json = serde_json::json!({ "method": req.method, "path": req.path, "headers": req.headers });
            if !bridge.send(Kind::Request, id, json.to_string().as_bytes()) {
                drop_request(&bridge, id);
                return Err("the app's connection is gone".into());
            }
            let (status, headers) = match head_rx.await {
                Ok(Ok(head)) => head,
                Ok(Err(e)) => { drop_request(&bridge, id); return Err(e) }
                Err(_) => return Err("the app's connection is gone".into()),
            };
            let (tx, rx) = mpsc::channel(8);
            let b = bridge.clone();
            forward(body_rx, tx, move || {
                drop_request(&b, id);
                b.send(Kind::Cancel, id, &[]);
            });
            Ok(Reply { status, headers, body: rx })
        })
    }

    fn websocket(&self, req: Request) -> BoxFuture<Upgrade> {
        let bridge = self.0.clone();
        Box::pin(async move {
            let id = bridge.id();
            let (open_tx, open_rx) = oneshot::channel();
            let (from_box_tx, from_box_rx) = mpsc::unbounded_channel();
            {
                let mut p = bridge.pending.lock().unwrap();
                p.opens.insert(id, (open_tx, from_box_rx));
                p.early.insert(id, from_box_tx);
            }
            let json = serde_json::json!({ "path": req.path, "headers": req.headers });
            if !bridge.send(Kind::WsOpen, id, json.to_string().as_bytes()) {
                drop_socket(&bridge, id);
                return Err("the app's connection is gone".into());
            }
            let (protocol, from_box) = match open_rx.await {
                Ok((Ok(protocol), from_box)) => (protocol, from_box),
                Ok((Err(status), _)) => {
                    drop_socket(&bridge, id);
                    return Ok(Upgrade::Rejected(Reply::full(status, Vec::new(), Bytes::new())));
                }
                Err(_) => { drop_socket(&bridge, id); return Err("the app's connection is gone".into()) }
            };
            // Box → page.
            let (incoming, recv) = mpsc::channel(32);
            let b = bridge.clone();
            forward(from_box, incoming, move || { drop_socket(&b, id); b.send(Kind::WsClose, id, br#"{"code":1001,"reason":""}"#); });
            // Page → box.
            let (send, mut outgoing) = mpsc::channel::<Frame>(32);
            let b = bridge.clone();
            tauri::async_runtime::spawn(async move {
                while let Some(frame) = outgoing.recv().await {
                    let ok = match frame {
                        Frame::Text(t) => b.send(Kind::WsText, id, t.as_bytes()),
                        Frame::Binary(d) => b.send(Kind::WsBinary, id, &d),
                        Frame::Close(code, reason) => {
                            b.send(Kind::WsClose, id, serde_json::json!({ "code": code, "reason": reason }).to_string().as_bytes());
                            break;
                        }
                    };
                    if !ok { break }
                }
                // Closed (or the page went away without a close frame).
                if b.pending.lock().unwrap().sockets.remove(&id).is_some() {
                    b.send(Kind::WsClose, id, br#"{"code":1001,"reason":""}"#);
                }
            });
            Ok(Upgrade::Socket(Socket { protocol, send, recv }))
        })
    }
}

fn drop_request(bridge: &Bridge, id: u32) {
    let mut p = bridge.pending.lock().unwrap();
    p.heads.remove(&id);
    p.bodies.remove(&id);
}

fn drop_socket(bridge: &Bridge, id: u32) {
    let mut p = bridge.pending.lock().unwrap();
    p.opens.remove(&id);
    p.early.remove(&id);
    p.sockets.remove(&id);
}

struct Session {
    bridge: Arc<Bridge>,
    proxy: Proxy,
    /// Which window this is: a closed window's late `Destroyed` must not end the next one's session.
    turn: u64,
}

static TURNS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// The running session, at most one.
#[derive(Default)]
pub struct BoxBrowser(Mutex<Option<Session>>);

fn from_main<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
    if webview.label() == "main" { Ok(()) } else { Err("not allowed".into()) }
}

fn bridge<R: Runtime>(app: &AppHandle<R>) -> Option<Arc<Bridge>> {
    app.state::<BoxBrowser>().0.lock().unwrap().as_ref().map(|s| s.bridge.clone())
}

/// Ends the session (only `turn`'s, if given): the port closes, open requests end, the main page hears `Closed`.
fn end<R: Runtime>(app: &AppHandle<R>, turn: Option<u64>) {
    let session = {
        let mut current = app.state::<BoxBrowser>().0.lock().unwrap();
        if turn.is_some_and(|t| current.as_ref().is_some_and(|s| s.turn != t)) { return }
        current.take()
    };
    let Some(session) = session else { return };
    session.proxy.stop();
    session.bridge.send(Kind::Closed, 0, &[]);
    *session.bridge.pending.lock().unwrap() = Pending::default();
}

/// Only the proxy's own pages (and the webview's blank start) load in the browser window.
pub fn navigation_allowed(origin: &str, url: &Url) -> bool {
    match url.scheme() {
        "about" => matches!(url.as_str(), "about:blank" | "about:srcdoc"),
        "http" => url.origin().ascii_serialization() == origin,
        _ => false,
    }
}

/// For the app's navigation guard (external.rs): the browser window's rule.
pub fn allows<R: Runtime>(app: &AppHandle<R>, url: &Url) -> bool {
    let origin = app.state::<BoxBrowser>().0.lock().unwrap().as_ref().map(|s| s.proxy.origin());
    origin.is_some_and(|o| navigation_allowed(&o, url))
}

/// Opens the browser window (closing one that is open). `channel` is how requests reach the main page.
#[tauri::command]
pub async fn box_browser_start<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, channel: Channel<InvokeResponseBody>, title: String) -> Result<(), String> {
    from_main(&webview)?;
    box_browser_stop(app.clone(), webview)?;
    let bridge = Arc::new(Bridge { channel, next: AtomicU32::new(1), pending: Mutex::default() });
    let proxy = Proxy::start(Arc::new(MainPage(bridge.clone()))).await.map_err(|e| e.to_string())?;
    let entry = Url::parse(&proxy.entry_url()).map_err(|e| e.to_string())?;
    let turn = TURNS.fetch_add(1, Ordering::Relaxed);
    *app.state::<BoxBrowser>().0.lock().unwrap() = Some(Session { bridge, proxy, turn });
    let window = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(entry))
        .title(title)
        .inner_size(1280.0, 860.0)
        .min_inner_size(640.0, 480.0)
        .center()
        // Nothing of it stays on disk: the cookie with the session's secret lives as long as the window.
        .incognito(true)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build();
    let window = match window {
        Ok(w) => w,
        Err(e) => { end(&app, Some(turn)); return Err(e.to_string()) }
    };
    let handle = app.clone();
    window.on_window_event(move |ev| if let WindowEvent::Destroyed = ev { end(&handle, Some(turn)) });
    Ok(())
}

/// Closes the window and ends the session (no-op without one).
#[tauri::command]
pub fn box_browser_stop<R: Runtime>(app: AppHandle<R>, webview: Webview<R>) -> Result<(), String> {
    from_main(&webview)?;
    end(&app, None);
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.destroy(); }
    Ok(())
}

/// The answer's status and headers for request `id`, or why it failed.
#[tauri::command]
pub fn box_browser_head<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, id: u32, status: u16, headers: Headers, error: Option<String>) -> Result<(), String> {
    from_main(&webview)?;
    let Some(b) = bridge(&app) else { return Ok(()) };
    let tx = b.pending.lock().unwrap().heads.remove(&id);
    if let Some(tx) = tx { let _ = tx.send(match error { Some(e) => Err(e), None => Ok((status, headers)) }); }
    Ok(())
}

fn raw_id(request: &tauri::ipc::Request<'_>) -> Result<(u32, Vec<u8>), String> {
    let id = request.headers().get("x-id").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).ok_or("x-id")?;
    match request.body() {
        InvokeBody::Raw(b) => Ok((id, b.clone())),
        InvokeBody::Json(_) => Err("raw body expected".into()),
    }
}

/// A piece of request `id`'s body (raw invoke body, `x-id` header).
#[tauri::command]
pub fn box_browser_body<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    from_main(&webview)?;
    let (id, data) = raw_id(&request)?;
    let Some(b) = bridge(&app) else { return Ok(()) };
    let tx = b.pending.lock().unwrap().bodies.get(&id).cloned();
    if let Some(tx) = tx { let _ = tx.send(Ok(Bytes::from(data))); }
    Ok(())
}

/// Request `id`'s body is complete (or broke off with `error`).
#[tauri::command]
pub fn box_browser_end<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, id: u32, error: Option<String>) -> Result<(), String> {
    from_main(&webview)?;
    let Some(b) = bridge(&app) else { return Ok(()) };
    let tx = b.pending.lock().unwrap().bodies.remove(&id);
    if let (Some(tx), Some(e)) = (tx, error) { let _ = tx.send(Err(e)); }
    Ok(())
}

/// The box took WebSocket `id` (with this subprotocol) …
#[tauri::command]
pub fn box_browser_ws_opened<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, id: u32, protocol: Option<String>) -> Result<(), String> {
    from_main(&webview)?;
    let Some(b) = bridge(&app) else { return Ok(()) };
    let mut p = b.pending.lock().unwrap();
    if let (Some((tx, from_box)), Some(early)) = (p.opens.remove(&id), p.early.remove(&id)) {
        p.sockets.insert(id, early);
        let _ = tx.send((Ok(protocol.filter(|s| !s.is_empty())), from_box));
    }
    Ok(())
}

/// … or refused it (`status` 0: it could not be reached).
#[tauri::command]
pub fn box_browser_ws_failed<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, id: u32, status: u16) -> Result<(), String> {
    from_main(&webview)?;
    let Some(b) = bridge(&app) else { return Ok(()) };
    let mut p = b.pending.lock().unwrap();
    p.early.remove(&id);
    if let Some((tx, from_box)) = p.opens.remove(&id) {
        let _ = tx.send((Err(if status >= 400 { status } else { 502 }), from_box));
    }
    Ok(())
}

/// A message from the box on WebSocket `id` (raw body, `x-id`; `x-kind: text` for text messages).
#[tauri::command]
pub fn box_browser_ws_message<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    from_main(&webview)?;
    let (id, data) = raw_id(&request)?;
    let text = request.headers().get("x-kind").is_some_and(|v| v.as_bytes() == b"text");
    let frame = if text { Frame::Text(String::from_utf8(data).map_err(|_| "not UTF-8")?) } else { Frame::Binary(data) };
    let Some(b) = bridge(&app) else { return Ok(()) };
    let tx = b.pending.lock().unwrap().sockets.get(&id).cloned();
    if let Some(tx) = tx { let _ = tx.send(frame); }
    Ok(())
}

/// The box closed WebSocket `id`.
#[tauri::command]
pub fn box_browser_ws_closed<R: Runtime>(app: AppHandle<R>, webview: Webview<R>, id: u32, code: u16, reason: String) -> Result<(), String> {
    from_main(&webview)?;
    let Some(b) = bridge(&app) else { return Ok(()) };
    let tx = b.pending.lock().unwrap().sockets.remove(&id);
    if let Some(tx) = tx { let _ = tx.send(Frame::Close(code, reason)); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ok(s: &str) -> bool { navigation_allowed("http://127.0.0.1:41234", &Url::parse(s).unwrap()) }

    #[test]
    fn only_the_proxy_loads() {
        assert!(ok("http://127.0.0.1:41234/browser/"));
        assert!(ok("http://127.0.0.1:41234/.agentbox/enter?key=x"));
        assert!(ok("about:blank"));
        assert!(!ok("http://127.0.0.1:41235/browser/"));
        assert!(!ok("http://localhost:41234/browser/"));
        assert!(!ok("https://127.0.0.1:41234/browser/"));
        assert!(!ok("https://example.com/"));
        assert!(!ok("tauri://localhost/"));
        assert!(!ok("javascript:alert(1)"));
        assert!(!ok("file:///etc/passwd"));
        assert!(!ok("about:config"));
    }

    #[test]
    fn messages_carry_kind_and_id() {
        let InvokeResponseBody::Raw(m) = message(Kind::WsBinary, 0x01020304, &[9, 8]) else { panic!() };
        assert_eq!(m, vec![4, 1, 2, 3, 4, 9, 8]);
    }
}
