/**
 * Prime one shared Web Audio context from the user's microphone/voice-mode
 * gesture. Async TTS reuses it later when the assistant finishes responding.
 */
export default function prepareSpeechAudioContext() {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;

  try {
    let context = window.__atlasAudioContext;
    if (!context || context.state === "closed") {
      context = new AudioContextClass();
      window.__atlasAudioContext = context;
    }
    // Start resuming synchronously in the user gesture; do not await here,
    // because callers may also need to invoke the browser's speech API.
    context.resume().catch((error) => {
      console.warn("Could not prime Atlas audio playback:", error);
    });
    return context;
  } catch (error) {
    console.warn("Could not create Atlas audio playback context:", error);
    return null;
  }
}
