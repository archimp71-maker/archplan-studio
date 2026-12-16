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
});
