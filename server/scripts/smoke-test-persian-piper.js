"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function validatePcm(profile, result, phonemeCount) {
  const audio = result?.audio;
  if (!Buffer.isBuffer(audio) || audio.length < 44 ||
      audio.toString("ascii", 0, 4) !== "RIFF" ||
      audio.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Persian voice " + profile.id + " did not produce a valid WAV file.");
  }

  const channels = audio.readUInt16LE(22);
  const sampleRate = audio.readUInt32LE(24);
  const bitsPerSample = audio.readUInt16LE(34);
  const declaredBytes = audio.readUInt32LE(40);
  const dataBytes = Math.min(declaredBytes, audio.length - 44);
  const bytesPerSample = bitsPerSample / 8;
  if (!channels || !sampleRate || bitsPerSample !== 16 || dataBytes <= 0) {
    throw new Error("Persian voice " + profile.id + " returned an invalid PCM format.");
  }

  const duration = dataBytes / (sampleRate * channels * bytesPerSample);
  if (!Number.isFinite(duration) || duration < 0.8) {
    throw new Error(
      "Persian voice " + profile.id + " rendered only " + duration.toFixed(2) +
      " seconds from " + phonemeCount + " phoneme symbols. This reproduces the short-breath failure."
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
      "Persian voice " + profile.id + " produced near-silent audio (peak=" +
      peak + ", RMS=" + rms.toFixed(1) + ")."
    );
  }

  return { duration, peak, rms };
}

async function main() {
  const espeakRoot = path.resolve(__dirname, "../bin/espeak-ng-runtime");
  const espeakBinary = path.join(espeakRoot, "espeak-ng.exe");
  const espeakData = path.join(espeakRoot, "espeak-ng-data");

  if (!fs.existsSync(espeakBinary)) {
    throw new Error("Bundled eSpeak NG executable is missing: " + espeakBinary);
  }
  if (!fs.existsSync(path.join(espeakData, "phontab"))) {
    throw new Error("Bundled eSpeak NG language data is missing (phontab not found).");
  }

  process.env.ESPEAK_DATA_PATH = espeakData;
  process.env.PIPER_ESPEAK_BRIDGE = "0";

  const { PiperNativeTTS } = require("pipertts");
  const voices = [
    {
      id: "ganji",
      model: "hub:ganji-persian-ir-medium",
      sample: "سلام، به اطلس خوش آمدید. امیدوارم روز خوبی داشته باشید.",
    },
    {
      id: "ganji_adabi",
      model: "hub:ganji-adabi-persian-ir-medium",
      sample: "به نام آن‌که جان را فکرت آموخت.",
    },
  ];

  const modelsDir = path.join(os.tmpdir(), "atlas-piper-persian-smoke-models");
  const nativeDataDir = path.join(os.tmpdir(), "atlas-piper-persian-smoke-data");

  for (const profile of voices) {
    const engine = await PiperNativeTTS.load({
      model: profile.model,
      modelsDir,
      nativeDataDir,
      espeakBinary,
      numThreads: Math.max(1, Math.min(4, os.cpus().length || 1)),
      executionProviders: ["cpu"],
      cacheOptimizedModel: false,
    });

    const groups = await engine.phonemize(profile.sample);
    const phonemeCount = groups.reduce((total, group) => total + group.length, 0);
    if (phonemeCount < 12) {
      throw new Error(
        "Persian voice " + profile.id + " generated only " + phonemeCount +
        " phoneme symbols. UTF-8 Persian phonemization is not working."
      );
    }

    const result = await engine.synthesize(profile.sample, { outputFormat: "wav" });
    const metrics = validatePcm(profile, result, phonemeCount);
    console.log(
      "[Atlas Persian Piper smoke test] " + profile.id + ": " +
      metrics.duration.toFixed(2) + "s, " + phonemeCount +
      " phoneme symbols, peak=" + metrics.peak + ", RMS=" + metrics.rms.toFixed(1)
    );
  }
}

main().catch((error) => {
  console.error("[Atlas Persian Piper smoke test] FAILED:", error);
  process.exitCode = 1;
});
