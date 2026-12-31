package io.mxgi.agentbox.car

import android.content.Context
import android.net.Uri
import java.security.MessageDigest
import java.security.SecureRandom
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import org.json.JSONObject
import uniffi.hermes_iroh.HandoverListener

/**
 * Pairing by QR code (ADR 0057). The car shows a code with a throwaway iroh endpoint that listens and a one-time
 * secret. The phone app dials it and hands over a fresh pairing link of the box its user chose there; the car redeems
 * it like a typed link (Backend.pair) and tells the phone how it went. A code lives a few minutes and works once.
 * Nothing of it is logged.
 */
object QrPairing {
  /** The small page that opens the phone app (site/car/). What is behind # never reaches a web server. */
  private const val PAGE = "https://maxgierlachowski.github.io/agentbox-ui/car/"
  const val LIFETIME_MS = 3 * 60_000L
  /** Wrong secrets before the code is replaced. 128 bits are not guessed; this only ends a pest. */
  private const val MAX_WRONG = 5

  class Code internal constructor(val link: String, internal val listener: HandoverListener, internal val secret: String, val expiresAt: Long)

  sealed interface Outcome {
    data object Expired : Outcome
    data class Paired(val box: String?) : Outcome
    data class Failed(val reason: String) : Outcome
  }

  /** A new code. Fails without a connection: the listener has to reach its relay, or the phone cannot find it. */
  suspend fun open(): Code {
    val listener = HandoverListener.create(20_000uL)
    val secret = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
    val query = Uri.Builder()
      .appendQueryParameter("car", listener.endpointId())
      .apply { listener.relayUrl()?.let { appendQueryParameter("relay", it) } }
      .appendQueryParameter("name", Backend.deviceName)
      .appendQueryParameter("s", secret)
      .build().encodedQuery
    return Code("$PAGE#$query", listener, secret, System.currentTimeMillis() + LIFETIME_MS)
  }

  /** Stops listening: the code leads nowhere from now on. Also when the coroutine that showed it was cancelled. */
  suspend fun close(code: Code) = withContext(NonCancellable) {
    runCatching { code.listener.shutdown() }
    code.listener.destroy()
  }

  /**
   * Waits for the phone until the code expires. The first message with the right secret ends the wait: nothing else is
   * read, the car redeems the link and answers the phone. [onPairing] runs once that started (with the box's name).
   */
  suspend fun await(ctx: Context, code: Code, onPairing: (String?) -> Unit): Outcome {
    var wrong = 0
    while (true) {
      val left = code.expiresAt - System.currentTimeMillis()
      if (left <= 0) return Outcome.Expired
      val handover = code.listener.next(left.toULong()) ?: return Outcome.Expired
      try {
        val message = runCatching { JSONObject(handover.message()) }.getOrNull()
        val secret = message?.optString("secret").orEmpty()
        if (message == null || !MessageDigest.isEqual(secret.toByteArray(), code.secret.toByteArray())) {
          runCatching { handover.answer(answer("secret")) }
          if (++wrong >= MAX_WRONG) return Outcome.Expired
          continue
        }
        val link = message.optString("link")
        val box = message.optString("box").replace(Regex("\\p{Cntrl}"), "").trim().take(40).ifEmpty { null }
        if (Backend.parseLink(link) == null) {
          runCatching { handover.answer(answer("link")) }
          return Outcome.Failed("link")
        }
        onPairing(box)
        // About 10 s for the box's gateway to open its pairing window; the phone waits 60 s for the answer.
        val problem = runCatching { Backend.pair(ctx, link, "", box, patienceMs = 10_000) }.exceptionOrNull()
        runCatching { handover.answer(if (problem == null) answer(null) else answer("pair", detail(problem))) }
        return if (problem == null) Outcome.Paired(box) else Outcome.Failed(detail(problem))
      } finally {
        handover.destroy()
      }
    }
  }

  private fun answer(error: String?, detail: String? = null) =
    (if (error == null) JSONObject().put("ok", true) else JSONObject().put("ok", false).put("error", error).put("detail", detail.orEmpty())).toString()

  /** For the phone's error text: never the link or the code. */
  private fun detail(e: Throwable) = when (e) {
    is NotPaired -> "HTTP ${e.status}"
    is ApiException -> "HTTP ${e.status}"
    else -> "unreachable"
  }
}
