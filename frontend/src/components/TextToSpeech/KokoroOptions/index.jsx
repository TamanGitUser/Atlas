import { useEffect, useState } from "react";
import System from "@/models/system";

const DEFAULT_KOKORO_VOICE = "am_puck";
const RECOMMENDED_KOKORO_VOICES = [
  { id: "am_puck", name: "AM Puck (default)" },
  { id: "af_heart", name: "AF Heart" },
  { id: "bf_emma", name: "BF Emma" },
  { id: "am_onyx", name: "AM Onyx" },
];
const RECOMMENDED_KOKORO_VOICE_IDS = new Set(
  RECOMMENDED_KOKORO_VOICES.map((voice) => voice.id)
);

export default function KokoroTTSOptions({ settings }) {
  const [endpoint, setEndpoint] = useState(
    settings?.TTSKokoroEndpoint || "http://localhost:8880/v1"
  );
  const [inputEndpoint, setInputEndpoint] = useState(endpoint);
  const [apiKey, setApiKey] = useState(settings?.TTSKokoroKey);
  const [inputApiKey, setInputApiKey] = useState(apiKey);

  return (
    <div className="w-full flex flex-col gap-y-7">
      <p className="text-sm font-base text-white text-opacity-60">
        Connect to a self-hosted{" "}
        <a
          href="https://github.com/remsky/Kokoro-FastAPI"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          kokoro-fastapi
        </a>{" "}
        server. The voice list is pulled live from your server.
      </p>
      <div className="flex gap-x-4">
        <div className="flex flex-col w-60">
          <label className="text-white text-sm font-semibold block mb-2">
            Base URL
          </label>
          <input
            type="url"
            name="TTSKokoroEndpoint"
            className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg focus:outline-primary-button active:outline-primary-button outline-none block w-full p-2.5"
            placeholder="http://localhost:8880/v1"
            defaultValue={settings?.TTSKokoroEndpoint}
            required={true}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setInputEndpoint(e.target.value)}
            onBlur={() => setEndpoint(inputEndpoint)}
          />
          <p className="text-xs leading-[18px] font-base text-white text-opacity-60 mt-2">
            The OpenAI-compatible base URL of your kokoro-fastapi server.
          </p>
        </div>
        <div className="flex flex-col w-60">
          <label className="text-white text-sm font-semibold block mb-2">
            API Key
          </label>
          <input
            type="password"
            name="TTSKokoroKey"
            className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg focus:outline-primary-button active:outline-primary-button outline-none block w-full p-2.5"
            placeholder="Optional API Key"
            defaultValue={settings?.TTSKokoroKey ? "*".repeat(20) : ""}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setInputApiKey(e.target.value)}
            onBlur={() => setApiKey(inputApiKey)}
          />
          <p className="text-xs leading-[18px] font-base text-white text-opacity-60 mt-2">
            Optional — only required if you front your Kokoro server with auth.
          </p>
        </div>
      </div>
      <div className="flex gap-x-4">
        <KokoroVoiceSelection
          settings={settings}
          endpoint={endpoint}
          apiKey={apiKey}
        />
      </div>
    </div>
  );
}

function KokoroVoiceSelection({ settings, endpoint, apiKey = null }) {
  const [voices, setVoices] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function findVoices() {
      if (!endpoint) {
        if (active) {
          setVoices([]);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      try {
        const { models } = await System.customModels(
          "kokoro-tts",
          apiKey,
          endpoint
        );
        if (active) setVoices(Array.isArray(models) ? models : []);
      } catch {
        if (active) setVoices([]);
      } finally {
        if (active) setLoading(false);
      }
    }

    findVoices();
    return () => {
      active = false;
    };
  }, [endpoint, apiKey]);

  const additionalVoicesById = new Map();
  for (const voice of voices) {
    const id = String(voice?.id || "").trim();
    const normalizedId = id.toLowerCase();
    if (
      !id ||
      RECOMMENDED_KOKORO_VOICE_IDS.has(normalizedId) ||
      additionalVoicesById.has(normalizedId)
    ) {
      continue;
    }
    additionalVoicesById.set(normalizedId, {
      ...voice,
      id,
      name: voice.name || id,
    });
  }
  const additionalVoices = Array.from(additionalVoicesById.values());
  const selectedVoice =
    settings?.TTSKokoroVoiceModel || DEFAULT_KOKORO_VOICE;
  const selectedVoiceId = String(selectedVoice).toLowerCase();
  const selectedVoiceIsNotListed =
    !RECOMMENDED_KOKORO_VOICE_IDS.has(selectedVoiceId) &&
    !additionalVoices.some(
      (voice) => voice.id.toLowerCase() === selectedVoiceId
    );

  return (
    <div className="flex flex-col w-60">
      <label className="text-white text-sm font-semibold block mb-3">
        Kokoro Voice
      </label>
      <select
        name="TTSKokoroVoiceModel"
        required={true}
        defaultValue={selectedVoice}
        className="border-none bg-theme-settings-input-bg border-gray-500 text-white text-sm rounded-lg block w-full p-2.5"
      >
        <optgroup label="Recommended voices">
          {RECOMMENDED_KOKORO_VOICES.map((voice) => (
            <option key={voice.id} value={voice.id}>
              {voice.name}
            </option>
          ))}
        </optgroup>
        {additionalVoices.length > 0 && (
          <optgroup label="Other voices from your Kokoro server">
            {additionalVoices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.name}
              </option>
            ))}
          </optgroup>
        )}
        {selectedVoiceIsNotListed && (
          <optgroup label="Saved voice">
            <option value={selectedVoice}>{selectedVoice}</option>
          </optgroup>
        )}
      </select>
      <p className="text-xs leading-[18px] font-base text-white text-opacity-60 mt-2">
        {loading
          ? "Loading additional voices from your Kokoro server. AM Puck, AF Heart, BF Emma, and AM Onyx are always available as recommended choices."
          : voices.length === 0
            ? "Could not reach the Kokoro server. The four recommended voices remain selectable; start Kokoro FastAPI before using speech."
            : "AM Puck is the default voice. The other recommended voices and any additional voices exposed by your server are available above."}
      </p>
    </div>
  );
}
