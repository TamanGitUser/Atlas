import { useEffect, useRef } from "react";
import "regenerator-runtime"; //required polyfill for speech recognition;
import SpeechRecognition, {
  useSpeechRecognition,
} from "react-speech-recognition";
import Appearance from "@/models/appearance";
import MicButton from "../MicButton";

let timeout;
const SILENCE_INTERVAL = 3_200; // wait in seconds of silence before closing.

/**
 * Browser-native speech-to-text using the Web Speech API.
 * Interim hypotheses are written into the prompt immediately and replaced as
 * recognition revises them. On stop, only the final transcript is retained.
 */
export default function BrowserNativeSTT({ sendCommand }) {
  const baseTextRef = useRef("");
  const latestTranscriptRef = useRef("");
  const latestInterimRef = useRef("");
  const {
    transcript,
    interimTranscript,
    listening,
    resetTranscript,
    browserSupportsSpeechRecognition,
    browserSupportsContinuousListening,
    isMicrophoneAvailable,
  } = useSpeechRecognition({
    clearTranscriptOnListen: true,
  });

  // Keep the latest recognition state available to the stop handler.
  latestTranscriptRef.current = transcript || "";
  latestInterimRef.current = interimTranscript || "";

  function composePrompt(includeInterim = true) {
    const recognized = includeInterim
      ? `${latestTranscriptRef.current}${latestInterimRef.current}`
      : latestTranscriptRef.current;
    const base = baseTextRef.current;
    if (!recognized) return base;
    return base ? `${base}${/\\s$/.test(base) ? "" : " "}${recognized}` : recognized;
  }

  function startSTTSession() {
    if (!isMicrophoneAvailable) {
      alert(
        "Atlas does not have access to the microphone. Please enable microphone access for this app."
      );
      return;
    }

    const prompt = document.getElementById("primary-prompt-input");
    baseTextRef.current = prompt?.value || "";
    latestTranscriptRef.current = "";
    latestInterimRef.current = "";
    resetTranscript();
    SpeechRecognition.startListening({
      continuous: browserSupportsContinuousListening,
      interimResults: true,
      language: window?.navigator?.language ?? "en-US",
    });
  }

  function endSTTSession() {
    SpeechRecognition.stopListening();
    // Commit the final result and discard any provisional words that the
    // recognizer had not confirmed before the user stopped speaking.
    sendCommand({ text: composePrompt(false), writeMode: "replace" });

    if (Appearance.get("autoSubmitSttInput")) {
      // The final prompt is already present in the input element; submit it.
      sendCommand({
        text: composePrompt(false),
        autoSubmit: true,
        writeMode: "replace",
      });
    }

    resetTranscript();
    latestTranscriptRef.current = "";
    latestInterimRef.current = "";
    clearTimeout(timeout);
  }

  useEffect(() => {
    if (!listening) return;
    if (transcript?.length > 0 || interimTranscript?.length > 0) {
      // Replace the provisional speech segment rather than appending each
      // revision, so corrected interim words never appear twice.
      sendCommand({ text: composePrompt(true), writeMode: "replace" });
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        endSTTSession();
      }, SILENCE_INTERVAL);
    }
  }, [transcript, interimTranscript, listening]);

  if (!browserSupportsSpeechRecognition) return null;
  return (
    <MicButton
      listening={listening}
      onStart={startSTTSession}
      onStop={endSTTSession}
    />
  );
}
