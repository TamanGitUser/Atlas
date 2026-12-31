const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { spawn, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const net = require("net");
const path = require("path");
const dotenv = require("dotenv");

const APP_PORT = 3001;
const COLLECTOR_PORT = 8888;
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const APP_NAME = "Atlas";

let mainWindow = null;
let serverProcess = null;
let collectorProcess = null;
let ollamaProcess = null;
let logStream = null;
let shuttingDown = false;

app.setName(APP_NAME);

function resourcePath(...parts) {
  return app.isPackaged
    ? path.join(process.resourcesPath, ...parts)
    : path.resolve(__dirname, "..", ...parts);
}

function serviceDirectories() {
  return {
    server: resourcePath("services", "server"),
    collector: resourcePath("services", "collector"),
    node: app.isPackaged
      ? resourcePath("runtime", "node.exe")
      : process.env.ATLAS_NODE_BINARY || "node",
  };
}

function quoteEnv(value) {
  return `"${String(value).replace(/\\/g, "/").replace(/"/g, '\\"')}"`;
}

async function ensureUserEnvironment() {
  const userData = app.getPath("userData");
  const envPath = path.join(userData, ".env");
  const servicesRoot = path.join(userData, "services");
  const storageDir = path.join(servicesRoot, "server", "storage");
  const collectorHotdir = path.join(servicesRoot, "collector", "hotdir");
  const collectorTmp = path.join(servicesRoot, "collector", "storage", "tmp");
  const logsDir = path.join(userData, "logs");

  await Promise.all([
    fsp.mkdir(storageDir, { recursive: true }),
    fsp.mkdir(collectorHotdir, { recursive: true }),
    fsp.mkdir(collectorTmp, { recursive: true }),
    fsp.mkdir(logsDir, { recursive: true }),
  ]);

  const existing = fs.existsSync(envPath)
    ? dotenv.parse(await fsp.readFile(envPath, "utf8"))
    : {};

  const databaseFile = path.join(storageDir, "anythingllm.db");
  const config = {
    ...existing,
    SERVER_PORT: String(APP_PORT),
    COLLECTOR_PORT: String(COLLECTOR_PORT),
    SERVER_HOST: "127.0.0.1",
    COLLECTOR_HOST: "127.0.0.1",
    STORAGE_DIR: storageDir,
    DATABASE_URL: `file:${databaseFile.replace(/\\/g, "/")}`,
    COLLECTOR_HOTDIR: collectorHotdir,
    COLLECTOR_TMP_DIR: collectorTmp,
    DISABLE_TELEMETRY: existing.DISABLE_TELEMETRY || "true",
    SIG_KEY: existing.SIG_KEY || crypto.randomBytes(32).toString("hex"),
    SIG_SALT: existing.SIG_SALT || crypto.randomBytes(32).toString("hex"),
  };

  // Keep the app and document collector private to this computer. The regular
  // server settings and model/provider paths are persisted in this user-owned file.
  const envText = Object.entries(config)
    .map(([key, value]) => `${key}=${quoteEnv(value)}`)
    .join("\n");
  if (!fs.existsSync(envPath)) {
    await fsp.writeFile(envPath, `${envText}\n`, { encoding: "utf8", mode: 0o600 });
  }

  const childEnv = {
    ...process.env,
    ...config,
    NODE_ENV: "production",
    ATLAS_ENV_PATH: envPath,
    SERVER_HOST: "127.0.0.1",
    COLLECTOR_HOST: "127.0.0.1",
    SERVER_PORT: String(APP_PORT),
    COLLECTOR_PORT: String(COLLECTOR_PORT),
    STORAGE_DIR: storageDir,
    DATABASE_URL: `file:${databaseFile.replace(/\\/g, "/")}`,
    COLLECTOR_HOTDIR: collectorHotdir,
    COLLECTOR_TMP_DIR: collectorTmp,
    PUPPETEER_CACHE_DIR: resourcePath("services", "collector", "puppeteer-cache"),
  };
  // Desktop always uses a loopback-only HTTP listener and does not inherit
  // a self-hosted HTTPS configuration from the parent shell.
  delete childEnv.ENABLE_HTTPS;
  delete childEnv.HTTPS_CERT_PATH;
  delete childEnv.HTTPS_KEY_PATH;

  return {
    userData,
    envPath,
    logsDir,
    env: childEnv,
  };
}

async function createLogStream(logsDir) {
  const logFile = path.join(logsDir, `atlas-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
  logStream = fs.createWriteStream(logFile, { flags: "a" });
  logStream.write(`Atlas startup: ${new Date().toISOString()}\n`);
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  logStream?.write(line);
}

function attachProcessLogs(child, label) {
  child.stdout?.on("data", (chunk) => log(`[${label}] ${chunk.toString().trimEnd()}`));
  child.stderr?.on("data", (chunk) => log(`[${label}:stderr] ${chunk.toString().trimEnd()}`));
  child.on("error", (error) => log(`[${label}:spawn-error] ${error.message}`));
  child.on("exit", (code, signal) => {
    log(`[${label}] exited (code=${code}, signal=${signal || "none"})`);
    if (!shuttingDown && label === "Atlas server" && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox(
        "Atlas stopped",
        "The Atlas server stopped unexpectedly. Check the log file in Atlas user data for details."
      );
    }
  });
}

function runOneShot(node, script, cwd, env, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(node, [script], {
      cwd,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });
    attachProcessLogs(child, label);
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed with exit code ${code}.`));
    });
  });
}

