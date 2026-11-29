import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("desktop", Object.freeze({
  status: () => ipcRenderer.invoke("desktop:status"),
  updatesEnabled: () => ipcRenderer.invoke("desktop:updates"),
  setUpdatesEnabled: (enabled: boolean) => ipcRenderer.invoke("desktop:set-updates", enabled),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check-updates"),
  setAutoStart: (enabled: boolean) => ipcRenderer.invoke("desktop:auto-start", enabled),
}));
