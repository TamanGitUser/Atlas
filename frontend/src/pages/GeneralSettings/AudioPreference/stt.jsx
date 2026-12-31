import React, { useEffect, useRef, useState } from "react";
import System from "@/models/system";
import showToast from "@/utils/toast";
import LLMItem from "@/components/LLMSelection/LLMItem";
import CTAButton from "@/components/lib/CTAButton";
import OpenAiLogo from "@/media/llmprovider/openai.png";
import DeepgramLogo from "@/media/ttsproviders/deepgram.png";
import AtlasLogo from "@/media/logo/atlas-mountain.webp";
import LemonadeLogo from "@/media/llmprovider/lemonade.png";
import GenericOpenAiLogo from "@/media/llmprovider/generic-openai.png";
import GroqLogo from "@/media/llmprovider/groq.png";

import BrowserNative from "@/components/SpeechToText/BrowserNative";
import OpenAiSTTOptions from "@/components/SpeechToText/OpenAiOptions";
import DeepgramSTTOptions from "@/components/SpeechToText/DeepgramOptions";
import LemonadeSTTOptions from "@/components/SpeechToText/LemonadeOptions";
import GenericOpenAiSTTOptions from "@/components/SpeechToText/GenericOpenAiOptions";
import GroqSTTOptions from "@/components/SpeechToText/GroqOptions";
import TinyAsrOptions from "@/components/SpeechToText/TinyAsrOptions";
import ProviderSearchMenu from "@/components/lib/ProviderSearchMenu";

const RECOMMENDED_WHISPER_MODELS = [
  {
    language: "Multilingual",
    name: "Whisper large-v3-turbo Q5_0",
    size: "547 MB",
    description:
      "A strong speed/accuracy balance for multilingual speech in whisper.cpp. It is substantially lighter than full Whisper Large-v3 and supports automatic language detection.",
    downloadUrl:
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
    action: "Download .bin",
    compatible: true,
  },
  {
    language: "English",
    name: "Whisper Small.en Q5_1",
    size: "190 MB",
    description:
      "Compact English-only model in whisper.cpp GGML format. A practical quality/size balance.",
    downloadUrl:
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en-q5_1.bin",
    action: "Download .bin",
    compatible: true,
  },
  {
    language: "Persian (Farsi)",
    name: "C1Tech Whisper Base Q8_0",
    size: "82 MB",
    description:
      "Persian-fine-tuned Whisper Base, quantized and converted to whisper.cpp GGML format.",
    downloadUrl:
      "https://huggingface.co/armantee/whisper-base-persian-ggml/resolve/main/ggml-base-persian-q8_0.bin",
    action: "Download .bin",
    compatible: true,
  },
  {
    language: "Kurdish",
    name: "KurdVision Whisper Small v3",
    size: "Model page",
    description:
      "The best multi-dialect Whisper checkpoint I found for Sorani and Kurmanji. It is not verified for every Kurdish variety and its published Transformers weights are not a drop-in whisper.cpp .bin file.",
    downloadUrl: "https://huggingface.co/kurdvision1/whisper-small-kurdish",
    action: "Open model page",
    compatible: false,
  },
];

const PROVIDERS = [
  {
    name: "Atlas built-in (browser)",
    value: "native",
    logo: AtlasLogo,
    options: (settings) => <BrowserNative settings={settings} />,
    description:
      "Uses browser/operating-system speech recognition. It does not load a Xenova Whisper model and needs no local model download.",
  },
  {
    name: "Whisper.cpp (Local)",
    value: "whisper.cpp",
    logo: AtlasLogo,
    description:
      "Run a local whisper.cpp executable with an existing model file on the Atlas host.",
  },
  {
    name: "TinyASR (Local)",
    value: "tinyasr",
    logo: AtlasLogo,
    options: (_settings, markChanged) => <TinyAsrOptions onChange={markChanged} />,
    description: "Offline speech recognition with automatic detection across all downloaded TinyASR language packs.",
  },
  {
    name: "OpenAI",
    value: "openai",
    logo: OpenAiLogo,
    options: (settings) => <OpenAiSTTOptions settings={settings} />,
    description: "Use OpenAI's Whisper API to transcribe speech to text.",
  },
  {
    name: "Lemonade",
    value: "lemonade",
    logo: LemonadeLogo,
    options: (settings) => <LemonadeSTTOptions settings={settings} />,
    description: "Transcribe speech via your local Lemonade server.",
  },
  {
    name: "Deepgram",
    value: "deepgram",
    logo: DeepgramLogo,
    options: (settings) => <DeepgramSTTOptions settings={settings} />,
    description: "Transcribe speech using Deepgram's hosted Nova models.",
  },
  {
    name: "Groq",
    value: "groq",
    logo: GroqLogo,
    options: (settings) => <GroqSTTOptions settings={settings} />,
    description: "Transcribe speech using Groq's hosted models.",
  },
  {
    name: "Generic OpenAI",
    value: "generic-openai",
    logo: GenericOpenAiLogo,
    options: (settings) => <GenericOpenAiSTTOptions settings={settings} />,
    description:
      "Connect to any OpenAI-compatible STT service via a custom configuration.",
  },
];

