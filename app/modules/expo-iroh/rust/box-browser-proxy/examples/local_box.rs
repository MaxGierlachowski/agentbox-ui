//! Try the proxy with a real browser page on an agentbox itself, without iroh: the upstream routes like
//! the box's Caddy does for these paths (`/browser/stream/*` → KasmVNC on :6901, the rest → agentbox on
//! :7777). Run on the box:
//!
//!   cargo run -p box-browser-proxy --example local_box -- /tmp/some-dir/entry-url
//!
//! It writes the entry URL (it holds the secret) to that file with mode 600 and prints only the port.
//! Stops after 10 minutes or on Ctrl-C.

use std::{sync::Arc, time::Duration};

use box_browser_proxy::{BoxFuture, Frame, Proxy, Reply, Request, Socket, Upgrade, Upstream};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Empty};
use hyper_util::rt::TokioIo;
use tokio::{net::TcpStream, sync::mpsc};
use tokio_websockets::{ClientBuilder, Message};

struct LocalBox;

fn target(path: &str) -> (u16, String) {
    match path.strip_prefix("/browser/stream") {
        Some(rest) => (6901, if rest.is_empty() { "/".into() } else { rest.into() }),
        None => (7777, path.into()),
    }
}

impl Upstream for LocalBox {
    fn request(&self, req: Request) -> BoxFuture<Reply> {
        Box::pin(async move {
            let (port, path) = target(&req.path);
            let stream = TcpStream::connect(("127.0.0.1", port)).await.map_err(|e| e.to_string())?;
            let (mut send, conn) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await.map_err(|e| e.to_string())?;
            tokio::spawn(conn);
            let mut builder = hyper::Request::builder().method(req.method.as_str()).uri(path).header("host", format!("127.0.0.1:{port}"));
            for (k, v) in &req.headers {
                builder = builder.header(k, v);
            }
            let res = send.send_request(builder.body(Empty::<Bytes>::new()).unwrap()).await.map_err(|e| e.to_string())?;
            let status = res.status().as_u16();
            let headers = res.headers().iter().filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string()))).collect();
            let (tx, rx) = mpsc::channel(8);
            let mut body = res.into_body();
            tokio::spawn(async move {
                while let Some(frame) = body.frame().await {
                    match frame {
                        Ok(f) => {
                            if let Ok(data) = f.into_data() {
                                if tx.send(Ok(data)).await.is_err() {
                                    break;
                                }
                            }
                        }
                        Err(e) => {
                            let _ = tx.send(Err(e.to_string())).await;
                            break;
                        }
                    }
                }
            });
            Ok(Reply { status, headers, body: rx })
        })
    }

    fn websocket(&self, req: Request) -> BoxFuture<Upgrade> {
        Box::pin(async move {
            let (port, path) = target(&req.path);
            let mut builder = ClientBuilder::from_uri(format!("ws://127.0.0.1:{port}{path}").parse().map_err(|e| format!("{e}"))?)
                // Caddy's iroh listener adds this for KasmVNC when the client sends no Origin.
                .add_header("origin".try_into().unwrap(), format!("http://127.0.0.1:{port}").parse().unwrap())
                .map_err(|e| e.to_string())?;
            for (k, v) in &req.headers {
                if k == "sec-websocket-protocol" {
                    builder = builder.add_header(k.as_str().try_into().unwrap(), v.parse().unwrap()).map_err(|e| e.to_string())?;
                }
            }
            let (ws, res) = builder.connect().await.map_err(|e| e.to_string())?;
            let protocol = res.headers().get("sec-websocket-protocol").and_then(|v| v.to_str().ok()).map(str::to_string);
            let (mut sink, mut stream) = ws.split();
            let (to_box, mut outgoing) = mpsc::channel::<Frame>(32);
            let (incoming, from_box) = mpsc::channel::<Frame>(32);
            tokio::spawn(async move {
                while let Some(Ok(m)) = stream.next().await {
                    let frame = if m.is_binary() { Frame::Binary(m.into_payload().to_vec()) } else if let Some(t) = m.as_text() { Frame::Text(t.into()) } else if m.is_close() { Frame::Close(1000, String::new()) } else { continue };
                    if incoming.send(frame).await.is_err() {
                        break;
                    }
                }
            });
            tokio::spawn(async move {
                while let Some(frame) = outgoing.recv().await {
                    let m = match frame {
                        Frame::Text(t) => Message::text(t),
                        Frame::Binary(b) => Message::binary(b),
                        Frame::Close(..) => Message::close(None, ""),
                    };
                    if sink.send(m).await.is_err() {
                        break;
                    }
                }
                let _ = sink.close().await;
            });
            Ok(Upgrade::Socket(Socket { protocol, send: to_box, recv: from_box }))
        })
    }
}

#[tokio::main]
async fn main() {
    let out = std::env::args().nth(1).expect("file for the entry url");
    let proxy = Proxy::start(Arc::new(LocalBox)).await.unwrap();
    std::fs::write(&out, proxy.entry_url()).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    println!("listening on port {}", proxy.port());
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = tokio::time::sleep(Duration::from_secs(600)) => {}
    }
    proxy.stop();
}
