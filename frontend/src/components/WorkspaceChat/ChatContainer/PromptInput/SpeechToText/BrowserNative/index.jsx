import { useEffect, useRef, useState } from "react";
import { Headphones } from "@phosphor-icons/react";
import { ASSISTANT_MESSAGE_COMPLETE_EVENT } from "@/components/contexts/TTSProvider";
import "regenerator-runtime"; //required polyfill for speech recognition;
import SpeechRecognition, {
  useSpeechRecognition,
} from "react-speech-recognition";
import Appearance from "@/models/appearance";
import MicButton from "../MicButton";
import prepareSpeechAudioContext from "@/utils/prepareSpeechAudioContext";

let timeout;
const SILENCE_INTERVAL = 3_200;

/**
 * Browser-native speech-to-text using the Web Speech API.
 * @param {Object} props - The component props
 * @param {(textToAppend: string, autoSubmit: boolean) => void} props.sendCommand - The function to send the command
 * @returns {React.ReactElement} The SpeechToText component
 */
export default function BrowserNativeSTT({ sendCommand }) {
  const previousTranscriptRef = useRef("");
  const handsFreeRef = useRef(false);
  const [handsFree, setHandsFree] = useState(false);
  const startRef = useRef(null);
  const {
    transcript,
    listening,
    resetTranscript,
    browserSupportsSpeechRecognition,
    browserSupportsContinuousListening,
    isMicrophoneAvailable,
  } = useSpeechRecognition({
    clearTranscriptOnListen: true,
  });
  const listeningRef = useRef(listening);
  useEffect(() => { listeningRef.current = listening; }, [listening]);

  function startSTTSession(force = false) {
    if (!handsFreeRef.current && !force) return;
    if (!isMicrophoneAvailable) {
      alert(
        "AnythingLLM does not have access to microphone. Please enable for this site to use this feature."
      );
      return;
    }

    prepareSpeechAudioContext();
    resetTranscript();
    previousTranscriptRef.current = "";
    SpeechRecognition.startListening({
      continuous: browserSupportsContinuousListening,
      language: window?.navigator?.language ?? "en-US",
    });
  }

  function endSTTSession() {
    SpeechRecognition.stopListening();

    // If auto submit is enabled, send an empty string to the chat window to submit the current transcript
    // since every chunk of text should have been streamed to the chat window by now.
    if (handsFreeRef.current || Appearance.get("autoSubmitSttInput")) {
      sendCommand({
        text: "",
        autoSubmit: true,
        voiceMode: Boolean(handsFreeRef.current),
        writeMode: "append",
      });
    }

    resetTranscript();
    previousTranscriptRef.current = "";
    clearTimeout(timeout);
  }

  useEffect(() => {
    if (transcript?.length > 0 && listening) {
      const previousTranscript = previousTranscriptRef.current;
      const newContent = transcript.slice(previousTranscript.length);

      // Stream just the diff of the new content since transcript is an accumulating string.
      // and not just the new content transcribed.
      if (newContent.length > 0)
        sendCommand({ text: newContent, writeMode: "append" });

      previousTranscriptRef.current = transcript;
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        endSTTSession();
      }, SILENCE_INTERVAL);
    }
  }, [transcript, listening]);

  const toggleHandsFree = () => {
    const enabled = !handsFreeRef.current;
    handsFreeRef.current = enabled;
    setHandsFree(enabled);
    window.__atlasHandsFreeVoiceActive = enabled;
    window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
    if (timeout) clearTimeout(timeout);
    if (enabled) startSTTSession(true);
    else endSTTSession();
  };

  startRef.current = startSTTSession;

  useEffect(() => {
    const onTtsStarted = () => {
      SpeechRecognition.stopListening();
      if (timeout) clearTimeout(timeout);
    };
    const onTtsEnded = () => {
      if (handsFreeRef.current) {
        setTimeout(() => {
          if (handsFreeRef.current && !listeningRef.current && startRef.current)
            startRef.current(true);
        }, 450);
      }
    };
    const onAssistantComplete = (event) => {
      if (!handsFreeRef.current) return;
      const chatId = String(event?.detail?.chatId || "").replace(/["\\]/g, "");
      if (!chatId) return;
      let attempts = 0;
      const playResponse = () => {
        if (!handsFreeRef.current) return;
        const button = document.querySelector(
          '[data-auto-play-chat-id="' + chatId + '"]'
        );
        if (button) {
          const alreadyPlaying =
            button.dataset.ttsLoading === "true" ||
            button.dataset.ttsSpeaking === "true";
          if (!alreadyPlaying) {
            window.dispatchEvent(
              new CustomEvent("atlas:tts-play-chat", {
                detail: { chatId, brief: true },
              })
            );
          }
          return;
        }
        if (++attempts < 24) setTimeout(playResponse, 250);
        else if (handsFreeRef.current && startRef.current) startRef.current(true);
      };
      setTimeout(playResponse, 350);
    };
    window.addEventListener("atlas:tts-started", onTtsStarted);
    window.addEventListener("atlas:tts-ended", onTtsEnded);
    window.addEventListener(ASSISTANT_MESSAGE_COMPLETE_EVENT, onAssistantComplete);
    return () => {
      window.removeEventListener("atlas:tts-started", onTtsStarted);
      window.removeEventListener("atlas:tts-ended", onTtsEnded);
      window.removeEventListener(ASSISTANT_MESSAGE_COMPLETE_EVENT, onAssistantComplete);
      handsFreeRef.current = false;
      window.__atlasHandsFreeVoiceActive = false;
      SpeechRecognition.stopListening();
    };
  }, []);

  if (!browserSupportsSpeechRecognition) return null;
  return (
    <div className="flex items-center gap-x-1.5">
      <MicButton
        listening={listening}
        onStart={() => {
          window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
          startSTTSession(true);
        }}
        onStop={endSTTSession}
      />
      <button
        type="button"
        onClick={toggleHandsFree}
        aria-label={handsFree ? "Turn off hands-free voice conversation" : "Turn on hands-free voice conversation"}
        aria-pressed={handsFree}
        title={handsFree ? "Hands-free voice conversation is on" : "Enable hands-free voice conversation"}
        className={"h-8 w-8 rounded-full border flex items-center justify-center transition-colors " +
          (handsFree
            ? "border-purple-400/50 bg-purple-500/15 text-purple-200"
            : "border-zinc-700 light:border-slate-300 text-zinc-400 light:text-slate-500 hover:text-white")}
      >
        <Headphones size={16} weight={handsFree ? "fill" : "regular"} />
      </button>
    </div>
  );
}
