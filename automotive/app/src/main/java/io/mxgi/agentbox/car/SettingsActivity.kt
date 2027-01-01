package io.mxgi.agentbox.car

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// Colors of the Doop design (Agentbox canvas, feature/android-automotive).
private val Stage = Color(0xFF050506)
private val Surface = Color(0xFF141417)
private val Raised = Color(0xFF1F1F24)
private val Muted = Color(0xFF9F9FA9)
private val Primary = Color(0xFF615FFF)
private val Waiting = Color(0xFFF59E0B)
private val Doing = Color(0xFF6366F1)
private val Done = Color(0xFF10B981)
private val Danger = Color(0xFFFF6467)

/**
 * Agentbox while parked (the car blocks this activity while driving): signing in, the chats in full,
 * replies by keyboard, and the approvals that the briefing only reads out.
 */
class SettingsActivity : ComponentActivity() {
  private var link by mutableStateOf("")
  /** On screen: only then the QR code listens (ADR 0057). */
  private var started by mutableStateOf(false)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    link = intent?.dataString.orEmpty()
    setContent {
      MaterialTheme(colorScheme = darkColorScheme(background = Stage, surface = Surface, primary = Primary)) {
        Box(Modifier.fillMaxSize().background(Stage).padding(horizontal = 48.dp, vertical = 32.dp)) { App(link, started) }
      }
    }
  }

  override fun onStart() {
    super.onStart()
    started = true
  }

  override fun onStop() {
    started = false
    super.onStop()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    intent.dataString?.let { link = it }
  }
}

/** How a box gets added: the QR code for the phone first; mail and password or a link are the quiet other ways. */
private enum class Way { Qr, SignIn, Link }

@Composable
private fun App(initialLink: String, started: Boolean) {
  val ctx = LocalContext.current
  var open by remember { mutableStateOf(Vault.target(ctx)) }
  var adding by remember { mutableStateOf(false) }
  var way by remember { mutableStateOf(Way.Qr) }
  // A pairing link opened in the car adds its box, also next to others.
  LaunchedEffect(initialLink) { if (Backend.parseLink(initialLink) != null) { adding = true; way = Way.Link } }

  val box = open
  if (box == null || adding) {
    val done = { open = Vault.target(ctx); adding = false; way = Way.Qr }
    when (way) {
      Way.Qr -> QrScreen(active = started, onOther = { way = Way.SignIn }, onCancel = if (box == null) null else ({ adding = false }), onPaired = done)
      Way.SignIn -> SignInScreen(onLink = { way = Way.Link }, onCancel = { way = Way.Qr }, onDone = done)
      Way.Link -> PairScreen(initialLink, onCancel = { way = Way.Qr }, onPaired = done)
    }
  } else {
    key(box) {
      ChatsScreen(
        box,
        onSwitch = { Backend.open(ctx, it); open = it },
        onAdd = { adding = true },
        onUnpair = { Backend.unpair(ctx); open = Vault.target(ctx) },
      )
    }
  }
}

/**
 * The QR code for the phone (ADR 0057): the phone app scans it, the user picks the box there and taps "Koppeln", and
 * the car is signed in. It listens only while this screen is shown, and a new code comes every few minutes.
 */
