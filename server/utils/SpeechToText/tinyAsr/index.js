const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { spawn } = require("child_process");
const { convertAudioBufferToWav } = require("../helpers");

class TinyAsrSTT {
  constructor() {
    this.modelPath = process.env.STT_TINYASR_MODEL_PATH;
    this.vadPath = process.env.STT_TINYASR_VAD_PATH;
    this.lidPath = process.env.STT_TINYASR_LID_PATH;
    this.executable = process.env.STT_TINYASR_EXECUTABLE ||
      path.resolve(__dirname, "../../../bin/atlas-tinyasr.exe");
    if (!this.modelPath || !this.vadPath || !this.lidPath)
      throw new Error("Configure the TinyASR models folder, Silero VAD, and TinyLID files in Atlas microphone settings.");
  }

  async startStream({ onTranscript, onError, onClose } = {}) {
    const executable = path.resolve(this.executable);
    const stat = await fs.stat(executable).catch(() => null);
    if (!stat?.isFile()) throw new Error("Atlas TinyASR runtime is missing. Reinstall Atlas or configure STT_TINYASR_EXECUTABLE.");
    const modelsDir = await unpackModelDirectory(this.modelPath);
    const vad = await unpackModel(this.vadPath, "vad");
    const lid = await unpackModel(this.lidPath, "lid");
    const args = ["--stream", "--models-dir", modelsDir, "--vad", vad, "--lid", lid];
    const child = spawn(executable, args, {
      windowsHide: true,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let pending = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      pending += chunk;
      let newline;
      while ((newline = pending.indexOf("\n")) !== -1) {
        const line = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        if (!line) continue;
        try { onTranscript?.(JSON.parse(line)); }
        catch (error) { console.error("Invalid TinyASR stream event:", error); }
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 16000) stderr += chunk;
    });
    child.once("error", (error) => onError?.(error));
    child.once("close", (code) => {
      const trailing = pending.trim();
      if (trailing) {
        try { onTranscript?.(JSON.parse(trailing)); }
        catch (error) { console.error("Invalid final TinyASR stream event:", error); }
      }
      if (code !== 0) onError?.(new Error("TinyASR streaming process exited with code " + code + (stderr.trim() ? ": " + stderr.trim() : "")));
      onClose?.(code);
    });
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE") onError?.(error);
    });
    return child;
  }

  async transcribe(audioBuffer, filename = "audio.webm") {
    const executable = path.resolve(this.executable);
    const stat = await fs.stat(executable).catch(() => null);
    if (!stat?.isFile()) throw new Error("Atlas TinyASR runtime is missing. Reinstall Atlas or configure STT_TINYASR_EXECUTABLE.");
    const modelsDir = await unpackModelDirectory(this.modelPath);
    const vad = await unpackModel(this.vadPath, "vad");
    const lid = await unpackModel(this.lidPath, "lid");
    const extension = path.extname(filename).toLowerCase() || ".webm";
    const wav = await convertAudioBufferToWav(audioBuffer, extension);
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "atlas-tinyasr-"));
    const audioPath = path.join(workDir, "recording.wav");
    try {
      await fs.writeFile(audioPath, wav);
      const args = ["--audio", audioPath, "--models-dir", modelsDir, "--vad", vad, "--lid", lid];
      const result = await run(executable, args);
      const parsed = JSON.parse(result);
      if (!parsed.text?.trim()) throw new Error("TinyASR did not recognize any words. Check that the matching language pack is downloaded and the microphone input is clear.");
      return parsed.text.trim();
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}


async function unpackModelDirectory(source) {
  const absolute = path.resolve(source);
  const stat = await fs.stat(absolute).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`TinyASR models folder was not found: ${absolute}`);
  const entries = await fs.readdir(absolute, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && /\.tzf(?:\.gz)?$/i.test(entry.name));
  if (!files.length) throw new Error("No TinyASR .tzf.gz language packs were found in the selected folder.");
  const fileSignatures = await Promise.all(files.map(async (file) => {
    const fileStat = await fs.stat(path.join(absolute, file.name));
    return `${file.name}:${fileStat.size}:${fileStat.mtimeMs}`;
  }));
  const fingerprint = crypto.createHash("sha256")
    .update(absolute)
    .update(fileSignatures.sort().join("|"))
    .update(String(stat.mtimeMs))
    .digest("hex").slice(0, 16);
  const target = path.join(os.tmpdir(), "atlas-tinyasr-cache", `catalog-${fingerprint}`);
  await fs.mkdir(target, { recursive: true });
  for (const entry of files) {
    const sourcePath = path.join(absolute, entry.name);
    const uncompressed = /\.gz$/i.test(entry.name)
      ? await unpackModel(sourcePath, "asr")
      : sourcePath;
    const destination = path.join(target, entry.name.replace(/\.gz$/i, ""));
    await fs.link(uncompressed, destination).catch((error) => {
      if (error.code !== "EEXIST") throw error;
    });
  }
  return target;
}

async function unpackModel(source, kind) {
  const absolute = path.resolve(source);
  const stat = await fs.stat(absolute).catch(() => null);
  if (!stat?.isFile()) throw new Error(`TinyASR ${kind} file was not found: ${absolute}`);
  const hash = crypto.createHash("sha256").update(absolute).update(String(stat.size)).update(String(stat.mtimeMs)).digest("hex").slice(0, 16);
  const target = path.join(os.tmpdir(), "atlas-tinyasr-cache", `${kind}-${hash}`);
  if (await fs.stat(target).catch(() => null)) return target;
  await fs.mkdir(path.dirname(target), { recursive: true });
  const input = await fs.readFile(absolute);
  const output = input.length >= 2 && input[0] === 0x1f && input[1] === 0x8b
    ? zlib.gunzipSync(input)
    : input;
  await fs.writeFile(target, output);
  return target;
}

function run(executable, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { if (stdout.length < 2_000_000) stdout += chunk.toString(); });
    child.stderr.on("data", chunk => { if (stderr.length < 16_000) stderr += chunk.toString(); });
    child.once("error", error => reject(new Error(`Could not start Atlas TinyASR: ${error.message}`)));
    child.once("close", code => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`TinyASR exited with code ${code}.${stderr ? ` ${stderr.trim()}` : ""}`));
    });
  });
}

module.exports = { TinyAsrSTT };
