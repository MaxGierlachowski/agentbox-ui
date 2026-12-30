// Live dictation for the desktop app: Apple's on-device recognizer (SpeechAnalyzer, macOS 26) as a small
// helper process. The audio never leaves the Mac, and it works with Siri and Dictation switched off, unlike the
// WebView's own recognizer.
//
//   dictation --lang de-AT               from the microphone until "stop" arrives on stdin (or stdin closes)
//   dictation --lang de-AT --file a.wav  from an audio file (tests; or AGENTBOX_UI_DICTATION_FILE)
//
// One JSON object per line on stdout:
//   {"type":"unavailable"}   not here: an older macOS, or a language it does not know. One that macOS has to
//                            download first is followed by {"type":"installed"}, for the next time
//   {"type":"denied"}        the microphone was refused
//   {"type":"listening"}     recording
//   {"type":"text","text":…} everything said so far; the last words may still change
//   {"type":"end"}           after "stop", with the last text sent before it; "error" says what went wrong
import AVFoundation
import Foundation
import Speech

func emit(_ type: String, _ more: [String: String] = [:]) {
  let line = try! JSONSerialization.data(withJSONObject: more.merging(["type": type]) { a, _ in a })
  FileHandle.standardOutput.write(line + Data("\n".utf8))
}

func argument(_ name: String) -> String? {
  let args = CommandLine.arguments
  guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
  return args[i + 1]
}

@available(macOS 26.0, *)
func dictate(locale: Locale, file: String?) async throws {
  let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
  if await AssetInventory.status(forModules: [transcriber]) != .installed,
    let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
    // A moment where the language is on this Mac already and only new to this app; else a download.
    let download = Task { try await Task.sleep(for: .seconds(1.5)); emit("unavailable") }
    try await install.downloadAndInstall()
    download.cancel()
    if case .success = await download.result { return emit("installed") }
  }
  guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else { return emit("unavailable") }

  let (input, feed) = AsyncStream.makeStream(of: AnalyzerInput.self)
  let analyzer = SpeechAnalyzer(modules: [transcriber], options: .init(priority: .userInitiated, modelRetention: .lingering))
  let results = Task {
    var final = ""
    for try await result in transcriber.results {
      let text = String(result.text.characters)
      emit("text", ["text": final + text])
      if result.isFinal { final += text }
    }
  }

  let engine = AVAudioEngine()
  if let file {
    let audio = try AVAudioFile(forReading: URL(fileURLWithPath: file))
    emit("listening")
    try await analyzer.start(inputSequence: input)
    try await play(audio, as: format, into: feed)
  } else {
    guard await AVCaptureDevice.requestAccess(for: .audio) else { return emit("denied") }
    // The microphone runs before the recognizer has loaded: the first words wait in the stream.
    let microphone = engine.inputNode.outputFormat(forBus: 0)
    guard microphone.sampleRate > 0, let converter = AVAudioConverter(from: microphone, to: format) else { throw CocoaError(.featureUnsupported) }
    engine.inputNode.installTap(onBus: 0, bufferSize: 4096, format: microphone) { buffer, _ in
      if let converted = convert(buffer, with: converter) { feed.yield(AnalyzerInput(buffer: converted)) }
    }
    let (stop, stopped) = AsyncStream.makeStream(of: Void.self)
    // Another microphone (AirPods): the engine has stopped; what was said stays.
    let change = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { _ in stopped.finish() }
    defer { NotificationCenter.default.removeObserver(change) }
    Thread.detachNewThread { _ = readLine(); stopped.finish() }
    try engine.start()
    emit("listening")
    try await analyzer.start(inputSequence: input)
    for await _ in stop {}
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
  }
  feed.finish()
  try await analyzer.finalizeAndFinishThroughEndOfInput()
  try await results.value
  emit("end")
}

/// A file at the speed of speech, like the microphone would deliver it.
@available(macOS 26.0, *)
func play(_ file: AVAudioFile, as format: AVAudioFormat, into feed: AsyncStream<AnalyzerInput>.Continuation) async throws {
  guard let converter = AVAudioConverter(from: file.processingFormat, to: format) else { throw CocoaError(.featureUnsupported) }
  let frames = AVAudioFrameCount(file.processingFormat.sampleRate / 10)
  while file.framePosition < file.length {
    let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: frames)!
    try file.read(into: buffer, frameCount: frames)
    if let converted = convert(buffer, with: converter) { feed.yield(AnalyzerInput(buffer: converted)) }
    try await Task.sleep(for: .milliseconds(100))
  }
}

func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter) -> AVAudioPCMBuffer? {
  let ratio = converter.outputFormat.sampleRate / buffer.format.sampleRate
  guard let out = AVAudioPCMBuffer(pcmFormat: converter.outputFormat, frameCapacity: AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 1024) else { return nil }
  var given = false
  let status = converter.convert(to: out, error: nil) { _, state in
    state.pointee = given ? .noDataNow : .haveData
    defer { given = true }
    return given ? nil : buffer
  }
  return status == .error || out.frameLength == 0 ? nil : out
}

if #available(macOS 26.0, *), SpeechTranscriber.isAvailable,
  let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: argument("--lang") ?? "en-US")) {
  do { try await dictate(locale: locale, file: argument("--file") ?? ProcessInfo.processInfo.environment["AGENTBOX_UI_DICTATION_FILE"]) } catch { emit("end", ["error": error.localizedDescription]) }
} else {
  emit("unavailable")
}
