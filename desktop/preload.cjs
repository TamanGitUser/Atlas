const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("atlasDesktop", {
  selectFile: (purpose) => ipcRenderer.invoke("atlas:select-file", purpose),
  selectFolder: () => ipcRenderer.invoke("atlas:select-folder"),
  installKokoro: () => ipcRenderer.invoke("atlas:install-kokoro"),
  onKokoroInstallProgress: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, message) => callback(message);
    ipcRenderer.on("atlas:kokoro-install-progress", listener);
    return () => ipcRenderer.removeListener("atlas:kokoro-install-progress", listener);
  },
});
