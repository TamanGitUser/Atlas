const { app, BrowserWindow, clipboard, dialog, ipcMain, shell } = require("electron");
const { spawn, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const net = require("net");
const os = require("os");
const path = require("path");
const dotenv = require("dotenv");

const APP_PORT = 3001;
const COLLECTOR_PORT = 8888;
const KOKORO_PORT = 8880;
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const APP_NAME = "Atlas";
const LAN_FIREWALL_RULE = "ATLAS-LAN-TCP-3001";

let mainWindow = null;
let serverProcess = null;
let collectorProcess = null;
let ollamaProcess = null;
let kokoroProcess = null;
let kokoroInstallProcess = null;
let logStream = null;
let lanAccessInfo = null;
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

function getLanIpv4Addresses() {
  return [
    ...new Set(
      Object.values(os.networkInterfaces())
        .flat()
        .filter(
          (details) =>
            details &&
            (details.family === "IPv4" || details.family === 4) &&
            !details.internal &&
            !details.address.startsWith("169.254.")
        )
        .map((details) => details.address)
    ),
  ];
}

function hasLanFirewallRule() {
  if (process.platform !== "win32") return true;
  const result = spawnSync(
    "netsh.exe",
    ["advfirewall", "firewall", "show", "rule", `name=${LAN_FIREWALL_RULE}`],
    { encoding: "utf8", windowsHide: true, timeout: 10000 }
  );
  return (
    result.status === 0 &&
    !/No rules match/i.test(`${result.stdout || ""}\n${result.stderr || ""}`)
  );
}

/**
 * Opens one standard Windows elevation prompt the first time LAN access is
 * enabled. The rule applies only to Private networks and the local subnet.
 */
function ensureLanFirewallRule() {
  if (process.platform !== "win32") return true;
  if (hasLanFirewallRule()) return true;

  const script = [
    `$netshArgs = @("advfirewall","firewall","add","rule","name=${LAN_FIREWALL_RULE}","dir=in","action=allow","protocol=TCP","localport=${APP_PORT}","profile=private","remoteip=localsubnet")`,
    `$process = Start-Process -FilePath (Join-Path $env:SystemRoot "System32\\netsh.exe") -ArgumentList $netshArgs -Verb RunAs -Wait -PassThru`,
    "exit $process.ExitCode",
  ].join("; ");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 90000 }
  );

  if (result.error) log(`Could not configure Windows Firewall: ${result.error.message}`);
  if (result.status !== 0)
    log(`Windows Firewall setup was not completed (exit code ${result.status}).`);
  return hasLanFirewallRule();
}