@Composable
private fun QrScreen(active: Boolean, onOther: () -> Unit, onCancel: (() -> Unit)?, onPaired: () -> Unit) {
  val ctx = LocalContext.current
  var code by remember { mutableStateOf<QrPairing.Code?>(null) }
  var pairingWith by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  var offline by remember { mutableStateOf(false) }
  var failed by remember { mutableStateOf(false) }

  LaunchedEffect(active) {
    if (!active) return@LaunchedEffect
    while (true) {
      code = null
      val next = runCatching { QrPairing.open() }.getOrNull()
      offline = next == null
      if (next == null) { delay(5_000); continue }
      try {
        code = next
        val outcome = QrPairing.await(ctx, next) { box -> pairingWith = box; busy = true }
        busy = false
        if (outcome is QrPairing.Outcome.Paired) { onPaired(); return@LaunchedEffect }
        failed = outcome is QrPairing.Outcome.Failed
      } finally {
        QrPairing.close(next)
      }
    }
  }

  val qr: @Composable (Dp) -> Unit = { side ->
    Box(Modifier.size(side).clip(RoundedCornerShape(28.dp)).background(if (code == null || busy) Surface else Color.White), contentAlignment = Alignment.Center) {
      val shown = code
      if (shown != null && !busy) Qr(shown.link, side - 48.dp)
      else Text(stringResource(if (busy) R.string.qr_pairing_wait else if (offline) R.string.qr_offline_short else R.string.qr_loading), fontSize = 24.sp, color = Muted, modifier = Modifier.padding(32.dp))
    }
  }
  val words: @Composable () -> Unit = {
    Title(stringResource(R.string.qr_title))
    when {
      busy -> Body(pairingWith?.let { stringResource(R.string.qr_pairing_box, it) } ?: stringResource(R.string.qr_pairing), Color.White)
      offline -> Body(stringResource(R.string.qr_offline), Danger)
      else -> {
        Body(stringResource(R.string.qr_steps), Color.White)
        if (failed) Body(stringResource(R.string.qr_failed), Danger) else Body(stringResource(R.string.qr_changes), Muted)
      }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
      Action(stringResource(R.string.qr_other), enabled = !busy, onClick = onOther)
      onCancel?.let { Action(stringResource(R.string.back), enabled = !busy, onClick = it) }
    }
    Version()
  }
  // Side by side on a wide screen, the code above the words on a narrow (portrait) one.
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val room = maxWidth
    if (room >= 1100.dp) {
      Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(56.dp), verticalAlignment = Alignment.CenterVertically) {
        qr(440.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(24.dp)) { words() }
      }
    } else {
      Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(24.dp)) {
        qr(minOf(room, 440.dp))
        words()
      }
    }
  }
}

/** Black modules on white with a quiet zone, drawn as they are (no image). */
@Composable
private fun Qr(text: String, size: Dp) {
  val matrix = remember(text) {
    QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 0, EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M))
  }
  Canvas(Modifier.size(size)) {
    val cell = this.size.width / matrix.width
    for (y in 0 until matrix.height) for (x in 0 until matrix.width) {
      if (matrix.get(x, y)) drawRect(Color.Black, Offset(x * cell, y * cell), Size(cell + 0.5f, cell + 0.5f))
    }
  }
}

/** Mail and password, as on the phone. A link from another device is the side way. */
@Composable
private fun SignInScreen(onLink: () -> Unit, onCancel: () -> Unit, onDone: () -> Unit) {
  val ctx = LocalContext.current
  val scope = rememberCoroutineScope()
  var login by remember { mutableStateOf("") }
  var password by remember { mutableStateOf("") }
  var server by remember { mutableStateOf(SignIn.CLOUD) }
  var boxes by remember { mutableStateOf<List<CloudBox>>(emptyList()) }
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<Int?>(null) }

  fun attempt(block: suspend () -> Unit) = scope.launch {
    busy = true
    error = null
    runCatching { block() }.onFailure {
      val problem = signInProblem(it)
      // A password set on a box counts only there, and the server field starts with Agentbox Cloud.
      error = if (problem == R.string.signin_wrong && SignIn.host(server) == SignIn.CLOUD) R.string.signin_wrong_cloud else problem
    }
    busy = false
  }
  fun signIn() = attempt {
    val host = SignIn.host(server) ?: throw SignInException("address")
    boxes = SignIn.signIn(ctx, host, login, password)
    password = ""
    if (boxes.isEmpty()) onDone()
  }

  Column(Modifier.width(900.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(24.dp)) {
    if (boxes.isNotEmpty()) {
      Title(stringResource(R.string.signin_boxes))
      boxes.forEach { b ->
        Action(if (b.ticket == null) stringResource(R.string.signin_box_later, b.name) else "${b.name} · ${b.team}", enabled = !busy && b.ticket != null) { attempt { SignIn.enter(ctx, b); onDone() } }
      }
      error?.let { Body(stringResource(it), Danger) }
      Action(stringResource(R.string.back), enabled = !busy) { boxes = emptyList(); error = null }
      return@Column
    }
    Title(stringResource(R.string.signin_title))
    OutlinedTextField(login, { login = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.signin_login)) }, textStyle = MaterialTheme.typography.titleLarge, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
    OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.signin_password)) }, textStyle = MaterialTheme.typography.titleLarge, singleLine = true, visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
    OutlinedTextField(server, { server = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.signin_server)) }, textStyle = MaterialTheme.typography.titleLarge, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
    error?.let { Body(stringResource(it), Danger) }
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
      Action(stringResource(if (busy) R.string.signing_in else R.string.signin_button), primary = true, enabled = !busy && login.isNotBlank() && password.isNotEmpty()) { signIn() }
      Action(stringResource(R.string.signin_link), enabled = !busy, onClick = onLink)
      Action(stringResource(R.string.back), enabled = !busy, onClick = onCancel)
    }
  }
}

