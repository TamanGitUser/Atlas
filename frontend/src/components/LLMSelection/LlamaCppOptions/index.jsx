import { useEffect, useState } from "react";
import System from "@/models/system";
import { Info } from "@phosphor-icons/react";

const PREFERENCE_CHANGED_EVENT = "llm-preference-changed";

export default function LlamaCppOptions({ settings }) {
  const [config, setConfig] = useState({
    executable: "",
    modelPath: "",
    contextSize: String(settings?.LlamaCppContextSize || 4096),
    gpuLayers: String(settings?.LlamaCppGpuLayers ?? 0),
    threads: "",
  });
  const [canEditPaths, setCanEditPaths] = useState(false);

  useEffect(() => {
    let active = true;
    System.localLlamaCppConfig().then((result) => {
      if (!active || !result) return;
      setConfig({
        executable: result.executable || "",
        modelPath: result.modelPath || "",
        contextSize: String(result.contextSize || 4096),
        gpuLayers: String(result.gpuLayers ?? 0),
        threads: String(result.threads || ""),
      });
      setCanEditPaths(true);
    }).catch(() => {
      if (active) setCanEditPaths(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const setField = (field, value) => {
    setConfig((current) => ({ ...current, [field]: value }));
    window.dispatchEvent(new Event(PREFERENCE_CHANGED_EVENT));
  };

  return (
    <div className="w-full flex flex-col gap-y-6 mt-2">
      <div className="rounded-lg border border-sky-300/15 bg-sky-300/5 p-4 max-w-4xl">
        <p className="text-sm font-semibold text-white mb-1">
          Load an existing GGUF file directly
        </p>
        <p className="text-xs leading-5 text-white/65">
          Atlas starts llama-server and passes it the exact model path you enter.
          The GGUF stays where it is; Atlas does not duplicate or import the
          model file. The server binds to 127.0.0.1 and starts when the first
          chat request needs it.
        </p>
      </div>

      <div className="flex flex-col gap-y-2 max-w-3xl">
        <label className="text-white text-sm font-semibold">
          llama-server executable
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            name="LlamaCppExecutable"
            value={config.executable}
            onChange={(event) => setField("executable", event.target.value)}
            disabled={!canEditPaths}
            autoComplete="off"
            spellCheck={false}
            placeholder="C:/tools/llama.cpp/llama-server.exe"
            className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
          />
          {window.atlasDesktop?.selectFile && (
            <button
              type="button"
              disabled={!canEditPaths}
              onClick={async () => {
                const selected = await window.atlasDesktop.selectFile("llama-server");
                if (selected) setField("executable", selected);
              }}
              className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50"
            >
              Browse
            </button>
          )}
        </div>
        <p className="text-xs text-white/50">
          Use the full path to the prebuilt llama-server executable on the Atlas
          host machine.
        </p>
      </div>

      <div className="flex flex-col gap-y-2 max-w-3xl">
        <label className="text-white text-sm font-semibold">
          Existing GGUF model file
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            name="LlamaCppModelPath"
            value={config.modelPath}
            onChange={(event) => setField("modelPath", event.target.value)}
            disabled={!canEditPaths}
            autoComplete="off"
            spellCheck={false}
            placeholder="D:/AI/Models/my-model-Q4_K_M.gguf"
            className="border-none bg-theme-settings-input-bg text-white placeholder:text-theme-settings-input-placeholder text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
          />
          {window.atlasDesktop?.selectFile && (
            <button
              type="button"
              disabled={!canEditPaths}
              onClick={async () => {
                const selected = await window.atlasDesktop.selectFile("gguf-model");
                if (selected) setField("modelPath", selected);
              }}
              className="px-4 py-2 rounded-lg bg-theme-settings-input-bg text-theme-text-primary text-sm hover:bg-white/10 disabled:opacity-50"
            >
              Browse
            </button>
          )}
        </div>
        <p className="text-xs text-white/50">
          This must point to a GGUF file already stored on the same machine
          running the Atlas server.
        </p>
      </div>

      {!canEditPaths && (
        <p className="text-xs text-white/60 max-w-3xl">
          Only a local single-user instance or a multi-user administrator can
          view or change these machine paths. Ask the Atlas administrator to
          configure them.
        </p>
      )}

      <div className="flex flex-wrap gap-5">
        <div className="flex flex-col w-48 gap-y-2">
          <div className="flex items-center gap-x-1">
            <label className="text-white text-sm font-semibold">
              Context size
            </label>
            <Info
              size={16}
              className="text-theme-text-secondary"
              title="The llama.cpp context window in tokens. Start with 4096 for lower-memory systems."
            />
          </div>
          <input
            type="number"
            name="LlamaCppContextSize"
            min={512}
            max={131072}
            step={256}
            value={config.contextSize}
            onChange={(event) => setField("contextSize", event.target.value)}
            disabled={!canEditPaths}
            className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
          />
        </div>

        <div className="flex flex-col w-48 gap-y-2">
          <div className="flex items-center gap-x-1">
            <label className="text-white text-sm font-semibold">
              GPU layers
            </label>
            <Info
              size={16}
              className="text-theme-text-secondary"
              title="Number of model layers to offload to the GPU. Keep at 0 for CPU-only inference."
            />
          </div>
          <input
            type="number"
            name="LlamaCppGpuLayers"
            min={0}
            max={999}
            step={1}
            value={config.gpuLayers}
            onChange={(event) => setField("gpuLayers", event.target.value)}
            disabled={!canEditPaths}
            className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
          />
        </div>

        <div className="flex flex-col w-48 gap-y-2">
          <div className="flex items-center gap-x-1">
            <label className="text-white text-sm font-semibold">
              CPU threads
            </label>
            <Info
              size={16}
              className="text-theme-text-secondary"
              title="Leave blank to let Atlas choose a sensible number of CPU threads."
            />
          </div>
          <input
            type="number"
            name="LlamaCppThreads"
            min={1}
            max={256}
            step={1}
            value={config.threads}
            onChange={(event) => setField("threads", event.target.value)}
            disabled={!canEditPaths}
            placeholder="Automatic"
            className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none block w-full p-2.5 disabled:opacity-50"
          />
        </div>
      </div>

      <p className="text-xs text-white/55 max-w-3xl">
        The default is CPU-only with a 4096-token context. Increase GPU layers
        only when your llama.cpp build supports your graphics card and enough
        video memory is available.
      </p>
    </div>
  );
}
