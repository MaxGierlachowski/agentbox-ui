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
import org.json.JSONObject

/** The paired box: its iroh endpoint id, optional relay URL and the path prefix (/hermes on an agentbox). */
data class Target(val endpointId: String, val relay: String?, val base: String)

/**
 * What survives a restart: this car's iroh secret key and the paired box. The secret key is this
 * device's identity, so it is sealed with an Android Keystore key and never leaves the car.
 */
object Vault {
  private const val ALIAS = "agentbox-vault"
  private const val PREFS = "agentbox"

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun secretKey(ctx: Context): String? = prefs(ctx).getString("secret", null)?.let(::open)

  fun saveSecretKey(ctx: Context, key: String) = prefs(ctx).edit().putString("secret", seal(key)).apply()

  fun target(ctx: Context): Target? {
    val raw = prefs(ctx).getString("target", null) ?: return null
    val json = JSONObject(raw)
    return Target(json.getString("endpointId"), json.optString("relay").ifEmpty { null }, json.optString("base"))
  }

  fun saveTarget(ctx: Context, t: Target?) {
    val value = t?.let { JSONObject().put("endpointId", it.endpointId).put("relay", it.relay ?: "").put("base", it.base).toString() }
    prefs(ctx).edit().putString("target", value).apply()
  }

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

  private fun open(sealed: String): String? = runCatching {
    val bytes = Base64.decode(sealed, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12)) }
    String(cipher.doFinal(bytes, 12, bytes.size - 12))
  }.getOrNull()
}
