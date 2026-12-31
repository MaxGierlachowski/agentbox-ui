package io.mxgi.agentbox.car

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

/**
 * The paired box: its iroh endpoint id, optional relay URL and the path prefix (/hermes on an agentbox). `name` is what
 * the phone or the sign-in called it, only for telling boxes apart (null when it came by link).
 */
data class Target(val endpointId: String, val relay: String?, val base: String, val name: String? = null) {
  fun isSameBox(other: Target?) = endpointId == other?.endpointId && base == other.base
  val label get() = name ?: endpointId.take(8)
}

/**
 * What survives a restart: this car's iroh secret key, the paired boxes and which of them is open. The secret key is this
 * device's identity, so it is sealed with an Android Keystore key and never leaves the car.
 */
object Vault {
  private const val ALIAS = "agentbox-vault"
  private const val PREFS = "agentbox"

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun secretKey(ctx: Context): String? = prefs(ctx).getString("secret", null)?.let(::unseal)

  fun saveSecretKey(ctx: Context, key: String) = prefs(ctx).edit().putString("secret", seal(key)).apply()

  /** The open box. */
  fun target(ctx: Context): Target? = prefs(ctx).getString("target", null)?.let { parse(JSONObject(it)) }

  /** Every paired box, in the order they were added. */
  fun targets(ctx: Context): List<Target> {
    val saved = JSONArray(prefs(ctx).getString("targets", "[]"))
    val all = (0 until saved.length()).map { parse(saved.getJSONObject(it)) }
    val open = target(ctx) // paired before there was a list
    return if (open == null || all.any { it.isSameBox(open) }) all else all + open
  }

  /** Opens a box and keeps it in the list (with the name it had, if it comes without one now). */
  fun open(ctx: Context, target: Target) {
    val all = targets(ctx)
    val t = target.copy(name = target.name ?: all.firstOrNull { it.isSameBox(target) }?.name)
    save(ctx, if (all.any { it.isSameBox(t) }) all.map { if (it.isSameBox(t)) t else it } else all + t, t)
  }

  /** Forgets the open box; the first of the others opens. */
  fun forgetOpen(ctx: Context) {
    val rest = targets(ctx).filterNot { it.isSameBox(target(ctx)) }
    save(ctx, rest, rest.firstOrNull())
  }

  private fun save(ctx: Context, all: List<Target>, open: Target?) =
    prefs(ctx).edit().putString("targets", JSONArray(all.map(::json)).toString()).putString("target", open?.let { json(it).toString() }).apply()

  private fun json(t: Target) = JSONObject().put("endpointId", t.endpointId).put("relay", t.relay ?: "").put("base", t.base).put("name", t.name ?: "")

  private fun parse(j: JSONObject) = Target(j.getString("endpointId"), j.optString("relay").ifEmpty { null }, j.optString("base"), j.optString("name").ifEmpty { null })

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
  }

  private fun seal(text: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
  }

  private fun unseal(sealed: String): String? = runCatching {
    val bytes = Base64.decode(sealed, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12)) }
    String(cipher.doFinal(bytes, 12, bytes.size - 12))
  }.getOrNull()
}
