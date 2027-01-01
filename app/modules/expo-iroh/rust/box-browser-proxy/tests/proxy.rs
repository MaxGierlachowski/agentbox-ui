//! The proxy over real sockets, with a stand-in for the box.

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use box_browser_proxy::{BoxFuture, Frame, Proxy, Reply, Request, Socket, Upgrade, Upstream, ENTRY};
use futures_util::{SinkExt, StreamExt};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    sync::mpsc,
};
use tokio_websockets::{ClientBuilder, Message};

/// Answers every page request with its path and echoes WebSocket messages back, reversed if binary.
#[derive(Default)]
struct FakeBox {
    seen: Mutex<Vec<Request>>,
}

impl Upstream for FakeBox {
    fn request(&self, req: Request) -> BoxFuture<Reply> {
        self.seen.lock().unwrap().push(req.clone());
        Box::pin(async move {
            let (tx, rx) = mpsc::channel(4);
            // In pieces, as a stream would come.
            tokio::spawn(async move {
                let _ = tx.send(Ok(format!("page {} ", req.method).into())).await;
                let _ = tx.send(Ok(req.path.into())).await;
            });
            Ok(Reply { status: 200, headers: vec![("content-type".into(), "text/plain".into()), ("set-cookie".into(), "agentbox_browser=evil".into()), ("content-length".into(), "999".into())], body: rx })
        })
    }

    fn websocket(&self, req: Request) -> BoxFuture<Upgrade> {
        self.seen.lock().unwrap().push(req.clone());
        Box::pin(async move {
            if req.path.contains("refuse") {
                return Ok(Upgrade::Rejected(Reply::full(404, vec![], "no stream")));
            }
            let (to_box, mut box_rx) = mpsc::channel::<Frame>(16);
            let (box_tx, from_box) = mpsc::channel::<Frame>(16);
            tokio::spawn(async move {
                let _ = box_tx.send(Frame::Text("hello from the box".into())).await;
                while let Some(frame) = box_rx.recv().await {
                    let reply = match frame {
                        Frame::Binary(mut b) => { b.reverse(); Frame::Binary(b) }
                        Frame::Close(code, reason) => { let _ = box_tx.send(Frame::Close(code, reason)).await; break }
                        other => other,
                    };
                    if box_tx.send(reply).await.is_err() { break }
                }
            });
            Ok(Upgrade::Socket(Socket { protocol: Some("binary".into()), send: to_box, recv: from_box }))
        })
    }
}

async fn start() -> (Proxy, Arc<FakeBox>) {
    let fake = Arc::new(FakeBox::default());
    (Proxy::start(fake.clone()).await.unwrap(), fake)
}

/// One HTTP/1.1 request; returns the status line + headers, and the body.
async fn get(port: u16, path: &str, headers: &[(&str, &str)]) -> (String, String) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let mut req = format!("GET {path} HTTP/1.1\r\nconnection: close\r\n");
    for (k, v) in headers { req.push_str(&format!("{k}: {v}\r\n")) }
    req.push_str("\r\n");
    s.write_all(req.as_bytes()).await.unwrap();
    let mut out = Vec::new();
    s.read_to_end(&mut out).await.unwrap();
    let text = String::from_utf8_lossy(&out).to_string();
    let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    (head.to_string(), dechunk(head, body))
}

fn dechunk(head: &str, body: &str) -> String {
    if !head.to_ascii_lowercase().contains("transfer-encoding: chunked") { return body.to_string() }
    let mut out = String::new();
    let mut rest = body;
    while let Some((size, tail)) = rest.split_once("\r\n") {
        let n = usize::from_str_radix(size.trim(), 16).unwrap_or(0);
        if n == 0 { break }
        out.push_str(&tail[..n]);
        rest = &tail[n + 2..];
    }
    out
}

fn status(head: &str) -> u16 {
    head.split_whitespace().nth(1).unwrap().parse().unwrap()
}

/// Enters with the secret like the webview does; returns the Host value and the cookie.
async fn enter(proxy: &Proxy) -> (String, String) {
    let host = format!("127.0.0.1:{}", proxy.port());
    let path = proxy.entry_url().strip_prefix(&proxy.origin()).unwrap().to_string();
    let (head, _) = get(proxy.port(), &path, &[("host", &host)]).await;
    assert_eq!(status(&head), 302, "{head}");
    assert!(head.to_ascii_lowercase().contains("location: /browser/"));
    let cookie = head.lines().find_map(|l| l.strip_prefix("set-cookie: ")).expect("cookie").split(';').next().unwrap().to_string();
    assert!(head.contains("HttpOnly") && head.contains("SameSite=Strict"));
    (host, cookie)
}

#[tokio::test]
async fn http_through_the_proxy() {
    let (proxy, fake) = start().await;
    let (host, cookie) = enter(&proxy).await;
    let (head, body) = get(proxy.port(), "/browser/?x=1", &[("host", &host), ("cookie", &cookie), ("accept", "text/html"), ("authorization", "Bearer nope")]).await;
    assert_eq!(status(&head), 200, "{head}");
    assert_eq!(body, "page GET /browser/?x=1");
    let lower = head.to_ascii_lowercase();
    // The box's cookie and its length (the body is streamed) stay out, a frame rule comes in.
    assert!(!lower.contains("set-cookie") && !lower.contains("content-length: 999"), "{head}");
    assert!(lower.contains("x-frame-options: sameorigin"));
    let seen = fake.seen.lock().unwrap().clone();
    assert_eq!(seen, vec![Request { method: "GET".into(), path: "/browser/?x=1".into(), headers: vec![("accept".into(), "text/html".into())] }]);
    assert!(!format!("{seen:?}").contains(cookie.split('=').nth(1).unwrap()), "the secret went to the box");
}

