const fs = require("fs");
const path = require("path");

const VOICES = Object.freeze({
  ganji_adabi: {
    id: "ganji_adabi",
    label: "Genji Adabi — Persian poetry",
    model: "hub:ganji-adabi-persian-ir-medium",
    speedEnv: "TTS_PIPER_SPEED_GANJI_ADABI",
    defaultSpeed: 1.0,
    sample: "به نام آن‌که جان را فکرت آموخت.",
  },
  ganji: {
    id: "ganji",
    label: "Genji — regular Persian",
    model: "hub:ganji-persian-ir-medium",
    speedEnv: "TTS_PIPER_SPEED_GANJI",
    defaultSpeed: 1.05,
    sample: "سلام، به اطلس خوش آمدید. امیدوارم روز خوبی داشته باشید.",
  },
  oe_australian: {
    id: "oe_australian",
    label: "OE Australian",
    modelUrl:
      "https://huggingface.co/openensemble/piper-voices/resolve/main/en/en_AU/OE_custom/medium/en_AU-OE_custom-medium.onnx",
    speedEnv: "TTS_PIPER_SPEED_OE_AUSTRALIAN",
    defaultSpeed: 1.6,
    sample: "Hello, how are you going today? Welcome to Atlas.",
  },
  ryan: {
    id: "ryan",
    label: "Ryan — US English",
    model: "hub:ryan-english-us-high",
    speedEnv: "TTS_PIPER_SPEED_RYAN",
    defaultSpeed: 1.0,
    sample: "Hello, welcome to Atlas. How can I help you today?",
  },
});

const engines = new Map();
const pendingEngines = new Map();
let packageApi = null;
let packageApiPromise = null;

function storageRoot() {
  return process.env.STORAGE_DIR
    ? path.resolve(process.env.STORAGE_DIR)
    : path.resolve(__dirname, "../../../storage");
}

function modelDirectory() {
  return path.join(storageRoot(), "piperhub-models");
}

function nativeDataDirectory() {
  return path.join(storageRoot(), "piperhub-data");
}

function manifestPath() {
  return path.join(storageRoot(), "piperhub-voices.json");
}

function parseSpeed(profile) {
  const raw = Number(process.env[profile.speedEnv]);
  const value = Number.isFinite(raw) ? raw : profile.defaultSpeed;
  return Math.min(2.0, Math.max(0.5, value));
}

function selectedVoice(setting, allowed, fallback) {
  const value = String(process.env[setting] || fallback).trim().toLowerCase();
  return allowed.includes(value) ? value : fallback;
}

function assertUsableSpeech(profile, result) {
  const audio = Buffer.isBuffer(result?.audio)
    ? result.audio
    : Buffer.from(result?.audio || []);

  if (
    audio.length < 44 ||
    audio.toString("ascii", 0, 4) !== "RIFF" ||
    audio.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("Piper did not return a valid WAV file for " + profile.label + ".");
  }

  const channels = audio.readUInt16LE(22);
  const sampleRate = audio.readUInt32LE(24);
  const bitsPerSample = audio.readUInt16LE(34);
  const declaredBytes = audio.readUInt32LE(40);
  const dataBytes = Math.min(declaredBytes, audio.length - 44);
  const bytesPerSample = bitsPerSample / 8;

  if (!channels || !sampleRate || bitsPerSample !== 16 || dataBytes <= 0) {
    throw new Error("Piper returned an invalid PCM format for " + profile.label + ".");
  }

  const duration = dataBytes / (sampleRate * channels * bytesPerSample);
  if (!Number.isFinite(duration) || duration < 0.8) {
    throw new Error(
      "Piper generated only " + duration.toFixed(2) + " seconds for " +
      profile.label + ". The Persian text is not being phonemized correctly. " +
      "Atlas now sends Persian text to eSpeak NG as UTF-8; verify that the installed build includes this fix."
    );
  }

  let peak = 0;
  let squareTotal = 0;
  let sampleCount = 0;
  const end = 44 + dataBytes;
  for (let offset = 44; offset + 1 < end; offset += 2) {
    const sample = audio.readInt16LE(offset);
    peak = Math.max(peak, Math.abs(sample));
    squareTotal += sample * sample;
    sampleCount++;
  }

  const rms = sampleCount ? Math.sqrt(squareTotal / sampleCount) : 0;
  if (peak < 100 || rms < 10) {
    throw new Error(
      "Piper generated near-silent audio for " + profile.label +
      " (peak=" + peak + ", RMS=" + rms.toFixed(1) + ")."
    );
  }

  return audio;
}

