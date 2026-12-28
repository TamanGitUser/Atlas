const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const DEFAULT_PORT = 9931;
const DEFAULT_CONTEXT = 4096;
const DEFAULT_GPU_LAYERS = 0;
const START_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_INTERVAL_MS = 750;
const MAX_LOG_LENGTH = 16_000;

/**
 * Starts the user's own llama-server against an existing GGUF path.
 * Model weights are read in place. Atlas does not copy, move, or download them.
 */
class LlamaCppRuntime {
  constructor() {
    this.child = null;
    this.signature = null;
    this.startPromise = null;
    this.logs = "";
    process.once("exit", () => {
      try {
        this.child?.kill();
      } catch {}
    });
  }

  config() {
    const executable = String(process.env.LLAMA_CPP_EXECUTABLE || "").trim();
    const modelPath = String(process.env.LLAMA_CPP_MODEL_PATH || "").trim();
    if (!executable)
      throw new Error("Set the full path to llama-server.exe in Atlas model settings.");
    if (!modelPath)
      throw new Error("Select an existing .gguf file in Atlas model settings.");
    if (!path.isAbsolute(executable) || !path.isAbsolute(modelPath))
      throw new Error("llama-server and GGUF paths must be absolute paths.");

    const contextSize = Number(process.env.LLAMA_CPP_CONTEXT_SIZE || DEFAULT_CONTEXT);
    const gpuLayers = Number(process.env.LLAMA_CPP_GPU_LAYERS ?? DEFAULT_GPU_LAYERS);
    const threads = Number(process.env.LLAMA_CPP_THREADS || Math.min(os.cpus().length || 4, 8));
    const port = Number(process.env.LLAMA_CPP_PORT || DEFAULT_PORT);
    const alias = String(process.env.LLAMA_CPP_MODEL_ALIAS || "atlas-gguf");

    if (!Number.isInteger(contextSize) || contextSize < 512 || contextSize > 131072)
      throw new Error("llama.cpp context size must be a whole number between 512 and 131072.");
    if (!Number.isInteger(gpuLayers) || gpuLayers < 0 || gpuLayers > 999)
      throw new Error("llama.cpp GPU layers must be a whole number from 0 to 999.");
    if (!Number.isInteger(threads) || threads < 1 || threads > 256)
      throw new Error("llama.cpp thread count must be a whole number from 1 to 256.");
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error("llama.cpp port must be a whole number from 1 to 65535.");
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(alias))
      throw new Error("llama.cpp model alias may contain only letters, numbers, dots, underscores, and hyphens.");

    return {
      executable: path.normalize(executable),
      modelPath: path.normalize(modelPath),
      contextSize,
      gpuLayers,
      threads,
      port,
      alias,
    };
  }

  async ensureStarted() {
    const config = this.config();
    const signature = JSON.stringify(config);
    if (this.startPromise && this.signature === signature)
      return this.startPromise;

    if (this.child && this.signature === signature && this.child.exitCode === null) {
      if (await this.isReady(config.port)) return this.endpoint(config.port);
    }

    await this.stop();
    this.signature = signature;
    this.logs = "";
    this.startPromise = this.start(config);
    try {
      return await this.startPromise;
    } catch (error) {
      this.startPromise = null;
      this.signature = null;
      throw error;
    }
  }

  endpoint(port) {
    return `http://127.0.0.1:${port}/v1`;
  }

  async start(config) {
    const executableStat = await fs.stat(config.executable).catch(() => null);
    if (!executableStat?.isFile())
      throw new Error("llama-server executable was not found. Check the configured path.");

    const modelStat = await fs.stat(config.modelPath).catch(() => null);
    if (!modelStat?.isFile() || path.extname(config.modelPath).toLowerCase() !== ".gguf")
      throw new Error("The selected GGUF model file was not found or does not end in .gguf.");

    const args = [
      "--model", config.modelPath,
      "--host", "127.0.0.1",
      "--port", String(config.port),
      "--alias", config.alias,
      "--ctx-size", String(config.contextSize),
      "--n-gpu-layers", String(config.gpuLayers),
      "--threads", String(config.threads),
      "--no-webui",
      "--cors-origins", "localhost",
    ];

    const child = spawn(config.executable, args, {
      cwd: path.dirname(config.executable),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });
    this.child = child;

    const appendLog = (chunk) => {
      const value = chunk.toString();
      this.logs = (this.logs + value).slice(-MAX_LOG_LENGTH);
    };
    child.stdout.on("data", appendLog);
    child.stderr.on("data", appendLog);

    let spawnError = null;
    child.once("error", (error) => {
      spawnError = error;
    });
    child.once("exit", () => {
      if (this.child === child) {
        this.child = null;
        this.startPromise = null;
        this.signature = null;
      }
    });

    const startedAt = Date.now();
    while (Date.now() - startedAt < START_TIMEOUT_MS) {
      if (spawnError)
        throw new Error(`Could not start llama-server: ${spawnError.message}`);
      if (child.exitCode !== null) {
        throw new Error(
          `llama-server exited with code ${child.exitCode}.${this.logs ? ` ${this.logs.trim()}` : ""}`
        );
      }
      if (await this.isReady(config.port)) return this.endpoint(config.port);
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }

    child.kill();
    throw new Error(
      `llama-server did not become ready within ten minutes.${this.logs ? ` ${this.logs.trim()}` : ""}`
    );
  }

  async isReady(port) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/v1/models`, {
        signal: AbortSignal.timeout(2000),
        cache: "no-store",
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async stop() {
    const child = this.child;
    if (!child) {
      this.startPromise = null;
      this.signature = null;
      return;
    }
    this.child = null;
    this.startPromise = null;
    this.signature = null;
    if (child.exitCode !== null) return;

    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        resolve();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        child.kill();
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}

const llamaCppRuntime = new LlamaCppRuntime();

module.exports = { LlamaCppRuntime, llamaCppRuntime };
