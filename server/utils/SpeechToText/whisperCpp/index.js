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

    if (!this.executable)
      throw new Error("Set the full path to whisper-cli in Atlas microphone settings.");
    if (!this.modelPath)
      throw new Error("Select an existing Whisper.cpp model file in Atlas microphone settings.");
  }

  /**
   * Transcribes a browser recording with the user's existing whisper.cpp
   * executable and model. The model is referenced in place and is never copied.
   * The recognized text is captured from whisper-cli stdout, avoiding
   * version-dependent output-file naming and temporary transcript files.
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

    // Normalize browser audio to the 16 kHz mono WAV format Whisper expects.
    const wavBuffer = await convertAudioBufferToWav(audioBuffer, extension);
    if (!wavBuffer?.length)
      throw new Error("FFmpeg produced an empty WAV recording. Check the microphone input.");

    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "atlas-whisper-"));
    const inputPath = path.join(workDir, "recording.wav");

    try {
      await fs.writeFile(inputPath, wavBuffer);

      const args = [
        "-m",
        modelPath,
        "-f",
        inputPath,
        "-nt",
        "-np",
        "-ng",
        "-l",
        "auto",
      ];

      const transcript = await runWhisper(executable, args);
      if (!transcript)
        throw new Error(
          "Whisper.cpp did not recognize any speech in the recording. Check that the microphone captured audible speech and that the selected model supports the spoken language."
        );

      return transcript;
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * Runs whisper-cli without a shell and captures its result-only stdout.
 * This works with current whisper.cpp builds without relying on -otxt/-of
 * creating a transcript file at a path that may differ between versions.
 * @param {string} executable
 * @param {string[]} args
 * @returns {Promise<string>}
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
      else resolve(stdout.trim());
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
          `Whisper.cpp exited with ${exitReason}.${stderr ? ` ${stderr.trim()}` : ""}`
        )
      );
    });
  });
}

module.exports = { WhisperCppSTT };
