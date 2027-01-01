import { useEffect, useState, useRef } from "react";
import { SpeakerHigh, PauseCircle, CircleNotch } from "@phosphor-icons/react";
import Workspace from "@/models/workspace";
import showToast from "@/utils/toast";
import { useTranslation } from "react-i18next";
import playPcmStream from "./pcmStream";
import { getHandsFreeSpokenText } from "@/utils/chat/handsFreeTtsReadout";
import selectPreferredSpeechVoice from "@/utils/chat/selectPreferredSpeechVoice";

let browserFallbackWarningShown = false;

export default function AsyncTTSMessage({ slug, chatId, message }) {
  const playerRef = useRef(null);
  const streamRef = useRef(null);
  const fallbackUtteranceRef = useRef(null);
  const speakMessageRef = useRef(null);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [audioSrc, setAudioSrc] = useState(null);
  const [audioSrcReadoutMode, setAudioSrcReadoutMode] = useState(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const { t } = useTranslation();

  function emitTtsEvent(name, extra = {}) {
    window.dispatchEvent(new CustomEvent(name, { detail: { chatId, ...extra } }));
  }

  function stopBrowserSpeech(notify = true) {
    const utterance = fallbackUtteranceRef.current;
    fallbackUtteranceRef.current = null;
    if (utterance && window.speechSynthesis?.speaking)
      window.speechSynthesis.cancel();
    setSpeaking(false);
    setLoading(false);
    if (notify) emitTtsEvent("atlas:tts-ended", { interrupted: true });
  }

  function stopStream(notify = true) {
    const session = streamRef.current;
    if (!session) return;
    streamRef.current = null;
    session.controller.abort();
    try { session.source?.stop(); } catch {}
    try { session.source?.disconnect(); } catch {}
    if (session.cachedAudioUrl) URL.revokeObjectURL(session.cachedAudioUrl);
    if (session.ownsContext && session.context?.state !== "closed")
      session.context.close().catch(() => {});
    setSpeaking(false);
    setLoading(false);
    if (notify) emitTtsEvent("atlas:tts-ended", { interrupted: true });
  }

  function startBrowserFallback(readoutMode = "full", reason = null) {
    // Do not silently fall back to browser/cloud-dependent voices. Atlas's
    // default Kokoro engine is local-only; if it is unavailable, report that
    // clearly rather than sending speech to an uncontrolled browser provider.
    setLoading(false);
    setSpeaking(false);
    emitTtsEvent("atlas:tts-ended", { fallbackUnavailable: true });
    showToast(
      reason || "The selected local TTS service is unavailable. Start or repair Kokoro in Settings → Audio.",
      "error",
      { clear: true }
    );
    return;

    /* Browser speech fallback intentionally disabled for local-first privacy.
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setLoading(false);
      setSpeaking(false);
      emitTtsEvent("atlas:tts-ended", { fallbackUnavailable: true });
      showToast(
        reason || "No text-to-speech engine is available. Configure Gemini TTS in Settings → Audio.",
        "error",
        { clear: true }
      );
      return;
    }

    const spokenText = getHandsFreeSpokenText(message, readoutMode);
    if (!spokenText) {
      setLoading(false);
      emitTtsEvent("atlas:tts-ended");
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spokenText);
    const preferredVoice = selectPreferredSpeechVoice(navigator.language || "en-US");
    if (preferredVoice) {
      utterance.voice = preferredVoice;
      utterance.lang = preferredVoice.lang || navigator.language || "en-US";
    } else {
      utterance.lang = navigator.language || "en-US";
    }
    utterance.rate = 1;
    fallbackUtteranceRef.current = utterance;
    utterance.onstart = () => {
      if (fallbackUtteranceRef.current !== utterance) return;
      setLoading(false);
      setSpeaking(true);
      emitTtsEvent("atlas:tts-started", { browserFallback: true });
      if (!browserFallbackWarningShown) {
        browserFallbackWarningShown = true;
        showToast(
          "The configured TTS provider is unavailable. Atlas is using your browser's voice as a fallback. Configure a working provider in Settings > Audio.",
          "info",
          { clear: true }
        );
      }
    };
    const finish = (error = null) => {
      if (fallbackUtteranceRef.current !== utterance) return;
      fallbackUtteranceRef.current = null;
      setLoading(false);
      setSpeaking(false);
      emitTtsEvent("atlas:tts-ended", { browserFallback: true });
      if (error && error.error !== "canceled" && error.error !== "interrupted")
        console.warn("Browser TTS playback failed:", error.error);
    };
    utterance.onend = () => finish();
    utterance.onerror = (event) => finish(event);
    window.speechSynthesis.speak(utterance);
    */
  }

  async function speakMessage({ readoutMode = "full" } = {}) {
    if (speaking || loading) {
      stopStream();
      stopBrowserSpeech();
      playerRef.current?.pause();
      return;
    }

    if (audioSrc && audioSrcReadoutMode === readoutMode && playerRef.current) {
      playerRef.current.play().catch((error) => {
        showToast(error.message, "error", { clear: true });
      });
      return;
    }

    if (streamRef.current) return;
    if (audioSrc) {
      URL.revokeObjectURL(audioSrc);
      setAudioSrc(null);
      setAudioSrcReadoutMode(null);
    }

    const session = {
      controller: new AbortController(),
      context: null,
      contextResume: null,
      source: null,
      cachedAudioUrl: null,
      ownsContext: false,
    };
    streamRef.current = session;
    setLoading(true);

    try {
      // Create/resume AudioContext synchronously during the user's click.
      // Waiting for the server first can lose Chromium's user-activation grant
      // and leave the assistant silent even after the audio stream arrives.
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass)
        throw new Error("Web Audio is not supported by this browser.");
      const sharedContext = window.__atlasAudioContext;
      const context =
        sharedContext && sharedContext.state !== "closed"
          ? sharedContext
          : new AudioContextClass();
      session.context = context;
      session.ownsContext = context !== sharedContext;
      session.contextResume = context.resume();
      await session.contextResume;
      if (streamRef.current !== session) return;

      const audio = await Workspace.ttsMessage(
        slug,
        chatId,
        session.controller.signal,
        { readoutMode }
      );
      if (streamRef.current !== session) return;

      if (!audio) {
        streamRef.current = null;
        if (session.ownsContext && context.state !== "closed")
          await context.close().catch(() => {});
        startBrowserFallback(readoutMode);
        return;
      }

      setAutoPlay(false);
      if (audio.url) {
        // Cached responses arrive as WAV/MP3 blobs. Decode them into the
        // already-active context instead of relying on HTMLAudio autoplay.
        session.cachedAudioUrl = audio.url;
        const response = await fetch(audio.url, {
          signal: session.controller.signal,
        });
        if (!response.ok)
          throw new Error("Could not load cached TTS audio (" + response.status + ").");
        const audioBuffer = await context.decodeAudioData(
          await response.arrayBuffer()
        );
        if (streamRef.current !== session) return;

        const source = context.createBufferSource();
        session.source = source;
        source.buffer = audioBuffer;
        source.connect(context.destination);
        source.addEventListener("ended", async () => {
          if (streamRef.current !== session) return;
          streamRef.current = null;
          session.source = null;
          if (session.ownsContext && context.state !== "closed")
            await context.close().catch(() => {});
          setSpeaking(false);
          setLoading(false);
          emitTtsEvent("atlas:tts-ended");
          setAudioSrc(audio.url);
          setAudioSrcReadoutMode(readoutMode);
          session.cachedAudioUrl = null;
        }, { once: true });
        setLoading(false);
        setSpeaking(true);
        emitTtsEvent("atlas:tts-started");
        source.start();
        return;
      }

      const wav = await playPcmStream({
        context,
        stream: audio.stream,
        sampleRate: audio.sampleRate,
        signal: session.controller.signal,
        onStart: () => {
          setLoading(false);
          setSpeaking(true);
          emitTtsEvent("atlas:tts-started");
        },
      });
      if (streamRef.current !== session) return;

      streamRef.current = null;
      if (session.ownsContext && context.state !== "closed")
        await context.close().catch(() => {});
      setSpeaking(false);
      setLoading(false);
      emitTtsEvent("atlas:tts-ended");
      const url = URL.createObjectURL(wav);
      setAudioSrc(url);
      setAudioSrcReadoutMode(readoutMode);
    } catch (error) {
      if (streamRef.current !== session) return;
      streamRef.current = null;
      try { session.source?.stop(); } catch {}
      try { session.source?.disconnect(); } catch {}
      if (session.cachedAudioUrl) URL.revokeObjectURL(session.cachedAudioUrl);
      if (session.ownsContext && session.context?.state !== "closed")
        await session.context.close().catch(() => {});
      if (error?.name === "AbortError") return;
      console.error("Atlas local TTS request failed:", error);
      startBrowserFallback(readoutMode, error?.message || "The local TTS service could not generate speech.");
    }
  }

  speakMessageRef.current = speakMessage;

  useEffect(() => {
    const player = playerRef.current;
    if (player) {
      const onPlay = () => {
        setSpeaking(true);
        emitTtsEvent("atlas:tts-started");
      };
      const onEnded = () => {
        setSpeaking(false);
        emitTtsEvent("atlas:tts-ended");
      };
      const onPause = () => {
        if (player.ended) return;
        setSpeaking(false);
        emitTtsEvent("atlas:tts-ended", { interrupted: true });
      };
      player.addEventListener("play", onPlay);
      player.addEventListener("ended", onEnded);
      player.addEventListener("pause", onPause);

      const interrupt = () => {
        stopStream();
        stopBrowserSpeech();
        if (!player.paused) {
          player.pause();
          player.currentTime = 0;
        }
      };
      const playChat = (event) => {
        if (String(event?.detail?.chatId) !== String(chatId)) return;
        const readoutMode = ["brief", "first_sentence", "full"].includes(event?.detail?.readoutMode)
          ? event.detail.readoutMode
          : event?.detail?.brief
            ? "brief"
            : "full";
        speakMessageRef.current?.({ readoutMode });
      };
      window.addEventListener("atlas:tts-interrupt", interrupt);
      window.addEventListener("atlas:tts-play-chat", playChat);
      return () => {
        player.removeEventListener("play", onPlay);
        player.removeEventListener("ended", onEnded);
        player.removeEventListener("pause", onPause);
        window.removeEventListener("atlas:tts-interrupt", interrupt);
        window.removeEventListener("atlas:tts-play-chat", playChat);
        const activeStream = streamRef.current;
        streamRef.current = null;
        activeStream?.controller.abort();
        if (activeStream?.ownsContext && activeStream.context?.state !== "closed")
          activeStream.context.close().catch(() => {});
        const utterance = fallbackUtteranceRef.current;
        fallbackUtteranceRef.current = null;
        if (utterance) window.speechSynthesis?.cancel();
        if (audioSrc) URL.revokeObjectURL(audioSrc);
      };
    }
    return () => {
      const activeStream = streamRef.current;
      streamRef.current = null;
      activeStream?.controller.abort();
      if (activeStream?.ownsContext && activeStream.context?.state !== "closed")
        activeStream.context.close().catch(() => {});
      const utterance = fallbackUtteranceRef.current;
      fallbackUtteranceRef.current = null;
      if (utterance) window.speechSynthesis?.cancel();
      if (audioSrc) URL.revokeObjectURL(audioSrc);
    };
  }, [chatId, audioSrc, message]);

  if (!chatId) return null;
  return (
    <div className="mt-3 relative">
      <button
        type="button"
        onClick={() => speakMessage()}
        data-auto-play-chat-id={chatId}
        data-tts-loading={loading ? "true" : "false"}
        data-tts-speaking={speaking ? "true" : "false"}
        data-tooltip-id="message-to-speech"
        data-tooltip-content={
          speaking
            ? t("pause_tts_speech_message")
            : t("chat_window.tts_speak_message")
        }
        className="border-none text-zinc-300 light:text-slate-500"
        aria-label={speaking ? "Pause speech" : "Speak message"}
      >
        {speaking ? (
          <PauseCircle size={18} className="mb-1" />
        ) : loading ? (
          <CircleNotch size={18} className="mb-1 animate-spin" />
        ) : (
          <SpeakerHigh size={18} className="mb-1" />
        )}
        <audio
          ref={playerRef}
          hidden={true}
          src={audioSrc}
          autoPlay={autoPlay}
          controls={false}
        />
      </button>
    </div>
  );
}
