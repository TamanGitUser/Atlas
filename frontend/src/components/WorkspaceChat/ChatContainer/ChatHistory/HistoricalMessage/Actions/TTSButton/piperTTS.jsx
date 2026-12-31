import { useEffect, useRef, useState } from "react";
import { SpeakerHigh, PauseCircle, CircleNotch } from "@phosphor-icons/react";
import PiperTTSClient from "@/utils/piperTTS";
import messageToSpeech from "@/utils/chat/messageToSpeech";

function briefSpokenText(message = "") {
  const text = messageToSpeech(message);
  const sentences = text.match(/[^.!?؟。]+[.!?؟。]?/g) || [text];
  let result = "";
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    const next = result ? result + " " + sentence : sentence;
    if (next.length <= 360) result = next;
    else if (!result) result = sentence.slice(0, 340).trimEnd() + "…";
    break;
  }
  return result || text.slice(0, 360);
}

export default function PiperTTS({ chatId, voiceId = null, message }) {
  const playerRef = useRef(null);
  const queueRef = useRef([]);
  const nextIdxRef = useRef(0);
  const streamDoneRef = useRef(false);
  const waitingRef = useRef(false);
  const startedRef = useRef(false);
  const startedBriefRef = useRef(false);
  const abortStreamRef = useRef(null);
  const currentMessageRef = useRef(message);
  const currentVoiceRef = useRef(voiceId);
  const currentSpeakRef = useRef(null);
  const announcedRef = useRef(false);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);

  currentMessageRef.current = message;
  currentVoiceRef.current = voiceId;

  function emitTtsEvent(name, extra = {}) {
    window.dispatchEvent(new CustomEvent(name, { detail: { chatId, ...extra } }));
  }

  function playNext() {
    const player = playerRef.current;
    if (!player) return;

    if (nextIdxRef.current < queueRef.current.length) {
      waitingRef.current = false;
      player.src = queueRef.current[nextIdxRef.current];
      nextIdxRef.current += 1;
      player.play().catch((error) => {
        console.error("Piper playback failed:", error);
        setSpeaking(false);
        setLoading(false);
        emitTtsEvent("atlas:tts-ended", { error: error.message });
      });
      return;
    }

    if (!streamDoneRef.current) {
      waitingRef.current = true;
      return;
    }

    setSpeaking(false);
    setLoading(false);
    emitTtsEvent("atlas:tts-ended");
    announcedRef.current = false;
  }

  function stopAndReset(notify = false) {
    const wasActive = startedRef.current || speaking || loading;
    abortStreamRef.current?.();
    abortStreamRef.current = null;
    const player = playerRef.current;
    if (player) {
      player.pause();
      player.removeAttribute("src");
    }
    queueRef.current.forEach((url) => URL.revokeObjectURL(url));
    queueRef.current = [];
    nextIdxRef.current = 0;
    streamDoneRef.current = false;
    waitingRef.current = false;
    startedRef.current = false;
    announcedRef.current = false;
    setSpeaking(false);
    setLoading(false);
    if (notify && wasActive)
      emitTtsEvent("atlas:tts-ended", { interrupted: true });
  }

  async function speakMessage({ brief = false } = {}) {
    if (speaking) {
      playerRef.current?.pause();
      announcedRef.current = false;
      return;
    }

    // Reuse the streamed audio when the requested speech mode matches.
    if (startedRef.current && startedBriefRef.current === brief) {
      nextIdxRef.current = 0;
      playNext();
      return;
    }
    if (startedRef.current) stopAndReset(false);

    const text = brief
      ? briefSpokenText(currentMessageRef.current)
      : messageToSpeech(currentMessageRef.current);
    if (!text) {
      emitTtsEvent("atlas:tts-ended");
      return;
    }

    try {
      startedRef.current = true;
      startedBriefRef.current = brief;
      setLoading(true);
      const client = new PiperTTSClient({ voiceId: currentVoiceRef.current });
      abortStreamRef.current = client.streamAudioForText(
        text,
        currentVoiceRef.current,
        {
          onChunk: (blobUrl) => {
            queueRef.current.push(blobUrl);
            setLoading(false);
            if (
              nextIdxRef.current === 0 ||
              waitingRef.current ||
              playerRef.current?.paused
            ) playNext();
          },
          onEnd: () => {
            streamDoneRef.current = true;
            abortStreamRef.current = null;
            setLoading(false);
            const player = playerRef.current;
            if (waitingRef.current || !player || player.paused || player.ended)
              playNext();
          },
          onError: () => {
            streamDoneRef.current = true;
            abortStreamRef.current = null;
            setLoading(false);
            if (waitingRef.current) playNext();
            if (queueRef.current.length === 0) {
              startedRef.current = false;
              setSpeaking(false);
              emitTtsEvent("atlas:tts-ended", { error: true });
            }
          },
        }
      );
    } catch (error) {
      console.error(error);
      setLoading(false);
      setSpeaking(false);
      startedRef.current = false;
      emitTtsEvent("atlas:tts-ended", { error: error.message });
    }
  }

  currentSpeakRef.current = speakMessage;

  useEffect(() => {
    const player = playerRef.current;
    if (player) {
      const onPlay = () => {
        setSpeaking(true);
        if (!announcedRef.current) {
          announcedRef.current = true;
          emitTtsEvent("atlas:tts-started");
        }
      };
      const onEnded = () => {
        playNext();
      };
      const onPause = () => {
        if (player.ended) return;
        setSpeaking(false);
        emitTtsEvent("atlas:tts-ended", { interrupted: true });
      };
      player.addEventListener("play", onPlay);
      player.addEventListener("ended", onEnded);
      player.addEventListener("pause", onPause);

      const playChat = (event) => {
        if (String(event?.detail?.chatId) === String(chatId))
          currentSpeakRef.current?.({ brief: Boolean(event?.detail?.brief) });
      };
      const interrupt = () => stopAndReset(true);
      window.addEventListener("atlas:tts-play-chat", playChat);
      window.addEventListener("atlas:tts-interrupt", interrupt);

      return () => {
        player.removeEventListener("play", onPlay);
        player.removeEventListener("ended", onEnded);
        player.removeEventListener("pause", onPause);
        window.removeEventListener("atlas:tts-play-chat", playChat);
        window.removeEventListener("atlas:tts-interrupt", interrupt);
        stopAndReset(false);
      };
    }
    return undefined;
  }, [chatId]);

  return (
    <div className="mt-3 relative">
      <button
        type="button"
        onClick={() => speakMessage()}
        disabled={loading}
        data-auto-play-chat-id={chatId}
        data-tts-loading={loading ? "true" : "false"}
        data-tts-speaking={speaking ? "true" : "false"}
        data-tooltip-id="message-to-speech"
        data-tooltip-content={
          speaking ? "Pause TTS speech of message" : "TTS Speak message"
        }
        className="border-none text-[var(--theme-sidebar-footer-icon-fill)]"
        aria-label={speaking ? "Pause speech" : "Speak message"}
      >
        {speaking ? (
          <PauseCircle size={18} className="mb-1" />
        ) : loading ? (
          <CircleNotch size={18} className="mb-1 animate-spin" />
        ) : (
          <SpeakerHigh size={18} className="mb-1" />
        )}
        <audio ref={playerRef} hidden={true} controls={false} />
      </button>
    </div>
  );
}