function startService(node, script, cwd, env, label) {
  const child = spawn(node, [script], {
    cwd,
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
  });
  attachProcessLogs(child, label);
  return child;
}

async function isLocalOllamaReady() {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/tags", {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function findOllamaExecutable() {
  const candidates = [
    process.env.OLLAMA_EXECUTABLE,
    process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe"),
    process.env.ProgramFiles &&
      path.join(process.env.ProgramFiles, "Ollama", "ollama.exe"),
    process.env["ProgramFiles(x86)"] &&
      path.join(process.env["ProgramFiles(x86)"], "Ollama", "ollama.exe"),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && fs.existsSync(candidate))
      return path.normalize(candidate);
  }

  if (process.platform === "win32") {
    const result = spawnSync("where.exe", ["ollama"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 5000,
    });
    const fromPath = result.stdout?.split(/\r?\n/).find((line) => line.trim());
    if (fromPath && fs.existsSync(fromPath.trim())) return fromPath.trim();
  }
  return null;
}

async function startOllamaIfAvailable() {
  if (process.platform !== "win32") return;

  if (await isLocalOllamaReady()) {
    log("Ollama is already running.");
    return;
  }

  const executable = findOllamaExecutable();
  if (!executable) {
    log("Ollama was not found on this computer; automatic startup was skipped.");
    return;
  }

  log(`Starting local Ollama using ${executable}.`);
  ollamaProcess = spawn(executable, ["serve"], {
    cwd: path.dirname(executable),
    env: { ...process.env, OLLAMA_HOST: "127.0.0.1:11434" },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
  });
  attachProcessLogs(ollamaProcess, "Ollama");

  const started = Date.now();
  while (Date.now() - started < 20000) {
    if (ollamaProcess.exitCode !== null) {
      log(`Ollama exited before becoming ready (code ${ollamaProcess.exitCode}).`);
      ollamaProcess = null;
      return;
    }
    if (await isLocalOllamaReady()) {
      log("Ollama API is ready.");
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  log("Ollama did not become ready within 20 seconds. Atlas will continue starting; check the Ollama log entries.");
}

async function waitForHttp(url, child, label, timeoutMs = 180000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null)
      throw new Error(`${label} exited before becoming ready (code ${child.exitCode}).`);
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  throw new Error(`${label} did not become ready within three minutes.`);
}

async function waitForPort(port, child, label, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null)
      throw new Error(`${label} exited before opening port ${port} (code ${child.exitCode}).`);
    const connected = await new Promise((resolve) => {
      const socket = net.createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });
    if (connected) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${label} did not open port ${port} within two minutes.`);
}

async function bootLocalServices() {
  const dirs = serviceDirectories();
  const { env, logsDir } = await ensureUserEnvironment();
  await createLogStream(logsDir);
  await startOllamaIfAvailable();

  for (const dir of [dirs.server, dirs.collector]) {
    if (!fs.existsSync(dir))
      throw new Error(`The Atlas service files are missing: ${dir}`);
  }
  if (!app.isPackaged && !fs.existsSync(path.join(dirs.server, "public", "index.html")))
    throw new Error("Build the Atlas frontend before starting the desktop shell.");

  log("Applying local database migrations.");
  await runOneShot(
    dirs.node,
    path.join(dirs.server, "prisma", "migrate.js"),
    dirs.server,
    env,
    "Database migrations"
  );

  // Seed the initial single-user settings only when they are not present.
  await runOneShot(
    dirs.node,
    path.join(dirs.server, "prisma", "seed.js"),
    dirs.server,
    env,
    "Database seed"
  );

  collectorProcess = startService(
    dirs.node,
    path.join(dirs.collector, "index.js"),
    dirs.collector,
    env,
    "Atlas collector"
  );
  await waitForPort(COLLECTOR_PORT, collectorProcess, "Atlas collector");

  serverProcess = startService(
    dirs.node,
    path.join(dirs.server, "index.js"),
    dirs.server,
    env,
    "Atlas server"
  );
  await waitForHttp(APP_URL, serverProcess, "Atlas server");
  log("Atlas is ready.");
}

function isLocalAppUrl(value) {
  try {
    return new URL(value).origin === APP_URL;
  } catch {
    return false;
  }
}

function openBrowserWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: "#11131a",
    title: APP_NAME,
    icon: app.isPackaged && fs.existsSync(resourcePath("atlas.ico"))
      ? resourcePath("atlas.ico")
      : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isLocalAppUrl(url)) {
      try {
        const protocol = new URL(url).protocol;
        if (["http:", "https:", "mailto:", "tel:"].includes(protocol))
          shell.openExternal(url);
      } catch {}
    }
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isLocalAppUrl(url)) event.preventDefault();
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.loadURL(APP_URL);
}

const FILE_PICKER_FILTERS = {
  "llama-server": [
    { name: "llama.cpp server executable", extensions: ["exe"] },
  ],
  "gguf-model": [
    { name: "GGUF model files", extensions: ["gguf"] },
  ],
  "whisper-executable": [
    { name: "Whisper.cpp executable", extensions: ["exe"] },
  ],
  "whisper-model": [
    { name: "Whisper.cpp model files", extensions: ["bin"] },
  ],
  "ffmpeg-executable": [
    { name: "FFmpeg executable", extensions: ["exe"] },
  ],
  "tinyasr-model": [
    { name: "TinyASR model files", extensions: ["gz", "tzf"] },
  ],
  "tinyasr-vad": [
    { name: "Silero VAD model files", extensions: ["gz", "onnx"] },
  ],
  "tinyasr-lid": [
    { name: "TinyLID model files", extensions: ["gz", "bin"] },
  ],
  "tinyasr-executable": [
    { name: "Atlas TinyASR executable", extensions: ["exe"] },
  ],
};

ipcMain.handle("atlas:select-file", async (_event, purpose) => {
  const filters = FILE_PICKER_FILTERS[purpose];
  if (!filters) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Select a file for Atlas",
    properties: ["openFile"],
    filters,
  });
  return result.canceled ? null : result.filePaths[0] || null;
});

ipcMain.handle("atlas:select-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Select the TinyASR language-pack folder",
    properties: ["openDirectory"],
  });
  return result.canceled ? null : result.filePaths[0] || null;
});

async function stopChild(child, name) {
  if (!child || child.exitCode !== null) return;
  log(`Stopping ${name}.`);
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve();
    }, 5000);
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

app.whenReady().then(async () => {
  try {
    await bootLocalServices();
    openBrowserWindow();
  } catch (error) {
    log(`Startup failed: ${error.stack || error.message}`);
    dialog.showErrorBox("Atlas could not start", `${error.message}\n\nSee the Atlas log file in your user data folder for details.`);
    app.quit();
  }
});

let cleanupStarted = false;
app.on("before-quit", (event) => {
  if (cleanupStarted) return;
  event.preventDefault();
  cleanupStarted = true;
  shuttingDown = true;
  Promise.all([
    stopChild(serverProcess, "Atlas server"),
    stopChild(collectorProcess, "Atlas collector"),
    stopChild(ollamaProcess, "Ollama"),
  ]).finally(() => {
    logStream?.end();
    app.quit();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0 && serverProcess && serverProcess.exitCode === null)
    openBrowserWindow();
});
