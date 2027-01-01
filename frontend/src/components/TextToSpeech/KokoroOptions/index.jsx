import { useEffect, useState } from "react";
import System from "@/models/system";
import showToast from "@/utils/toast";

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
    settings?.TTSKokoroEndpoint || "http://127.0.0.1:8880/v1"
  );
  const [inputEndpoint, setInputEndpoint] = useState(endpoint);
  const [apiKey, setApiKey] = useState(settings?.TTSKokoroKey);
  const [inputApiKey, setInputApiKey] = useState(apiKey);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const canInstallLocally =
    typeof window !== "undefined" &&
    typeof window.atlasDesktop?.installKokoro === "function";

  async function installLocalKokoro() {
    if (!canInstallLocally || installing) return;
    setInstalling(true);
    setInstallProgress(["Starting the local Kokoro setup..."]);
    const unsubscribe = window.atlasDesktop.onKokoroInstallProgress?.((message) => {
      setInstallProgress((previous) => [...previous.slice(-5), String(message)]);
    });

    try {
      const result = await window.atlasDesktop.installKokoro();
      if (!result?.success) throw new Error(result?.error || "Kokoro installation failed.");

      const saved = await System.updateSystem({
        TextToSpeechProvider: "kokoro",
        TTSKokoroEndpoint: endpoint,
        TTSKokoroVoiceModel: settings?.TTSKokoroVoiceModel || DEFAULT_KOKORO_VOICE,
      });
      if (saved?.error) throw new Error(saved.error);

      window.dispatchEvent(new Event("atlas:tts-settings-updated"));
      setRefreshKey((value) => value + 1);
      if (result.started) {
        showToast("Kokoro is installed, running locally, and selected as Atlas TTS.", "success");
      } else {
        showToast(
          "Kokoro model files are installed, but the service did not start. Restart Atlas and check its log if TTS is still unavailable.",
          "info",
          { clear: true }
        );
      }
    } catch (error) {
      showToast(error?.message || "Kokoro installation failed.", "error", { clear: true });
    } finally {
      unsubscribe?.();
      setInstalling(false);
    }
  }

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
            placeholder="http://127.0.0.1:8880/v1"
            defaultValue={settings?.TTSKokoroEndpoint || endpoint}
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
          refreshKey={refreshKey}
        />
      </div>
      {canInstallLocally ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col gap-y-3">
          <div>
            <p className="text-sm font-semibold text-white">Install Kokoro locally</p>
            <p className="text-xs leading-[18px] text-white/60 mt-1">
              Downloads the Kokoro model and your four selected voices, verifies their SHA-256 hashes, and runs the service privately on this PC. CPU mode is selected to avoid exhausting the GTX 970's 4 GB of VRAM.
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={installLocalKokoro}
              disabled={installing}
              className="rounded-lg px-4 py-2 bg-theme-primary text-white text-sm disabled:opacity-50"
            >
              {installing ? "Installing Kokoro..." : "Install / repair Kokoro"}
            </button>
            <span className="text-xs text-white/50">One-time setup; model files remain outside the Atlas installer.</span>
          </div>
          {installProgress.length > 0 && (
            <div className="rounded-lg bg-black/20 p-3 max-h-36 overflow-y-auto" aria-live="polite">
              {installProgress.map((line, index) => (
                <p key={index} className="text-xs leading-[18px] text-white/60">{line}</p>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-white/50">
          To use Kokoro outside the Atlas Windows desktop app, start a Kokoro FastAPI service separately and enter its OpenAI-compatible endpoint above.
        </p>
      )}
    </div>
  );
}

function KokoroVoiceSelection({ settings, endpoint, apiKey = null, refreshKey = 0 }) {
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
  }, [endpoint, apiKey, refreshKey]);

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
