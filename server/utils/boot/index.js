const { Telemetry } = require("../../models/telemetry");
const { BackgroundService } = require("../BackgroundWorkers");
const { EncryptionManager } = require("../EncryptionManager");
const { CommunicationKey } = require("../comKey");
const setupTelemetry = require("../telemetry");
const eagerLoadContextWindows = require("./eagerLoadContextWindows");
const markOnboarded = require("./markOnboarded");
const migrateWebBrowsingToDefault = require("./migrateWebBrowsingToDefault");
const { PushNotifications } = require("../PushNotifications");
const os = require("os");
const { TelegramBotService } = require("../telegramBot");

// Testing SSL? You can make a self signed certificate and point the ENVs to that location
// make a directory in server called 'sslcert' - cd into it
// - openssl genrsa -aes256 -passout pass:gsahdg -out server.pass.key 4096
// - openssl rsa -passin pass:gsahdg -in server.pass.key -out server.key
// - rm server.pass.key
// - openssl req -new -key server.key -out server.csr
// Update .env keys with the correct values and boot. These are temporary and not real SSL certs - only use for local.
// Test with https://localhost:3001/api/ping
// build and copy frontend to server/public with correct API_BASE and start server in prod model and all should be ok

/**
 * Production ATLAS installs are reachable from devices on the same trusted
 * LAN by default. Set SERVER_HOST=127.0.0.1 to opt back into PC-only access.
 * Development mode keeps Node's previous default binding behavior.
 */
function getServerHost() {
  const configuredHost = process.env.SERVER_HOST?.trim();
  if (configuredHost) return configuredHost;
  return process.env.NODE_ENV === "production" ? "0.0.0.0" : null;
}

function listenOnHost(server, port, host, onListening) {
  return host
    ? server.listen(port, host, onListening)
    : server.listen(port, onListening);
}

/**
 * Print usable local URLs when the server listens on all interfaces.
 */
function logServerAddresses(protocol, host, port) {
  console.log(
    `Primary server in ${protocol.toUpperCase()} mode listening on ${host || "default interfaces"}:${port}`
  );

  if (host && host !== "0.0.0.0" && host !== "::") return;

  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter(
      (details) =>
        details &&
        (details.family === "IPv4" || details.family === 4) &&
        !details.internal
    )
    .map((details) => details.address);

  [...new Set(addresses)].forEach((address) => {
    console.log(`LAN access: ${protocol}://${address}:${port}`);
  });
}

function bootSSL(app, port = 3001) {
  try {
    console.log(
      `\x1b[33m[SSL BOOT ENABLED]\x1b[0m Loading the certificate and key for HTTPS mode...`
    );
    const fs = require("fs");
    const https = require("https");
    const privateKey = fs.readFileSync(process.env.HTTPS_KEY_PATH);
    const certificate = fs.readFileSync(process.env.HTTPS_CERT_PATH);
    const credentials = { key: privateKey, cert: certificate };
    const server = https.createServer(credentials, app);

    const host = getServerHost();
    listenOnHost(server, port, host, async () => {
      await migrateWebBrowsingToDefault(); // must run before markOnboarded() so a fresh instance is not mistaken for an existing one.
      await markOnboarded();
      await setupTelemetry();
      new CommunicationKey(true);
      new EncryptionManager();
      new BackgroundService().boot();
      await eagerLoadContextWindows();
      await PushNotifications.setupPushNotificationService();
      await TelegramBotService.bootIfActive();
      logServerAddresses("https", host, port);
    }).on("error", catchSigTerms);

    require("@mintplex-labs/express-ws").default(app, server);
    return { app, server };
  } catch (e) {
    console.error(
      `\x1b[31m[SSL BOOT FAILED]\x1b[0m ${e.message} - falling back to HTTP boot.`,
      {
        ENABLE_HTTPS: process.env.ENABLE_HTTPS,
        HTTPS_KEY_PATH: process.env.HTTPS_KEY_PATH,
        HTTPS_CERT_PATH: process.env.HTTPS_CERT_PATH,
        stacktrace: e.stack,
      }
    );
    return bootHTTP(app, port);
  }
}

function bootHTTP(app, port = 3001) {
  if (!app) throw new Error('No "app" defined - crashing!');

  const host = getServerHost();
  listenOnHost(app, port, host, async () => {
    await migrateWebBrowsingToDefault(); // must run before markOnboarded() so a fresh instance is not mistaken for an existing one.
    await markOnboarded();
    await setupTelemetry();
    new CommunicationKey(true);
    new EncryptionManager();
    new BackgroundService().boot();
    await eagerLoadContextWindows();
    await PushNotifications.setupPushNotificationService();
    await TelegramBotService.bootIfActive();
    logServerAddresses("http", host, port);
  }).on("error", catchSigTerms);

  return { app, server: null };
}

function catchSigTerms() {
  process.once("SIGUSR2", function () {
    Telemetry.flush();
    process.kill(process.pid, "SIGUSR2");
  });
  process.on("SIGINT", function () {
    Telemetry.flush();
    process.kill(process.pid, "SIGINT");
  });
}

module.exports = {
  bootHTTP,
  bootSSL,
};
