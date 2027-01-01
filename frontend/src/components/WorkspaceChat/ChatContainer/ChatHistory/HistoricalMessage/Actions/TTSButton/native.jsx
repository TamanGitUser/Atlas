import React, { useEffect, useRef, useState } from "react";
import { SpeakerHigh, PauseCircle } from "@phosphor-icons/react";
import { getHandsFreeSpokenText } from "@/utils/chat/handsFreeTtsReadout";
import selectPreferredSpeechVoice from "@/utils/chat/selectPreferredSpeechVoice";

export default function NativeTTSMessage({ chatId, message }) {
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [supported, setSupported] = useState(false);
  const utteranceRef = useRef(null);
  const speakMessageRef = useRef(null);

  function emitTtsEvent(name, extra = {}) {
    window.dispatchEvent(new CustomEvent(name, { detail: { chatId, ...extra } }));
  }

  function stopSpeech(notify = true) {
    const utterance = utteranceRef.current;
    utteranceRef.current = null;
    if (utterance && window.speechSynthesis?.speaking)
      window.speechSynthesis.cancel();
    setSpeaking(false);
    setLoading(false);
    if (notify) emitTtsEvent("atlas:tts-ended", { interrupted: true });
  }

  function speakMessage({ readoutMode = "full" } = {}) {
    if (speaking || loading) {
      stopSpeech();
      return;
    }
    const text = getHandsFreeSpokenText(message, readoutMode);
    if (!text) {
      emitTtsEvent("atlas:tts-ended");
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = navigator.language || "en";
    utterance.rate = 1;
    utteranceRef.current = utterance;
    setLoading(true);
    utterance.onstart = () => {
      if (utteranceRef.current !== utterance) return;
      setLoading(false);
      setSpeaking(true);
      emitTtsEvent("atlas:tts-started", { browserFallback: true });
    };
    const finish = (error = null) => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setLoading(false);
      setSpeaking(false);
      emitTtsEvent("atlas:tts-ended", { browserFallback: true });
      if (error && error.error !== "canceled" && error.error !== "interrupted")
        console.warn("Browser TTS failed:", error.error);
    };
    utterance.onend = () => finish();
    utterance.onerror = (event) => finish(event);
    window.speechSynthesis.speak(utterance);
  }

  speakMessageRef.current = speakMessage;

  useEffect(() => {
    setSupported("speechSynthesis" in window);
    const playChat = (event) => {
      if (String(event?.detail?.chatId) !== String(chatId)) return;
      const readoutMode = ["brief", "first_sentence", "full"].includes(event?.detail?.readoutMode)
        ? event.detail.readoutMode
        : event?.detail?.brief
          ? "brief"
          : "full";
      speakMessageRef.current?.({ readoutMode });
    };
    const interrupt = () => stopSpeech();
    window.addEventListener("atlas:tts-play-chat", playChat);
    window.addEventListener("atlas:tts-interrupt", interrupt);
    return () => {
      window.removeEventListener("atlas:tts-play-chat", playChat);
      window.removeEventListener("atlas:tts-interrupt", interrupt);
      const utterance = utteranceRef.current;
      utteranceRef.current = null;
      if (utterance) window.speechSynthesis?.cancel();
    };
  }, [chatId, message]);

  if (!supported) return null;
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
          speaking ? "Pause TTS speech of message" : "TTS Speak message"
        }
        className="border-none text-zinc-300 light:text-slate-500"
        aria-label={speaking ? "Pause speech" : "Speak message"}
      >
        {speaking ? (
          <PauseCircle size={18} className="mb-1" />
        ) : loading ? (
          <span className="inline-block h-[18px] w-[18px] animate-spin rounded-full border-2 border-current border-r-transparent" />
        ) : (
          <SpeakerHigh size={18} className="mb-1" />
        )}
      </button>
    </div>
  );
}
