import { useEffect, useRef } from "react";

const RMS_THRESHOLD = 0.008; // More sensitive to quiet speech and low-gain microphones.
const FFT_SIZE = 2048;

/**
 * Watches a MediaStream's amplitude via the Web Audio API and fires
 * onSilence after sustained silence, but only after speech is detected.
 *
 * @param {MediaStream | null} stream
 * @param {Object} options
 * @param {() => void} options.onSilence
 * @param {() => void} [options.onSpeech]
 * @param {number} options.silenceMs
 * @param {number} [options.speechThreshold]
 * @param {number} [options.speechFramesRequired] - Sustained frames required before declaring speech.
 * @param {(level:number)=>void} [options.onLevel]
 */
export default function useSilenceDetector(stream, { onSilence, onSpeech, silenceMs, onLevel, speechThreshold = RMS_THRESHOLD, speechFramesRequired = 3, paused = false }) {
  const onSilenceRef = useRef(onSilence);
  const onLevelRef = useRef(onLevel);
  const onSpeechRef = useRef(onSpeech);
  useEffect(() => {
    onSilenceRef.current = onSilence;
    onLevelRef.current = onLevel;
    onSpeechRef.current = onSpeech;
  }, [onSilence, onLevel, onSpeech]);

  useEffect(() => {
    if (!stream || paused) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.3;

    // Focus speech detection on the human voice band and reject low-frequency
    // rumble/high-frequency noise before calculating the microphone RMS level.
    const source = ctx.createMediaStreamSource(stream);
    const highPass = ctx.createBiquadFilter();
    highPass.type = "highpass";
    highPass.frequency.value = 90;
    highPass.Q.value = 0.707;
    const lowPass = ctx.createBiquadFilter();
    lowPass.type = "lowpass";
    lowPass.frequency.value = 4800;
    lowPass.Q.value = 0.707;
    source.connect(highPass);
    highPass.connect(lowPass);
    lowPass.connect(analyser);
    const buffer = new Uint8Array(analyser.fftSize);

    let raf = null;
    let silenceTimer = null;
    let hasSpoken = false;
    let speechFrames = 0;

    const tick = () => {
      analyser.getByteTimeDomainData(buffer);
      let sumSquares = 0;
      for (let i = 0; i < buffer.length; i++) {
        const sample = buffer[i] / 128 - 1;
        sumSquares += sample * sample;
      }
      const rms = Math.sqrt(sumSquares / buffer.length);

      onLevelRef.current?.(Math.min(1, rms / 0.12));
      if (rms > speechThreshold) {
        speechFrames += 1;
        if (!hasSpoken && speechFrames >= Math.max(1, speechFramesRequired)) {
          onSpeechRef.current?.();
          hasSpoken = true;
        }
        if (silenceTimer) {
          clearTimeout(silenceTimer);
          silenceTimer = null;
        }
      } else {
        speechFrames = 0;
        if (hasSpoken && !silenceTimer) {
          silenceTimer = setTimeout(() => onSilenceRef.current?.(), silenceMs);
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (silenceTimer) clearTimeout(silenceTimer);
      if (ctx.state !== "closed") ctx.close().catch(() => {});
    };
  }, [stream, silenceMs, speechThreshold, speechFramesRequired, paused]);
}
