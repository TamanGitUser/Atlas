import { useCallback, useEffect, useMemo, useState } from "react";
import { CaretDown, ArrowsClockwise } from "@phosphor-icons/react";
import useGetProviderModels, { DISABLED_PROVIDERS } from "@/hooks/useGetProvidersModels";
import Workspace from "@/models/workspace";
import System from "@/models/system";
import showToast from "@/utils/toast";
import { SAVE_LLM_SELECTOR_EVENT } from "../LLMSelector/action";

const ROUTER_PROVIDER = "anythingllm-router";

/**
 * Compact voice-response model selector. It uses the active workspace provider
 * (or the globally configured provider) and the same model discovery API as
 * the main workspace model picker. Speech is transcribed to text before it
 * reaches this model, so it does not need native audio-input capability.
 */
export default function VoiceModelPicker({ workspace }) {
  const slug = workspace?.slug;
  const [provider, setProvider] = useState(null);
  const [selectedModel, setSelectedModel] = useState("");
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [saving, setSaving] = useState(false);
  const {
    defaultModels,
    customModels,
    loading,
    error: modelLoadError,
    refresh: refreshModels,
  } = useGetProviderModels(provider);

  const loadSelection = useCallback(async () => {
    if (!slug) {
      setLoadingSettings(false);
      return;
    }
    setLoadingSettings(true);
    try {
      const [currentWorkspace, settings] = await Promise.all([
        Workspace.bySlug(slug),
        System.keys(),
      ]);
      const currentProvider =
        currentWorkspace?.chatProvider || settings?.LLMProvider || null;
      const currentModel =
        currentWorkspace?.chatModel || settings?.LLMModel || "";
      setProvider(currentProvider);
      setSelectedModel(currentModel);
    } catch (error) {
      console.error("Could not load voice model selection:", error);
    } finally {
      setLoadingSettings(false);
    }
  }, [slug]);

  useEffect(() => {
    loadSelection();
    window.addEventListener(SAVE_LLM_SELECTOR_EVENT, loadSelection);
    return () => window.removeEventListener(SAVE_LLM_SELECTOR_EVENT, loadSelection);
  }, [loadSelection]);

  const options = useMemo(() => {
    const models = [
      ...defaultModels.map((id) => ({ id, name: id })),
      ...(Array.isArray(customModels)
        ? customModels
        : Object.values(customModels || {}).flat()
      ),
    ];
    const unique = new Map();
    for (const model of models) {
      if (!model?.id) continue;
      unique.set(model.id, { id: model.id, name: model.name || model.id });
    }
    return Array.from(unique.values());
  }, [defaultModels, customModels]);

  const selectedModelIsMissing =
    provider === "ollama" &&
    !!selectedModel &&
    !loading &&
    !modelLoadError &&
    !options.some((model) => model.id === selectedModel);
  const statusMessage = modelLoadError
    ? `Could not fetch models from ${provider}: ${modelLoadError}`
    : selectedModelIsMissing
      ? `The selected model ${selectedModel} is not listed by Ollama. Check that it is installed and refresh the list.`
      : "";

  async function changeModel(event) {
    const model = event.target.value;
    if (!model || !slug || model === selectedModel) return;
    setSaving(true);
    const previous = selectedModel;
    setSelectedModel(model);
    try {
      const result = await Workspace.update(slug, { chatModel: model });
      if (result?.message) throw new Error(result.message);
      window.dispatchEvent(new Event("atlas:voice-model-changed"));
    } catch (error) {
      setSelectedModel(previous);
      showToast(error.message || "Could not change the response model.", "error", { clear: true });
    } finally {
      setSaving(false);
    }
  }

  if (!slug || loadingSettings || !provider || provider === ROUTER_PROVIDER ||
      DISABLED_PROVIDERS.includes(provider)) return null;

  return (
    <div
      className="relative flex items-center gap-x-1"
      title={statusMessage || "Choose the AI model for voice-transcribed text. Atlas handles speech recognition and speech playback separately."}
    >
      <select
        aria-label="Voice response model"
        value={selectedModel}
        onChange={changeModel}
        disabled={loading || saving || options.length === 0}
        className="appearance-none max-w-[170px] sm:max-w-[220px] h-8 rounded-full border border-zinc-700 light:border-slate-300 bg-zinc-800 light:bg-white text-[11px] sm:text-xs text-zinc-200 light:text-slate-700 pl-3 pr-7 outline-none cursor-pointer disabled:opacity-50"
      >
        {loading ? <option value={selectedModel}>Loading models…</option> : null}
        {!loading && options.length === 0 ? (
          <option value="">
            {modelLoadError ? "Could not load models" : "No models found"}
          </option>
        ) : null}
        {selectedModel && !options.some((model) => model.id === selectedModel) && (
          <option value={selectedModel} key={selectedModel}>
            {selectedModel}{selectedModelIsMissing ? " (not found)" : ""}
          </option>
        )}
        {options.map((model) => (
          <option key={model.id} value={model.id}>{model.name}</option>
        ))}
      </select>
      <CaretDown size={12} className="absolute right-7 pointer-events-none text-zinc-400" />
      <button
        type="button"
        aria-label="Refresh available response models"
        title="Refresh models from the selected provider"
        disabled={loading || saving}
        onClick={refreshModels}
        className="h-8 w-7 flex items-center justify-center rounded-full border-none bg-transparent text-zinc-400 hover:text-white light:hover:text-slate-900 disabled:opacity-40"
      >
        <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
      </button>
    </div>
  );
}
