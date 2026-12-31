//! Handing something from one device to another that shows a QR code (ADR 0057: pairing the car by QR code).
//!
//! The car can neither scan nor be typed into comfortably, so it shows a QR code with the id of a fresh iroh
//! endpoint that listens for a few minutes (`HandoverListener`). The phone dials exactly that id (`hand_over`):
//! the QUIC handshake proves it reached the endpoint that showed the code, sends one message and reads one
//! answer. What the message says is up to the apps; this only carries it. Nothing here is stored: every
//! listener has a new identity, and the phone dials from a throwaway endpoint, not its own.

use std::{sync::Arc, time::Duration};

use iroh::{
    Endpoint,
    endpoint::{Connection, Incoming, SendStream, presets},
};
use tokio::sync::Mutex;

use crate::{IrohError, on_runtime, with_timeout};

/// Only hand-overs: the endpoint answers nothing else.
const ALPN: &[u8] = b"agentbox/handover/1";
/// Largest message and answer (a pairing link and some words).
const MAX_MESSAGE: usize = 16 * 1024;
/// How long one dialer may take for its handshake and message before the next one gets a turn.
const PER_DIALER: Duration = Duration::from_secs(10);

fn failed(e: impl std::fmt::Display) -> IrohError {
    IrohError::Failed(e.to_string())
}

/// A fresh endpoint that waits for hand-overs. Shut it down when the code is no longer shown.
#[derive(uniffi::Object)]
pub struct HandoverListener {
    endpoint: Endpoint,
    relay: Option<String>,
}

#[uniffi::export]
impl HandoverListener {
    /// Binds a new endpoint (new identity) and waits until it reaches its home relay, so the phone can find
    /// it. Fails after `timeout_ms` without one: the device is offline.
    #[uniffi::constructor]
    pub async fn create(timeout_ms: u64) -> Result<Arc<Self>, IrohError> {
        on_runtime(async move {
            let endpoint = Endpoint::builder(presets::N0).alpns(vec![ALPN.to_vec()]).bind().await.map_err(failed)?;
            if tokio::time::timeout(Duration::from_millis(timeout_ms), endpoint.online()).await.is_err() {
                endpoint.close().await;
                return Err(IrohError::Timeout(timeout_ms));
            }
            let relay = endpoint.addr().relay_urls().next().map(|url| url.to_string());
            Ok(Arc::new(Self { endpoint, relay }))
        })
        .await
    }

    /// The id the QR code carries.
    pub fn endpoint_id(&self) -> String {
        self.endpoint.id().to_string()
    }

    /// The home relay, a hint for the dialer (it also finds the endpoint without one, only slower).
    pub fn relay_url(&self) -> Option<String> {
        self.relay.clone()
    }

    /// The next message, or `None` once `timeout_ms` passed without one or the listener was shut down.
    /// A dialer that sends nothing readable in time is dropped and the wait goes on.
    pub async fn next(&self, timeout_ms: u64) -> Result<Option<Arc<Handover>>, IrohError> {
        let endpoint = self.endpoint.clone();
        on_runtime(async move {
            let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
            loop {
                let incoming = match tokio::time::timeout_at(deadline, endpoint.accept()).await {
                    Ok(Some(incoming)) => incoming,
                    Ok(None) | Err(_) => return Ok(None),
                };
                if let Ok(Ok(handover)) = tokio::time::timeout(PER_DIALER, receive(incoming)).await {
                    return Ok(Some(Arc::new(handover)));
                }
            }
        })
        .await
    }

    /// Stops listening; the id in the QR code then leads nowhere.
    pub async fn shutdown(&self) {
        let endpoint = self.endpoint.clone();
        let _ = on_runtime(async move {
            endpoint.close().await;
            Ok(())
        })
        .await;
    }
}

async fn receive(incoming: Incoming) -> anyhow::Result<Handover> {
    let conn = incoming.await?;
    let (send, mut recv) = conn.accept_bi().await?;
    let message = String::from_utf8(recv.read_to_end(MAX_MESSAGE).await?)?;
    Ok(Handover { message, conn, send: Arc::new(Mutex::new(Some(send))) })
}

/// One message that arrived, and the way back to its sender.
#[derive(uniffi::Object)]
pub struct Handover {
    message: String,
    conn: Connection,
    send: Arc<Mutex<Option<SendStream>>>,
}

#[uniffi::export]
impl Handover {
    pub fn message(&self) -> String {
        self.message.clone()
    }

    /// Sends the one answer and waits (up to 5 s) until the sender has read it and hung up.
    pub async fn answer(&self, text: String) -> Result<(), IrohError> {
        let (slot, conn) = (self.send.clone(), self.conn.clone());
        on_runtime(async move {
            let Some(mut send) = slot.lock().await.take() else { return Err(failed("answered already")) };
            send.write_all(text.as_bytes()).await.map_err(failed)?;
            send.finish().map_err(failed)?;
            // Closing first could cut the answer off.
            let _ = tokio::time::timeout(Duration::from_secs(5), conn.closed()).await;
            Ok(())
        })
        .await
    }
}

/// Dials the listener `remote` (its home relay `relay` as a hint), sends `message` and returns its answer.
/// `timeout_ms` bounds all of it, the listener's work on the message included.
#[uniffi::export]
pub async fn hand_over(remote: String, relay: Option<String>, message: String, timeout_ms: u64) -> Result<String, IrohError> {
    on_runtime(with_timeout(timeout_ms, async move {
        let mut addr = iroh::EndpointAddr::new(client_core::parse_remote(&remote)?);
        if let Some(url) = relay.as_deref().map(str::trim).filter(|r| !r.is_empty()) {
            addr = addr.with_relay_url(url.parse::<iroh::RelayUrl>().map_err(failed)?);
        }
        let endpoint = Endpoint::builder(presets::N0).bind().await.map_err(failed)?;
        let answer = exchange(&endpoint, addr, message).await;
        endpoint.close().await;
        answer
    }))
    .await
}

async fn exchange(endpoint: &Endpoint, addr: iroh::EndpointAddr, message: String) -> Result<String, IrohError> {
    let conn = endpoint.connect(addr, ALPN).await.map_err(failed)?;
    let (mut send, mut recv) = conn.open_bi().await.map_err(failed)?;
    send.write_all(message.as_bytes()).await.map_err(failed)?;
    send.finish().map_err(failed)?;
    let answer = recv.read_to_end(MAX_MESSAGE).await.map_err(failed)?;
    conn.close(0u32.into(), b"done");
    String::from_utf8(answer).map_err(failed)
}
