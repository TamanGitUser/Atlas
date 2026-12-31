import System from "@/models/system";
import { useCallback, useEffect, useState } from "react";

// Providers which cannot use this feature for workspace<>model selection
export const DISABLED_PROVIDERS = ["azure", "textgenwebui"];
const PROVIDER_DEFAULT_MODELS = {
  openai: [],
  gemini: [],
  anthropic: [],
  azure: [],
  lmstudio: [],
  localai: [],
  ollama: [],
  togetherai: [],
  fireworksai: [],
  "nvidia-nim": [],
  groq: [],
  cohere: [
    "command-r",
    "command-r-plus",
    "command",
    "command-light",
    "command-nightly",
    "command-light-nightly",
  ],
  textgenwebui: [],
  "generic-openai": [],
  bedrock: [],
  vertex: [],
  xai: ["grok-beta"],
};

// For providers with large model lists (e.g. togetherAi) - we subgroup the options
// by their creator organization (eg: Meta, Mistral, etc)
function groupModels(models) {
  return models.reduce((acc, model) => {
    acc[model.organization] = acc[model.organization] || [];
    acc[model.organization].push(model);
    return acc;
  }, {});
}

const groupedProviders = [
  "togetherai",
  "fireworksai",
  "openai",
  "novita",
  "openrouter",
  "ppio",
  "sambanova",
];

export default function useGetProviderModels(provider = null) {
  const [defaultModels, setDefaultModels] = useState([]);
  const [customModels, setCustomModels] = useState([]);
  const [loading, setLoading] = useState(Boolean(provider));
  const [error, setError] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const downloadedModels = [];

  if (Array.isArray(customModels)) {
    downloadedModels.push(...customModels.filter((model) => model?.downloaded));
  } else {
    // Break out downloaded models from the creator map
    downloadedModels.push(
      ...Object.values(customModels)
        .flat()
        .filter((model) => model?.downloaded)
    );
  }

  const refresh = useCallback(() => {
    setRefreshVersion((current) => current + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchProviderModels() {
      if (!provider) {
        setDefaultModels([]);
        setCustomModels([]);
        setError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const result = await System.customModels(provider);
        if (!active) return;

        const models = Array.isArray(result?.models) ? result.models : [];
        if (result?.error) setError(result.error);

        if (
          Object.prototype.hasOwnProperty.call(
            PROVIDER_DEFAULT_MODELS,
            provider
          ) &&
          !groupedProviders.includes(provider)
        ) {
          setDefaultModels(PROVIDER_DEFAULT_MODELS[provider]);
        } else {
          setDefaultModels([]);
        }

        groupedProviders.includes(provider)
          ? setCustomModels(groupModels(models))
          : setCustomModels(models);
      } catch (requestError) {
        if (!active) return;
        setDefaultModels([]);
        setCustomModels([]);
        setError(requestError?.message || "Could not load provider models.");
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchProviderModels();
    return () => {
      active = false;
    };
  }, [provider, refreshVersion]);

  return {
    defaultModels,
    customModels,
    loading,
    downloadedModels,
    error,
    refresh,
  };
}