export default function SpeechToTextProvider({ settings }) {
  const formRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState(
    settings?.SpeechToTextProvider || "native"
  );
  const [whisperCppConfig, setWhisperCppConfig] = useState(null);
  const [canEditWhisperCppPaths, setCanEditWhisperCppPaths] = useState(false);

  useEffect(() => {
    let active = true;
    System.localWhisperConfig().then((config) => {
      if (!active) return;
      if (config) {
        setWhisperCppConfig(config);
        setCanEditWhisperCppPaths(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const formData = new FormData(formRef.current);
    const data = { SpeechToTextProvider: selectedProvider };

    for (const [key, value] of formData.entries()) data[key] = value;

    setSaving(true);
    const { error } = await System.updateSystem(data);

    if (error) {
      showToast(`Failed to save preferences: ${error}`, "error");
    } else {
      showToast("Speech-to-text preferences saved successfully.", "success");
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
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="flex w-full"
    >
      <div className="flex flex-col w-full px-1 md:pl-6 md:pr-[50px] md:py-6 py-16">
        <div className="w-full flex flex-col gap-y-1 pb-6 border-white light:border-theme-sidebar-border border-b-2 border-opacity-10">
          <div className="flex gap-x-4 items-center">
            <p className="text-lg leading-6 font-bold text-white">
              Speech-to-text Preference
            </p>
          </div>
          <p className="text-xs leading-[18px] font-base text-white text-opacity-60">
            Select how Atlas transcribes microphone input. Atlas built-in uses
            your browser's speech recognition; it does not run Xenova Whisper
            Large. Gemini TTS is a speech-output voice, not a transcription
            model. For fast offline transcription on this PC, TinyASR (Local)
            is the first option to try. Whisper.cpp offers selectable local
            Whisper models, including the multilingual large-v3-turbo Q5 model
            below.
          </p>
        </div>
        <div className="w-full justify-end flex">
          {hasChanges && (
            <CTAButton
              onClick={(event) => {
                event.preventDefault();
                formRef.current?.requestSubmit();
              }}
              className="mt-3 mr-0 -mb-14 z-10"
            >
              {saving ? "Saving..." : "Save changes"}
            </CTAButton>
          )}
        </div>
        <div className="text-base font-bold text-white mt-6 mb-4">Provider</div>
        <div className="relative">
          <ProviderSearchMenu
            items={PROVIDERS}
            selected={selectedProviderObject}
            placeholder="Search speech to text providers"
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
            )?.options?.(settings, () => setHasChanges(true))}
        </div>
        {selectedProvider === "whisper.cpp" && (
          <div className="mt-6 pt-6 border-t border-white/10 flex flex-col gap-y-4">
            <div>
              <p className="text-base font-bold text-white">
                Local Whisper.cpp configuration
              </p>
              <p className="text-xs leading-[18px] text-white/60 mt-1 max-w-2xl">
                Configure the executable and model file on the machine running
                the Atlas server. Atlas passes the existing model path directly
                to whisper-cli; model files are never copied.
              </p>
            </div>
            <div className="w-full max-w-2xl rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-sm font-semibold text-white">
                Compact Whisper model downloads
              </p>
              <p className="mt-1 text-xs leading-[18px] text-white/60">
                These are optional external downloads. Save model files outside
                the Atlas installation folder, then select the downloaded file
                below. English and Persian links are ready-to-use whisper.cpp
                GGML .bin files.
              </p>
              <div className="mt-3 flex flex-col gap-3">
                {RECOMMENDED_WHISPER_MODELS.map((model) => (
                  <div
                    key={model.language}
                    className="flex flex-col gap-2 rounded-lg bg-black/10 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium text-white">
                          {model.language}
                        </span>
                        <span className="text-[11px] text-white/45">
                          {model.size}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-white/80">
                        {model.name}
                      </p>
                      <p className="mt-1 text-xs leading-[18px] text-white/50">
                        {model.description}
                      </p>
                    </div>
                    <a
                      href={model.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex flex-shrink-0 items-center justify-center rounded-lg bg-theme-settings-input-bg px-3 py-2 text-xs font-medium text-theme-text-primary hover:bg-white/10"
                    >
                      {model.action}
                    </a>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs leading-[18px] text-amber-200/80">
                Kurdish note: there is no verified single Whisper model for all
                Kurdish dialects. KurdVision covers Sorani and Kurmanji; it uses
                the language tokens fa (Sorani) and tr (Kurmanji), and requires
                a compatible runtime or conversion before it can be used with
                this Whisper.cpp field.
              </p>
            </div>
            <div className="flex flex-col w-full max-w-2xl gap-y-4">
              <div>
                <label className="text-white text-sm font-semibold block mb-2">
                  Whisper.cpp executable
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    name="STTWhisperCppExecutable"
                    value={whisperCppConfig?.executable || ""}
                    placeholder="C:/tools/whisper.cpp/whisper-cli.exe"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={!canEditWhisperCppPaths}
                    onChange={(event) => {
                      setWhisperCppConfig((current) => ({ ...current, executable: event.target.value }));
                      setHasChanges(true);
                    }}
                    className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
                  />
                  {window.atlasDesktop?.selectFile && (
                    <button
                      type="button"
                      disabled={!canEditWhisperCppPaths}
                      onClick={async () => {
                        const selected = await window.atlasDesktop.selectFile("whisper-executable");
                        if (selected) {
                          setWhisperCppConfig((current) => ({ ...current, executable: selected }));
                          setHasChanges(true);
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      Browse
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="text-white text-sm font-semibold block mb-2">
                  Whisper model file
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    name="STTWhisperCppModelPath"
                    value={whisperCppConfig?.modelPath || ""}
                    placeholder="C:/models/ggml-base.bin"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={!canEditWhisperCppPaths}
                    onChange={(event) => {
                      setWhisperCppConfig((current) => ({ ...current, modelPath: event.target.value }));
                      setHasChanges(true);
                    }}
                    className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
                  />
                  {window.atlasDesktop?.selectFile && (
                    <button
                      type="button"
                      disabled={!canEditWhisperCppPaths}
                      onClick={async () => {
                        const selected = await window.atlasDesktop.selectFile("whisper-model");
                        if (selected) {
                          setWhisperCppConfig((current) => ({ ...current, modelPath: selected }));
                          setHasChanges(true);
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      Browse
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="text-white text-sm font-semibold block mb-2">
                  Spoken language
                </label>
                <select
                  name="STTWhisperCppLanguage"
                  value={whisperCppConfig?.language || "auto"}
                  disabled={!canEditWhisperCppPaths}
                  onChange={(event) => {
                    setWhisperCppConfig((current) => ({ ...current, language: event.target.value }));
                    setHasChanges(true);
                  }}
                  className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none block w-full max-w-2xl p-2.5 disabled:opacity-50"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="en">English</option>
                  <option value="de">German</option>
                  <option value="fa">Persian (Farsi)</option>
                  <option value="ar">Arabic</option>
                  <option value="fr">French</option>
                  <option value="es">Spanish</option>
                  <option value="it">Italian</option>
                  <option value="pt">Portuguese</option>
                  <option value="ru">Russian</option>
                  <option value="zh">Chinese</option>
                  <option value="ja">Japanese</option>
                  <option value="ko">Korean</option>
                  <option value="tr">Turkish</option>
                  <option value="hi">Hindi</option>
                  <option value="ur">Urdu</option>
                  <option value="nl">Dutch</option>
                  <option value="pl">Polish</option>
                  <option value="uk">Ukrainian</option>
                  <option value="sv">Swedish</option>
                  <option value="da">Danish</option>
                  <option value="fi">Finnish</option>
                  <option value="el">Greek</option>
                  <option value="he">Hebrew</option>
                  <option value="id">Indonesian</option>
                  <option value="th">Thai</option>
                  <option value="vi">Vietnamese</option>
                </select>
                <p className="text-xs leading-[18px] text-white/50 mt-2 max-w-2xl">
                  Select the language you will speak. Explicit selection avoids short-clip language-detection mistakes. Use a multilingual model such as large-v3-turbo Q5_0 or ggml-base.bin for languages other than English.
                </p>
              </div>
              <div>
                <label className="text-white text-sm font-semibold block mb-2">
                  FFmpeg executable (optional)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    name="FfmpegExecutable"
                    value={whisperCppConfig?.ffmpegPath || ""}
                    placeholder="Leave blank to use ffmpeg from PATH"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={!canEditWhisperCppPaths}
                    onChange={(event) => {
                      setWhisperCppConfig((current) => ({ ...current, ffmpegPath: event.target.value }));
                      setHasChanges(true);
                    }}
                    className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
                  />
                  {window.atlasDesktop?.selectFile && (
                    <button
                      type="button"
                      disabled={!canEditWhisperCppPaths}
                      onClick={async () => {
                        const selected = await window.atlasDesktop.selectFile("ffmpeg-executable");
                        if (selected) {
                          setWhisperCppConfig((current) => ({ ...current, ffmpegPath: selected }));
                          setHasChanges(true);
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      Browse
                    </button>
                  )}
                </div>
                <p className="text-xs leading-[18px] text-white/50 mt-2 max-w-2xl">
                  FFmpeg is required to convert browser recordings to WAV. Leave this blank when ffmpeg.exe is already available in your Windows PATH.
                </p>
              </div>
            </div>
            {!canEditWhisperCppPaths && (
              <p className="text-xs text-white/60 max-w-2xl">
                Only a local single-user instance or a multi-user administrator
                can view or change these machine paths. Ask the Atlas
                administrator to configure them.
              </p>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
