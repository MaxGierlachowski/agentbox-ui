//! iroh-fetch for React Native.
//!
//! A thin UniFFI layer over iroh-bridge's `client-core`, the iroh-http/1 client that the iroh-fetch
//! WASM build and its Node.js addon share. It speaks exactly the protocol of `iroh-gateway`, so the
//! backend stays unchanged. Unlike the browser build it runs on iroh's native preset: real UDP
//! sockets, address publishing and lookup, so a phone hole-punches a direct path to the gateway and
//! uses the relay only until then (or when that fails).
//!
//! Kotlin (Android) and Swift (iOS) get generated bindings; the Expo module wraps them for JS.
//! Every call runs on one shared multi-threaded Tokio runtime owned by this library, so the
//! foreign side never needs to know about Tokio.

use std::{
    future::Future,
    io::Write,
    sync::{Arc, LazyLock},
    time::Duration,
};

use client_core::{Body, Client, Options, Profile, RequestHead, ResponseBody};
use flate2::write::GzDecoder;
use tokio::{
    io::AsyncWriteExt,
    sync::{Mutex, watch},
};

uniffi::setup_scaffolding!();

mod browser;
mod handover;

static RUNTIME: LazyLock<tokio::runtime::Runtime> = LazyLock::new(|| {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .thread_name("iroh")
        .enable_all()
        .build()
        .expect("tokio runtime")
});

