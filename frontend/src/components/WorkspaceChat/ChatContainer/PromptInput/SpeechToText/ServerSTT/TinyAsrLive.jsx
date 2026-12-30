import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Appearance from "@/models/appearance";
import System from "@/models/system";
import showToast from "@/utils/toast";
import MicButton from "../MicButton";
import useSilenceDetector from "../useSilenceDetector";

const SILENCE_INTERVAL = 3800;
const TARGET_RATE = 16000;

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
  const sessionRef = useRef(null);

  const releaseAudio = useCallback((session) => {
    if (!session) return;
    if (session.processor) {
      session.processor.onaudioprocess = null;
      try { session.processor.disconnect(); } catch {}
    }
    try { session.source?.disconnect(); } catch {}
    try { session.gain?.disconnect(); } catch {}
    session.mediaStream?.getTracks().forEach((track) => track.stop());
    if (session.context && session.context.state !== "closed")
      session.context.close().catch(() => {});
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
    const finish = () => {
      if (session.socket.readyState === WebSocket.OPEN)
        session.socket.send("END");
    };
    if (session.socket.readyState === WebSocket.OPEN) finish();
    else if (session.socket.readyState === WebSocket.CONNECTING)
      session.socket.addEventListener("open", finish, { once: true });
  }, [releaseAudio]);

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
    if (sessionRef.current) return;

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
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
        context: null,
        source: null,
        processor: null,
        gain: null,
        ending: false,
        final: false,
      };
      sessionRef.current = session;
      setStream(mediaStream);
      setListening(true);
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
          if (session.ending) {
            if (socket.readyState === WebSocket.OPEN) socket.send("END");
            return;
          }
          try {
            const context = new AudioContext();
            await context.resume();
            const source = context.createMediaStreamSource(mediaStream);
            const processor = context.createScriptProcessor(4096, 1, 1);
            const gain = context.createGain();
            gain.gain.value = 0;
            processor.onaudioprocess = (audioEvent) => {
              if (session.ending || socket.readyState !== WebSocket.OPEN) return;
              const input = audioEvent.inputBuffer.getChannelData(0);
              const pcm = toPcm16(downsample(input, context.sampleRate));
              if (pcm.length) socket.send(pcm.buffer);
              audioEvent.outputBuffer.getChannelData(0).fill(0);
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
          sendCommand({ text: message.text || "", writeMode: "speech-update" });
          if (message.final) {
            session.final = true;
            sendCommand({ writeMode: "speech-end" });
            if (Appearance.get("autoSubmitSttInput"))
              sendCommand({ text: "", autoSubmit: true, writeMode: "append" });
            releaseAudio(session);
            sessionRef.current = null;
            setListening(false);
            setProcessing(false);
            socket.close();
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
      console.error("Failed to start live TinyASR:", error);
      showToast(t("chat_window.stt_mic_denied"), "error", { clear: true });
      setListening(false);
    }
  }, [releaseAudio, sendCommand, stopListening, t]);

  useEffect(() => () => {
    const session = sessionRef.current;
    if (!session) return;
    session.ending = true;
    releaseAudio(session);
    try { session.socket.close(); } catch {}
    sessionRef.current = null;
  }, [releaseAudio]);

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