private fun signInProblem(e: Throwable) = when ((e as? SignInException)?.reason) {
  "password" -> R.string.signin_wrong
  "browser" -> R.string.signin_browser
  "wait" -> R.string.signin_wait
  "suspended" -> R.string.signin_suspended
  "no_box" -> R.string.signin_no_box
  "address" -> R.string.signin_address
  "unreachable" -> R.string.offline
  else -> R.string.signin_failed
}

@Composable
private fun PairScreen(initialLink: String, onCancel: () -> Unit, onPaired: () -> Unit) {
  val ctx = LocalContext.current
  val scope = rememberCoroutineScope()
  var link by remember(initialLink) { mutableStateOf(initialLink) }
  var code by remember { mutableStateOf("") }
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  val badLink = stringResource(R.string.pair_bad_link)

  fun pair() = scope.launch {
    if (Backend.parseLink(link, code) == null) { error = badLink; return@launch }
    busy = true
    error = runCatching { Backend.pair(ctx, link, code) }.exceptionOrNull()?.let { it.message ?: it.toString() }
    busy = false
    if (error == null) onPaired()
  }
  LaunchedEffect(initialLink) { if (Backend.parseLink(initialLink) != null) pair() }

  Column(Modifier.width(900.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(24.dp)) {
    Title(stringResource(R.string.pair_title))
    Body(stringResource(R.string.pair_help), Muted)
    OutlinedTextField(link, { link = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.pair_link)) }, textStyle = MaterialTheme.typography.titleLarge, singleLine = true)
    OutlinedTextField(code, { code = it.uppercase() }, Modifier.width(320.dp), label = { Text(stringResource(R.string.pair_code)) }, textStyle = MaterialTheme.typography.titleLarge, singleLine = true)
    error?.let { Body(it, Danger) }
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
      Action(stringResource(if (busy) R.string.pairing else R.string.pair_button), primary = true, enabled = !busy) { pair() }
      Action(stringResource(R.string.back), enabled = !busy, onClick = onCancel)
    }
  }
}

@Composable
private fun ChatsScreen(box: Target, onSwitch: (Target) -> Unit, onAdd: () -> Unit, onUnpair: () -> Unit) {
  val ctx = LocalContext.current
  val scope = rememberCoroutineScope()
  var chats by remember { mutableStateOf<List<Chat>>(emptyList()) }
  var open by remember { mutableStateOf<Chat?>(null) }
  var error by remember { mutableStateOf<String?>(null) }
  var micGranted by remember { mutableStateOf(ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) }
  val mic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { micGranted = it }
  val offline = stringResource(R.string.offline)

  fun load() = scope.launch {
    runCatching { Chats.list(ctx) }.onSuccess { chats = it; error = null }.onFailure { error = if (it is NotPaired) null else offline; if (it is NotPaired) onUnpair() }
  }
  LaunchedEffect(Unit) { load() }

  Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(32.dp)) {
    Column(Modifier.width(560.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Title(stringResource(R.string.chats), Modifier.weight(1f))
        Action(stringResource(R.string.refresh)) { load() }
      }
      if (!micGranted) Action(stringResource(R.string.mic_allow), primary = true) { mic.launch(Manifest.permission.RECORD_AUDIO) }
      error?.let { Body(it, Danger) }
      LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items(chats, key = { it.id }) { c -> ChatRow(c, selected = c.id == open?.id) { open = c } }
      }
      Body(stringResource(R.string.driving_hint), Muted)
      AccountsRow(box, onSwitch, onAdd)
      Action(stringResource(R.string.unpair)) { onUnpair() }
      Version()
    }
    Box(Modifier.weight(1f).fillMaxSize().clip(RoundedCornerShape(24.dp)).background(Surface).padding(40.dp)) {
      open?.let { ChatDetail(it) { load(); open = null } }
    }
  }
}