/// Runs `fut` on the library's runtime and waits for it from whatever executor the binding uses.
async fn on_runtime<T: Send + 'static>(fut: impl Future<Output = Result<T, IrohError>> + Send + 'static) -> Result<T, IrohError> {
    RUNTIME.spawn(fut).await.map_err(|e| IrohError::Failed(format!("task failed: {e}")))?
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
#[uniffi(flat_error)]
pub enum IrohError {
    #[error("{0}")]
    Failed(String),
    #[error("timed out after {0} ms")]
    Timeout(u64),
}

impl From<anyhow::Error> for IrohError {
    fn from(e: anyhow::Error) -> Self {
        IrohError::Failed(format!("{e:#}"))
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct Header {
    pub name: String,
    pub value: String,
}

fn pairs(headers: Vec<Header>) -> Vec<(String, String)> {
    headers.into_iter().map(|h| (h.name, h.value)).collect()
}

fn records(headers: Vec<(String, String)>) -> Vec<Header> {
    headers.into_iter().map(|(name, value)| Header { name, value }).collect()
}

/// Asks an agentbox for packed answers. Its proxy packs JSON only, never a live stream.
fn accept_gzip(headers: &mut Vec<(String, String)>) {
    headers.push(("accept-encoding".into(), "gzip".into()));
    headers.push(("x-agentbox-compress".into(), "1".into()));
}

/// A response body as the backend wrote it: unpacked, if it came packed.
struct Unpacked {
    body: ResponseBody,
    gunzip: Option<GzDecoder<Vec<u8>>>,
}

impl Unpacked {
    fn new(body: ResponseBody, headers: &[(String, String)]) -> Self {
        let gzip = headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v.eq_ignore_ascii_case("gzip"));
        Self { body, gunzip: gzip.then(|| GzDecoder::new(Vec::new())) }
    }

    async fn next_chunk(&mut self) -> Result<Option<Vec<u8>>, IrohError> {
        while let Some(chunk) = self.body.next_chunk().await? {
            let Some(gunzip) = &mut self.gunzip else { return Ok(Some(chunk.to_vec())) };
            let text = unpack(gunzip, &chunk)?;
            // A chunk may hold only the start of a block.
            if !text.is_empty() {
                return Ok(Some(text));
            }
        }
        Ok(None)
    }
}

fn unpack(gunzip: &mut GzDecoder<Vec<u8>>, chunk: &[u8]) -> Result<Vec<u8>, IrohError> {
    gunzip.write_all(chunk).and_then(|_| gunzip.flush()).map_err(|e| IrohError::Failed(format!("packed answer: {e}")))?;
    Ok(std::mem::take(gunzip.get_mut()))
}

/// One local iroh endpoint that can talk to any number of gateways (one connection each).
#[derive(uniffi::Object)]
pub struct IrohClient {
    inner: Arc<Client>,
    /// The proxy of the box's browser page while its screen is open (`start_browser`).
    browser: std::sync::Mutex<Option<box_browser_proxy::Proxy>>,
}

#[uniffi::export]
impl IrohClient {
    /// `relay_url`: comma-separated relay URLs (`n0` = n0's public relays; empty = n0's relays).
    /// `secret_key`: 64 hex chars; without it a new identity is generated (read it back with
    /// `secret_key()` and keep it in the platform keystore so the endpoint id stays stable).
    #[uniffi::constructor]
    pub async fn create(relay_url: Option<String>, relay_token: Option<String>, secret_key: Option<String>) -> Result<Arc<Self>, IrohError> {
        on_runtime(async move {
            let client = Client::create(Profile::Native, Options { relay_url, relay_token, secret_key }).await?;
            Ok(Arc::new(Self { inner: Arc::new(client), browser: Default::default() }))
        })
        .await
    }

    /// This client's endpoint id (what the gateway allow-lists after pairing).
    pub fn endpoint_id(&self) -> String {
        self.inner.endpoint_id()
    }

    /// This client's secret key as hex. Whoever has it can act as this device.
    pub fn secret_key(&self) -> String {
        self.inner.secret_key()
    }

    /// Why the home relay can't be used, if it can't.
    pub fn relay_problem(&self) -> Option<String> {
        self.inner.relay_problem()
    }

    /// JSON `{ kind: "direct" | "relay" | "none", paths: [{ kind, addr, selected, rttMs }] }`, or
    /// `None` without a connection to `remote`.
    pub fn connection_info(&self, remote: String) -> Result<Option<String>, IrohError> {
        let info = self.inner.connection_info(&remote)?;
        Ok(info.map(|i| serde_json::to_string(&i).unwrap_or_default()))
    }

    /// Dials `remote` now instead of on the first request.
    pub async fn connect(&self, remote: String, relay: Option<String>, timeout_ms: u64) -> Result<(), IrohError> {
        let client = self.inner.clone();
        on_runtime(with_timeout(timeout_ms, async move { Ok(client.connect(&remote, relay.as_deref()).await?) })).await
    }

    /// Sends one HTTP request; resolves once the response head arrived. The body uploads meanwhile.
    /// `timeout_ms` (0 = none) bounds the time until the head arrives, not the body.
    #[allow(clippy::too_many_arguments)]
    pub async fn request(
        &self,
        remote: String,
        relay: Option<String>,
        method: String,
        path: String,
        headers: Vec<Header>,
        body: Vec<u8>,
        timeout_ms: u64,
    ) -> Result<Arc<IrohResponse>, IrohError> {
        let client = self.inner.clone();
        on_runtime(with_timeout(timeout_ms, async move {
            let mut headers = pairs(headers);
            accept_gzip(&mut headers);
            let head = RequestHead { method, path, headers, websocket: false };
            let (resp, body) = client.request(&remote, relay.as_deref(), head, Body::Bytes(body)).await?;
            Ok(Arc::new(IrohResponse::new(resp, body)))
        }))
        .await
    }

    /// GETs `path` and writes the body to `dest` (images, audio: the UI shows local files).
    /// Returns the response head; the file is only complete when the status is 2xx.
    pub async fn download(
        &self,
        remote: String,
        relay: Option<String>,
        path: String,
        headers: Vec<Header>,
        dest: String,
        timeout_ms: u64,
    ) -> Result<ResponseInfo, IrohError> {
        let client = self.inner.clone();
        on_runtime(with_timeout(timeout_ms, async move {
            let head = RequestHead { method: "GET".into(), path, headers: pairs(headers), websocket: false };
            let (resp, mut body) = client.request(&remote, relay.as_deref(), head, Body::Bytes(Vec::new())).await?;
            let info = ResponseInfo { status: resp.status, headers: records(resp.headers) };
            if (200..300).contains(&info.status) {
                let tmp = format!("{dest}.part");
                let mut file = tokio::fs::File::create(&tmp).await.map_err(|e| IrohError::Failed(format!("{tmp}: {e}")))?;
                while let Some(chunk) = body.next_chunk().await? {
                    file.write_all(&chunk).await.map_err(|e| IrohError::Failed(e.to_string()))?;
                }
                file.flush().await.map_err(|e| IrohError::Failed(e.to_string()))?;
                tokio::fs::rename(&tmp, &dest).await.map_err(|e| IrohError::Failed(e.to_string()))?;
            } else {
                body.cancel();
            }
            Ok(info)
        }))
        .await
    }

    /// Serves the box's browser page (`/browser/`, its assets and the stream's WebSocket) of `remote`
    /// on 127.0.0.1 for one webview, through this client. Returns the URL the webview opens first; it
    /// holds the session's secret, so it goes to the webview only. One at a time: a new one ends the old.
    pub async fn start_browser(&self, remote: String, relay: Option<String>) -> Result<String, IrohError> {
        self.stop_browser();
        let upstream = Arc::new(browser::IrohUpstream { client: self.inner.clone(), remote, relay });
        let proxy = on_runtime(async move { box_browser_proxy::Proxy::start(upstream).await.map_err(|e| IrohError::Failed(format!("browser proxy: {e}"))) }).await?;
        let url = proxy.entry_url();
        *self.browser.lock().expect("poisoned") = Some(proxy);
        Ok(url)
    }

    /// Ends the browser page's proxy: the port closes, its connections and WebSockets end.
    pub fn stop_browser(&self) {
        if let Some(proxy) = self.browser.lock().expect("poisoned").take() {
            proxy.stop();
        }
    }

    /// Closes all connections and the local endpoint (not `close`: that is the bindings' destructor).
    pub async fn shutdown(&self) {
        self.stop_browser();
        let client = self.inner.clone();
        let _ = on_runtime(async move {
            client.close().await;
            Ok(())
        })
        .await;
    }
}

async fn with_timeout<T>(ms: u64, fut: impl Future<Output = Result<T, IrohError>>) -> Result<T, IrohError> {
    if ms == 0 {
        return fut.await;
    }
    tokio::time::timeout(Duration::from_millis(ms), fut).await.unwrap_or(Err(IrohError::Timeout(ms)))
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct ResponseInfo {
    pub status: u16,
    pub headers: Vec<Header>,
}

/// A response head plus its streamed body. Dropping it (or `cancel()`) tells the gateway to stop.
#[derive(uniffi::Object)]
pub struct IrohResponse {
    info: ResponseInfo,
    body: Arc<Mutex<Unpacked>>,
    cancelled: watch::Sender<bool>,
}

impl IrohResponse {
    fn new(head: client_core::ResponseHead, body: ResponseBody) -> Self {
        Self {
            body: Arc::new(Mutex::new(Unpacked::new(body, &head.headers))),
            info: ResponseInfo { status: head.status, headers: records(head.headers) },
            cancelled: watch::Sender::new(false),
        }
    }
}

#[uniffi::export]
impl IrohResponse {
    pub fn status(&self) -> u16 {
        self.info.status
    }

    pub fn headers(&self) -> Vec<Header> {
        self.info.headers.clone()
    }

    /// The next body chunk (as it arrives), or `None` at the end or after `cancel()`.
    pub async fn read(&self) -> Result<Option<Vec<u8>>, IrohError> {
        let body = self.body.clone();
        let mut cancelled = self.cancelled.subscribe();
        on_runtime(async move {
            let mut body = body.lock().await;
            if *cancelled.borrow() {
                body.body.cancel();
                return Ok(None);
            }
            tokio::select! {
                chunk = body.next_chunk() => chunk,
                _ = cancelled.wait_for(|c| *c) => {
                    body.body.cancel();
                    Ok(None)
                }
            }
        })
        .await
    }

    /// The whole remaining body (small JSON responses).
    pub async fn bytes(&self) -> Result<Vec<u8>, IrohError> {
        let body = self.body.clone();
        on_runtime(async move {
            let mut body = body.lock().await;
            let mut out = Vec::new();
            while let Some(chunk) = body.next_chunk().await? {
                out.extend_from_slice(&chunk);
            }
            Ok(out)
        })
        .await
    }

    /// Stops the transfer; a pending `read()` resolves to `None`.
    pub fn cancel(&self) {
        self.cancelled.send_replace(true);
        if let Ok(mut body) = self.body.try_lock() {
            body.body.cancel();
        }
    }
}

/// Library version plus the iroh-bridge protocol it speaks, for the app's about screen.
#[uniffi::export]
pub fn library_info() -> String {
    format!("hermes-iroh {} · iroh-bridge v0.6.3 (iroh-http/1) · iroh 1.4.1", env!("CARGO_PKG_VERSION"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{Compression, write::GzEncoder};

    #[test]
    fn unpacks_an_answer_that_arrives_in_pieces() {
        let text = r#"{"title":"Rechnung prüfen"}"#.repeat(500);
        let mut gzip = GzEncoder::new(Vec::new(), Compression::default());
        gzip.write_all(text.as_bytes()).unwrap();
        let packed = gzip.finish().unwrap();
        let mut gunzip = GzDecoder::new(Vec::new());
        let out: Vec<u8> = packed.chunks(7).flat_map(|chunk| unpack(&mut gunzip, chunk).unwrap()).collect();
        assert_eq!(out, text.as_bytes());
        assert!(unpack(&mut GzDecoder::new(Vec::new()), b"not packed at all").is_err());
    }
}
