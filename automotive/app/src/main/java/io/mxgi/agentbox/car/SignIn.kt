package io.mxgi.agentbox.car

import android.content.Context
import android.os.Build
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Why signing in did not work, as the server says it (agentbox ADR 0026), or "unreachable". */
class SignInException(val reason: String) : Exception(reason)

/** A box somebody may use. `ticket` lets this car in once; null while the box is being made. */
data class CloudBox(val name: String, val team: String, val host: String, val ticket: String?)

/**
 * Signing in with a mail address or username and a password, at Agentbox Cloud or an own agentbox. The same as on the
 * phone (app/src/lib/signin.ts): plain HTTPS to the server, which lets this car in; then everything goes over iroh.
 */
object SignIn {
  const val CLOUD = "app.agentbox.mxgi.io"

  /** "https://Box.Example.org/x" becomes "box.example.org"; null for what cannot be a server. */
  fun host(input: String): String? {
    val host = input.trim().lowercase().removePrefix("https://").substringBefore('/')
    return host.takeIf { Regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z0-9-]*[a-z0-9](:\\d{1,5})?$").matches(it) }
  }

  /** Signs in and opens the box. With several boxes nothing opens yet: they come back to choose from (`enter`). */
  suspend fun signIn(ctx: Context, host: String, login: String, password: String): List<CloudBox> {
    val device = JSONObject().put("irohId", Backend.deviceId(ctx)).put("name", Backend.deviceName).put("kind", "other")
    val answer = post(host, "/api/signin", JSONObject().put("login", login.trim()).put("password", password).put("device", device))
    val boxes = answer.optJSONArray("boxes") ?: run { open(ctx, answer); return emptyList() }
    val all = (0 until boxes.length()).map { boxes.getJSONObject(it) }.map {
      CloudBox(it.getString("name"), it.getString("team"), it.getString("host"), if (it.optBoolean("ready") && !it.isNull("ticket")) it.getString("ticket") else null)
    }
    if (all.isEmpty()) throw SignInException("no_box")
    if (all.size > 1 || all[0].ticket == null) return all
    enter(ctx, all[0])
    return emptyList()
  }

  suspend fun enter(ctx: Context, box: CloudBox) = open(ctx, post(box.host, "/.edge/device", JSONObject().put("ticket", box.ticket)), box.name)

  /** The box lets the car in some seconds after it signed in: tried again for that long. */
  private suspend fun open(ctx: Context, answer: JSONObject, name: String? = null) {
    val box = answer.getJSONObject("box")
    val target = Target(box.getString("endpointId"), box.optJSONObject("relay")?.getString("url"), box.getString("base"), name ?: box.optString("name").ifEmpty { null })
    repeat(9) {
      if (runCatching { Backend.check(ctx, target) }.isSuccess) { Backend.open(ctx, target); return }
      delay(1000)
    }
    throw SignInException("unreachable")
  }

  private suspend fun post(host: String, path: String, json: JSONObject): JSONObject = withContext(Dispatchers.IO) {
    val c = URL("https://$host$path").openConnection() as HttpURLConnection
    try {
      c.requestMethod = "POST"
      c.doOutput = true
      c.connectTimeout = 15_000
      c.readTimeout = 25_000
      // A redirect would carry the password to another host.
      c.instanceFollowRedirects = false
      c.setRequestProperty("content-type", "application/json")
      val status = runCatching { c.outputStream.use { it.write(json.toString().toByteArray()) }; c.responseCode }.getOrElse { throw SignInException("unreachable") }
      val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
      val body = runCatching { JSONObject(text) }.getOrNull()
      if (status !in 200..299 || body == null) throw SignInException(if (status >= 502) "unreachable" else body?.optString("reason")?.ifEmpty { null } ?: "failed")
      body
    } finally {
      c.disconnect()
    }
  }
}
