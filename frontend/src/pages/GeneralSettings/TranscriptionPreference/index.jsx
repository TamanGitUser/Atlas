import React, { useEffect, useRef, useState } from "react";
import { isMobile } from "react-device-detect";
import Sidebar from "@/components/SettingsSidebar";
import System from "@/models/system";
import showToast from "@/utils/toast";
import PreLoader from "@/components/Preloader";
import OpenAiLogo from "@/media/llmprovider/openai.png";
import GenericOpenAiLogo from "@/media/llmprovider/generic-openai.png";
import AnythingLLMIcon from "@/media/logo/anything-llm-icon.png";
import OpenAiWhisperOptions from "@/components/TranscriptionSelection/OpenAiOptions";
import GenericOpenAiWhisperOptions from "@/components/TranscriptionSelection/GenericOpenAiOptions";
import NativeTranscriptionOptions from "@/components/TranscriptionSelection/NativeTranscriptionOptions";
import LLMItem from "@/components/LLMSelection/LLMItem";
import CTAButton from "@/components/lib/CTAButton";
import { useTranslation } from "react-i18next";
import ProviderSearchMenu from "@/components/lib/ProviderSearchMenu";

const PROVIDERS = [
  {
    name: "OpenAI",
    value: "openai",
    logo: OpenAiLogo,
    options: (settings) => <OpenAiWhisperOptions settings={settings} />,
    description: "Leverage the OpenAI Whisper-large model using your API key.",
  },
  {
    name: "OpenAI Compatible",
    value: "generic-openai",
    logo: GenericOpenAiLogo,
    options: (settings) => <GenericOpenAiWhisperOptions settings={settings} />,
    description:
      "Transcribe audio using any OpenAI-compatible API via custom configuration.",
  },
  {
    name: "AnythingLLM Built-In",
    value: "local",
    logo: AnythingLLMIcon,
    options: (settings) => <NativeTranscriptionOptions settings={settings} />,
    description: "Run a built-in whisper model on this instance privately.",
  },
];

