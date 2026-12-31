package io.mxgi.agentbox.car

import android.content.Context
import android.net.Uri
import android.os.Build
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import uniffi.hermes_iroh.Header
import uniffi.hermes_iroh.IrohClient
import uniffi.hermes_iroh.IrohException

/** 401 or 403: this car is not let in (yet). */
class NotPaired(val status: Int = 401) : Exception("not paired")
class ApiException(val status: Int, message: String) : Exception(message)

/**
 * The car's connection to the open Agentbox (one of the paired boxes, Vault), over iroh (the phone app's Rust
 * client). Same API as the phone app: JSON under {base}/api/…, this device allow-listed by pairing.
 */
object Backend {
  private var client: IrohClient? = null
  private val lock = Mutex()

  /** Another box is open: what the media app shows and plays belongs to the one before. */
  var onSwitch: (() -> Unit)? = null

  fun paired(ctx: Context) = Vault.target(ctx) != null

  private suspend fun client(ctx: Context): IrohClient = lock.withLock {
    client ?: IrohClient.create(null, null, Vault.secretKey(ctx)).also {
      client = it
      Vault.saveSecretKey(ctx, it.secretKey())
    }
  }

  val deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim()

  /** This car's own id: a box lets it in by it. Making the client connects to nothing. */
  suspend fun deviceId(ctx: Context): String = client(ctx).endpointId()

  /** Throws until the box lets this car in. */
  suspend fun check(ctx: Context, target: Target) = call(ctx, target, "GET", "/api/sessions?limit=1", null)

  suspend fun api(ctx: Context, method: String, path: String, json: JSONObject? = null): JSONObject =
    call(ctx, Vault.target(ctx) ?: throw NotPaired(), method, path, json)

  private suspend fun call(ctx: Context, t: Target, method: String, path: String, json: JSONObject?, timeoutMs: ULong = 30_000uL): JSONObject {
    val headers = listOf(Header("content-type", "application/json"), Header("accept", "application/json"))
    val body = json?.toString()?.toByteArray() ?: ByteArray(0)
    val res = client(ctx).request(t.endpointId, t.relay, method, t.base + path, headers, body, timeoutMs)
    try {
      val status = res.status().toInt()
      val text = String(res.bytes(), Charsets.UTF_8)
      if (status == 401 || status == 403) throw NotPaired(status)
      val parsed = runCatching { JSONObject(text.ifBlank { "{}" }) }.getOrElse { JSONObject().put("error", text.take(200)) }
      if (status !in 200..299) throw ApiException(status, parsed.optString("error", "HTTP $status"))
      return parsed
    } finally {
      res.destroy()
    }
  }

  /**
   * Pairs with a link from Agentbox Setup (…#iroh=<id>&relay=…&pair=<code>&base=/hermes), or with a
   * box id and code typed by hand (then the agentbox defaults: n0 relays, base /hermes). `name`: what the
   * phone calls the box, when it handed the link over (QrPairing).
   */
  suspend fun pair(ctx: Context, linkOrId: String, typedCode: String, name: String? = null, patienceMs: Long = 0) {
    val (target, code) = parseLink(linkOrId, typedCode) ?: throw IllegalArgumentException()
    redeem(ctx, target, code, patienceMs)
    open(ctx, target.copy(name = name))
  }

  /**
   * A code minted a moment ago opens the box's gateway only once the gateway re-read its access file (agentbox: a
   * systemd path unit and SIGHUP; agentbox-ui: SIGHUP after 300 ms). Until then the gateway closes the connection
   * ("not allowed", when the box has devices) or answers 403 (path closed, when it has none); the request never
   * reaches the box, so the code is still unused. Those are tried again for [patienceMs], a refused code (401) never.
   * The iroh client dials anew by itself after a closed connection.
   */
  private suspend fun redeem(ctx: Context, target: Target, code: String, patienceMs: Long) {
    val until = System.currentTimeMillis() + patienceMs
    var lost = false
    while (true) {
      try {
        call(ctx, target, "POST", "/api/pair/redeem", JSONObject().put("code", code).put("name", deviceName), if (patienceMs > 0) 15_000uL else 30_000uL)
        return
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        val closed = e is IrohException || (e is NotPaired && e.status == 403)
        // A connection lost after the box took the code: the code is spent, but this car may be in.
        if (e is NotPaired && e.status == 401 && lost && letIn(ctx, target)) return
        if (!closed || System.currentTimeMillis() >= until) throw e
        lost = lost || e is IrohException
        delay(1000)
      }
    }
  }

  /** Whether the box lets this car in, given about 6 s for its gateway to reload. */
  private suspend fun letIn(ctx: Context, target: Target): Boolean {
    val until = System.currentTimeMillis() + 6_000
    while (System.currentTimeMillis() < until) {
      if (runCatching { call(ctx, target, "GET", "/api/sessions?limit=1", null, 3_000uL) }.isSuccess) return true
      delay(1000)
    }
    return false
  }

  fun open(ctx: Context, target: Target) {
    Vault.open(ctx, target)
    onSwitch?.invoke()
  }

  fun unpair(ctx: Context) {
    Vault.forgetOpen(ctx)
    onSwitch?.invoke()
  }

  fun parseLink(input: String, typedCode: String = ""): Pair<Target, String>? {
    val text = input.trim()
    val params = when {
      text.contains('#') -> text.substringAfter('#')
      text.contains('?') -> text.substringAfter('?')
      else -> null
    }?.let { Uri.parse("x:/?$it") }
    val id = (params?.getQueryParameter("iroh") ?: text).lowercase()
    if (!Regex("^[0-9a-f]{64}$").matches(id)) return null
    val code = params?.getQueryParameter("pair") ?: typedCode.trim()
    if (code.isEmpty()) return null
    val base = (params?.getQueryParameter("base") ?: if (params == null) "/hermes" else "").trimEnd('/')
    if (base.isNotEmpty() && !Regex("^(/[A-Za-z0-9._~-]+)+$").matches(base)) return null
    return Target(id, params?.getQueryParameter("relay"), base) to code
  }
}
