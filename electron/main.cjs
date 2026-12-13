const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'ArchPlan Studio — 건축계획 스터디 · 설계 실무',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.setMenuBarVisibility(false);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Native PDF export using Chromium printToPDF
ipcMain.handle('export-pdf', async (_event, defaultFilename) => {
  if (!mainWindow) return { ok: false, error: 'Window not ready' };
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'PDF 기획보고서 저장',
    defaultPath: defaultFilename || 'ArchPlan_보고서.pdf',
    filters: [{ name: 'PDF 문서', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const pdfData = await mainWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    fs.writeFileSync(filePath, pdfData);
    return { ok: true, filePath };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

// Native JSON project save
ipcMain.handle('save-project', async (_event, { filename, content }) => {
  if (!mainWindow) return { ok: false };
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '프로젝트 파일 저장',
    defaultPath: filename || 'project.archplan.json',
    filters: [{ name: 'ArchPlan 프로젝트', extensions: ['archplan', 'json'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  fs.writeFileSync(filePath, content, 'utf-8');
  return { ok: true, filePath };
});

// Native JSON project open
ipcMain.handle('open-project', async () => {
  if (!mainWindow) return { ok: false };
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: '프로젝트 파일 열기',
    filters: [{ name: 'ArchPlan 프로젝트', extensions: ['archplan', 'json'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths.length) return { ok: false, canceled: true };
  const content = fs.readFileSync(filePaths[0], 'utf-8');
  return { ok: true, filePath: filePaths[0], content };
});
