import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { ASSISTANT_MESSAGE_COMPLETE_EVENT } from "@/components/contexts/TTSProvider";
import Appearance from "@/models/appearance";
import { getHandsFreeTtsReadoutMode } from "@/utils/chat/handsFreeTtsReadout";
import System from "@/models/system";
import showToast from "@/utils/toast";
import MicButton from "../MicButton";
import useSilenceDetector from "../useSilenceDetector";

const SILENCE_INTERVAL = 3800;
const TARGET_RATE = 16000;
const PRE_ROLL_FRAMES = 7;
const LOOPBACK_DEVICE_RE =
  /(stereo\s*mix|loopback|what\s*(?:u|you)\s*hear|wave\s*out|system\s*audio|system\s*loopback|desktop\s*audio|playback(?:\s+capture)?|monitor(?:\s+of)?|virtual\s*audio(?:\s*cable)?|cable\s*(?:output|input)|vb-?audio|voicemeeter|blackhole|speaker(?:s)?\s*(?:\(|$))/i;
const MICROPHONE_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: false,
  channelCount: { ideal: 1 },
};
let sharedAudioContext = null;
let sharedHandsFree = false;

async function getMicrophoneStream() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: MICROPHONE_CONSTRAINTS,
  });
  const track = stream.getAudioTracks()[0];
  const settings = track?.getSettings?.() || {};
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const selectedDevice = devices.find(
    (device) =>
      device.kind === "audioinput" &&
      ((settings.deviceId && device.deviceId === settings.deviceId) ||
        (track?.label && device.label === track.label))
  );
  const selectedLabel = selectedDevice?.label || track?.label || "";

  if (!LOOPBACK_DEVICE_RE.test(selectedLabel)) return stream;

  const microphoneDevices = devices.filter(
    (device) =>
      device.kind === "audioinput" &&
      device.deviceId &&
      device.label &&
      !LOOPBACK_DEVICE_RE.test(device.label)
  );
  const preferredMicrophone =
    microphoneDevices.find((device) =>
      /(microphone|\bmic\b|headset|array|usb)/i.test(device.label)
    ) || microphoneDevices[0];

  stream.getTracks().forEach((audioTrack) => audioTrack.stop());
  if (!preferredMicrophone) {
    throw new Error(
      "Windows selected a system-audio/loopback input instead of a microphone. Set a physical microphone as the Windows input device and try again."
    );
  }

  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...MICROPHONE_CONSTRAINTS,
      deviceId: { exact: preferredMicrophone.deviceId },
    },
  });
}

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
  const [ttsSpeaking, setTtsSpeaking] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [handsFree, setHandsFree] = useState(sharedHandsFree);
  const sessionRef = useRef(null);
  const handsFreeRef = useRef(sharedHandsFree);
  const ttsSpeakingRef = useRef(false);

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
    ttsSpeakingRef.current = false;
    setTtsSpeaking(false);
    setSessionReady(false);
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

    // Barge-in: sustained speech on the physical microphone interrupts current
    // playback, then the same live capture session continues transcribing.
    const interruptedPlayback = session.ttsSpeaking;
    if (interruptedPlayback) {
      window.dispatchEvent(new CustomEvent("atlas:tts-interrupt"));
      session.ttsSpeaking = false;
      session.ttsStarted = false;
      setTtsSpeaking(false);
    }

    session.userSpoke = true;
    session.speechDetected = true;
    // During playback keep only a short pre-roll to avoid sending the tail of
    // the assistant's speaker output as part of the user's first words.
    const keepFrames = interruptedPlayback ? 3 : PRE_ROLL_FRAMES;
    const bufferedAudio = session.preRoll.splice(
      Math.max(0, session.preRoll.length - keepFrames)
    );
    for (const pcm of bufferedAudio) {
      if (session.socket.readyState === WebSocket.OPEN) {
        session.socket.send(pcm.buffer);
      }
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
    // While the assistant is speaking, require a longer and stronger voice
    // onset to reduce false barge-ins from acoustic echo.
    speechThreshold: ttsSpeaking ? 0.03 : handsFree ? 0.018 : 0.008,
    speechFramesRequired: ttsSpeaking ? 8 : 3,
    paused: !sessionReady,
    onLevel: setAudioLevel,
  });

  const startListening = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast(t("chat_window.stt_unsupported"), "error");
      return;
    }
    if (sessionRef.current) return;

    let mediaStream = null;
    try {
      let context = sharedAudioContext || window.__atlasAudioContext;
      if (!context || context.state === "closed") {
        context = new AudioContext();
      }
      sharedAudioContext = context;
      await context.resume();
      // Reuse the user-activated microphone context for streamed TTS playback.
      window.__atlasAudioContext = context;
      mediaStream = await getMicrophoneStream();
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
        ttsSpeaking: ttsSpeakingRef.current,
        ttsStarted: false,
        userSpoke: false,
        speechDetected: false,
        preRoll: [],
        hasTranscript: false,
        autoSubmitOnEnd: handsFreeRef.current || Appearance.get("autoSubmitSttInput"),
      };
      sessionRef.current = session;
      setStream(mediaStream);
      setTtsSpeaking(ttsSpeakingRef.current);
      setSessionReady(false);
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
              if (session.ending || socket.readyState !== WebSocket.OPEN) return;
              const input = audioEvent.inputBuffer.getChannelData(0);
              const pcm = toPcm16(downsample(input, context.sampleRate));
              if (!pcm.length) return;

              // Do not stream a live device feed to ASR while the user is
              // silent. Keep a short buffer only to preserve the start of speech.
              if (!session.speechDetected) {
                session.preRoll.push(pcm);
                if (session.preRoll.length > PRE_ROLL_FRAMES) {
                  session.preRoll.shift();
                }
                return;
              }
              socket.send(pcm.buffer);
            };
            source.connect(processor);
            processor.connect(gain);
            gain.connect(context.destination);
            Object.assign(session, { context, source, processor, gain });
            setSessionReady(true);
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
              setTimeout(() => sendCommand({
                text: "",
                autoSubmit: true,
                voiceMode: Boolean(handsFreeRef.current),
                writeMode: "append",
              }), 0);
            releaseAudio(session);
            sessionRef.current = null;
            setListening(false);
            setProcessing(false);
            socket.close();
            if (handsFreeRef.current && !session.hasTranscript) {
              setTimeout(() => {
                if (handsFreeRef.current && !sessionRef.current) startListening();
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
      setSessionReady(false);
      console.error("Failed to start live TinyASR:", error);
      showToast(
        error?.message || t("chat_window.stt_mic_denied"),
        "error",
        { clear: true }
      );
      setListening(false);
    }
  }, [releaseAudio, sendCommand, stopListening, t]);

  const toggleHandsFree = useCallback(() => {
    const enabled = !handsFreeRef.current;
    handsFreeRef.current = enabled;
    setHandsFree(enabled);
    sharedHandsFree = enabled;
    window.__atlasHandsFreeVoiceActive = enabled;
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
      ttsSpeakingRef.current = true;
      setTtsSpeaking(true);
      if (sessionRef.current) {
        sessionRef.current.ttsSpeaking = true;
        sessionRef.current.ttsStarted = true;
        sessionRef.current.speechDetected = false;
        sessionRef.current.preRoll = [];
      }
    };
    const onTtsEnded = () => {
      ttsSpeakingRef.current = false;
      setTtsSpeaking(false);
      if (sessionRef.current) {
        sessionRef.current.ttsSpeaking = false;
        sessionRef.current.ttsStarted = false;
      }
    };
    const onAssistantComplete = (event) => {
      if (!handsFreeRef.current) return;
      const chatId = String(event?.detail?.chatId || "").replace(/["\\]/g, "");
      if (!chatId) return;

      // Keep the microphone armed while audio is prepared. The selected
      // readout mode determines how much of the assistant response is spoken.
      startListening().catch((error) => {
        console.warn("Could not re-arm the hands-free microphone:", error);
      });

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
          setTimeout(playResponse, 250);
        } else if (sessionRef.current) {
          sessionRef.current.ttsSpeaking = false;
          sessionRef.current.ttsStarted = false;
          setTtsSpeaking(false);
        }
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
    };
  }, [startListening]);

  useEffect(() => () => {
    handsFreeRef.current = false;
    sharedHandsFree = false;
    window.__atlasHandsFreeVoiceActive = false;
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
