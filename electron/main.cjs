const { app, BrowserWindow, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');

const DIST_DIR = path.join(__dirname, '..', 'dist');
const IS_SMOKE_TEST = process.argv.includes('--smoke-test');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

// Register custom privileged scheme BEFORE app is ready so ES modules, dynamic imports (Mermaid),
// CSS, and persistent localStorage work cleanly without file:// CORS blocks.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

app.setAppUserModelId('com.archplan.studio');

let mainWindow = null;

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    try {
      const url = new URL(request.url);
      let reqPath = decodeURIComponent(url.pathname);
      if (!reqPath || reqPath === '/') reqPath = '/index.html';
      const safeRel = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(DIST_DIR, safeRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const data = fs.readFileSync(filePath);
      return new Response(data, {
        status: 200,
        headers: { 'content-type': mime },
      });
    } catch (err) {
      return new Response(`File read error: ${String(err)}`, { status: 500 });
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: !IS_SMOKE_TEST,
    title: 'ArchPlan Studio — 건축계획 스터디 · 설계 실무',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    const msg = `화면 로드 실패 (${code}): ${desc}\nURL: ${url}`;
    console.error(msg);
    if (IS_SMOKE_TEST) {
      app.exit(1);
    } else {
      dialog.showErrorBox('ArchPlan Studio 실행 오류', msg);
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL('app://archplan/index.html');
  }

  if (IS_SMOKE_TEST) {
    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        await new Promise((r) => setTimeout(r, 2500));
        const info = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const root = document.getElementById('root');
            return {
              textLen: root ? root.innerText.trim().length : 0,
              title: document.title,
              hasHeader: !!document.querySelector('header')
            };
          })()
        `);
        console.log('SMOKE_TEST_INFO:', JSON.stringify(info));
        if (info.textLen > 100 && info.hasHeader) {
          console.log('SMOKE_TEST_PASSED');
          app.exit(0);
        } else {
          console.error('SMOKE_TEST_FAILED: UI did not render properly');
          app.exit(1);
        }
      } catch (err) {
        console.error('SMOKE_TEST_ERROR:', err);
        app.exit(1);
      }
    });
  }
}

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  if (IS_SMOKE_TEST) {
    app.exit(1);
  } else if (app.isReady()) {
    dialog.showErrorBox('ArchPlan Studio 오류', String(err));
  }
});

app.whenReady().then(() => {
  registerAppProtocol();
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
