//! The box's browser page (`/browser/` on an agentbox) on `127.0.0.1` for the phone and desktop app.
//!
//! The page, its assets and the KasmVNC stream (HTTP plus one WebSocket) need a real origin. The app
//! reaches the box only over its own iroh connection, where the device id is the credential, so this
//! proxy opens that connection to the page of one webview and to nothing else:
//!
//! - it listens on 127.0.0.1 on a random port, only while the browser screen is open ([`Proxy::stop`]);
//! - every request needs the per-session secret: the webview enters once with it in the URL
//!   (`/.agentbox/enter?key=…`) and gets it as an HttpOnly cookie, so other apps and websites on the
//!   device, which can reach loopback too, get 403;
//! - Host must be this proxy (no DNS rebinding), Origin (HTTP and the WebSocket upgrade) must be this
//!   proxy or absent, and requests other sites start (`Sec-Fetch-Site`) are refused;
//! - only GET / HEAD of the page's own paths are forwarded (`/browser/…`, `/_next/static/…`,
//!   `/favicon.ico`), never `/hermes/…` or `/api/…`, and no dot segments;
//! - only a short list of request headers goes to the box: never the cookie with the secret.
//!
//! How the box is reached is the caller's: [`Upstream`] (the phone's Rust iroh client, the desktop
//! app's WASM client in its main window). The secret never appears in `Debug` output or logs.

use std::{
    convert::Infallible,
    fmt,
    future::Future,
    net::{Ipv4Addr, SocketAddr},
    pin::Pin,
    sync::Arc,
    task::{Context, Poll},
};

use base64::Engine;
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use http_body_util::{combinators::BoxBody, BodyExt, Full};
use hyper::{body::Frame as BodyFrame, header::HeaderValue, service::service_fn, Response, StatusCode};
use hyper_util::rt::TokioIo;
use tokio::{net::TcpListener, sync::{mpsc, watch}};
use tokio_websockets::{CloseCode, Message};

pub type Headers = Vec<(String, String)>;
pub type BoxFuture<T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send>>;

/// A request as it goes to the box: path with query, and only the headers [`FORWARD`] lets through.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    pub path: String,
    pub headers: Headers,
}

/// The box's answer; the body arrives in pieces (an error ends it early).
pub struct Reply {
    pub status: u16,
    pub headers: Headers,
    pub body: mpsc::Receiver<Result<Bytes, String>>,
}

impl Reply {
    /// An answer whose body is known up front.
    pub fn full(status: u16, headers: Headers, body: impl Into<Bytes>) -> Self {
        let (tx, rx) = mpsc::channel(1);
        let _ = tx.try_send(Ok(body.into()));
        Self { status, headers, body: rx }
    }
}

/// One WebSocket message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Frame {
    Text(String),
    Binary(Vec<u8>),
    Close(u16, String),
}

/// An open WebSocket to the box: `send` to it, `recv` from it. Dropping `send` closes it.
pub struct Socket {
    /// The subprotocol the box picked, if any.
    pub protocol: Option<String>,
    pub send: mpsc::Sender<Frame>,
    pub recv: mpsc::Receiver<Frame>,
}

pub enum Upgrade {
    Socket(Socket),
    /// The box did not accept the upgrade; its answer goes to the page as it is.
    Rejected(Reply),
}

/// How the proxy reaches the box. Both calls get only requests that passed every check.
pub trait Upstream: Send + Sync + 'static {
    fn request(&self, req: Request) -> BoxFuture<Reply>;
    fn websocket(&self, req: Request) -> BoxFuture<Upgrade>;
}

const COOKIE: &str = "agentbox_browser";
pub const ENTRY: &str = "/.agentbox/enter";
const START: &str = "/browser/";

/// Request headers the box may see. Everything else stays here: cookies (the secret), Origin and
/// Referer (this proxy's, not the box's), authorization, the box's own `x-agentbox-*` / `x-iroh-*`.
const FORWARD: &[&str] = &[
    "accept",
    "accept-encoding",
    "accept-language",
    "cache-control",
    "content-type",
    "if-match",
    "if-modified-since",
    "if-none-match",
    "if-range",
    "pragma",
    "range",
    "user-agent",
    "sec-websocket-protocol",
    // Next.js' client router (the page is a static export, its RSC payloads are files under /browser/).
    "rsc",
    "next-router-prefetch",
    "next-router-state-tree",
    "next-url",
];

