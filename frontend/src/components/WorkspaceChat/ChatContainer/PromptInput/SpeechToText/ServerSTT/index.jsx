import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import Appearance from "@/models/appearance";
import { getHandsFreeTtsReadoutMode } from "@/utils/chat/handsFreeTtsReadout";
import System from "@/models/system";
import showToast from "@/utils/toast";
import prepareSpeechAudioContext from "@/utils/prepareSpeechAudioContext";
import MicButton from "../MicButton";
import useSilenceDetector from "../useSilenceDetector";
import { ASSISTANT_MESSAGE_COMPLETE_EVENT } from "@/components/contexts/TTSProvider";
import TinyAsrLiveSTT from "./TinyAsrLive";

const SILENCE_INTERVAL = 3_800;
const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
];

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
  const [handsFree, setHandsFree] = useState(false);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const handsFreeRef = useRef(false);
  const restartTimerRef = useRef(null);
  const ttsActiveRef = useRef(false);
  const suppressNextRecordingRef = useRef(false);
  const startRef = useRef(null);

  const stopListening = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const onSpeech = useCallback(() => {
    // Batch Whisper cannot safely distinguish the user's voice from assistant
    // playback, so recording begins after TTS finishes rather than barge-in.
  }, []);

  useSilenceDetector(listening ? stream : null, {
    onSilence: stopListening,
    onSpeech,
    silenceMs: SILENCE_INTERVAL,
    speechThreshold: 0.018,
    onLevel: setAudioLevel,
  });

  const startListening = useCallback(async (force = false) => {
    if ((!handsFreeRef.current && !force) || recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast(t("chat_window.stt_unsupported"), "error");
      return;
    }

    try {
      // Unlock audio playback during the hands-free toggle/microphone click so
      // the later assistant TTS reply can use this shared context.
      prepareSpeechAudioContext();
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

        // Assistant playback is not a user utterance. Discard any frames
        // captured as playback began instead of sending them to Whisper.
        if (suppressNextRecordingRef.current) {
          suppressNextRecordingRef.current = false;
          chunksRef.current = [];
          setProcessing(false);
          return;
        }

        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (!chunks.length) {
          setProcessing(false);
          showToast("Atlas did not receive any microphone audio. Check the selected input device.", "error", { clear: true });
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) {
          setProcessing(false);
          showToast("Atlas received an empty microphone recording. Please try again.", "error", { clear: true });
          return;
        }
        const submitted = await uploadAndDispatch(
          blob,
          recorder.mimeType || blob.type,
          sendCommand,
          setProcessing,
          t,
          handsFreeRef.current
        );
        if (!submitted && handsFreeRef.current && !recorderRef.current) {
          restartTimerRef.current = setTimeout(() => {
            if (handsFreeRef.current && !recorderRef.current) startRef.current?.();
          }, 700);
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setStream(audioStream);
      setListening(true);
      setProcessing(false);
    } catch (error) {
      console.error("Failed to start microphone:", error);
      showToast(t("chat_window.stt_mic_denied"), "error", { clear: true });
    }
  }, [sendCommand, t]);

  startRef.current = () => startListening(true);

  const toggleHandsFree = useCallback(() => {
    const enabled = !handsFreeRef.current;
    handsFreeRef.current = enabled;
    setHandsFree(enabled);
    window.__atlasHandsFreeVoiceActive = enabled;
    window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    if (enabled) startListening(true);
    else stopListening();
  }, [startListening, stopListening]);

  useEffect(() => {
    const onTtsStarted = () => {
      ttsActiveRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        suppressNextRecordingRef.current = true;
        stopListening();
      }
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
    };
    const onTtsEnded = () => {
      ttsActiveRef.current = false;
      if (handsFreeRef.current && !recorderRef.current)
        restartTimerRef.current = setTimeout(() => startRef.current?.(), 450);
    };
    const onAssistantComplete = (event) => {
      if (!handsFreeRef.current) return;
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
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
                detail: { chatId, readoutMode: getHandsFreeTtsReadoutMode() },
              })
            );
          }
          return;
        }
        if (++attempts < 24) {
          restartTimerRef.current = setTimeout(playResponse, 250);
        } else if (handsFreeRef.current && !recorderRef.current) {
          startRef.current?.();
        }
      };
      restartTimerRef.current = setTimeout(playResponse, 350);
    };
    window.addEventListener("atlas:tts-started", onTtsStarted);
    window.addEventListener("atlas:tts-ended", onTtsEnded);
    window.addEventListener(ASSISTANT_MESSAGE_COMPLETE_EVENT, onAssistantComplete);
    return () => {
      window.removeEventListener("atlas:tts-started", onTtsStarted);
      window.removeEventListener("atlas:tts-ended", onTtsEnded);
      window.removeEventListener(ASSISTANT_MESSAGE_COMPLETE_EVENT, onAssistantComplete);
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      handsFreeRef.current = false;
      window.__atlasHandsFreeVoiceActive = false;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
    };
  }, []);

  return (
    <div className="flex items-center gap-x-1.5">
      <MicButton
        listening={listening}
        processing={processing}
        audioLevel={audioLevel}
        onStart={() => {
          window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
          startListening(true);
        }}
        onStop={stopListening}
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

async function uploadAndDispatch(
  blob,
  mimeType,
  sendCommand,
  setProcessing,
  t,
  autoSubmit = false
) {
  setProcessing(true);
  try {
    const extension = String(mimeType || blob.type).toLowerCase().includes("ogg")
      ? "ogg"
      : "webm";
    const { text, error } = await System.transcribeAudio(blob, `audio.${extension}`);
    if (error) {
      showToast(t("chat_window.stt_transcription_failed", { error }), "error", { clear: true });
      return;
    }
    if (!text?.trim()) {
      showToast("Whisper.cpp returned an empty transcript. Please try speaking again.", "error", { clear: true });
      return;
    }
    sendCommand({
      text: text.trim(),
      autoSubmit: autoSubmit || !!Appearance.get("autoSubmitSttInput"),
      voiceMode: Boolean(autoSubmit),
      writeMode: "append",
    });
    return true;
  } catch (error) {
    console.error("Audio transcription request failed:", error);
    showToast(t("chat_window.stt_transcription_failed", { error: error.message }), "error", { clear: true });
  } finally {
    setProcessing(false);
  }
}
