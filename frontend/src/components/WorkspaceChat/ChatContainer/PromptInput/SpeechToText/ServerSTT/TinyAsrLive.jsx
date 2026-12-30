import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { ASSISTANT_MESSAGE_COMPLETE_EVENT } from "@/components/contexts/TTSProvider";
import Appearance from "@/models/appearance";
import System from "@/models/system";
import showToast from "@/utils/toast";
import MicButton from "../MicButton";
import useSilenceDetector from "../useSilenceDetector";

const SILENCE_INTERVAL = 3800;
const TARGET_RATE = 16000;
let sharedAudioContext = null;

function downsample(input, inputRate) {
  if (inputRate === TARGET_RATE) return input;
  const ratio = inputRate / TARGET_RATE;
  const length = Math.floor(input.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let total = 0;
    for (let j = start; j < end; j++) total += input[j];
    output[i] = end > start ? total / (end - start) : 0;
  }
  return output;
}

function toPcm16(samples) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = sample < 0 ? sample * 32768 : sample * 32767;
  }
  return pcm;
}

export default function TinyAsrLiveSTT({ sendCommand }) {
  const { t } = useTranslation();
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [stream, setStream] = useState(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [handsFree, setHandsFree] = useState(() => {
    try { return window.sessionStorage.getItem("atlas_handsfree_voice") === "1"; } catch { return false; }
  });
  const sessionRef = useRef(null);
  const handsFreeRef = useRef(handsFree);

  const releaseAudio = useCallback((session) => {
    if (!session) return;
    if (session.processor) {
      session.processor.onaudioprocess = null;
      try { session.processor.disconnect(); } catch {}
    }
    try { session.source?.disconnect(); } catch {}
    try { session.gain?.disconnect(); } catch {}
    session.mediaStream?.getTracks().forEach((track) => track.stop());
    setStream(null);
    setAudioLevel(0);
  }, []);

  const stopListening = useCallback(() => {
    const session = sessionRef.current;
    if (!session || session.ending) return;
    session.ending = true;
    setListening(false);
    setProcessing(true);
    releaseAudio(session);
    if (session.ready && session.socket.readyState === WebSocket.OPEN)
      session.socket.send("END");
  }, [releaseAudio]);

  const onSpeechDetected = useCallback(() => {
    const session = sessionRef.current;
    if (!session || session.ending) return;
    session.userSpoke = true;
    if (session.ttsSpeaking) {
      session.ttsSpeaking = false;
      window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
    }
  }, []);

  const onSilence = useCallback(() => {
    const session = sessionRef.current;
    if (session?.userSpoke) stopListening();
  }, [stopListening]);

  useSilenceDetector(listening ? stream : null, {
    onSilence,
    onSpeech: onSpeechDetected,
    silenceMs: SILENCE_INTERVAL,
    speechThreshold: handsFree ? 0.018 : 0.008,
    onLevel: setAudioLevel,
  });

  const startListening = useCallback(async (duringTts = false) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast(t("chat_window.stt_unsupported"), "error");
      return;
    }
    if (sessionRef.current) return;

    let mediaStream = null;
    try {
      let context = sharedAudioContext;
      if (!context || context.state === "closed") {
        context = new AudioContext();
        sharedAudioContext = context;
      }
      await context.resume();
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
          channelCount: { ideal: 1 },
        },
      });
      const socket = System.liveTranscriptionSocket();
      const session = {
        socket,
        mediaStream,
        context,
        source: null,
        processor: null,
        gain: null,
        ending: false,
        ready: false,
        final: false,
        ttsSpeaking: duringTts,
        ttsStarted: false,
        userSpoke: false,
        hasTranscript: false,
        autoSubmitOnEnd: handsFreeRef.current || Appearance.get("autoSubmitSttInput"),
      };
      sessionRef.current = session;
      setStream(mediaStream);
      setListening(true);
      setProcessing(false);
      sendCommand({ writeMode: "speech-start" });

      socket.onmessage = async (event) => {
        if (sessionRef.current !== session) return;
        let message;
        try { message = JSON.parse(event.data); } catch { return; }

        if (message.type === "error") {
          showToast(message.message || "Live transcription failed.", "error", { clear: true });
          session.final = true;
          releaseAudio(session);
          sendCommand({ writeMode: "speech-end" });
          sessionRef.current = null;
          setListening(false);
          setProcessing(false);
          socket.close();
          return;
        }

        if (message.type === "ready") {
          session.ready = true;
          if (session.ending) {
            if (socket.readyState === WebSocket.OPEN) socket.send("END");
            return;
          }
          try {
            const source = context.createMediaStreamSource(mediaStream);
            const processor = context.createScriptProcessor(4096, 1, 1);
            const gain = context.createGain();
            gain.gain.value = 0;
            processor.onaudioprocess = (audioEvent) => {
              audioEvent.outputBuffer.getChannelData(0).fill(0);
              if (session.ending || session.ttsSpeaking || socket.readyState !== WebSocket.OPEN) return;
              const input = audioEvent.inputBuffer.getChannelData(0);
              const pcm = toPcm16(downsample(input, context.sampleRate));
              if (pcm.length) socket.send(pcm.buffer);
            };
            source.connect(processor);
            processor.connect(gain);
            gain.connect(context.destination);
            Object.assign(session, { context, source, processor, gain });
          } catch (error) {
            showToast("Could not start live audio capture: " + error.message, "error", { clear: true });
            stopListening();
          }
          return;
        }

        if (message.type === "transcript") {
          session.hasTranscript = Boolean(message.text?.trim());
          sendCommand({ text: message.text || "", writeMode: "speech-update" });
          if (message.final) {
            session.final = true;
            sendCommand({ writeMode: "speech-end" });
            if (session.hasTranscript && session.autoSubmitOnEnd)
              setTimeout(() => sendCommand({ text: "", autoSubmit: true, writeMode: "append" }), 0);
            releaseAudio(session);
            sessionRef.current = null;
            setListening(false);
            setProcessing(false);
            socket.close();
            if (handsFreeRef.current && !session.hasTranscript) {
              setTimeout(() => {
                if (handsFreeRef.current && !sessionRef.current) startListening(false);
              }, 500);
            }
          }
        }
      };

      socket.onerror = () => {
        if (sessionRef.current !== session || session.final) return;
        showToast("Could not connect to Atlas live transcription.", "error", { clear: true });
        releaseAudio(session);
        sendCommand({ writeMode: "speech-cancel" });
        sessionRef.current = null;
        setListening(false);
        setProcessing(false);
      };

      socket.onclose = () => {
        if (sessionRef.current !== session || session.final) return;
        releaseAudio(session);
        sendCommand({ writeMode: "speech-end" });
        sessionRef.current = null;
        setListening(false);
        setProcessing(false);
      };
    } catch (error) {
      mediaStream?.getTracks().forEach((track) => track.stop());
      console.error("Failed to start live TinyASR:", error);
      showToast(t("chat_window.stt_mic_denied"), "error", { clear: true });
      setListening(false);
    }
  }, [releaseAudio, sendCommand, stopListening, t]);

  const toggleHandsFree = useCallback(() => {
    const enabled = !handsFreeRef.current;
    handsFreeRef.current = enabled;
    setHandsFree(enabled);
    try {
      if (enabled) window.sessionStorage.setItem("atlas_handsfree_voice", "1");
      else window.sessionStorage.removeItem("atlas_handsfree_voice");
    } catch {}
    window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
    if (enabled) {
      if (sessionRef.current) {
        sessionRef.current.autoSubmitOnEnd = true;
        sessionRef.current.ttsSpeaking = false;
      } else {
        startListening(false);
      }
    } else {
      if (sessionRef.current)
        sessionRef.current.autoSubmitOnEnd = Boolean(Appearance.get("autoSubmitSttInput"));
      stopListening();
    }
  }, [startListening, stopListening]);

  useEffect(() => {
    const onTtsStarted = () => {
      if (sessionRef.current) {
        sessionRef.current.ttsSpeaking = true;
        sessionRef.current.ttsStarted = true;
      }
    };
    const onTtsEnded = () => {
      if (sessionRef.current) {
        sessionRef.current.ttsSpeaking = false;
        sessionRef.current.ttsStarted = false;
      }
    };
    const onAssistantComplete = (event) => {
      if (!handsFreeRef.current) return;
      const chatId = String(event?.detail?.chatId || "").replace(/["\\]/g, "");
      if (!chatId) return;
      startListening(true).then(() => {
        const autoPlayEnabled = Boolean(Appearance.get("autoPlayAssistantTtsResponse"));
        let attempts = 0;
        const playResponse = () => {
          if (!handsFreeRef.current) return;
          const button = document.querySelector('[data-auto-play-chat-id="' + chatId + '"]');
          if (button) {
            const alreadyPlaying = button.dataset.ttsLoading === "true" || button.dataset.ttsSpeaking === "true";
            if (!autoPlayEnabled && !alreadyPlaying) button.click();
            setTimeout(() => {
              const session = sessionRef.current;
              const activeButton = document.querySelector('[data-auto-play-chat-id="' + chatId + '"]');
              if (session && session.ttsSpeaking && !session.ttsStarted && activeButton?.dataset.ttsLoading !== "true" && activeButton?.dataset.ttsSpeaking !== "true")
                session.ttsSpeaking = false;
            }, 10000);
            return;
          }
          if (++attempts < 6) setTimeout(playResponse, 350);
          else if (sessionRef.current) sessionRef.current.ttsSpeaking = false;
        };
        setTimeout(playResponse, autoPlayEnabled ? 900 : 1100);
      });
    };
    window.addEventListener("atlas:tts-started", onTtsStarted);
    window.addEventListener("atlas:tts-ended", onTtsEnded);
    window.addEventListener(ASSISTANT_MESSAGE_COMPLETE_EVENT, onAssistantComplete);
    return () => {
      window.removeEventListener("atlas:tts-started", onTtsStarted);
      window.removeEventListener("atlas:tts-ended", onTtsEnded);
      window.removeEventListener(ASSISTANT_MESSAGE_COMPLETE_EVENT, onAssistantComplete);
    };
  }, [startListening]);

  useEffect(() => () => {
    handsFreeRef.current = false;
    const session = sessionRef.current;
    if (session) {
      session.ending = true;
      releaseAudio(session);
      try { session.socket.close(); } catch {}
      sessionRef.current = null;
    }
  }, [releaseAudio]);

  return (
    <div className="flex items-center gap-x-1.5">
      <MicButton
        listening={listening}
        processing={processing}
        audioLevel={audioLevel}
        onStart={() => {
          window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
          startListening(false);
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
