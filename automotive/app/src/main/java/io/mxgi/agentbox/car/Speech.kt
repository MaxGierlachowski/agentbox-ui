package io.mxgi.agentbox.car

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.resume
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The car's voice: the system text to speech (offline, the car's own voice) and speech recognizer.
 * Briefing items are synthesized to files so the media player can play, pause and skip them.
 */
class Speech(context: Context) {
  private val ctx = context.applicationContext
  private val ready = CompletableDeferred<Boolean>()
  private val done = ConcurrentHashMap<String, CompletableDeferred<Boolean>>()
  private val tts: TextToSpeech = TextToSpeech(ctx) { status -> ready.complete(status == TextToSpeech.SUCCESS) }

  init {
    tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(id: String?) {}
      override fun onDone(id: String?) { id?.let { done.remove(it)?.complete(true) } }
      @Suppress("OVERRIDE_DEPRECATION")
      override fun onError(id: String?) { id?.let { done.remove(it)?.complete(false) } }
      override fun onError(id: String?, code: Int) { id?.let { done.remove(it)?.complete(false) } }
    })
    tts.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
  }

  private suspend fun run(start: (String) -> Int): Boolean {
    if (!ready.await()) return false
    tts.language = Locale.getDefault()
    val id = UUID.randomUUID().toString()
    val finished = CompletableDeferred<Boolean>().also { done[id] = it }
    if (start(id) != TextToSpeech.SUCCESS) return false.also { done.remove(id) }
    return withTimeoutOrNull(120_000) { finished.await() } ?: false
  }

  suspend fun toFile(text: String, file: File) = run { id -> tts.synthesizeToFile(text, Bundle(), file, id) }

  suspend fun say(text: String) = run { id -> tts.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), id) }

  fun stop() { tts.stop() }

  fun shutdown() { tts.shutdown() }

  /** One utterance through the system recognizer; null if nothing was understood. Main thread only. */
  suspend fun listen(): String? = suspendCancellableCoroutine { cont ->
    if (!SpeechRecognizer.isRecognitionAvailable(ctx)) return@suspendCancellableCoroutine cont.resume(null)
    val recognizer = SpeechRecognizer.createSpeechRecognizer(ctx)
    fun finish(text: String?) {
      recognizer.destroy()
      if (cont.isActive) cont.resume(text?.takeIf { it.isNotBlank() })
    }
    recognizer.setRecognitionListener(object : RecognitionListener {
      override fun onResults(results: Bundle?) = finish(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
      override fun onError(error: Int) = finish(null)
      override fun onReadyForSpeech(params: Bundle?) {}
      override fun onBeginningOfSpeech() {}
      override fun onRmsChanged(rmsdB: Float) {}
      override fun onBufferReceived(buffer: ByteArray?) {}
      override fun onEndOfSpeech() {}
      override fun onPartialResults(partialResults: Bundle?) {}
      override fun onEvent(eventType: Int, params: Bundle?) {}
    })
    recognizer.startListening(
      Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag()),
    )
    cont.invokeOnCancellation { recognizer.destroy() }
  }
}
