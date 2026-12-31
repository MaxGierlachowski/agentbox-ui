package io.mxgi.agentbox.car

import android.content.Context
import android.net.Uri
import android.os.Build
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import uniffi.hermes_iroh.Header
import uniffi.hermes_iroh.IrohClient

class NotPaired : Exception("not paired")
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

  private suspend fun call(ctx: Context, t: Target, method: String, path: String, json: JSONObject?): JSONObject {
    val headers = listOf(Header("content-type", "application/json"), Header("accept", "application/json"))
    val body = json?.toString()?.toByteArray() ?: ByteArray(0)
    val res = client(ctx).request(t.endpointId, t.relay, method, t.base + path, headers, body, 30_000uL)
    try {
      val status = res.status().toInt()
      val text = String(res.bytes(), Charsets.UTF_8)
      if (status == 401 || status == 403) throw NotPaired()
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
  suspend fun pair(ctx: Context, linkOrId: String, typedCode: String, name: String? = null) {
    val (target, code) = parseLink(linkOrId, typedCode) ?: throw IllegalArgumentException()
    call(ctx, target, "POST", "/api/pair/redeem", JSONObject().put("code", code).put("name", deviceName))
    open(ctx, target.copy(name = name))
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