async function showLanAccessInfo(info) {
  if (!info?.enabled) return;
  const addresses = info.addresses || [];
  const phoneLinks = addresses.map((address) => `http://${address}:${APP_PORT}`);
  const detail = [
    "On your phone, connect to the same trusted Wi-Fi and open one of these addresses in Chrome:",
    ...(phoneLinks.length ? phoneLinks : ["No Wi-Fi/Ethernet IPv4 address was detected."]),
    "",
    info.firewallReady
      ? "Windows Firewall is configured for the Private network and local subnet."
      : "Windows Firewall permission was not granted or the rule could not be created. Phone access may be blocked.",
    "Keep the PC and phone on the same Wi-Fi. Do not expose this port to the public internet.",
    "Mobile browser microphone access requires HTTPS with a certificate trusted by the phone. Text chat and audio playback work over local HTTP.",
  ].join("\n");

  const result = await dialog.showMessageBox(mainWindow, {
    type: "info",
    title: "ATLAS — Phone browser access",
    message: "ATLAS is ready on this PC and can also be opened from your phone.",
    detail,
    buttons: phoneLinks.length ? ["Copy first phone address", "Close"] : ["Close"],
    defaultId: phoneLinks.length ? 1 : 0,
    cancelId: phoneLinks.length ? 1 : 0,
    noLink: true,
  });
  if (phoneLinks.length && result.response === 0) {
    clipboard.writeText(phoneLinks[0]);
  }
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

  const existingText = fs.existsSync(envPath)
    ? await fsp.readFile(envPath, "utf8")
    : "";
  const existing = existingText ? dotenv.parse(existingText) : {};

  const databaseFile = path.join(storageDir, "anythingllm.db");
  const lanAccessEnabled = String(existing.LAN_ACCESS_ENABLED || "true").toLowerCase() !== "false";
  const config = {
    ...existing,
    SERVER_PORT: String(APP_PORT),
    COLLECTOR_PORT: String(COLLECTOR_PORT),
    LAN_ACCESS_ENABLED: lanAccessEnabled ? "true" : "false",
    SERVER_HOST: lanAccessEnabled ? "0.0.0.0" : "127.0.0.1",
    COLLECTOR_HOST: "127.0.0.1",
    STORAGE_DIR: storageDir,
    DATABASE_URL: `file:${databaseFile.replace(/\\/g, "/")}`,
    COLLECTOR_HOTDIR: collectorHotdir,
    COLLECTOR_TMP_DIR: collectorTmp,
    DISABLE_TELEMETRY: existing.DISABLE_TELEMETRY || "true",
    TTS_PROVIDER: existing.TTS_PROVIDER || "kokoro",
    TTS_KOKORO_ENDPOINT: existing.TTS_KOKORO_ENDPOINT || "http://127.0.0.1:8880/v1",
    TTS_KOKORO_VOICE_MODEL: existing.TTS_KOKORO_VOICE_MODEL || "am_puck",
    SIG_KEY: existing.SIG_KEY || crypto.randomBytes(32).toString("hex"),
    SIG_SALT: existing.SIG_SALT || crypto.randomBytes(32).toString("hex"),
  };

  // The document collector stays private to this computer. Server settings and
  // model/provider paths are persisted in this user-owned file.
  const envText = Object.entries(config)
    .map(([key, value]) => `${key}=${quoteEnv(value)}`)
    .join("\n");
  if (!existingText) {
    await fsp.writeFile(envPath, `${envText}\n`, { encoding: "utf8", mode: 0o600 });
  } else {
    // Append only newly introduced defaults instead of rewriting an existing
    // user's .env (which may contain comments or secrets with special syntax).
    const newTtsDefaults = ["LAN_ACCESS_ENABLED", "TTS_PROVIDER", "TTS_KOKORO_ENDPOINT", "TTS_KOKORO_VOICE_MODEL"]
      .filter((key) => !existing[key]);
    if (newTtsDefaults.length) {
      const additions = newTtsDefaults
        .map((key) => `${key}=${quoteEnv(config[key])}`)
        .join("\n");
      const separator = existingText.endsWith("\n") ? "" : "\n";
      await fsp.appendFile(envPath, `${separator}${additions}\n`, { encoding: "utf8" });
    }
  }

  const childEnv = {
    ...process.env,
    ...config,
    NODE_ENV: "production",
    ATLAS_ENV_PATH: envPath,
    SERVER_HOST: config.SERVER_HOST,
    COLLECTOR_HOST: "127.0.0.1",
    SERVER_PORT: String(APP_PORT),
    COLLECTOR_PORT: String(COLLECTOR_PORT),
    STORAGE_DIR: storageDir,
    DATABASE_URL: `file:${databaseFile.replace(/\\/g, "/")}`,
    COLLECTOR_HOTDIR: collectorHotdir,
    COLLECTOR_TMP_DIR: collectorTmp,
    PUPPETEER_CACHE_DIR: resourcePath("services", "collector", "puppeteer-cache"),
  };
  // The main web server is LAN-reachable when enabled; the collector remains
  // private to this computer. HTTPS overrides from the parent shell are not inherited.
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

async function isLocalKokoroReady() {
  try {
    const response = await fetch(`http://127.0.0.1:${KOKORO_PORT}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function startKokoroIfInstalled(userData) {
  if (await isLocalKokoroReady()) {
    log("Kokoro TTS is already running.");
    return true;
  }
  if (process.platform !== "win32") return false;

  const installDir = path.join(userData, "services", "kokoro");
  const pythonPath = path.join(installDir, ".venv", "Scripts", "python.exe");
  const readyMarker = path.join(installDir, ".atlas-kokoro-ready");
  if (!fs.existsSync(readyMarker) || !fs.existsSync(pythonPath)) {
    log("Local Kokoro has not been installed yet. Use Settings > Audio > Kokoro to install it.");
    return false;
  }

  const env = {
    ...process.env,
    PROJECT_ROOT: installDir,
    PYTHONUTF8: "1",
    PYTHONPATH: `${installDir}${path.delimiter}${path.join(installDir, "api")}`,
    USE_GPU: "false",
    DEVICE_TYPE: "cpu",
    DEFAULT_VOICE: "am_puck",
    HOST: "127.0.0.1",
    PORT: String(KOKORO_PORT),
    MODEL_DIR: "src/models",
    VOICES_DIR: "src/voices/v1_0",
    WEB_PLAYER_PATH: "web",
    HF_HUB_DISABLE_TELEMETRY: "1",
    HF_HUB_OFFLINE: "1",
    TRANSFORMERS_OFFLINE: "1",
    HF_DATASETS_OFFLINE: "1",
  };

  log("Starting the local Kokoro TTS service in CPU mode.");
  kokoroProcess = spawn(
    pythonPath,
    ["-m", "uvicorn", "api.src.main:app", "--host", "127.0.0.1", "--port", String(KOKORO_PORT)],
    {
      cwd: installDir,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    }
  );
  attachProcessLogs(kokoroProcess, "Kokoro TTS");
  try {
    await waitForHttp(
      `http://127.0.0.1:${KOKORO_PORT}/health`,
      kokoroProcess,
      "Kokoro TTS",
      240000
    );
    log("Kokoro TTS is ready.");
    return true;
  } catch (error) {
    log(`Kokoro TTS did not become ready: ${error.message}`);
    await stopChild(kokoroProcess, "Kokoro TTS");
    kokoroProcess = null;
    throw error;
  }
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
  const { env, logsDir, userData } = await ensureUserEnvironment();
  await createLogStream(logsDir);
  const lanEnabled = env.LAN_ACCESS_ENABLED !== "false";
  const firewallReady = lanEnabled ? ensureLanFirewallRule() : false;
  if (!lanEnabled) log("LAN browser access is disabled by LAN_ACCESS_ENABLED=false.");
  await startOllamaIfAvailable();
  try {
    await startKokoroIfInstalled(userData);
  } catch (error) {
    // Keep Atlas usable even if the optional Kokoro process fails to start.
    log(`Kokoro startup warning: ${error.message}`);
  }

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
  const lanAddresses = lanEnabled ? getLanIpv4Addresses() : [];
  for (const address of lanAddresses)
    log(`Phone browser access: http://${address}:${APP_PORT}`);
  lanAccessInfo = { enabled: lanEnabled, firewallReady, addresses: lanAddresses };
  log("Atlas is ready.");
}

function isLocalAppUrl(value) {
  try {
    return new URL(value).origin === APP_URL;
  } catch {
    return false;
  }
}

async function openBrowserWindow() {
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
  await mainWindow.loadURL(APP_URL);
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

ipcMain.handle("atlas:install-kokoro", async () => {
  if (process.platform !== "win32")
    return { success: false, error: "The built-in Kokoro installer currently supports Windows only." };
  if (kokoroInstallProcess)
    return { success: false, error: "A Kokoro installation is already running." };

  const userData = app.getPath("userData");
  const installDir = path.join(userData, "services", "kokoro");
  const uvPath = path.join(userData, "tools", "uv.exe");
  const installerPath = app.isPackaged
    ? path.join(process.resourcesPath, "scripts", "install-kokoro.ps1")
    : path.join(__dirname, "scripts", "install-kokoro.ps1");

  if (!fs.existsSync(installerPath))
    return { success: false, error: "The Kokoro installer script is missing from this Atlas build." };

  // Stop the service managed by Atlas before replacing its source or voice files.
  if (kokoroProcess) {
    await stopChild(kokoroProcess, "Kokoro TTS before repair");
    kokoroProcess = null;
  }

  await fsp.mkdir(path.dirname(uvPath), { recursive: true });
  log("Starting the local Kokoro model installation.");
  const child = spawn(
    "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      installerPath,
      "-InstallDir",
      installDir,
      "-UvPath",
      uvPath,
    ],
    {
      cwd: path.dirname(installerPath),
      env: { ...process.env },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    }
  );
  kokoroInstallProcess = child;

  const sendProgress = (prefix, chunk) => {
    const lines = String(chunk || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      log(`[Kokoro installer:${prefix}] ${line}`);
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send("atlas:kokoro-install-progress", line);
    }
  };

  let exitCode = null;
  let spawnError = null;
  child.stdout?.on("data", (chunk) => sendProgress("out", chunk));
  child.stderr?.on("data", (chunk) => sendProgress("err", chunk));
  child.once("error", (error) => {
    spawnError = error;
  });
  exitCode = await new Promise((resolve) => {
    child.once("close", resolve);
  });
  kokoroInstallProcess = null;

  if (spawnError)
    return { success: false, error: `Could not launch the Kokoro installer: ${spawnError.message}` };
  if (exitCode !== 0)
    return { success: false, error: `Kokoro installation failed (exit code ${exitCode}). Check the Atlas log for details.` };

  try {
    const started = await startKokoroIfInstalled(userData);
    return { success: true, started };
  } catch (error) {
    log(`Kokoro was installed but did not start: ${error.message}`);
    return { success: true, started: false, warning: error.message };
  }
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
    await openBrowserWindow();
    await showLanAccessInfo(lanAccessInfo);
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
    stopChild(kokoroProcess, "Kokoro TTS"),
    stopChild(kokoroInstallProcess, "Kokoro installer"),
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
    openBrowserWindow().catch((error) => log(`Could not reopen Atlas window: ${error.message}`));
});