function getEspeakConfiguration() {
  const root = path.resolve(__dirname, "../../../bin/espeak-ng-runtime");
  const bundledExe = path.join(root, "espeak-ng.exe");
  const dataPath = path.join(root, "espeak-ng-data");

  // Piper's Windows runtime uses the eSpeak NG command-line fallback. The
  // desktop installer supplies this binary and its data directory locally.
  if (fs.existsSync(bundledExe)) {
    if (fs.existsSync(dataPath)) process.env.ESPEAK_DATA_PATH = dataPath;
    process.env.PIPER_ESPEAK_BRIDGE = "0";
    return bundledExe;
  }

  // Development machines may provide their own eSpeak NG installation.
  const candidates = [
    process.env.ESPEAK_NG_EXECUTABLE,
    process.env.ProgramFiles &&
      path.join(process.env.ProgramFiles, "eSpeak NG", "espeak-ng.exe"),
    process.env["ProgramFiles(x86)"] &&
      path.join(process.env["ProgramFiles(x86)"], "eSpeak NG", "espeak-ng.exe"),
  ].filter(Boolean);
  const executable = candidates.find((candidate) => fs.existsSync(candidate));
  if (executable) {
    const candidateData = path.join(path.dirname(executable), "espeak-ng-data");
    if (fs.existsSync(candidateData)) process.env.ESPEAK_DATA_PATH = candidateData;
    process.env.PIPER_ESPEAK_BRIDGE = "0";
    return executable;
  }

  // PATH fallback is useful for a developer-installed eSpeak NG.
  process.env.PIPER_ESPEAK_BRIDGE = "0";
  return "espeak-ng";
}

async function loadPackageApi() {
  if (packageApi) return packageApi;
  if (!packageApiPromise) {
    packageApiPromise = Promise.resolve().then(() => {
      const api = require("pipertts");
      if (!api?.PiperNativeTTS?.load)
        throw new Error("The installed pipertts package does not expose PiperNativeTTS.");
      packageApi = api;
      return api;
    });
  }
  return packageApiPromise;
}

async function readManifest() {
  try {
    return JSON.parse(await fs.promises.readFile(manifestPath(), "utf8"));
  } catch {
    return {};
  }
}

async function writeManifest(manifest) {
  const destination = manifestPath();
  await fs.promises.mkdir(path.dirname(destination), { recursive: true });
  const temporary = destination + ".tmp";
  await fs.promises.writeFile(temporary, JSON.stringify(manifest, null, 2), "utf8");
  await fs.promises.rename(temporary, destination);
}

function voiceProfile(voiceId) {
  const profile = VOICES[String(voiceId || "").toLowerCase()];
  if (!profile) throw new Error("Unknown local Piper voice selection.");
  return profile;
}