/** The paired boxes side by side (the open one filled), and one more. */
@Composable
private fun AccountsRow(box: Target, onSwitch: (Target) -> Unit, onAdd: () -> Unit) {
  val boxes = Vault.targets(LocalContext.current)
  Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    if (boxes.size > 1) {
      boxes.forEach { b -> Action(b.label, primary = b.isSameBox(box)) { if (!b.isSameBox(box)) onSwitch(b) } }
    }
    Action(stringResource(R.string.account_add), onClick = onAdd)
  }
}

@Composable
private fun ChatRow(c: Chat, selected: Boolean, onClick: () -> Unit) {
  val ctx = LocalContext.current
  Row(
    Modifier.fillMaxWidth().heightIn(min = 104.dp).clip(RoundedCornerShape(24.dp)).background(if (selected) Raised else Surface).clickable(onClick = onClick).padding(horizontal = 28.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Box(Modifier.size(18.dp).clip(CircleShape).background(dotColor(c)))
    Spacer(Modifier.width(24.dp))
    Column {
      Text(c.title, fontSize = 26.sp, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
      Text(Chats.stateLabel(ctx, c), fontSize = 20.sp, color = Muted)
    }
  }
}

@Composable
private fun ChatDetail(chat: Chat, onDone: () -> Unit) {
  val ctx = LocalContext.current
  val scope = rememberCoroutineScope()
  val speech = remember { Speech(ctx) }
  var answer by remember(chat.id) { mutableStateOf("") }
  var reply by remember(chat.id) { mutableStateOf("") }
  LaunchedEffect(chat.id) { answer = runCatching { Chats.get(ctx, chat.id).second }.getOrDefault("") }

  fun act(block: suspend () -> Unit) = scope.launch { runCatching { block() }; onDone() }

  Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(20.dp)) {
    Text(Chats.stateLabel(ctx, chat).uppercase(), fontSize = 20.sp, color = dotColor(chat))
    Title(chat.title)
    Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
      chat.prompt?.let { Body(it.text, Waiting) }
      Body(answer, Color.White)
    }
    if (chat.prompt?.kind == "approval") {
      Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Action(stringResource(R.string.deny), danger = true) { act { Chats.decide(ctx, chat, allow = false) } }
        Action(stringResource(R.string.approve), primary = true) { act { Chats.decide(ctx, chat, allow = true) } }
      }
    } else {
      Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(reply, { reply = it }, Modifier.weight(1f), label = { Text(stringResource(R.string.reply_hint)) }, textStyle = MaterialTheme.typography.titleLarge)
        Action(stringResource(R.string.send), primary = true, enabled = reply.isNotBlank()) { act { Chats.reply(ctx, chat, reply.trim()) } }
      }
    }
    Action(stringResource(R.string.read_aloud)) { scope.launch { speech.say(Chats.spoken(ctx, chat.id)) } }
  }
}

private fun dotColor(c: Chat) = when {
  c.needsYou -> Waiting
  c.column == "done" -> Done
  c.column == "doing" || c.running -> Doing
  else -> Muted
}

@Composable
private fun Title(text: String, modifier: Modifier = Modifier) =
  Text(text, modifier, fontSize = 36.sp, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)

@Composable
private fun Body(text: String, color: Color) = Text(text, fontSize = 24.sp, lineHeight = 34.sp, color = color)

/** Which build the car runs: Play updates a car late, and without it nobody can tell. */
@Composable
private fun Version() {
  val ctx = LocalContext.current
  val info = remember { ctx.packageManager.getPackageInfo(ctx.packageName, 0) }
  Text("Agentbox ${info.versionName} (${info.longVersionCode % 1_000_000})", fontSize = 18.sp, color = Muted)
}

@Composable
private fun Action(label: String, primary: Boolean = false, danger: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
  val shape = RoundedCornerShape(24.dp)
  val size = Modifier.heightIn(min = 88.dp)
  if (primary) Button(onClick, size, enabled = enabled, shape = shape) { Text(label, fontSize = 24.sp) }
  else OutlinedButton(onClick, size, enabled = enabled, shape = shape, colors = ButtonDefaults.outlinedButtonColors(contentColor = if (danger) Danger else Color.White)) { Text(label, fontSize = 24.sp) }
}
