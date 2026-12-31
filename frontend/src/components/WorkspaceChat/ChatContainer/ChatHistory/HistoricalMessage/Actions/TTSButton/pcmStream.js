/**
 * Play a stream of raw 16-bit mono PCM as it arrives, scheduling each chunk
 * immediately after the previous one. All scheduled buffers are stopped when
 * the signal aborts so hands-free barge-in actually interrupts playback.
 */
export default async function playPcmStream({
  context,
  stream,
  sampleRate,
  signal,
  onStart,
}) {
  const activeSources = new Set();
  let reader = null;
  let lastSourceEnd = null;
  let onAbort = null;

  const aborted = new Promise((_, reject) => {
    onAbort = () => {
      for (const source of activeSources) {
        try { source.stop(); } catch {}
        try { source.disconnect(); } catch {}
      }
      activeSources.clear();
      reader?.cancel().catch(() => {});
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
  // Prevent a late abort rejection from becoming an unhandled promise.
  aborted.catch(() => {});

  const chunks = [];
  let leftover = null;
  let playAt = 0;
  let hasStarted = false;

  try {
    reader = stream.getReader();

    while (true) {
      const { value, done } = await Promise.race([reader.read(), aborted]);
      if (done) break;

      // A 16-bit sample can be split across two network chunks.
      let bytes = value;
      if (leftover) {
        bytes = new Uint8Array(leftover.length + value.length);
        bytes.set(leftover);
        bytes.set(value, leftover.length);
      }
      const usable = bytes.length - (bytes.length % 2);
      leftover = usable < bytes.length ? bytes.slice(usable) : null;
      if (!usable) continue;

      const pcm = bytes.slice(0, usable);
      chunks.push(pcm);
      const samples = new Int16Array(pcm.buffer);
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++)
        channel[i] = samples[i] / 32768;

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      activeSources.add(source);
      lastSourceEnd = new Promise((resolve) => {
        source.addEventListener("ended", () => {
          activeSources.delete(source);
          try { source.disconnect(); } catch {}
          resolve();
        }, { once: true });
      });

      if (!hasStarted) {
        hasStarted = true;
        onStart?.();
      }
      playAt = Math.max(playAt, context.currentTime + 0.05);
      source.start(playAt);
      playAt += buffer.duration;
    }

    if (lastSourceEnd) await Promise.race([lastSourceEnd, aborted]);
    return toWav(chunks, sampleRate);
  } catch (error) {
    for (const source of activeSources) {
      try { source.stop(); } catch {}
      try { source.disconnect(); } catch {}
    }
    activeSources.clear();
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    try { reader?.releaseLock(); } catch {}
  }
}

function toWav(chunks, sampleRate) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const header = new DataView(new ArrayBuffer(44));
  const text = (offset, value) =>
    [...value].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)));
  text(0, "RIFF");
  header.setUint32(4, 36 + length, true);
  text(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, "data");
  header.setUint32(40, length, true);
  return new Blob([header, ...chunks], { type: "audio/wav" });
}
