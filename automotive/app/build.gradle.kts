import groovy.json.JsonSlurper
import java.util.Properties

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("org.jetbrains.kotlin.plugin.compose")
}

// Same Play listing as the phone app (AGENTBOX_UI_APP_ID), own version counter: automotive/version.json.
// Play needs version codes unique across phone and car, so car builds start at 1_000_000.
@Suppress("UNCHECKED_CAST")
val version = JsonSlurper().parse(rootProject.file("version.json")) as Map<String, Any>
val appId = System.getenv("AGENTBOX_UI_APP_ID")?.trim()?.ifEmpty { null } ?: "app.hermesui.mobile"

// The iroh client is the phone app's Rust library and its UniFFI bindings, built by
// app/modules/expo-iroh/scripts/build-android.sh. Nothing of it is copied here.
val iroh = rootProject.file("../app/modules/expo-iroh/android/src/main")

// Release signing from the same git-ignored file as the phone app (app/.secrets/keystore.properties).
val keystore = Properties().apply {
  val f = file(System.getenv("AGENTBOX_UI_KEYSTORE_PROPERTIES") ?: "${rootDir}/../app/.secrets/keystore.properties")
  if (f.exists()) f.inputStream().use { load(it) }
}

android {
  namespace = "io.mxgi.agentbox.car"
  compileSdk = 36

  defaultConfig {
    applicationId = appId
    // Every car with Android Automotive OS runs API 28 or newer.
    minSdk = 28
    targetSdk = 36
    versionCode = 1_000_000 + (version["build"] as Int)
    versionName = version["version"] as String
  }

  signingConfigs {
    create("release") {
      if (keystore.isNotEmpty()) {
        storeFile = file(keystore.getProperty("storeFile"))
        storePassword = keystore.getProperty("storePassword")
        keyAlias = keystore.getProperty("keyAlias")
        keyPassword = keystore.getProperty("keyPassword")
      }
    }
  }

  buildTypes {
    release {
      isMinifyEnabled = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      signingConfig = if (keystore.isNotEmpty()) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
    }
  }

  sourceSets.getByName("main") {
    java.srcDir(File(iroh, "java/uniffi"))
    jniLibs.srcDir(File(iroh, "jniLibs"))
  }

  buildFeatures { compose = true }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
}

kotlin { jvmToolchain(17) }

dependencies {
  val media3 = "1.8.0"
  implementation("androidx.media3:media3-session:$media3")
  implementation("androidx.media3:media3-exoplayer:$media3")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.10.2")
  implementation("net.java.dev.jna:jna:5.17.0@aar")
  implementation("androidx.core:core-ktx:1.16.0")
  // The QR code for pairing with the phone (ADR 0057): the encoder only, no camera.
  implementation("com.google.zxing:core:3.5.3")

  implementation(platform("androidx.compose:compose-bom:2025.09.00"))
  implementation("androidx.activity:activity-compose:1.10.1")
  implementation("androidx.compose.material3:material3")
  implementation("androidx.compose.ui:ui")
}

// The Rust library and its bindings are build output of the phone app's module: fail early with a hint.
tasks.named("preBuild") {
  doFirst {
    if (!File(iroh, "java/uniffi/hermes_iroh/hermes_iroh.kt").exists())
      throw GradleException("Run app/modules/expo-iroh/scripts/build-android.sh first (iroh library + Kotlin bindings)")
  }
}