/// Response headers that belong to one hop, plus cookies: the box sets none this page needs, and one
/// must never replace the secret.
const DROP_REPLY: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-connection",
    "transfer-encoding",
    "upgrade",
    "te",
    "trailer",
    "content-length",
    "set-cookie",
    "sec-websocket-accept",
];

/// Whether a path (without its query) belongs to the browser page.
pub fn allowed_path(path: &str) -> bool {
    if !path.starts_with('/') || path.contains('\\') || path.contains("//") {
        return false;
    }
    // Encoded separators and dots would let a path leave its prefix once the box decodes it.
    let lower = path.to_ascii_lowercase();
    if ["%2f", "%5c", "%2e", "%00"].iter().any(|bad| lower.contains(bad)) {
        return false;
    }
    let Some(decoded) = percent_decode(path) else { return false };
    if decoded.chars().any(|c| c.is_control()) || decoded.split('/').any(|s| s == "." || s == "..") {
        return false;
    }
    decoded == "/browser" || decoded.starts_with(START) || decoded.starts_with("/_next/static/") || decoded == "/favicon.ico"
}

fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Compares without an early exit, so the time taken tells nothing about the secret.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// What a request may do.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Verdict {
    /// The webview's first load: set the cookie, go to the page.
    Enter,
    Forward,
    Deny(StatusCode, &'static str),
}

pub(crate) struct Guard {
    port: u16,
    secret: String,
}

impl Guard {
    fn host(&self) -> String {
        format!("127.0.0.1:{}", self.port)
    }

    fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub(crate) fn check(&self, method: &str, uri: &str, headers: &hyper::HeaderMap, websocket: bool) -> Verdict {
        let header = |name: &str| headers.get_all(name).iter().filter_map(|v| v.to_str().ok()).collect::<Vec<_>>();
        // DNS rebinding: a website under another name that points at 127.0.0.1.
        if header("host") != [self.host().as_str()] {
            return Verdict::Deny(StatusCode::FORBIDDEN, "wrong host");
        }
        let origin = header("origin");
        if origin.len() > 1 || origin.first().is_some_and(|o| *o != self.origin()) {
            return Verdict::Deny(StatusCode::FORBIDDEN, "cross-origin request refused");
        }
        // Browsers always send Origin with an upgrade: one without comes from something else.
        if websocket && origin.is_empty() {
            return Verdict::Deny(StatusCode::FORBIDDEN, "cross-origin websocket refused");
        }
        if header("sec-fetch-site").iter().any(|s| !matches!(*s, "same-origin" | "none")) {
            return Verdict::Deny(StatusCode::FORBIDDEN, "cross-site request refused");
        }
        if method != "GET" && method != "HEAD" {
            return Verdict::Deny(StatusCode::METHOD_NOT_ALLOWED, "method not allowed");
        }
        let (path, query) = uri.split_once('?').unwrap_or((uri, ""));
        if path == ENTRY && !websocket {
            let key = query.split('&').find_map(|p| p.strip_prefix("key="));
            return match key {
                Some(key) if same(key, &self.secret) => Verdict::Enter,
                _ => Verdict::Deny(StatusCode::FORBIDDEN, "forbidden"),
            };
        }
        let cookie = header("cookie")
            .iter()
            .flat_map(|c| c.split(';'))
            .filter_map(|c| c.trim().split_once('='))
            .any(|(name, value)| name == COOKIE && same(value, &self.secret));
        if !cookie {
            return Verdict::Deny(StatusCode::FORBIDDEN, "forbidden");
        }
        if !allowed_path(path) || (websocket && !path.starts_with("/browser/stream/")) {
            return Verdict::Deny(StatusCode::NOT_FOUND, "not part of the browser page");
        }
        Verdict::Forward
    }
}

fn forward_headers(headers: &hyper::HeaderMap) -> Headers {
    headers
        .iter()
        .filter(|(name, _)| FORWARD.contains(&name.as_str()))
        .filter_map(|(name, value)| Some((name.as_str().to_string(), value.to_str().ok()?.to_string())))
        .collect()
}

type Body = BoxBody<Bytes, std::io::Error>;

