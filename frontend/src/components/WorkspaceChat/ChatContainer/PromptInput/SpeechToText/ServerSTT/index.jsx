import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Appearance from "@/models/appearance";
import System from "@/models/system";
import showToast from "@/utils/toast";
import MicButton from "../MicButton";
import useSilenceDetector from "../useSilenceDetector";
import TinyAsrLiveSTT from "./TinyAsrLive";

const SILENCE_INTERVAL = 3_800; // Leave room for short pauses between words.
const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
];

/**
 * Records mic audio with MediaRecorder and uploads it to the configured
 * server-side STT provider. Honors autoSubmitSttInput on completion.
 * @param {Object} props
 * @param {(command: Object) => void} props.sendCommand
 */
export default function ServerSTT({ sendCommand, provider }) {
  return provider === "tinyasr" ? (
    <TinyAsrLiveSTT sendCommand={sendCommand} />
  ) : (
    <BatchServerSTT sendCommand={sendCommand} />
  );
}

function BatchServerSTT({ sendCommand }) {
  const { t } = useTranslation();
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [stream, setStream] = useState(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  const stopListening = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  useSilenceDetector(listening ? stream : null, {
    onSilence: stopListening,
    silenceMs: SILENCE_INTERVAL,
    onLevel: setAudioLevel,
  });

  const startListening = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast(t("chat_window.stt_unsupported"), "error");
      return;
    }

    try {
      // Explicitly request normal speech capture and automatic microphone gain.
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
          channelCount: { ideal: 1 },
          sampleRate: { ideal: 48000 },
        },
      });

      const mimeType = MIME_CANDIDATES.find((candidate) =>
        MediaRecorder.isTypeSupported(candidate)
      );
      const recorder = mimeType
        ? new MediaRecorder(audioStream, { mimeType })
        : new MediaRecorder(audioStream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data?.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onerror = (event) => {
        console.error("MediaRecorder error:", event.error || event);
      };

      recorder.onstop = async () => {
        audioStream.getTracks().forEach((track) => track.stop());
        setStream(null);
        setListening(false);
        setAudioLevel(0);
        recorderRef.current = null;

        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (!chunks.length) {
          showToast("Atlas did not receive any microphone audio. Check the selected input device.", "error", { clear: true });
          return;
        }

        const blob = new Blob(chunks, {
          type: recorder.mimeType || "audio/webm",
        });
        if (!blob.size) {
          showToast("Atlas received an empty microphone recording. Please try again.", "error", { clear: true });
          return;
        }

        await uploadAndDispatch(
          blob,
          recorder.mimeType || blob.type,
          sendCommand,
          setProcessing,
          t
        );
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setStream(audioStream);
      setListening(true);
    } catch (error) {
      console.error("Failed to start microphone:", error);
      showToast(t("chat_window.stt_mic_denied"), "error", { clear: true });
    }
  }, [sendCommand, t]);

  return (
    <MicButton
      listening={listening}
      processing={processing}
      audioLevel={audioLevel}
      onStart={startListening}
      onStop={stopListening}
    />
  );
}

async function uploadAndDispatch(
  blob,
  mimeType,
  sendCommand,
  setProcessing,
  t
) {
  setProcessing(true);
  try {
    const extension = String(mimeType || blob.type).toLowerCase().includes("ogg")
      ? "ogg"
      : "webm";
    const { text, error } = await System.transcribeAudio(
      blob,
      `audio.${extension}`
    );

    if (error) {
      showToast(t("chat_window.stt_transcription_failed", { error }), "error", {
        clear: true,
      });
      return;
    }
    if (!text?.trim()) {
      showToast("Whisper.cpp returned an empty transcript. Please try speaking again.", "error", { clear: true });
      return;
    }

    sendCommand({
      text: text.trim(),
      autoSubmit: !!Appearance.get("autoSubmitSttInput"),
      writeMode: "append",
    });
  } catch (error) {
    console.error("Audio transcription request failed:", error);
    showToast(
      t("chat_window.stt_transcription_failed", { error: error.message }),
      "error",
      { clear: true }
    );
  } finally {
    setProcessing(false);
  }
}
