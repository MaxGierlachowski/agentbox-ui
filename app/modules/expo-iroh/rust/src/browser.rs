//! The box's browser page for the phone's webview: the loopback proxy of `box-browser-proxy`, reaching
//! the box through this app's own iroh client (the same endpoint and identity, no second one).

use std::sync::Arc;

use box_browser_proxy::{BoxFuture, Frame, Reply, Request, Socket, Upgrade, Upstream};
use client_core::{Body, Client, RequestHead, ResponseBody, WsFrame, WsOutcome};
use tokio::sync::mpsc;

pub(crate) struct IrohUpstream {
    pub client: Arc<Client>,
    pub remote: String,
    pub relay: Option<String>,
}

/// Hands a response body on piece by piece; stops reading when the page no longer wants it.
fn pipe(mut body: ResponseBody) -> mpsc::Receiver<Result<bytes::Bytes, String>> {
    let (tx, rx) = mpsc::channel(8);
    tokio::spawn(async move {
        loop {
            match body.next_chunk().await {
                Ok(Some(chunk)) => {
                    if tx.send(Ok(chunk)).await.is_err() {
                        body.cancel();
                        break;
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = tx.send(Err(format!("{e:#}"))).await;
                    break;
                }
            }
        }
    });
    rx
}

impl Upstream for IrohUpstream {
    fn request(&self, req: Request) -> BoxFuture<Reply> {
        let (client, remote, relay) = (self.client.clone(), self.remote.clone(), self.relay.clone());
        Box::pin(async move {
            let head = RequestHead { method: req.method, path: req.path, headers: req.headers, websocket: false };
            let (resp, body) = client.request(&remote, relay.as_deref(), head, Body::Bytes(Vec::new())).await.map_err(|e| format!("{e:#}"))?;
            Ok(Reply { status: resp.status, headers: resp.headers, body: pipe(body) })
        })
    }

    fn websocket(&self, req: Request) -> BoxFuture<Upgrade> {
        let (client, remote, relay) = (self.client.clone(), self.remote.clone(), self.relay.clone());
        Box::pin(async move {
            let (resp, outcome) = client.websocket(&remote, relay.as_deref(), req.path, req.headers).await.map_err(|e| format!("{e:#}"))?;
            let ws = match outcome {
                WsOutcome::Socket(ws) => ws,
                WsOutcome::Rejected(body) => return Ok(Upgrade::Rejected(Reply { status: resp.status, headers: resp.headers, body: pipe(body) })),
            };
            let protocol = resp.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("sec-websocket-protocol")).map(|(_, v)| v.clone());
            let (to_box, mut outgoing) = mpsc::channel::<Frame>(32);
            let (incoming, from_box) = mpsc::channel::<Frame>(32);
            let reader = ws.clone();
            tokio::spawn(async move {
                loop {
                    let frame = match reader.recv().await {
                        Ok(Some(WsFrame::Text(t))) => Frame::Text(t),
                        Ok(Some(WsFrame::Binary(b))) => Frame::Binary(b),
                        Ok(Some(WsFrame::Close(code, reason))) => Frame::Close(code, reason),
                        // The stream ended or broke: the page sees the socket close.
                        Ok(None) | Err(_) => break,
                    };
                    let close = matches!(frame, Frame::Close(..));
                    if incoming.send(frame).await.is_err() || close {
                        break;
                    }
                }
            });
            tokio::spawn(async move {
                while let Some(frame) = outgoing.recv().await {
                    let (frame, last) = match frame {
                        Frame::Text(t) => (WsFrame::Text(t), false),
                        Frame::Binary(b) => (WsFrame::Binary(b), false),
                        Frame::Close(code, reason) => (WsFrame::Close(code, reason), true),
                    };
                    if ws.send(frame, last).await.is_err() || last {
                        return;
                    }
                }
                // The page went away without a close frame.
                let _ = ws.send(WsFrame::Close(1001, String::new()), true).await;
            });
            Ok(Upgrade::Socket(Socket { protocol, send: to_box, recv: from_box }))
        })
    }
}
