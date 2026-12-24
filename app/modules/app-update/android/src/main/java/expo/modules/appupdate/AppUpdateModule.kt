package expo.modules.appupdate

import android.content.Context
import android.os.Build
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.ActivityResult
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PlayUpdateFailed(cause: Throwable) : CodedException("ERR_PLAY_UPDATE", cause.message ?: cause.toString(), cause)

/** Who installed the app, and Google Play's in-app updates (flexible flow). The rules are in JS. */
class AppUpdateModule : Module() {
  private val context: Context get() = requireNotNull(appContext.reactContext) { "no context" }
  private var manager: AppUpdateManager? = null
  /** From the last check; Play lets each one start a single flow. */
  private var info: AppUpdateInfo? = null
  private var build = 0

  private val onState = InstallStateUpdatedListener { state ->
    if (state.installStatus() == InstallStatus.DOWNLOADED) sendEvent("onDownloaded", mapOf("build" to build))
  }

  private fun play(): AppUpdateManager = manager
    ?: AppUpdateManagerFactory.create(context.applicationContext).also { it.registerListener(onState); manager = it }

  private fun installer(): String? {
    val pm = context.packageManager
    return try {
      if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(context.packageName).installingPackageName
      else @Suppress("DEPRECATION") pm.getInstallerPackageName(context.packageName)
    } catch (e: Exception) { null }
  }

  override fun definition() = ModuleDefinition {
    Name("AppUpdate")
    Events("onDownloaded")

    AsyncFunction("installed") {
      val p = context.packageManager.getPackageInfo(context.packageName, 0)
      val code = if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
      mapOf("id" to context.packageName, "version" to (p.versionName ?: ""), "build" to code.toString(), "origin" to (installer() ?: ""), "country" to "")
    }

    AsyncFunction("checkPlay") { promise: Promise ->
      play().appUpdateInfo
        .addOnSuccessListener { i ->
          info = i
          build = i.availableVersionCode()
          val status = i.installStatus()
          val running = status == InstallStatus.PENDING || status == InstallStatus.DOWNLOADING || status == InstallStatus.INSTALLING
          val state = when {
            status == InstallStatus.DOWNLOADED -> "downloaded"
            !running && i.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE && i.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE) -> "available"
            else -> "none"
          }
          promise.resolve(mapOf("state" to state, "build" to build))
        }
        .addOnFailureListener { promise.reject(PlayUpdateFailed(it)) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("startPlay") { promise: Promise ->
      val activity = appContext.currentActivity
      val i = info
      info = null
      if (activity == null || i == null) { promise.resolve("failed"); return@AsyncFunction }
      play().startUpdateFlow(i, activity, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build())
        .addOnSuccessListener { code ->
          promise.resolve(when (code) {
            android.app.Activity.RESULT_OK -> "accepted"
            ActivityResult.RESULT_IN_APP_UPDATE_FAILED -> "failed"
            else -> "declined"
          })
        }
        .addOnFailureListener { promise.resolve("failed") }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("completePlay") { promise: Promise ->
      play().completeUpdate()
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { promise.reject(PlayUpdateFailed(it)) }
    }.runOnQueue(Queues.MAIN)

    OnDestroy { manager?.unregisterListener(onState); manager = null }
  }
}