export default function TranscriptionModelPreference() {
  const formRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [speechProvider, setSpeechProvider] = useState("native");
  const { t } = useTranslation();

  const handleSubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const data = {
      WhisperProvider: selectedProvider,
      SpeechToTextProvider: speechProvider,
    };
    const formData = new FormData(form);

    for (var [key, value] of formData.entries()) data[key] = value;
    setSaving(true);
    const { error } = await System.updateSystem(data);

    if (error) {
      showToast(`Failed to save preferences: ${error}`, "error");
    } else {
      showToast("Transcription preferences saved successfully.", "success");
    }
    setSaving(false);
    setHasChanges(!!error);
  };

  const updateProviderChoice = (selection) => {
    setSelectedProvider(selection);
    setHasChanges(true);
  };

  useEffect(() => {
    async function fetchKeys() {
      const _settings = await System.keys();
      setSettings(_settings);
      setSelectedProvider(_settings?.WhisperProvider || "local");
      setSpeechProvider(_settings?.SpeechToTextProvider || "native");
      setLoading(false);
    }
    fetchKeys();
  }, []);

  const selectedProviderObject = PROVIDERS.find(
    (provider) => provider.value === selectedProvider
  );

  return (
    <div className="w-screen h-screen overflow-hidden bg-zinc-950 light:bg-slate-50 flex">
      <Sidebar />
      {loading ? (
        <div
          style={{ height: isMobile ? "100%" : "calc(100% - 32px)" }}
          className="relative md:ml-[2px] md:mr-[16px] md:my-[16px] md:rounded-[16px] bg-zinc-900 light:bg-white w-full h-full overflow-y-scroll p-4 md:p-0"
        >
          <div className="w-full h-full flex justify-center items-center">
            <PreLoader />
          </div>
        </div>
      ) : (
        <div
          style={{ height: isMobile ? "100%" : "calc(100% - 32px)" }}
          className="relative md:ml-[2px] md:mr-[16px] md:my-[16px] md:rounded-[16px] bg-zinc-900 light:bg-white w-full h-full overflow-y-scroll p-4 md:p-0"
        >
          <form ref={formRef} onSubmit={handleSubmit} className="flex w-full">
            <div className="flex flex-col w-full px-1 md:pl-6 md:pr-[50px] py-16 md:py-6">
              <div className="w-full flex flex-col gap-y-1 pb-6 border-white light:border-theme-sidebar-border border-b-2 border-opacity-10">
                <div className="flex gap-x-4 items-center">
                  <p className="text-lg leading-6 font-bold text-white">
                    {t("transcription.title")}
                  </p>
                </div>
                <p className="text-xs leading-[18px] font-base text-white text-opacity-60">
                  {t("transcription.description")}
                </p>
              </div>
              <div className="w-full justify-end flex">
                {hasChanges && (
                  <CTAButton
                    onClick={() => formRef.current?.requestSubmit()}
                    className="mt-3 mr-0 -mb-14 z-10"
                  >
                    {saving ? "Saving..." : "Save changes"}
                  </CTAButton>
                )}
              </div>
              <div className="text-base font-bold text-white mt-6 mb-4">
                Document transcription provider
              </div>
              <div className="relative">
                <ProviderSearchMenu
                  items={PROVIDERS}
                  selected={selectedProviderObject}
                  placeholder="Search audio transcription providers"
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
              <div
                onChange={() => setHasChanges(true)}
                className="mt-10 pt-7 border-t border-white/10 flex flex-col gap-y-4"
              >
                <div>
                  <p className="text-base font-bold text-white">
                    Microphone input (Ctrl+M)
                  </p>
                  <p className="text-xs leading-[18px] text-white/60 mt-1">
                    Choose how Atlas transcribes microphone recordings. Whisper.cpp runs on the machine hosting the Atlas server and references your existing model file without copying it.
                  </p>
                </div>
                <div className="flex flex-col w-60">
                  <label className="text-white text-sm font-semibold block mb-3">
                    Microphone transcription engine
                  </label>
                  <select
                    name="SpeechToTextProvider"
                    value={speechProvider}
                    onChange={(e) => {
                      setSpeechProvider(e.target.value);
                      setHasChanges(true);
                    }}
                    className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg block w-full p-2.5"
                  >
                    <option value="native">Browser built-in (Xenova)</option>
                    <option value="whisper.cpp">Whisper.cpp (local executable)</option>
                    <option value="openai">OpenAI</option>
                    <option value="lemonade">Lemonade</option>
                    <option value="deepgram">Deepgram</option>
                    <option value="groq">Groq</option>
                    <option value="generic-openai">OpenAI-compatible API</option>
                  </select>
                </div>
                {speechProvider === "whisper.cpp" && (
                  <div className="flex flex-wrap gap-6">
                    <div className="flex flex-col w-full max-w-xl">
                      <label className="text-white text-sm font-semibold block mb-2">
                        Whisper.cpp executable
                      </label>
                      <input
                        type="text"
                        name="STTWhisperCppExecutable"
                        defaultValue={settings?.STTWhisperCppExecutable || ""}
                        placeholder="C:\\tools\\whisper.cpp\\build\\bin\\Release\\whisper-cli.exe"
                        autoComplete="off"
                        spellCheck={false}
                        className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5"
                      />
                    </div>
                    <div className="flex flex-col w-full max-w-xl">
                      <label className="text-white text-sm font-semibold block mb-2">
                        Whisper model file
                      </label>
                      <input
                        type="text"
                        name="STTWhisperCppModelPath"
                        defaultValue={settings?.STTWhisperCppModelPath || ""}
                        placeholder="C:\\models\\ggml-base.bin"
                        autoComplete="off"
                        spellCheck={false}
                        className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5"
                      />
                    </div>
                    <p className="text-xs text-white/60 max-w-2xl">
                      Enter absolute paths. Atlas invokes whisper-cli without a shell, converts microphone audio to WAV, and deletes temporary recordings after transcription. The executable and model must already exist on the Atlas server machine.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
