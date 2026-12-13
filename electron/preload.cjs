const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('archplanAPI', {
  isElectron: true,
  exportPDF: (defaultFilename) => ipcRenderer.invoke('export-pdf', defaultFilename),
  saveProject: (filename, content) => ipcRenderer.invoke('save-project', { filename, content }),
  openProject: () => ipcRenderer.invoke('open-project'),
});
