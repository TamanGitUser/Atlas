import React, { useEffect, useState } from "react";
import System from "@/models/system";

const fieldClass = "border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50";

function ModelPathField({ label, name, value, onChange, purpose, selectFolder = false, placeholder, disabled }) {
  return (
    <div>
      <label className="text-white text-sm font-semibold block mb-2">{label}</label>
      <div className="flex flex-col sm:flex-row gap-2">
        <input className={fieldClass} type="text" name={name} value={value || ""} placeholder={placeholder}
          autoComplete="off" spellCheck={false} disabled={disabled} onChange={onChange} />
        {purpose && window.atlasDesktop?.selectFile && (
          <button type="button" disabled={disabled}
            onClick={async () => {
              const selected = await window.atlasDesktop.selectFile(purpose);
              if (selected) onChange({ target: { value: selected } });
            }}
            className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50">
            Browse
          </button>
        )}
        {selectFolder && window.atlasDesktop?.selectFolder && (
          <button type="button" disabled={disabled}
            onClick={async () => {
              const selected = await window.atlasDesktop.selectFolder();
              if (selected) onChange({ target: { value: selected } });
            }}
            className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50">
            Browse folder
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
          TinyASR runs offline and automatically identifies speech across every language pack in the selected folder. Downloaded model files stay outside the Atlas installer.
        </p>
      </div>
      <div className="flex flex-col w-full max-w-2xl gap-y-4">
        <ModelPathField label="Folder containing all TinyASR language packs (.tzf.gz)" name="STTTinyAsrModelPath" selectFolder
          placeholder="D:/dev/tools/tinyasr/models" value={config?.modelPath}
          disabled={disabled} onChange={e => update("modelPath", e.target.value)} />
        <ModelPathField label="Silero VAD (.onnx.gz)" name="STTTinyAsrVadPath" purpose="tinyasr-vad"
          placeholder="D:/dev/tools/tinyasr/models/silero_vad.onnx.gz" value={config?.vadPath}
          disabled={disabled} onChange={e => update("vadPath", e.target.value)} />
        <ModelPathField label="TinyLID (.bin.gz, for automatic detection)" name="STTTinyAsrLidPath" purpose="tinyasr-lid"
          placeholder="D:/dev/tools/tinyasr/models/tinylid.bin.gz" value={config?.lidPath}
          disabled={disabled} onChange={e => update("lidPath", e.target.value)} />
        <p className="text-xs leading-[18px] text-white/50">
          Language detection is automatic. Atlas identifies the spoken language and selects the matching pack from this folder; no language selector is needed.
        </p>
      </div>
      {!disabled && (
        <div className="text-xs text-white/60 flex flex-col gap-2">
          <a className="text-theme-text-primary underline" href="https://huggingface.co/TelegramMessenger/TinyASR/tree/main/models" target="_blank" rel="noreferrer">Download All Language Models for Tiny ASR</a>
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
