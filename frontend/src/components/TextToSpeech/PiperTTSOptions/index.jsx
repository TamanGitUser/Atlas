import { useState } from "react";
import System from "@/models/system";
import showToast from "@/utils/toast";

const VOICE_PRESETS = [
  { id: "ganji_adabi", label: "Genji Adabi — Persian poetry", speed: 1.0 },
  { id: "ganji", label: "Genji — regular Persian", speed: 1.05 },
  { id: "oe_australian", label: "OE Australian", speed: 1.6 },
  { id: "ryan", label: "Ryan — US English", speed: 1.0 },
];

function SpeedControl({ name, label, defaultValue }) {
  const [value, setValue] = useState(String(defaultValue));
  return (
    <div className="flex flex-col gap-y-1 py-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={name} className="text-sm text-white/85">{label}</label>
        <output htmlFor={name} className="text-xs text-white/60 tabular-nums">
          {Number(value).toFixed(2)}
        </output>
      </div>
      <input
        id={name}
        name={name}
        type="range"
        min="0.50"
        max="2.00"
        step="0.05"
        defaultValue={defaultValue}
        onChange={(event) => setValue(event.target.value)}
        className="w-full accent-sky-500"
      />
    </div>
  );
}

function VoicePreview({ voiceId, label }) {
  const [playing, setPlaying] = useState(false);
  async function preview() {
    if (playing) return;
    setPlaying(true);
    const result = await System.piperTtsPreview(voiceId);
    if (result.error) {
      showToast(result.error, "error", { clear: true });
      setPlaying(false);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    const audio = new Audio(url);
    audio.onended = () => {
      URL.revokeObjectURL(url);
      setPlaying(false);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      setPlaying(false);
      showToast("The voice preview could not be played.", "error", { clear: true });
    };
    try {
      await audio.play();
    } catch (error) {
      URL.revokeObjectURL(url);
      setPlaying(false);
      showToast(error.message || "The voice preview could not be played.", "error", { clear: true });
    }
  }

  return (
    <button
      type="button"
      onClick={preview}
      disabled={playing}
      className="rounded-lg px-3 py-2 text-xs border border-white/15 text-white/75 hover:bg-white/10 disabled:opacity-50"
    >
      {playing ? "Playing…" : `Preview ${label}`}
    </button>
  );
}

export default function PiperTTSOptions({ settings }) {
  const [installing, setInstalling] = useState(false);
  const [installStatus, setInstallStatus] = useState("");

  async function installVoices() {
    if (installing) return;
    setInstalling(true);
    setInstallStatus("Downloading and verifying the four Piper voice models and preparing offline speech data…");
    const result = await System.installPiperVoices();
    if (!result.success) {
      setInstallStatus("");
      showToast(result.error || "Local Piper voice installation failed.", "error", { clear: true });
      setInstalling(false);
      return;
    }

    setInstallStatus("All four voices are installed, warmed up, and ready for offline use.");
    showToast("All four Piper voices are installed for offline use.", "success", { clear: true });
    setInstalling(false);
  }

  const persianVoice = settings?.TTSPiperPersianVoiceModel || "ganji";
  const englishVoice = settings?.TTSPiperEnglishVoiceModel || "ryan";

  return (
    <div className="w-full max-w-3xl flex flex-col gap-y-5">
      <div>
        <p className="text-sm text-white/65">
          Atlas Voice runs locally on this PC using Piper's native ONNX runtime.
          The models and phonemizer data are downloaded once, stored in Atlas
          user data, and then used without an internet connection. Speech text
          and generated audio are not sent to a cloud TTS service.
        </p>
        <p className="mt-2 text-xs text-white/45">
          Kokoro remains Atlas's default TTS provider. Select Atlas Voice in the
          provider list to use these Piper voices.
        </p>
      </div>

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col gap-y-3">
        <div>
          <p className="text-sm font-semibold text-white">Install all four voices</p>
          <p className="mt-1 text-xs leading-5 text-white/55">
            First installation requires internet access. Atlas downloads all four
            models, verifies that local model files are usable, and warms each
            voice so normal playback works offline afterwards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={installVoices}
            disabled={installing}
            className="rounded-lg px-4 py-2 bg-theme-primary text-white text-sm disabled:opacity-50"
          >
            {installing ? "Installing voices…" : "Install / repair all four voices"}
          </button>
          {installStatus && (
            <span className="text-xs text-white/60" role="status">{installStatus}</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-white/10 p-4 flex flex-col gap-y-3">
          <div>
            <label htmlFor="atlas-piper-persian-voice" className="text-sm font-semibold text-white">
              Persian voice
            </label>
            <select
              id="atlas-piper-persian-voice"
              name="TTSPiperPersianVoiceModel"
              defaultValue={persianVoice}
              className="mt-2 w-full border-none bg-theme-settings-input-bg text-white text-sm rounded-lg p-2.5"
            >
              <option value="ganji">Genji — regular Persian</option>
              <option value="ganji_adabi">Genji Adabi — Persian poetry</option>
            </select>
          </div>
          <SpeedControl
            name="TTSPiperSpeedGanji"
            label="Genji speed setting"
            defaultValue={settings?.TTSPiperSpeedGanji ?? 1.05}
          />
          <SpeedControl
            name="TTSPiperSpeedGanjiAdabi"
            label="Genji Adabi speed setting"
            defaultValue={settings?.TTSPiperSpeedGanjiAdabi ?? 1.0}
          />
          <div className="flex flex-wrap gap-2">
            <VoicePreview voiceId="ganji" label="Genji" />
            <VoicePreview voiceId="ganji_adabi" label="Genji Adabi" />
          </div>
        </div>

        <div className="rounded-xl border border-white/10 p-4 flex flex-col gap-y-3">
          <div>
            <label htmlFor="atlas-piper-english-voice" className="text-sm font-semibold text-white">
              English voice
            </label>
            <select
              id="atlas-piper-english-voice"
              name="TTSPiperEnglishVoiceModel"
              defaultValue={englishVoice}
              className="mt-2 w-full border-none bg-theme-settings-input-bg text-white text-sm rounded-lg p-2.5"
            >
              <option value="ryan">Ryan — US English</option>
              <option value="oe_australian">OE Australian</option>
            </select>
          </div>
          <SpeedControl
            name="TTSPiperSpeedRyan"
            label="Ryan speed setting"
            defaultValue={settings?.TTSPiperSpeedRyan ?? 1.0}
          />
          <SpeedControl
            name="TTSPiperSpeedOeAustralian"
            label="OE Australian speed setting"
            defaultValue={settings?.TTSPiperSpeedOeAustralian ?? 1.6}
          />
          <div className="flex flex-wrap gap-2">
            <VoicePreview voiceId="ryan" label="Ryan" />
            <VoicePreview voiceId="oe_australian" label="OE Australian" />
          </div>
        </div>
      </div>

      <p className="text-xs leading-5 text-white/45">
        Speed values are Piper length-scale settings, not playback multipliers:
        higher values make speech slower; lower values make it faster. The
        configured values are Genji 1.05, OE Australian 1.60, and 1.00 for
        Genji Adabi and Ryan. Range: 0.50–2.00. Save changes to persist voice
        choices and speed settings.
      </p>
      <p className="text-xs leading-5 text-white/35">
        Genji and Genji Adabi are official PiperHub Persian models. The OE
        Australian custom model is hosted separately on Hugging Face; its model
        repository does not currently display a separate license field, so
        review the upstream creator's terms before redistribution.
      </p>
    </div>
  );
}