#[tokio::test]
async fn refused_without_the_secret() {
    let (proxy, fake) = start().await;
    let host = format!("127.0.0.1:{}", proxy.port());
    let (head, _) = get(proxy.port(), "/browser/", &[("host", &host)]).await;
    assert_eq!(status(&head), 403);
    let (head, _) = get(proxy.port(), "/browser/", &[("host", &host), ("cookie", "agentbox_browser=0000")]).await;
    assert_eq!(status(&head), 403);
    let (head, _) = get(proxy.port(), &format!("{ENTRY}?key={}", "0".repeat(64)), &[("host", &host)]).await;
    assert_eq!(status(&head), 403);
    assert!(fake.seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn wrong_host_or_origin() {
    let (proxy, fake) = start().await;
    let (host, cookie) = enter(&proxy).await;
    let (head, _) = get(proxy.port(), "/browser/", &[("host", &format!("evil.example:{}", proxy.port())), ("cookie", &cookie)]).await;
    assert_eq!(status(&head), 403);
    let (head, _) = get(proxy.port(), "/browser/", &[("host", &host), ("cookie", &cookie), ("origin", "https://evil.example")]).await;
    assert_eq!(status(&head), 403);
    let (head, _) = get(proxy.port(), "/browser/", &[("host", &host), ("cookie", &cookie), ("sec-fetch-site", "cross-site")]).await;
    assert_eq!(status(&head), 403);
    let ws = ClientBuilder::from_uri(format!("ws://{host}/browser/stream/websockify").parse().unwrap())
        .add_header("cookie".try_into().unwrap(), cookie.parse().unwrap()).unwrap()
        .add_header("origin".try_into().unwrap(), "https://evil.example".parse().unwrap()).unwrap()
        .connect().await;
    assert!(ws.is_err());
    assert!(fake.seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn forbidden_paths() {
    let (proxy, fake) = start().await;
    let (host, cookie) = enter(&proxy).await;
    for path in ["/hermes/", "/hermes/api/sessions", "/api/rpc/devices/list", "/browser/../hermes/", "/browser/%2e%2e/api/x", "/"] {
        let (head, _) = get(proxy.port(), path, &[("host", &host), ("cookie", &cookie)]).await;
        assert!(matches!(status(&head), 400 | 404), "{path}: {head}");
    }
    assert!(fake.seen.lock().unwrap().is_empty());
}

fn client(host: &str, cookie: &str, path: &str) -> ClientBuilder<'static> {
    ClientBuilder::from_uri(format!("ws://{host}{path}").parse().unwrap())
        .add_header("cookie".try_into().unwrap(), cookie.parse().unwrap()).unwrap()
        .add_header("origin".try_into().unwrap(), format!("http://{host}").parse().unwrap()).unwrap()
        .add_header("sec-websocket-protocol".try_into().unwrap(), "binary".parse().unwrap()).unwrap()
}

#[tokio::test]
async fn websocket_both_ways() {
    let (proxy, fake) = start().await;
    let (host, cookie) = enter(&proxy).await;
    let (mut ws, res) = client(&host, &cookie, "/browser/stream/websockify").connect().await.unwrap();
    assert_eq!(res.headers().get("sec-websocket-protocol").unwrap(), "binary");
    let first = ws.next().await.unwrap().unwrap();
    assert_eq!(first.as_text(), Some("hello from the box"));
    let big: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    ws.send(Message::binary(big.clone())).await.unwrap();
    let back = ws.next().await.unwrap().unwrap();
    assert!(back.is_binary());
    let mut expected = big;
    expected.reverse();
    assert_eq!(back.into_payload().to_vec(), expected);
    ws.send(Message::text("text too")).await.unwrap();
    assert_eq!(ws.next().await.unwrap().unwrap().as_text(), Some("text too"));
    let seen = fake.seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].path, "/browser/stream/websockify");
    assert_eq!(seen[0].headers, vec![("sec-websocket-protocol".to_string(), "binary".to_string())]);
}

#[tokio::test]
async fn websocket_the_box_refuses() {
    let (proxy, _) = start().await;
    let (host, cookie) = enter(&proxy).await;
    assert!(client(&host, &cookie, "/browser/stream/refuse").connect().await.is_err());
}

#[tokio::test]
async fn closed_after_stop() {
    let (proxy, _) = start().await;
    let (host, cookie) = enter(&proxy).await;
    let (mut ws, _) = client(&host, &cookie, "/browser/stream/websockify").connect().await.unwrap();
    ws.next().await.unwrap().unwrap();
    proxy.stop();
    // The open socket ends…
    let end = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            match ws.next().await {
                Some(Ok(m)) if m.is_close() => break,
                Some(Ok(_)) => continue,
                _ => break,
            }
        }
    })
    .await;
    assert!(end.is_ok(), "websocket still open after stop");
    // …and nothing listens any more.
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(TcpStream::connect(("127.0.0.1", proxy.port())).await.is_err());
}

#[tokio::test]
async fn closed_when_dropped() {
    let (proxy, _) = start().await;
    let port = proxy.port();
    drop(proxy);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(TcpStream::connect(("127.0.0.1", port)).await.is_err());
}
