const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('archplanAPI', {
  isElectron: true,
  exportPDF: (defaultFilename) => ipcRenderer.invoke('export-pdf', defaultFilename),
  saveProject: (filename, content) => ipcRenderer.invoke('save-project', { filename, content }),
  openProject: () => ipcRenderer.invoke('open-project'),
  // v2.2.0 Reference Library APIs
  refPickFolder: (defaultPath) => ipcRenderer.invoke('ref-pick-folder', defaultPath),
  refInitFolders: (baseDir) => ipcRenderer.invoke('ref-init-folders', baseDir),
  refScanFolder: (baseDir) => ipcRenderer.invoke('ref-scan-folder', baseDir),
  refReadImage: (fullPath) => ipcRenderer.invoke('ref-read-image', fullPath),
  refImportFiles: (baseDir, stage, media) => ipcRenderer.invoke('ref-import-files', { baseDir, stage, media }),
  openPath: (targetPath) => ipcRenderer.invoke('open-path', targetPath),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  lookupJibun: (address, vworldKey) => ipcRenderer.invoke('lookup-jibun', { address, vworldKey }),
  // v3.2.0 ArchPlan Bridge (SketchUp / CAD / Revit live link, local only)
  bridgeStatus: () => ipcRenderer.invoke('bridge-status'),
  bridgePublish: (scene) => ipcRenderer.invoke('bridge-publish', scene),
  bridgeEnqueue: (host, action, groups, clear) => ipcRenderer.invoke('bridge-enqueue', { host, action, groups, clear }),
  bridgeMcp: (msg) => ipcRenderer.invoke('bridge-mcp', msg),
  onBridgeEvent: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('bridge-event', handler);
    return () => ipcRenderer.removeListener('bridge-event', handler);
  },
  pluginsDetect: () => ipcRenderer.invoke('plugins-detect'),
  pluginsInstall: (host, years) => ipcRenderer.invoke('plugins-install', { host, years }),
  pluginsUninstall: (host) => ipcRenderer.invoke('plugins-uninstall', host),
  pluginsOpenFolder: (which) => ipcRenderer.invoke('plugins-open-folder', which),
  saveTextFile: (filename, content, filters) => ipcRenderer.invoke('save-text-file', { filename, content, filters }),
  // v3.4.0 Web Concept Media Search & Download (Openverse / Cleveland / AIC)
  searchWebMedia: (req) => ipcRenderer.invoke('search-web-media', req),
  downloadWebMedia: (req) => ipcRenderer.invoke('download-web-media', req),
});
