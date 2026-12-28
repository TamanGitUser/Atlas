const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("atlasDesktop", {
  selectFile: (purpose) => ipcRenderer.invoke("atlas:select-file", purpose),
});
