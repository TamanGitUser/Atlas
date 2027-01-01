import React, { useState } from "react";
import System from "@/models/system";
import Appearance from "@/models/appearance";
import showToast from "@/utils/toast";
import LLMItem from "@/components/LLMSelection/LLMItem";
import CTAButton from "@/components/lib/CTAButton";
import OpenAiLogo from "@/media/llmprovider/openai.png";
import AtlasLogo from "@/media/logo/atlas-mountain.webp";
import ElevenLabsIcon from "@/media/ttsproviders/elevenlabs.png";
import GenericOpenAiLogo from "@/media/ttsproviders/generic-openai.png";
import KokoroIcon from "@/media/ttsproviders/kokoro.png";

import BrowserNative from "@/components/TextToSpeech/BrowserNative";
import OpenAiTTSOptions from "@/components/TextToSpeech/OpenAiOptions";
import ElevenLabsTTSOptions from "@/components/TextToSpeech/ElevenLabsOptions";
import PiperTTSOptions from "@/components/TextToSpeech/PiperTTSOptions";
import OpenAiGenericTTSOptions from "@/components/TextToSpeech/OpenAiGenericOptions";
import KokoroTTSOptions from "@/components/TextToSpeech/KokoroOptions";
import GeminiTTSOptions from "@/components/TextToSpeech/GeminiOptions";
import ProviderSearchMenu from "@/components/lib/ProviderSearchMenu";

const PROVIDERS = [
  {
    name: "Atlas Voice — Local Neural TTS",
    value: "piper_local",
    logo: AtlasLogo,
    options: (settings) => <PiperTTSOptions settings={settings} />,
    description: "Atlas's built-in local voice model. Runs on your PC, does not need Gemini or an API key, and is cached in browser storage after its first download.",
  },
  {
    name: "System native",
    value: "native",
    logo: AtlasLogo,
    options: (settings) => <BrowserNative settings={settings} />,
    description: "Uses your browser's built in TTS service if supported.",
  },
  {
    name: "Gemini 3.8 Flash-Lite",
    value: "gemini",
    logo: AtlasLogo,
    options: (settings) => <GeminiTTSOptions settings={settings} />,
    description: "High-quality, low-latency streaming speech. Requires a Google Cloud project with billing enabled and credentials. Browser speech is used as a fallback.",
  },
  {
    name: "OpenAI",
    value: "openai",
    logo: OpenAiLogo,
    options: (settings) => <OpenAiTTSOptions settings={settings} />,
    description: "Use OpenAI's text to speech voices.",
  },
  {
    name: "ElevenLabs",
    value: "elevenlabs",
    logo: ElevenLabsIcon,
    options: (settings) => <ElevenLabsTTSOptions settings={settings} />,
    description: "Use ElevenLabs's text to speech voices and technology.",
  },
  {
    name: "Kokoro",
    value: "kokoro",
    logo: KokoroIcon,
    options: (settings) => <KokoroTTSOptions settings={settings} />,
    description:
      "Connect to a self-hosted kokoro-fastapi server for high-quality open-source voices.",
  },
  {
    name: "OpenAI Compatible",
    value: "generic-openai",
    logo: GenericOpenAiLogo,
    options: (settings) => <OpenAiGenericTTSOptions settings={settings} />,
    description:
      "Connect to an OpenAI compatible TTS service running locally or remotely.",
  },
];

export default function TextToSpeechProvider({ settings }) {
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState(
    settings?.TextToSpeechProvider || "kokoro"
  );
  const [handsFreeReadoutMode, setHandsFreeReadoutMode] = useState(
    Appearance.get("handsFreeTtsReadoutMode") || "full"
  );

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const form = e.target;
    const data = { TextToSpeechProvider: selectedProvider };
    const formData = new FormData(form);

    for (var [key, value] of formData.entries()) data[key] = value;
    const { error } = await System.updateSystem(data);
    setSaving(true);

    if (error) {
      showToast(`Failed to save preferences: ${error}`, "error");
    } else {
      showToast("Text-to-speech preferences saved successfully.", "success");
      window.dispatchEvent(new Event("atlas:tts-settings-updated"));
    }
    setSaving(false);
    setHasChanges(!!error);
  };

  const updateProviderChoice = (selection) => {
    setSelectedProvider(selection);
    setHasChanges(true);
  };

  const selectedProviderObject = PROVIDERS.find(
    (provider) => provider.value === selectedProvider
  );

  return (
    <form onSubmit={handleSubmit} className="flex w-full">
      <div className="flex flex-col w-full px-1 md:pl-6 md:pr-[50px] md:py-6 py-16">
        <div className="w-full flex flex-col gap-y-1 pb-6 border-white light:border-theme-sidebar-border border-b-2 border-opacity-10">
          <div className="flex gap-x-4 items-center">
            <p className="text-lg leading-6 font-bold text-white">
              Text-to-speech Preference
            </p>
          </div>
          <p className="text-xs leading-[18px] font-base text-white text-opacity-60">
            Here you can specify what kind of text-to-speech providers you would
            want to use throughout Atlas, independently of the AI model that
            generates each response. Atlas Voice runs locally by default; cloud
            speech providers remain optional.
          </p>
        </div>
        <div className="w-full justify-end flex">
          {hasChanges && (
            <CTAButton className="mt-3 mr-0 -mb-14 z-10">
              {saving ? "Saving..." : "Save changes"}
            </CTAButton>
          )}
        </div>
        <div className="text-base font-bold text-white mt-6 mb-4">Provider</div>
        <div className="relative">
          <ProviderSearchMenu
            items={PROVIDERS}
            selected={selectedProviderObject}
            placeholder="Search text to speech providers"
            renderItem={(provider, close) => (
              <LLMItem
                name={provider.name}
                value={provider.value}
                image={provider.logo}
                description={provider.description}
                checked={selectedProvider === provider.value}
                onClick={() => {
                  updateProviderChoice(provider.value);
                  close();
                }}
              />
            )}
          />
        </div>
        <div
          onChange={() => setHasChanges(true)}
          className="mt-4 flex flex-col gap-y-1"
        >
          {selectedProvider &&
            PROVIDERS.find(
              (provider) => provider.value === selectedProvider
            )?.options(settings)}
        </div>
        <div className="mt-8 pt-6 border-t border-white/10 flex flex-col gap-y-2 max-w-3xl">
          <p className="text-base font-bold text-white">Hands-free response readout</p>
          <p className="text-xs leading-[18px] text-white/60">
            Choose how much of each assistant response Atlas speaks automatically during a hands-free conversation. The regular Speak Message button always reads the complete message.
          </p>
          <select
            value={handsFreeReadoutMode}
            onChange={(event) => {
              const mode = event.target.value;
              setHandsFreeReadoutMode(mode);
              Appearance.set("handsFreeTtsReadoutMode", mode);
            }}
            className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none w-full sm:w-80 p-2.5"
            aria-label="Hands-free response readout length"
          >
            <option value="brief">Brief preview (up to 360 characters)</option>
            <option value="first_sentence">First sentence (complete)</option>
            <option value="full">Full response (default)</option>
          </select>
          <p className="text-xs text-white/50">Saved on this device automatically. Full response is selected by default.</p>
        </div>
      </div>
    </form>
  );
}