fn full(body: impl Into<Bytes>) -> Body {
    Full::new(body.into()).map_err(|never| match never {}).boxed()
}

fn plain(status: StatusCode, text: &'static str) -> Response<Body> {
    let mut res = Response::new(full(text));
    *res.status_mut() = status;
    res.headers_mut().insert("content-type", HeaderValue::from_static("text/plain; charset=utf-8"));
    res.headers_mut().insert("cache-control", HeaderValue::from_static("no-store"));
    res
}

/// A reply body read from the upstream's channel.
struct ChannelBody(mpsc::Receiver<Result<Bytes, String>>);

impl hyper::body::Body for ChannelBody {
    type Data = Bytes;
    type Error = std::io::Error;
    fn poll_frame(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<BodyFrame<Bytes>, Self::Error>>> {
        self.0.poll_recv(cx).map(|chunk| chunk.map(|c| c.map(BodyFrame::data).map_err(std::io::Error::other)))
    }
}

fn reply(reply: Reply) -> Response<Body> {
    let status = StatusCode::from_u16(reply.status).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut res = Response::new(ChannelBody(reply.body).boxed());
    *res.status_mut() = status;
    let headers = res.headers_mut();
    for (name, value) in reply.headers {
        let name = name.to_ascii_lowercase();
        if DROP_REPLY.contains(&name.as_str()) {
            continue;
        }
        if let (Ok(name), Ok(value)) = (hyper::header::HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_str(&value)) {
            headers.append(name, value);
        }
    }
    // Nothing of another origin may show this page (the stream already says so itself).
    if !headers.contains_key("x-frame-options") {
        headers.insert("x-frame-options", HeaderValue::from_static("SAMEORIGIN"));
    }
    res
}

fn accept_key(key: &str) -> String {
    let mut sha = sha1_smol::Sha1::new();
    sha.update(key.as_bytes());
    sha.update(b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11");
    base64::engine::general_purpose::STANDARD.encode(sha.digest().bytes())
}

fn is_upgrade(req: &hyper::Request<hyper::body::Incoming>) -> bool {
    let has = |name: &str, token: &str| {
        req.headers()
            .get_all(name)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(','))
            .any(|v| v.trim().eq_ignore_ascii_case(token))
    };
    has("upgrade", "websocket") && has("connection", "upgrade")
}

struct Shared {
    guard: Guard,
    upstream: Arc<dyn Upstream>,
    stop: watch::Receiver<bool>,
}

async fn handle(shared: Arc<Shared>, mut req: hyper::Request<hyper::body::Incoming>) -> Result<Response<Body>, Infallible> {
    let websocket = is_upgrade(&req);
    let uri = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_else(|| "/".into());
    match shared.guard.check(req.method().as_str(), &uri, req.headers(), websocket) {
        Verdict::Deny(status, text) => return Ok(plain(status, text)),
        Verdict::Enter => {
            let mut res = plain(StatusCode::FOUND, "");
            let cookie = format!("{COOKIE}={}; Path=/; HttpOnly; SameSite=Strict", shared.guard.secret);
            res.headers_mut().insert("location", HeaderValue::from_static(START));
            res.headers_mut().insert("set-cookie", HeaderValue::from_str(&cookie).expect("hex cookie"));
            res.headers_mut().insert("referrer-policy", HeaderValue::from_static("no-referrer"));
            return Ok(res);
        }
        Verdict::Forward => {}
    }
    let upstream = Request { method: req.method().as_str().to_string(), path: uri, headers: forward_headers(req.headers()) };
    if !websocket {
        return Ok(match shared.upstream.request(upstream).await {
            Ok(r) => reply(r),
            Err(_) => plain(StatusCode::BAD_GATEWAY, "the box cannot be reached"),
        });
    }
    let Some(key) = req.headers().get("sec-websocket-key").and_then(|k| k.to_str().ok()).map(accept_key) else {
        return Ok(plain(StatusCode::BAD_REQUEST, "not a websocket request"));
    };
    let socket = match shared.upstream.websocket(upstream).await {
        Ok(Upgrade::Socket(socket)) => socket,
        Ok(Upgrade::Rejected(r)) => return Ok(reply(r)),
        Err(_) => return Ok(plain(StatusCode::BAD_GATEWAY, "the box cannot be reached")),
    };
    let mut res = Response::new(full(Bytes::new()));
    *res.status_mut() = StatusCode::SWITCHING_PROTOCOLS;
    let headers = res.headers_mut();
    headers.insert("upgrade", HeaderValue::from_static("websocket"));
    headers.insert("connection", HeaderValue::from_static("Upgrade"));
    headers.insert("sec-websocket-accept", HeaderValue::from_str(&key).expect("base64"));
    if let Some(p) = socket.protocol.as_deref().and_then(|p| HeaderValue::from_str(p).ok()) {
        headers.insert("sec-websocket-protocol", p);
    }
    let upgrade = hyper::upgrade::on(&mut req);
    let stop = shared.stop.clone();
    tokio::spawn(async move {
        if let Ok(upgraded) = upgrade.await {
            pump(tokio_websockets::ServerBuilder::new().serve(TokioIo::new(upgraded)), socket, stop).await;
        }
    });
    Ok(res)
}

/// Carries messages both ways until either side closes or the proxy stops.
async fn pump<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin>(
    mut page: tokio_websockets::WebSocketStream<S>,
    mut socket: Socket,
    mut stop: watch::Receiver<bool>,
) {
    loop {
        tokio::select! {
            from_page = page.next() => {
                let frame = match from_page {
                    Some(Ok(m)) if m.is_text() => Frame::Text(m.as_text().unwrap_or_default().to_string()),
                    Some(Ok(m)) if m.is_binary() => Frame::Binary(m.into_payload().to_vec()),
                    Some(Ok(m)) if m.is_close() => {
                        let (code, reason) = m.as_close().map(|(c, r)| (u16::from(c), r.to_string())).unwrap_or((1000, String::new()));
                        let _ = socket.send.send(Frame::Close(code, reason)).await;
                        break;
                    }
                    // Pings are answered by the stream itself.
                    Some(Ok(_)) => continue,
                    Some(Err(_)) | None => {
                        let _ = socket.send.send(Frame::Close(1001, String::new())).await;
                        break;
                    }
                };
                if socket.send.send(frame).await.is_err() {
                    let _ = page.send(Message::close(Some(CloseCode::GOING_AWAY), "")).await;
                    break;
                }
            }
            from_box = socket.recv.recv() => {
                let message = match from_box {
                    Some(Frame::Text(t)) => Message::text(t),
                    Some(Frame::Binary(b)) => Message::binary(b),
                    Some(Frame::Close(code, reason)) => {
                        let code = CloseCode::try_from(code).ok().filter(|c| !c.is_reserved()).unwrap_or(CloseCode::NORMAL_CLOSURE);
                        let _ = page.send(Message::close(Some(code), &reason)).await;
                        break;
                    }
                    None => {
                        let _ = page.send(Message::close(Some(CloseCode::GOING_AWAY), "")).await;
                        break;
                    }
                };
                if page.send(message).await.is_err() {
                    let _ = socket.send.send(Frame::Close(1001, String::new())).await;
                    break;
                }
            }
            _ = stopped(&mut stop) => {
                let _ = page.send(Message::close(Some(CloseCode::GOING_AWAY), "")).await;
                let _ = socket.send.send(Frame::Close(1001, String::new())).await;
                break;
            }
        }
    }
}

/// Resolves once the proxy stops (the watch guard never lives across an await).
async fn stopped(stop: &mut watch::Receiver<bool>) {
    let _ = stop.wait_for(|s| *s).await;
}

fn random_hex() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("system randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A running proxy. Stops when [`Proxy::stop`] is called or it is dropped: the port closes, open
/// connections and WebSockets end.
pub struct Proxy {
    port: u16,
    secret: String,
    stop: watch::Sender<bool>,
}

impl fmt::Debug for Proxy {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Proxy").field("port", &self.port).field("secret", &"…").finish()
    }
}

impl Proxy {
    /// Listens on 127.0.0.1 on a random free port. Must be called inside a Tokio runtime.
    pub async fn start(upstream: Arc<dyn Upstream>) -> std::io::Result<Self> {
        let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0))).await?;
        let port = listener.local_addr()?.port();
        let secret = random_hex();
        let (stop, stopped) = watch::channel(false);
        let shared = Arc::new(Shared { guard: Guard { port, secret: secret.clone() }, upstream, stop: stopped.clone() });
        tokio::spawn(accept(listener, shared, stopped));
        Ok(Self { port, secret, stop })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    /// The origin the page runs on (for a webview's navigation rule).
    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    /// Where the webview starts: it holds the secret, so it goes to the webview only, never into a log.
    pub fn entry_url(&self) -> String {
        format!("{}{ENTRY}?key={}", self.origin(), self.secret)
    }

    pub fn stop(&self) {
        self.stop.send_replace(true);
    }

    pub fn stopped(&self) -> bool {
        *self.stop.borrow()
    }
}

