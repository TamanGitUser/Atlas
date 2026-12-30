import React, { useEffect, useState } from "react";
import System from "@/models/system";

const fieldClass = "border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50";

function ModelPathField({ label, value, onChange, purpose, placeholder, disabled }) {
  return (
    <div>
      <label className="text-white text-sm font-semibold block mb-2">{label}</label>
      <div className="flex flex-col sm:flex-row gap-2">
        <input className={fieldClass} type="text" value={value || ""} placeholder={placeholder}
          autoComplete="off" spellCheck={false} disabled={disabled} onChange={onChange} />
        {window.atlasDesktop?.selectFile && (
          <button type="button" disabled={disabled}
            onClick={async () => {
              const selected = await window.atlasDesktop.selectFile(purpose);
              if (selected) onChange({ target: { value: selected } });
            }}
            className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50">
            Browse
          </button>
        )}
      </div>
    </div>
  );
}

export default function TinyAsrOptions({ onChange }) {
  const [config, setConfig] = useState(null);
  useEffect(() => {
    let active = true;
    System.localTinyAsrConfig().then(value => { if (active) setConfig(value); });
    return () => { active = false; };
  }, []);

  const update = (key, value) => {
    setConfig(current => ({ ...(current || {}), [key]: value }));
    onChange?.();
  };
  const disabled = !config;

  return (
    <div className="mt-6 pt-6 border-t border-white/10 flex flex-col gap-y-4">
      <div>
        <p className="text-base font-bold text-white">TinyASR local configuration</p>
        <p className="text-xs leading-[18px] text-white/60 mt-1 max-w-2xl">
          TinyASR runs offline. English and Persian share one compact model pack; Kurdish uses its own pack.
          Downloaded model files stay outside the Atlas installer.
        </p>
      </div>
      <div className="flex flex-col w-full max-w-2xl gap-y-4">
        <ModelPathField label="TinyASR language pack (.tzf.gz)" purpose="tinyasr-model"
          placeholder="D:/dev/tools/tinyasr/en-fa.tzf.gz" value={config?.modelPath}
          disabled={disabled} onChange={e => update("modelPath", e.target.value)} />
        <ModelPathField label="Silero VAD (.onnx.gz)" purpose="tinyasr-vad"
          placeholder="D:/dev/tools/tinyasr/silero_vad.onnx.gz" value={config?.vadPath}
          disabled={disabled} onChange={e => update("vadPath", e.target.value)} />
        <ModelPathField label="TinyLID (.bin.gz, for automatic detection)" purpose="tinyasr-lid"
          placeholder="D:/dev/tools/tinyasr/tinylid.bin.gz" value={config?.lidPath}
          disabled={disabled} onChange={e => update("lidPath", e.target.value)} />
        <div>
          <label className="text-white text-sm font-semibold block mb-2">Spoken language</label>
          <select name="STTTinyAsrLanguage" value={config?.language || "auto"} disabled={disabled}
            onChange={e => update("language", e.target.value)} className={fieldClass}>
            <option value="auto">Automatic detection (TinyLID)</option>
            <option value="en">English</option>
            <option value="fa">Persian (Farsi)</option>
            <option value="ku">Kurdish</option>
          </select>
          <p className="text-xs leading-[18px] text-white/50 mt-2">
            TinyASR exposes Kurdish as language code ku. Sorani and Kurmanji are not separate model selections in its runtime.
            Automatic detection only selects languages supported by the loaded pack.
          </p>
        </div>
      </div>
      {!disabled && (
        <div className="text-xs text-white/60 flex flex-col gap-2">
          <p>Official model downloads:</p>
          <a className="text-theme-text-primary underline" href="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-fa.tzf.gz?download=true" target="_blank" rel="noreferrer">English + Persian — en-fa.tzf.gz (about 30.1 MB)</a>
          <a className="text-theme-text-primary underline" href="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/ku.tzf.gz?download=true" target="_blank" rel="noreferrer">Kurdish — ku.tzf.gz (about 36.8 MB)</a>
          <a className="text-theme-text-primary underline" href="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz?download=true" target="_blank" rel="noreferrer">Silero VAD — silero_vad.onnx.gz (about 1.94 MB)</a>
          <a className="text-theme-text-primary underline" href="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/tinylid.bin.gz?download=true" target="_blank" rel="noreferrer">TinyLID — tinylid.bin.gz (about 3.88 MB)</a>
          <a className="text-theme-text-primary underline" href="https://huggingface.co/TelegramMessenger/TinyASR/tree/main/models" target="_blank" rel="noreferrer">All 38 language packs — about 1.36 GB total</a>
        </div>
      )}
      {disabled && (
        <p className="text-xs text-white/60 max-w-2xl">
          Only a local single-user instance or an administrator can view or change these machine paths.
        </p>
      )}
    </div>
  );
}
