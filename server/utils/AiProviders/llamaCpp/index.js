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
    const previousBasePath = process.env.GENERIC_OPEN_AI_BASE_PATH;
    const previousModelPref = process.env.GENERIC_OPEN_AI_MODEL_PREF;
    process.env.GENERIC_OPEN_AI_BASE_PATH = baseURL;
    process.env.GENERIC_OPEN_AI_MODEL_PREF = modelAlias;
    try {
      super(embedder, modelAlias);
    } finally {
      if (previousBasePath === undefined)
        delete process.env.GENERIC_OPEN_AI_BASE_PATH;
      else process.env.GENERIC_OPEN_AI_BASE_PATH = previousBasePath;
      if (previousModelPref === undefined)
        delete process.env.GENERIC_OPEN_AI_MODEL_PREF;
      else process.env.GENERIC_OPEN_AI_MODEL_PREF = previousModelPref;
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
