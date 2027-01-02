// Limit concurrent requests and the data URL before decoding it. Hermes chooses the format.
let active = 0;
const maxBytes = 2_000_000;
const maxEnvelope = 4 * Math.ceil(maxBytes / 3) + 4096;

export async function synthesize(gateway, text, signal) {
  signal.throwIfAborted();
  if (active >= 2) throw new Error('busy');
  active++;
  try {
    const response = await gateway.speak(text, AbortSignal.any([signal, AbortSignal.timeout(110_000)]));
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404) return null;
      throw new Error('speech failed');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxEnvelope) throw new Error('speech response too large');
      chunks.push(chunk);
    }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const url = result?.data_url;
    const prefix = typeof url === 'string' && /^data:(audio\/(?:mpeg|ogg|wav|flac));base64,/.exec(url);
    if (!prefix || result.ok === false || (result.mime_type && result.mime_type !== prefix[1])) throw new Error('expected audio');
    const encoded = url.slice(prefix[0].length);
    const audio = Buffer.from(encoded, 'base64');
    if (!audio.length || audio.length > maxBytes || audio.toString('base64') !== encoded) throw new Error('invalid audio');
    return { type: prefix[1], audio };
  } finally { active--; }
}