impl Drop for Proxy {
    fn drop(&mut self) {
        self.stop();
    }
}

async fn accept(listener: TcpListener, shared: Arc<Shared>, mut stop: watch::Receiver<bool>) {
    loop {
        let (stream, _) = tokio::select! {
            accepted = listener.accept() => match accepted {
                Ok(a) => a,
                Err(_) => continue,
            },
            _ = stopped(&mut stop) => return,
        };
        let shared = shared.clone();
        let mut stop = stop.clone();
        tokio::spawn(async move {
            let service = service_fn(move |req| handle(shared.clone(), req));
            let conn = hyper::server::conn::http1::Builder::new().serve_connection(TokioIo::new(stream), service).with_upgrades();
            tokio::select! {
                _ = conn => {}
                _ = stopped(&mut stop) => {}
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn guard() -> Guard {
        Guard { port: 4242, secret: "ab".repeat(32) }
    }

    fn headers(list: &[(&str, &str)]) -> hyper::HeaderMap {
        let mut map = hyper::HeaderMap::new();
        for (k, v) in list {
            map.append(hyper::header::HeaderName::from_bytes(k.as_bytes()).unwrap(), HeaderValue::from_str(v).unwrap());
        }
        map
    }

    fn signed(extra: &[(&str, &str)]) -> hyper::HeaderMap {
        let cookie = format!("other=1; {COOKIE}={}", "ab".repeat(32));
        let mut list = vec![("host", "127.0.0.1:4242"), ("cookie", cookie.as_str())];
        list.extend_from_slice(extra);
        headers(&list)
    }

    #[test]
    fn only_the_page_s_own_paths() {
        for ok in ["/browser", "/browser/", "/browser/stream/", "/browser/stream/websockify", "/browser/index.txt", "/_next/static/chunks/app-1.js", "/_next/static/media/geist%20sans.woff2", "/favicon.ico"] {
            assert!(allowed_path(ok), "{ok}");
        }
        for bad in [
            "/hermes/", "/hermes/api/sessions", "/api/auth/check", "/api/rpc/devices/list", "/", "/login/", "/browserx", "/_next/data/x",
            "/browser/../hermes/", "/browser/stream/../../api/x", "/browser/%2e%2e/hermes/", "/browser/%2E%2E/api", "/browser/..%2fapi",
            "/browser/%2fhermes", "/browser\\..\\hermes", "//browser/", "/browser//x", "/browser/./x", "/browser/%00", "/browser/%zz",
            "browser/", "/_next/static/../../hermes/",
        ] {
            assert!(!allowed_path(bad), "{bad}");
        }
    }

    #[test]
    fn enters_only_with_the_secret() {
        let g = guard();
        let h = headers(&[("host", "127.0.0.1:4242")]);
        assert_eq!(g.check("GET", &format!("{ENTRY}?key={}", "ab".repeat(32)), &h, false), Verdict::Enter);
        assert_eq!(g.check("GET", &format!("{ENTRY}?key={}", "ac".repeat(32)), &h, false), Verdict::Deny(StatusCode::FORBIDDEN, "forbidden"));
        assert_eq!(g.check("GET", ENTRY, &h, false), Verdict::Deny(StatusCode::FORBIDDEN, "forbidden"));
        assert_eq!(g.check("GET", &format!("{ENTRY}?key=ab"), &h, false), Verdict::Deny(StatusCode::FORBIDDEN, "forbidden"));
    }

    #[test]
    fn needs_the_cookie() {
        let g = guard();
        assert_eq!(g.check("GET", "/browser/", &headers(&[("host", "127.0.0.1:4242")]), false), Verdict::Deny(StatusCode::FORBIDDEN, "forbidden"));
        let wrong = headers(&[("host", "127.0.0.1:4242"), ("cookie", &format!("{COOKIE}={}", "cd".repeat(32)))]);
        assert_eq!(g.check("GET", "/browser/", &wrong, false), Verdict::Deny(StatusCode::FORBIDDEN, "forbidden"));
        assert_eq!(g.check("GET", "/browser/", &signed(&[]), false), Verdict::Forward);
        assert_eq!(g.check("GET", "/hermes/api/sessions", &signed(&[]), false), Verdict::Deny(StatusCode::NOT_FOUND, "not part of the browser page"));
    }

    #[test]
    fn refuses_other_hosts_origins_and_sites() {
        let g = guard();
        let cookie = format!("{COOKIE}={}", "ab".repeat(32));
        for host in ["localhost:4242", "127.0.0.1:4243", "evil.example:4242", "127.0.0.1"] {
            let h = headers(&[("host", host), ("cookie", &cookie)]);
            assert_eq!(g.check("GET", "/browser/", &h, false), Verdict::Deny(StatusCode::FORBIDDEN, "wrong host"), "{host}");
        }
        for origin in ["http://127.0.0.1:4243", "http://localhost:4242", "https://example.com", "null"] {
            assert_eq!(g.check("GET", "/browser/", &signed(&[("origin", origin)]), false), Verdict::Deny(StatusCode::FORBIDDEN, "cross-origin request refused"), "{origin}");
            assert_eq!(g.check("GET", "/browser/stream/websockify", &signed(&[("origin", origin)]), true), Verdict::Deny(StatusCode::FORBIDDEN, "cross-origin request refused"), "{origin}");
        }
        assert_eq!(g.check("GET", "/browser/", &signed(&[("origin", "http://127.0.0.1:4242")]), false), Verdict::Forward);
        assert_eq!(g.check("GET", "/browser/", &signed(&[("sec-fetch-site", "cross-site")]), false), Verdict::Deny(StatusCode::FORBIDDEN, "cross-site request refused"));
        assert_eq!(g.check("GET", "/browser/", &signed(&[("sec-fetch-site", "same-site")]), false), Verdict::Deny(StatusCode::FORBIDDEN, "cross-site request refused"));
        assert_eq!(g.check("GET", "/browser/", &signed(&[("sec-fetch-site", "same-origin")]), false), Verdict::Forward);
    }

    #[test]
    fn websockets_only_to_the_stream_and_with_an_origin() {
        let g = guard();
        let origin = ("origin", "http://127.0.0.1:4242");
        assert_eq!(g.check("GET", "/browser/stream/websockify", &signed(&[origin]), true), Verdict::Forward);
        assert_eq!(g.check("GET", "/browser/stream/websockify", &signed(&[]), true), Verdict::Deny(StatusCode::FORBIDDEN, "cross-origin websocket refused"));
        assert_eq!(g.check("GET", "/browser/", &signed(&[origin]), true), Verdict::Deny(StatusCode::NOT_FOUND, "not part of the browser page"));
        assert_eq!(g.check("GET", "/hermes/api/events", &signed(&[origin]), true), Verdict::Deny(StatusCode::NOT_FOUND, "not part of the browser page"));
    }

    #[test]
    fn reads_only() {
        let g = guard();
        for method in ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"] {
            assert_eq!(g.check(method, "/browser/", &signed(&[]), false), Verdict::Deny(StatusCode::METHOD_NOT_ALLOWED, "method not allowed"));
        }
        assert_eq!(g.check("HEAD", "/browser/", &signed(&[]), false), Verdict::Forward);
    }

    #[test]
    fn the_secret_stays_here() {
        let h = signed(&[("authorization", "Bearer x"), ("origin", "http://127.0.0.1:4242"), ("referer", "http://127.0.0.1:4242/browser/"), ("x-iroh-remote-id", "f00"), ("accept", "text/html"), ("rsc", "1")]);
        let out = forward_headers(&h);
        assert_eq!(out, vec![("accept".to_string(), "text/html".to_string()), ("rsc".to_string(), "1".to_string())]);
        let proxy = Proxy { port: 1, secret: "ab".repeat(32), stop: watch::channel(false).0 };
        assert!(!format!("{proxy:?}").contains(&"ab".repeat(32)));
    }

    #[test]
    fn websocket_accept_key() {
        // RFC 6455, section 1.3.
        assert_eq!(accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }
}
