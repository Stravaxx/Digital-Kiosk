const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopApi', {
  getState: () => ipcRenderer.invoke('monitor:get-state'),
  getUpdateStatus: () => ipcRenderer.invoke('update:get-status'),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  listRollbackVersions: () => ipcRenderer.invoke('update:list-rollbacks'),
  rollbackToVersion: (version) => ipcRenderer.invoke('update:rollback', version),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatusChanged: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('update:status', handler);
    return () => ipcRenderer.removeListener('update:status', handler);
  },
  getLogs: () => ipcRenderer.invoke('monitor:get-logs'),
  getMonitoring: () => ipcRenderer.invoke('monitor:get-monitoring'),
  startServer: () => ipcRenderer.invoke('monitor:start-server'),
  stopServer: () => ipcRenderer.invoke('monitor:stop-server'),
  restartServer: () => ipcRenderer.invoke('monitor:restart-server'),
  openPlayer: () => ipcRenderer.invoke('monitor:open-player'),
  openAdmin: () => ipcRenderer.invoke('monitor:open-admin'),
  openSettings: () => ipcRenderer.invoke('monitor:open-settings'),
  showLogFile: () => ipcRenderer.invoke('monitor:show-log-file'),
  getConfig: () => ipcRenderer.invoke('monitor:get-config'),
  saveConfig: (config) => ipcRenderer.invoke('monitor:save-config', config),
  getBootstrapSecret: () => ipcRenderer.invoke('monitor:get-bootstrap-secret'),
  minimizeWindow: () => ipcRenderer.invoke('monitor:window-minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('monitor:window-toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('monitor:window-close'),
  quitApp: () => ipcRenderer.invoke('monitor:quit-app'),
  onStateChanged: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('monitor:state', handler);
    return () => ipcRenderer.removeListener('monitor:state', handler);
  }
});