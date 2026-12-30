import { useEffect, useState, useRef } from "react";
import { SpeakerHigh, PauseCircle, CircleNotch } from "@phosphor-icons/react";
import Workspace from "@/models/workspace";
import showToast from "@/utils/toast";
import { useTranslation } from "react-i18next";
import playPcmStream from "./pcmStream";

export default function AsyncTTSMessage({ slug, chatId }) {
  const playerRef = useRef(null);
  const streamRef = useRef(null);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [audioSrc, setAudioSrc] = useState(null);
  const [autoPlay, setAutoPlay] = useState(true);
  const { t } = useTranslation();

  function emitTtsEvent(name, extra = {}) {
    window.dispatchEvent(new CustomEvent(name, { detail: { chatId, ...extra } }));
  }

  function stopStream(notify = true) {
    if (!streamRef.current) return;
    streamRef.current.controller.abort();
    streamRef.current.context.close();
    streamRef.current = null;
    setSpeaking(false);
    setLoading(false);
    if (notify) emitTtsEvent("atlas:tts-ended", { interrupted: true });
  }

  function speakMessage() {
    if (speaking || loading) {
      stopStream();
      playerRef?.current?.pause();
      return;
    }
    if (audioSrc) {
      playerRef.current.play().catch((error) => showToast(error.message, "error", { clear: true }));
      return;
    }

    // Made inside the click so the browser lets it play audio later on.
    const session = {
      controller: new AbortController(),
      context: new AudioContext(),
    };
    streamRef.current = session;
    session.context.resume().catch(() => {});
    setLoading(true);
    Workspace.ttsMessage(slug, chatId, session.controller.signal)
      .then(async (audio) => {
        if (streamRef.current !== session) return;
        if (!audio)
          throw new Error("Failed to load or play TTS message response.");
        if (audio.url) {
          stopStream(false);
          setAudioSrc(audio.url);
          return;
        }

        setAutoPlay(false);
        const wav = await playPcmStream({
          context: session.context,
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
        stopStream();
        setAudioSrc(URL.createObjectURL(wav));
      })
      .catch((e) => {
        if (streamRef.current !== session) return;
        stopStream();
        showToast(e.message, "error", { clear: true });
      });
  }

  useEffect(() => {
    function setupPlayer() {
      if (!playerRef?.current) return;
      playerRef.current.addEventListener("play", () => {
        setSpeaking(true);
        emitTtsEvent("atlas:tts-started");
      });

      playerRef.current.addEventListener("ended", () => {
        setSpeaking(false);
        emitTtsEvent("atlas:tts-ended");
      });

      playerRef.current.addEventListener("pause", () => {
        playerRef.current.currentTime = 0;
        setSpeaking(false);
        emitTtsEvent("atlas:tts-ended");
      });
    }
    setupPlayer();
    const interrupt = () => {
      stopStream();
      if (playerRef.current && !playerRef.current.paused) {
        playerRef.current.pause();
        playerRef.current.currentTime = 0;
      }
    };
    window.addEventListener("atlas:tts-interrupt", interrupt);
    return () => {
      window.removeEventListener("atlas:tts-interrupt", interrupt);
      stopStream(false);
    };
  }, []);

  if (!chatId) return null;
  return (
    <div className="mt-3 relative">
      <button
        onClick={speakMessage}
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
        ) : (
          <>
            {loading ? (
              <CircleNotch size={18} className="mb-1 animate-spin" />
            ) : (
              <SpeakerHigh size={18} className="mb-1" />
            )}
          </>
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
