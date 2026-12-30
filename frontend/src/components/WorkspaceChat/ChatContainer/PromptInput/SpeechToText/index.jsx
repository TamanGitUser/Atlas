import { useEffect, useState } from "react";
import { CaretDown, Waveform } from "@phosphor-icons/react";
import System from "@/models/system";
import showToast from "@/utils/toast";
import BrowserNativeSTT from "./BrowserNative";
import ServerSTT from "./ServerSTT";

const PROVIDERS = [
  { value: "native", label: "Browser speech recognition" },
  { value: "tinyasr", label: "TinyASR — local" },
  { value: "whisper.cpp", label: "Whisper.cpp — local" },
  { value: "openai", label: "OpenAI Whisper" },
  { value: "lemonade", label: "Lemonade — local server" },
  { value: "groq", label: "Groq" },
  { value: "deepgram", label: "Deepgram" },
  { value: "generic-openai", label: "OpenAI-compatible STT" },
];

/**
 * Speech-to-text input with a compact provider switch beside the microphone.
 * Provider configuration (API keys, local paths and model files) remains in
 * Settings → Audio; this menu only switches the active transcription engine.
 */
export default function SpeechToText({ sendCommand }) {
  const [provider, setProvider] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    System.keys()
      .then((settings) => {
        if (!cancelled) setProvider(settings?.SpeechToTextProvider || "native");
      })
      .catch(() => {
        if (!cancelled) setProvider("native");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function changeProvider(event) {
    const nextProvider = event.target.value;
    if (!nextProvider || nextProvider === provider || saving) return;
    const previous = provider;
    setSaving(true);
    const { error } = await System.updateSystem({
      SpeechToTextProvider: nextProvider,
    });
    if (error) {
      showToast(`Could not change transcription engine: ${error}`, "error", { clear: true });
      setProvider(previous);
    } else {
      setProvider(nextProvider);
      showToast(`Transcription engine: ${PROVIDERS.find((item) => item.value === nextProvider)?.label || nextProvider}`, "success");
    }
    setSaving(false);
  }

  if (provider === null) return null;
  const isNative = provider === "native";

  return (
    <div className="flex items-center gap-x-1.5">
      <div className="relative flex items-center" title="Choose the speech-to-text engine">
        <Waveform
          size={15}
          weight="bold"
          className="text-zinc-400 light:text-slate-500 pointer-events-none"
          aria-hidden="true"
        />
        <select
          aria-label="Speech transcription engine"
          value={provider}
          onChange={changeProvider}
          disabled={saving}
          className="appearance-none max-w-[105px] sm:max-w-[145px] h-8 rounded-full border border-zinc-700 light:border-slate-300 bg-zinc-800 light:bg-white text-[10px] sm:text-[11px] text-zinc-300 light:text-slate-600 pl-2 pr-5 outline-none cursor-pointer disabled:opacity-50"
        >
          {PROVIDERS.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <CaretDown
          size={10}
          className="absolute right-1.5 pointer-events-none text-zinc-500"
        />
      </div>
      {isNative ? (
        <BrowserNativeSTT sendCommand={sendCommand} />
      ) : (
        <ServerSTT sendCommand={sendCommand} provider={provider} />
      )}
    </div>
  );
}
