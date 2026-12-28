const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { convertAudioBufferToWav } = require("../helpers");

const TRANSCRIPTION_TIMEOUT_MS = 5 * 60 * 1000;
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

    // Normalize even WAV files to the 16 kHz mono format expected by Whisper.
    const wavBuffer = await convertAudioBufferToWav(audioBuffer, extension);

    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "atlas-whisper-"));
    const inputPath = path.join(workDir, "recording.wav");
    const outputBase = path.join(workDir, "transcript");

    try {
      await fs.writeFile(inputPath, wavBuffer);
      const args = [
        "-ng",
        "-m",
        modelPath,
        "-f",
        inputPath,
        "-nt",
        "-np",
        "-otxt",
        "-of",
        outputBase,
      ];

      await runWhisper(executable, args);
      const transcriptPath = `${outputBase}.txt`;
      const transcript = await fs.readFile(transcriptPath, "utf8").catch(() => "");
      if (!transcript.trim())
        throw new Error("Whisper.cpp completed but returned no transcript.");
      return transcript.trim();
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * Runs a native executable without a shell, so configured paths and arguments
 * cannot be interpreted as shell commands.
 */
function runWhisper(executable, args) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stderr = "";
    const child = spawn(executable, args, {
      cwd: path.dirname(executable),
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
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
      else resolve();
    }

    child.stderr.on("data", (chunk) => {
      if (stderr.length < MAX_ERROR_OUTPUT)
        stderr += chunk.toString().slice(0, MAX_ERROR_OUTPUT - stderr.length);
    });
    child.once("error", (error) => {
      finish(new Error(`Could not start Whisper.cpp: ${error.message}`));
    });
    child.once("close", (code) => {
      if (code === 0) return finish(null);
      finish(
        new Error(
          `Whisper.cpp exited with code ${code}.${stderr ? ` ${stderr.trim()}` : ""}`
        )
      );
    });
  });
}

module.exports = { WhisperCppSTT };
