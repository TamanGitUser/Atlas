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
 * the main workspace model picker.
 */
export default function VoiceModelPicker({ workspace }) {
  const slug = workspace?.slug;
  const [provider, setProvider] = useState(null);
  const [selectedModel, setSelectedModel] = useState("");
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [saving, setSaving] = useState(false);
  const { defaultModels, customModels, loading, downloadedModels } =
    useGetProviderModels(provider);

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
    <div className="relative flex items-center" title="Choose the AI model that replies to your voice-transcribed messages">
      <select
        aria-label="Voice response model"
        value={selectedModel}
        onChange={changeModel}
        disabled={loading || saving || options.length === 0}
        className="appearance-none max-w-[170px] sm:max-w-[220px] h-8 rounded-full border border-zinc-700 light:border-slate-300 bg-zinc-800 light:bg-white text-[11px] sm:text-xs text-zinc-200 light:text-slate-700 pl-3 pr-7 outline-none cursor-pointer disabled:opacity-50"
      >
        {loading ? <option value={selectedModel}>Loading models…</option> : null}
        {!loading && options.length === 0 ? <option value="">No models found</option> : null}
        {selectedModel && !options.some((model) => model.id === selectedModel) && (\n          <option value={selectedModel} key={selectedModel}>{selectedModel}</option>\n        )}\n        {options.map((model) => (
          <option key={model.id} value={model.id}>{model.name}</option>
        ))}
      </select>
      <CaretDown size={12} className="absolute right-2 pointer-events-none text-zinc-400" />
      {saving && <ArrowsClockwise size={12} className="absolute -right-4 animate-spin text-zinc-400" />}
    </div>
  );
}