async function loadEngine(voiceId, { allowDownload = false } = {}) {
  const profile = voiceProfile(voiceId);
  if (engines.has(profile.id)) return engines.get(profile.id);
  if (pendingEngines.has(profile.id)) return pendingEngines.get(profile.id);

  const loading = (async () => {
    const { PiperNativeTTS } = await loadPackageApi();
    await Promise.all([
      fs.promises.mkdir(modelDirectory(), { recursive: true }),
      fs.promises.mkdir(nativeDataDirectory(), { recursive: true }),
    ]);

    const manifest = await readManifest();
    const savedPath = manifest[profile.id]?.modelPath;
    const savedConfigPath = savedPath ? savedPath + ".json" : null;
    const savedModelIsUsable =
      !!savedPath &&
      fs.existsSync(savedPath) &&
      !!savedConfigPath &&
      fs.existsSync(savedConfigPath);

    if (!savedModelIsUsable && !allowDownload) {
      throw new Error(
        `The local ${profile.label} voice is not installed. Open Settings → Audio → Atlas Voice and select “Install / repair all four voices” while connected to the internet.`
      );
    }

    const commonOptions = {
      modelsDir: modelDirectory(),
      nativeDataDir: nativeDataDirectory(),
      numThreads: Math.max(1, Math.min(4, Number(process.env.TTS_PIPER_THREADS) || 4)),
      executionProviders: ["cpu"],
      espeakBinary: getEspeakConfiguration(),
      cacheOptimizedModel: true,
    };

    const options = savedModelIsUsable
      ? {
          ...commonOptions,
          modelPath: savedPath,
          configPath: savedConfigPath,
        }
      : {
          ...commonOptions,
          ...(profile.model ? { model: profile.model } : {}),
          ...(profile.modelUrl ? { modelUrl: profile.modelUrl } : {}),
        };

    const engine = await PiperNativeTTS.load(options);
    const resolvedModelPath = engine.getModelPath?.();
    if (!resolvedModelPath || !fs.existsSync(resolvedModelPath)) {
      throw new Error(`Piper did not resolve a local model file for ${profile.label}.`);
    }
    const resolvedConfigPath = resolvedModelPath + ".json";
    if (!fs.existsSync(resolvedConfigPath)) {
      throw new Error(`Piper model configuration is missing for ${profile.label}.`);
    }

    manifest[profile.id] = {
      modelPath: resolvedModelPath,
      configPath: resolvedConfigPath,
      model: profile.model || profile.modelUrl,
      installedAt: new Date().toISOString(),
    };
    await writeManifest(manifest);
    engines.set(profile.id, engine);
    return engine;
  })();

  pendingEngines.set(profile.id, loading);
  try {
    return await loading;
  } finally {
    pendingEngines.delete(profile.id);
  }
}

class PiperHubTTS {
  constructor() {
    this.persianVoice = selectedVoice(
      "TTS_PIPER_PERSIAN_VOICE_MODEL",
      ["ganji", "ganji_adabi"],
      "ganji"
    );
    this.englishVoice = selectedVoice(
      "TTS_PIPER_ENGLISH_VOICE_MODEL",
      ["oe_australian", "ryan"],
      "ryan"
    );
  }

  get cacheKey() {
    const speeds = Object.values(VOICES)
      .map((profile) => `${profile.id}=${parseSpeed(profile)}`)
      .join(",");
    return `piperhub:${this.persianVoice}:${this.englishVoice}:${speeds}`;
  }

  voiceForText(text) {
    return /[\u0600-\u06ff]/.test(String(text || ""))
      ? this.persianVoice
      : this.englishVoice;
  }

  async ttsBuffer(textInput) {
    const text = String(textInput || "").trim();
    if (!text) throw new Error("There is no text to speak.");
    const profileId = this.voiceForText(text);
    const profile = voiceProfile(profileId);
    const engine = await loadEngine(profileId);
    const result = await engine.synthesize(text, {
      outputFormat: "wav",
      lengthScale: parseSpeed(profile),
    });
    return assertUsableSpeech(profile, result);
  }

  static async installAllVoices() {
    const installed = [];
    for (const profile of Object.values(VOICES)) {
      const engine = await loadEngine(profile.id, { allowDownload: true });
      // Warm each voice during installation. This also primes eSpeak and any
      // language-specific phonemizer data so normal playback works offline.
      const sample = await engine.synthesize(profile.sample, {
        outputFormat: "wav",
        lengthScale: parseSpeed(profile),
      });
      assertUsableSpeech(profile, sample);
      installed.push({
        id: profile.id,
        label: profile.label,
        modelPath: engine.getModelPath(),
      });
    }
    return installed;
  }

  static async preview(voiceId) {
    const profile = voiceProfile(voiceId);
    const engine = await loadEngine(profile.id);
    const result = await engine.synthesize(profile.sample, {
      outputFormat: "wav",
      lengthScale: parseSpeed(profile),
    });
    return assertUsableSpeech(profile, result);
  }
}

module.exports = { PiperHubTTS, VOICES };
