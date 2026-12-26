package io.mxgi.agentbox.car

import android.Manifest
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.CommandButton
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaConstants
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.future
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import kotlinx.coroutines.launch

/**
 * Agentbox while driving, inside the car's media app (allowed while moving, docs/automotive.md):
 *
 * - the browse list: "Play briefing" and the chats, most urgent first,
 * - playing an item reads it aloud (text to speech into a file, played by ExoPlayer),
 * - custom actions: Reply and New chat (by voice), Later (next item).
 *
 * Approvals run commands on the box, so they are only read out here and answered while parked.
 */
@OptIn(UnstableApi::class)
class BriefingService : MediaLibraryService() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private lateinit var speech: Speech
  private lateinit var player: ExoPlayer
  private lateinit var session: MediaLibrarySession
  private var chats: List<Chat> = emptyList()

  private val reply = SessionCommand(ACTION_REPLY, Bundle.EMPTY)
  private val newChat = SessionCommand(ACTION_NEW_CHAT, Bundle.EMPTY)
  private val later = SessionCommand(ACTION_LATER, Bundle.EMPTY)

  override fun onCreate() {
    super.onCreate()
    speech = Speech(this)
    val audio = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build()
    player = ExoPlayer.Builder(this).setAudioAttributes(audio, true).setHandleAudioBecomingNoisy(true).build()
    session = MediaLibrarySession.Builder(this, player, LibraryCallback())
      .setMediaButtonPreferences(buttons())
      .setSessionActivity(settingsIntent())
      .build()
    Backend.onSwitch = {
      chats = emptyList()
      player.clearMediaItems()
      session.notifyChildrenChanged(ROOT, 0, null)
    }
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

  override fun onDestroy() {
    Backend.onSwitch = null
    scope.cancel()
    session.release()
    player.release()
    speech.shutdown()
    super.onDestroy()
  }

  private fun buttons() = listOf(
    button(reply, R.string.action_reply, R.drawable.ic_mic),
    button(newChat, R.string.action_new_chat, R.drawable.ic_new_chat),
    button(later, R.string.action_later, R.drawable.ic_later),
  )

  private fun button(command: SessionCommand, label: Int, icon: Int) =
    CommandButton.Builder(CommandButton.ICON_UNDEFINED).setSessionCommand(command).setDisplayName(getString(label)).setCustomIconResId(icon).build()

  private fun settingsIntent(): PendingIntent =
    PendingIntent.getActivity(this, 0, Intent(this, SettingsActivity::class.java), PendingIntent.FLAG_IMMUTABLE)

  private fun folder(id: String, title: String) = MediaItem.Builder().setMediaId(id)
    .setMediaMetadata(MediaMetadata.Builder().setTitle(title).setIsBrowsable(true).setIsPlayable(false).setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED).build())
    .build()

  private fun briefingItem() = MediaItem.Builder().setMediaId(BRIEFING)
    .setMediaMetadata(MediaMetadata.Builder().setTitle(getString(R.string.briefing)).setSubtitle(getString(R.string.briefing_sub)).setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST).build())
    .build()

  private fun chatItem(c: Chat, uri: Uri? = null) = MediaItem.Builder().setMediaId(c.id).setUri(uri)
    .setMediaMetadata(
      MediaMetadata.Builder().setTitle(c.title).setArtist(Chats.stateLabel(this, c)).setSubtitle(Chats.stateLabel(this, c))
        .setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_PODCAST_EPISODE).build(),
    )
    .build()

  /** A chat as a playable item: its spoken text, synthesized into the cache. */
  private suspend fun spokenItem(c: Chat): MediaItem {
    val file = File(cacheDir, "tts/${c.id.hashCode()}-${c.updatedAt}.wav").apply { parentFile?.mkdirs() }
    if (!file.exists()) speech.toFile(Chats.spoken(this, c.id), file)
    return chatItem(c, Uri.fromFile(file))
  }

  private fun signInError(): SessionError {
    val extras = Bundle().apply {
      putParcelable(MediaConstants.EXTRAS_KEY_ERROR_RESOLUTION_ACTION_INTENT_COMPAT, settingsIntent())
      putString(MediaConstants.EXTRAS_KEY_ERROR_RESOLUTION_ACTION_LABEL_COMPAT, getString(R.string.pair_action))
    }
    return SessionError(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, getString(R.string.pair_needed), extras)
  }

  private fun current(): Chat? = player.currentMediaItem?.mediaId?.let { id -> chats.find { it.id == id } }

  /** Pauses the briefing, asks, listens; null when nothing usable was heard (and says why). */
  private suspend fun ask(question: Int): String? {
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      speech.say(getString(R.string.no_mic))
      return null
    }
    player.pause()
    speech.say(getString(question))
    return speech.listen() ?: null.also { speech.say(getString(R.string.not_heard)) }
  }

  private suspend fun replyByVoice() {
    val chat = current()
    if (chat == null) {
      speech.say(getString(R.string.nothing_selected))
      return
    }
    val text = ask(R.string.ask_reply) ?: return
    runCatching { Chats.reply(this, chat, text) }
      .onSuccess { speech.say(getString(R.string.sent)); watch(chat.id) }
      .onFailure { speech.say(getString(R.string.send_failed)) }
  }

  private suspend fun newChatByVoice() {
    val text = ask(R.string.ask_new_chat) ?: return
    runCatching { Chats.start(this, text) }
      .onSuccess { speech.say(getString(R.string.sent_new)); watch(it) }
      .onFailure { speech.say(getString(R.string.send_failed)) }
  }

  /** Tells the driver once Hermes is done with a chat they just wrote to (checks for up to 15 minutes). */
  private fun watch(id: String) = scope.launch {
    delay(15_000)
    repeat(60) {
      val c = runCatching { Chats.get(this@BriefingService, id).first }.getOrNull()
      if (c != null && !c.running && (c.column == "done" || c.column == "waiting")) {
        session.notifyChildrenChanged(ROOT, chats.size + 1, null)
        if (!player.isPlaying) speech.say(getString(R.string.ready, c.title))
        return@launch
      }
      delay(15_000)
    }
  }

  private inner class LibraryCallback : MediaLibrarySession.Callback {
    override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
      val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon().add(reply).add(newChat).add(later).build()
      return MediaSession.ConnectionResult.AcceptedResultBuilder(session).setAvailableSessionCommands(commands).build()
    }

    override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo, customCommand: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
      when (customCommand.customAction) {
        ACTION_REPLY -> scope.launch { replyByVoice() }
        ACTION_NEW_CHAT -> scope.launch { newChatByVoice() }
        ACTION_LATER -> player.seekToNextMediaItem()
      }
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }

    override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> =
      Futures.immediateFuture(LibraryResult.ofItem(folder(ROOT, getString(R.string.app_name)), params))

    override fun onGetChildren(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
      scope.future {
        if (!Backend.paired(this@BriefingService)) return@future LibraryResult.ofError(signInError())
        try {
          chats = Chats.list(this@BriefingService)
          LibraryResult.ofItemList(listOf(briefingItem()) + chats.map { chatItem(it) }, params)
        } catch (e: NotPaired) {
          LibraryResult.ofError(signInError())
        } catch (e: Exception) {
          LibraryResult.ofError(SessionError(SessionError.ERROR_IO, getString(R.string.offline)))
        }
      }

    override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> {
      val item = if (mediaId == BRIEFING) briefingItem() else chats.find { it.id == mediaId }?.let { chatItem(it) }
      return Futures.immediateFuture(item?.let { LibraryResult.ofItem(it, null) } ?: LibraryResult.ofError<MediaItem>(SessionError.ERROR_BAD_VALUE))
    }

    /** Resolves what the car asks to play: the briefing (everything waiting for you) or one chat. */
    override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>): ListenableFuture<List<MediaItem>> =
      scope.future {
        if (chats.isEmpty()) chats = runCatching { Chats.list(this@BriefingService) }.getOrDefault(emptyList())
        val wanted = mediaItems.flatMap { item ->
          if (item.mediaId == BRIEFING) chats.filter { it.needsYou || it.column == "done" }.take(6) else chats.filter { it.id == item.mediaId }
        }
        if (wanted.isEmpty()) speech.say(getString(R.string.say_empty))
        wanted.map { spokenItem(it) }
      }
  }

  companion object {
    const val ROOT = "root"
    const val BRIEFING = "briefing"
    const val ACTION_REPLY = "agentbox.reply"
    const val ACTION_NEW_CHAT = "agentbox.new_chat"
    const val ACTION_LATER = "agentbox.later"
  }
}
