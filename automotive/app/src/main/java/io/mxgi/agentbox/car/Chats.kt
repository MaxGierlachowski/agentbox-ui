package io.mxgi.agentbox.car

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

/** Something a chat waits for: an approval (a command to run) or a question (answered in words). */
data class Prompt(val id: String, val kind: String, val text: String, val choices: List<String>)

/** A board card of the backend (GET /api/sessions), reduced to what the car shows and reads aloud. */
data class Chat(
  val id: String,
  val title: String,
  val column: String,
  val running: Boolean,
  val activity: String,
  val updatedAt: Long,
  val prompt: Prompt?,
) {
  val needsYou get() = column == "waiting" || prompt != null
}

object Chats {
  /** Chats for the car, most urgent first: waiting for you, then done, then running. */
  suspend fun list(ctx: Context, limit: Int = 20): List<Chat> {
    val all = Backend.api(ctx, "GET", "/api/sessions?limit=40").optJSONArray("sessions").objects().map(::chat)
    val order = mapOf("waiting" to 0, "done" to 1, "doing" to 2, "new" to 3)
    return all.filter { it.id.isNotEmpty() && !it.id.startsWith("draft:") }
      .sortedWith(compareBy<Chat> { if (it.prompt != null) -1 else order[it.column] ?: 4 }.thenByDescending { it.updatedAt })
      .take(limit)
  }

  suspend fun get(ctx: Context, id: String): Pair<Chat, String> {
    val res = Backend.api(ctx, "GET", "/api/sessions/${Uri.encode(id)}")
    val last = res.optJSONArray("messages").objects().lastOrNull { it.optString("role") == "assistant" && it.optString("text").isNotBlank() }
    return chat(res.getJSONObject("session")) to (last?.optString("text") ?: "")
  }

  suspend fun reply(ctx: Context, chat: Chat, text: String) {
    val p = chat.prompt
    if (p != null && p.kind == "clarify") answer(ctx, chat.id, JSONObject().put("promptId", p.id).put("answer", text))
    else Backend.api(ctx, "POST", "/api/sessions/${Uri.encode(chat.id)}/messages", JSONObject().put("text", text))
  }

  /** Approvals are only answered while parked (SettingsActivity): they run commands on the box. */
  suspend fun decide(ctx: Context, chat: Chat, allow: Boolean) {
    val p = chat.prompt ?: return
    val choice = if (allow) p.choices.firstOrNull { it == "once" } ?: p.choices.firstOrNull { it != "deny" } ?: "once" else "deny"
    answer(ctx, chat.id, JSONObject().put("promptId", p.id).put("choice", choice))
  }

  suspend fun start(ctx: Context, text: String): String =
    Backend.api(ctx, "POST", "/api/sessions", JSONObject().put("text", text)).getJSONObject("session").getString("id")

  private suspend fun answer(ctx: Context, id: String, body: JSONObject) {
    Backend.api(ctx, "POST", "/api/sessions/${Uri.encode(id)}/respond", body)
  }

  /** What the briefing says for a chat: the question, the waiting approval, or Hermes' last answer. */
  suspend fun spoken(ctx: Context, id: String): String {
    val (c, answer) = get(ctx, id)
    val p = c.prompt
    return when {
      p?.kind == "approval" -> ctx.getString(R.string.say_approval, c.title)
      p != null -> ctx.getString(R.string.say_question, c.title, plain(ctx, p.text))
      c.running -> ctx.getString(R.string.say_running, c.title, c.activity)
      answer.isBlank() -> ctx.getString(R.string.say_no_answer, c.title)
      else -> ctx.getString(R.string.say_answer, c.title, plain(ctx, answer))
    }
  }

  fun stateLabel(ctx: Context, c: Chat) = ctx.getString(
    when {
      c.needsYou -> R.string.state_waiting
      c.column == "done" -> R.string.state_done
      c.column == "doing" || c.running -> R.string.state_doing
      else -> R.string.state_new
    },
  )

  /** Markdown to something worth hearing: code is left out, links keep their text, at most ~900 chars. */
  fun plain(ctx: Context, markdown: String): String {
    val text = markdown
      .replace(Regex("```[\\s\\S]*?```"), " ${ctx.getString(R.string.say_code_skipped)} ")
      .replace(Regex("\\[([^\\]]+)]\\([^)]*\\)"), "$1")
      .replace(Regex("[`*_#>|]+"), "")
      .replace(Regex("^\\s*[-+]\\s+", RegexOption.MULTILINE), "")
      .replace(Regex("\\s+"), " ")
      .trim()
    if (text.length <= 900) return text
    val cut = text.take(900)
    return cut.take(cut.lastIndexOfAny(charArrayOf('.', '!', '?')).takeIf { it > 300 }?.plus(1) ?: 900)
  }

  private fun chat(j: JSONObject): Chat {
    val p = j.optJSONArray("pending").objects().firstOrNull()?.let {
      Prompt(
        id = it.optString("promptId"),
        kind = it.optString("kind"),
        text = listOf("question", "description", "command").map { k -> it.optString(k) }.firstOrNull { s -> s.isNotBlank() && s != "null" } ?: "",
        choices = it.optJSONArray("choices")?.let { a -> (0 until a.length()).map(a::getString) } ?: emptyList(),
      )
    }
    return Chat(j.optString("id"), j.optString("title").ifBlank { j.optString("initialPrompt").take(60) }, j.optString("column"), j.optBoolean("running"), j.optString("activity"), j.optLong("updatedAt"), p)
  }
}

private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
