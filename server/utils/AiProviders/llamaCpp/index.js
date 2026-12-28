const { GenericOpenAiLLM } = require("../genericOpenAi");
const { llamaCppRuntime } = require("./runtime");

class LlamaCppLLM extends GenericOpenAiLLM {
  constructor(embedder = null, modelPreference = null) {
    const config = llamaCppRuntime.config();
    const baseURL = llamaCppRuntime.endpoint(config.port);
    const modelAlias =
      modelPreference || process.env.LLAMA_CPP_MODEL_ALIAS || config.alias;

    // Reuse the existing OpenAI-compatible provider implementation while
    // keeping its generic-provider environment untouched after construction.
    const previous = {
      basePath: process.env.GENERIC_OPEN_AI_BASE_PATH,
      modelPref: process.env.GENERIC_OPEN_AI_MODEL_PREF,
      apiKey: process.env.GENERIC_OPEN_AI_API_KEY,
      customHeaders: process.env.GENERIC_OPEN_AI_CUSTOM_HEADERS,
    };
    process.env.GENERIC_OPEN_AI_BASE_PATH = baseURL;
    process.env.GENERIC_OPEN_AI_MODEL_PREF = modelAlias;
    // The OpenAI SDK requires a key, but llama-server does not validate it
    // unless its optional API-key protection is enabled.
    process.env.GENERIC_OPEN_AI_API_KEY = "atlas-local";
    delete process.env.GENERIC_OPEN_AI_CUSTOM_HEADERS;
    try {
      super(embedder, modelAlias);
    } finally {
      if (previous.basePath === undefined)
        delete process.env.GENERIC_OPEN_AI_BASE_PATH;
      else process.env.GENERIC_OPEN_AI_BASE_PATH = previous.basePath;
      if (previous.modelPref === undefined)
        delete process.env.GENERIC_OPEN_AI_MODEL_PREF;
      else process.env.GENERIC_OPEN_AI_MODEL_PREF = previous.modelPref;
      if (previous.apiKey === undefined)
        delete process.env.GENERIC_OPEN_AI_API_KEY;
      else process.env.GENERIC_OPEN_AI_API_KEY = previous.apiKey;
      if (previous.customHeaders === undefined)
        delete process.env.GENERIC_OPEN_AI_CUSTOM_HEADERS;
      else process.env.GENERIC_OPEN_AI_CUSTOM_HEADERS = previous.customHeaders;
    }

    this.className = "LlamaCppLLM";
    this.llamaCppRuntime = llamaCppRuntime;
  }

  promptWindowLimit() {
    return Number(process.env.LLAMA_CPP_CONTEXT_SIZE || 4096);
  }

  async getChatCompletion(...args) {
    await this.llamaCppRuntime.ensureStarted();
    return super.getChatCompletion(...args);
  }

  async streamGetChatCompletion(...args) {
    await this.llamaCppRuntime.ensureStarted();
    return super.streamGetChatCompletion(...args);
  }

  async getModelCapabilities(...args) {
    await this.llamaCppRuntime.ensureStarted();
    return super.getModelCapabilities(...args);
  }
}

module.exports = { LlamaCppLLM };
