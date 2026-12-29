const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const FFMPEG_TIMEOUT_MS = 3 * 60 * 1000;
const MAX_FFMPEG_ERROR_OUTPUT = 12_000;

/**
 * Convert a browser recording to speech-friendly 16 kHz mono PCM WAV.
 * Dynamic normalization compensates for quiet browser microphone recordings.
 * Uses FFMPEG_PATH when configured, otherwise resolves ffmpeg from PATH.
 *
 * @param {Buffer} audioBuffer - Source audio buffer.
 * @param {string} extension - Source file extension including the leading dot.
 * @returns {Promise<Buffer>} The converted WAV buffer.
 */
async function convertAudioBufferToWav(audioBuffer, extension) {
  const workingDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "atlas-stt-")
  );
  const sourcePath = path.join(workingDirectory, `recording${extension}`);
  const wavPath = path.join(workingDirectory, "recording.wav");
  const executable = String(process.env.FFMPEG_PATH || "ffmpeg").trim();

  try {
    await fs.writeFile(sourcePath, audioBuffer);
    await runFfmpeg(executable, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      sourcePath,
      "-af",
      "highpass=f=80,lowpass=f=8000,dynaudnorm=f=150:g=15",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      wavPath,
    ]);
    return await fs.readFile(wavPath);
  } finally {
    await fs.rm(workingDirectory, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Run FFmpeg without a shell to safely handle paths containing spaces.
 * @param {string} executable
 * @param {string[]} args
 * @returns {Promise<void>}
 */
function runFfmpeg(executable, args) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stderr = "";
    const child = spawn(executable, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
      shell: false,
    });

    const timer = setTimeout(() => {
      child.kill();
      finish(new Error("FFmpeg audio conversion timed out after three minutes."));
    }, FFMPEG_TIMEOUT_MS);

    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    }

    child.stderr.on("data", (chunk) => {
      if (stderr.length < MAX_FFMPEG_ERROR_OUTPUT)
        stderr += chunk.toString().slice(0, MAX_FFMPEG_ERROR_OUTPUT - stderr.length);
    });
    child.once("error", (error) => {
      finish(
        new Error(
          `Could not start FFmpeg. Install FFmpeg or select ffmpeg.exe in Atlas audio settings. ${error.message}`
        )
      );
    });
    child.once("close", (code) => {
      if (code === 0) return finish(null);
      finish(
        new Error(
          `FFmpeg exited with code ${code}.${stderr ? ` ${stderr.trim()}` : ""}`
        )
      );
    });
  });
}

module.exports = { convertAudioBufferToWav };
