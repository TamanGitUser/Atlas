const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { convertAudioBufferToWav } = require("../helpers");

const TRANSCRIPTION_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_TRANSCRIPT_OUTPUT = 128_000;
const MAX_ERROR_OUTPUT = 16_000;

class WhisperCppSTT {
  constructor() {
    this.executable = process.env.STT_WHISPER_CPP_EXECUTABLE;
    this.modelPath = process.env.STT_WHISPER_CPP_MODEL_PATH;
    this.language = String(process.env.STT_WHISPER_CPP_LANGUAGE || "auto").toLowerCase();

    if (!this.executable)
      throw new Error("Set the full path to whisper-cli in Atlas microphone settings.");
    if (!this.modelPath)
      throw new Error("Select an existing Whisper.cpp model file in Atlas microphone settings.");
    if (!/^(auto|[a-z]{2})$/.test(this.language))
      throw new Error("Whisper language must be auto or a two-letter language code.");
  }

  /**
   * Transcribes a browser recording with the user's existing whisper.cpp
   * executable and model. The model is referenced in place and is never copied.
   *
   * Atlas normalizes the recording, captures CLI output, and also reads the
   * optional .txt output file so different whisper.cpp builds are supported.
   * @param {Buffer} audioBuffer
   * @param {string} filename
   * @returns {Promise<string>}
   */
  async transcribe(audioBuffer, filename = "audio.webm") {
    if (!path.isAbsolute(this.executable) || !path.isAbsolute(this.modelPath))
      throw new Error("Whisper.cpp executable and model paths must be absolute paths.");

    const executable = path.normalize(this.executable);
    const modelPath = path.normalize(this.modelPath);

    const executableStat = await fs.stat(executable).catch(() => null);
    if (!executableStat?.isFile())
      throw new Error("Whisper.cpp executable was not found. Check its configured path.");
    const modelStat = await fs.stat(modelPath).catch(() => null);
    if (!modelStat?.isFile())
      throw new Error("Whisper.cpp model file was not found. Check its configured path.");

    const extension = path.extname(filename).toLowerCase() || ".webm";
    const supportedExtensions = new Set([
      ".webm",
      ".ogg",
      ".wav",
      ".mp3",
      ".m4a",
      ".mp4",
      ".flac",
    ]);
    if (!supportedExtensions.has(extension))
      throw new Error("Unsupported audio format for local Whisper.cpp transcription.");

    const wavBuffer = await convertAudioBufferToWav(audioBuffer, extension);
    const audioMetrics = getPcm16WaveMetrics(wavBuffer);
    if (!audioMetrics || audioMetrics.sampleCount === 0)
      throw new Error("FFmpeg did not produce a valid PCM WAV recording.");

    // A genuine low-level recording should not be misreported as a bad
    // microphone: keep its measured level in the diagnostic message.
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "atlas-whisper-"));
    const inputPath = path.join(workDir, "recording.wav");
    const outputBase = path.join(workDir, "transcript");
    const transcriptPath = `${outputBase}.txt`;

    try {
      await fs.writeFile(inputPath, wavBuffer);

      const commonArgs = [
        "-m",
        modelPath,
        "-f",
        inputPath,
        "-nt",
        "-np",
        "-ng",
        "-l",
        this.language,
        "-otxt",
        "-of",
        outputBase,
      ];

      // First pass: more tolerant of soft speech than whisper.cpp's default.
      let runResult = await runWhisper(executable, [
        ...commonArgs,
        "-nth",
        "0.8",
      ]);
      let transcript = await readTranscript(transcriptPath, runResult.stdout);

      // Retry only when the converted recording contains a real signal.
      // A higher no-speech threshold helps retain quiet words at the start
      // or end of a phrase without making silence produce random text.
      if (!transcript && audioMetrics.rms >= 0.0005) {
        await fs.rm(transcriptPath, { force: true }).catch(() => {});
        runResult = await runWhisper(executable, [
          ...commonArgs,
          "-nth",
          "0.95",
          "-tp",
          "0.2",
        ]);
        transcript = await readTranscript(transcriptPath, runResult.stdout);
      }

      if (!transcript) {
        const duration = audioMetrics.sampleCount / audioMetrics.sampleRate;
        const level = `RMS ${audioMetrics.rms.toFixed(5)}, peak ${audioMetrics.peak.toFixed(5)}`;
        const details =
          audioMetrics.peak < 0.002
            ? "The recording reaching Atlas is almost silent. Check the input device selected by Windows/Vivaldi and the microphone level."
            : "The recording contains audio, but this Whisper model did not decode words. Confirm the selected model is multilingual for the language being spoken.";
        throw new Error(
          `Whisper.cpp returned no words. Atlas received ${duration.toFixed(1)} seconds of audio (${level}); language setting: ${this.language}. ${details}${runResult.stderr ? ` Whisper.cpp details: ${runResult.stderr.slice(0, 1200)}` : ""}`
        );
      }

      return transcript;
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * Read PCM16 metrics from the WAV data chunk.
 * @param {Buffer} wavBuffer
 * @returns {{sampleCount:number,sampleRate:number,peak:number,rms:number}|null}
 */
function getPcm16WaveMetrics(wavBuffer) {
  if (
    !Buffer.isBuffer(wavBuffer) ||
    wavBuffer.length < 44 ||
    wavBuffer.toString("ascii", 0, 4) !== "RIFF" ||
    wavBuffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    return null;
  }

  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;

  for (let offset = 12; offset + 8 <= wavBuffer.length; ) {
    const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkId === "fmt " && chunkSize >= 16 && chunkStart + 16 <= wavBuffer.length) {
      const format = wavBuffer.readUInt16LE(chunkStart);
      bitsPerSample = wavBuffer.readUInt16LE(chunkStart + 14);
      sampleRate = wavBuffer.readUInt32LE(chunkStart + 4);
      if (format !== 1 || bitsPerSample !== 16) return null;
    }

    if (chunkId === "data") {
      dataStart = chunkStart;
      dataSize = Math.min(chunkSize, wavBuffer.length - chunkStart);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || !sampleRate || bitsPerSample !== 16) return null;

  const sampleCount = Math.floor(dataSize / 2);
  if (!sampleCount) return null;

  let sumSquares = 0;
  let peak = 0;
  for (let offset = dataStart; offset + 1 < dataStart + dataSize; offset += 2) {
    const sample = wavBuffer.readInt16LE(offset) / 32768;
    const magnitude = Math.abs(sample);
    peak = Math.max(peak, magnitude);
    sumSquares += sample * sample;
  }

  return {
    sampleCount,
    sampleRate,
    peak,
    rms: Math.sqrt(sumSquares / sampleCount),
  };
}

async function readTranscript(transcriptPath, stdout) {
  const fileTranscript = await fs.readFile(transcriptPath, "utf8").catch(() => "");
  const transcript = fileTranscript.trim() || String(stdout || "").trim();
  return transcript.replace(/^\uFEFF/, "").trim();
}

/**
 * Runs whisper-cli without a shell and captures result text and diagnostics.
 * @param {string} executable
 * @param {string[]} args
 * @returns {Promise<{stdout:string,stderr:string}>}
 */
function runWhisper(executable, args) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stdout = "";
    let stderr = "";

    const child = spawn(executable, args, {
      cwd: path.dirname(executable),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });

    const timer = setTimeout(() => {
      child.kill();
      finish(new Error("Whisper.cpp timed out after five minutes."));
    }, TRANSCRIPTION_TIMEOUT_MS);

    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
    }

    child.stdout.on("data", (chunk) => {
      if (stdout.length < MAX_TRANSCRIPT_OUTPUT) {
        stdout += chunk
          .toString()
          .slice(0, MAX_TRANSCRIPT_OUTPUT - stdout.length);
      }
    });

    child.stderr.on("data", (chunk) => {
      if (stderr.length < MAX_ERROR_OUTPUT)
        stderr += chunk.toString().slice(0, MAX_ERROR_OUTPUT - stderr.length);
    });

    child.once("error", (error) => {
      finish(new Error(`Could not start Whisper.cpp: ${error.message}`));
    });

    child.once("close", (code, signal) => {
      if (code === 0) return finish(null);
      const exitReason =
        code === null ? `signal ${signal || "unknown"}` : `code ${code}`;
      finish(
        new Error(
          `Whisper.cpp exited with ${exitReason}.${stderr ? ` ${stderr}` : ""}`
        )
      );
    });
  });
}

module.exports = { WhisperCppSTT, getPcm16WaveMetrics };
