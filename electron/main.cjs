const { app, BrowserWindow, ipcMain, dialog, protocol, shell } = require('electron');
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
    title: 'ArchPlan Studio v3.6 — 건축설계 공모지침서 자동추출 · 도면작성 · 내장 AI · SketchUp/CAD/Revit',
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
        try {
          console.log('SMOKE_BRIDGE:', JSON.stringify(bridge ? bridge.status() : null));
          console.log('SMOKE_PLUGINS:', JSON.stringify(installer ? installer.detect().bundled : null));
        } catch (e) {
          console.log('SMOKE_BRIDGE_ERROR:', String(e));
        }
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

// ======================== ARCHPLAN BRIDGE (v3.2.0) ========================
// Loopback-only link to SketchUp / CAD / Revit plugins (plugins/BRIDGE_PROTOCOL.md)
const { createBridge } = require('./bridgeServer.cjs');
const { createInstaller } = require('./pluginInstaller.cjs');

let bridge = null;
let installer = null;

function pluginsResourceDir() {
  const packaged = path.join(process.resourcesPath || '', 'plugins');
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, '..', 'plugins', 'dist');
}

async function startBridge() {
  try {
    const appDataDir = app.getPath('appData');
    installer = createInstaller({ pluginsDir: pluginsResourceDir(), appDataDir });
    bridge = createBridge({
      appVersion: app.getVersion(),
      bridgeDir: path.join(appDataDir, 'ArchPlan', 'bridge'),
      onEvent: (evt, status) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('bridge-event', { evt, status });
      },
    });
    await bridge.start();
  } catch (err) {
    console.error('Bridge start failed:', err);
  }
}

app.whenReady().then(async () => {
  registerAppProtocol();
  await startBridge();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (bridge) bridge.stop();
});

ipcMain.handle('bridge-status', async () => (bridge ? bridge.status() : { ok: false, port: null, hosts: {} }));
ipcMain.handle('bridge-publish', async (_e, scene) => (bridge ? bridge.publishScene(scene) : { ok: false }));
ipcMain.handle('bridge-enqueue', async (_e, { host, action, groups, clear }) =>
  bridge ? { ok: true, commands: bridge.enqueue(host, action, groups, clear) } : { ok: false, error: 'bridge offline' }
);
ipcMain.handle('bridge-mcp', async (_e, msg) => (bridge ? bridge.handleRpc(msg) : null));
ipcMain.handle('plugins-detect', async () => (installer ? installer.detect() : null));
ipcMain.handle('plugins-install', async (_e, { host, years }) =>
  installer ? installer.install(host, { years }) : { ok: false, error: 'installer unavailable' }
);
ipcMain.handle('plugins-uninstall', async (_e, host) => (installer ? installer.uninstall(host) : { ok: false }));
ipcMain.handle('plugins-open-folder', async (_e, which) => {
  try {
    const appDataDir = app.getPath('appData');
    const map = {
      bundle: pluginsResourceDir(),
      bridge: path.join(appDataDir, 'ArchPlan', 'bridge'),
      cad: path.join(appDataDir, 'ArchPlan', 'plugins', 'cad'),
    };
    const target = map[which] || map.bundle;
    fs.mkdirSync(target, { recursive: true });
    const err = await shell.openPath(target);
    return { ok: !err, error: err || undefined, path: target };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});
ipcMain.handle('save-text-file', async (_e, { filename, content, filters }) => {
  if (!mainWindow) return { ok: false };
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '파일 저장',
    defaultPath: filename,
    filters: filters || [{ name: 'All', extensions: ['*'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  fs.writeFileSync(filePath, content, 'utf-8');
  return { ok: true, filePath };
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

// ======================== REFERENCE LIBRARY IPC (v2.2.0) ========================
const REF_STAGES = [
  '01_대지분석_SiteAnalysis',
  '02_컨셉_다이어그램_ConceptDiagram',
  '03_스페이스프로그램_SpaceProgram',
  '04_조닝_동선_ZoningCirculation',
  '05_매스스터디_MassingStudy',
  '06_평면_Plan',
  '07_입면_단면_ElevationSection',
  '08_투시도_외부공간_PerspectiveLandscape',
];

const REF_MEDIA = [
  'A_스케치_Sketch',
  'B_일러스트_다이어그램_Illustrator',
  'C_캐드_도면_CAD',
  'D_포토샵_콜라주_Photoshop',
  'E_3D_모형_렌더_3DModel',
];

const REF_ASSETS = [
  'CAD_Blocks_DWG',
  'Photoshop_Cutouts_PNG',
  'Illustrator_Templates_AI',
  'Textures_PBR',
  'Color_Palettes',
];

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg']);
const ALLOWED_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg',
  '.pdf', '.dwg', '.dxf', '.psd', '.ai', '.skp', '.3dm', '.obj', '.ppt', '.pptx',
]);

ipcMain.handle('ref-pick-folder', async (_event, defaultPath) => {
  if (!mainWindow) return { ok: false };
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: '레퍼런스 라이브러리 폴더 선택',
    defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths.length) return { ok: false, canceled: true };
  return { ok: true, folderPath: filePaths[0] };
});

ipcMain.handle('ref-init-folders', async (_event, baseDir) => {
  try {
    if (!baseDir) return { ok: false, error: '폴더 경로가 비어 있습니다.' };
    let created = 0;
    const ensure = (p) => {
      if (!fs.existsSync(p)) {
        fs.mkdirSync(p, { recursive: true });
        created++;
      }
    };
    ensure(baseDir);
    ensure(path.join(baseDir, '00_임시수집함_Inbox'));
    for (const s of REF_STAGES) {
      ensure(path.join(baseDir, s));
      for (const m of REF_MEDIA) {
        ensure(path.join(baseDir, s, m));
      }
    }
    const assetRoot = path.join(baseDir, '99_템플릿_소스_Assets');
    ensure(assetRoot);
    for (const a of REF_ASSETS) {
      ensure(path.join(assetRoot, a));
    }
    const readmePath = path.join(baseDir, 'README.txt');
    if (!fs.existsSync(readmePath)) {
      fs.writeFileSync(
        readmePath,
        'ArchPlan Studio 건축 디자인 레퍼런스 라이브러리\n권장 파일명: [단계]_[유형]_[매체]_[키워드]_[출처].확장자\n',
        'utf-8'
      );
    }
    return { ok: true, baseDir, created };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

ipcMain.handle('ref-scan-folder', async (_event, baseDir) => {
  try {
    if (!baseDir || !fs.existsSync(baseDir)) {
      return { ok: false, exists: false, files: [] };
    }
    const files = [];
    const walk = (dir, depth = 0) => {
      if (depth > 4 || files.length > 800) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(full, depth + 1);
        } else {
          const ext = path.extname(ent.name).toLowerCase();
          if (!ALLOWED_EXTS.has(ext)) continue;
          const rel = path.relative(baseDir, full);
          const parts = rel.split(path.sep);
          const stage = parts.length > 1 ? parts[0] : '00_임시수집함_Inbox';
          const media = parts.length > 2 ? parts[1] : '기타';
          let size = 0;
          try {
            size = fs.statSync(full).size;
          } catch {}
          files.push({
            name: ent.name,
            relPath: rel,
            fullPath: full,
            stage,
            media,
            ext,
            size,
            isImage: IMAGE_EXTS.has(ext),
          });
        }
      }
    };
    walk(baseDir);
    return { ok: true, exists: true, files };
  } catch (err) {
    return { ok: false, exists: false, files: [], error: String(err) };
  }
});

ipcMain.handle('ref-read-image', async (_event, fullPath) => {
  try {
    if (!fullPath || !fs.existsSync(fullPath)) return { ok: false };
    const stat = fs.statSync(fullPath);
    if (stat.size > 12 * 1024 * 1024) return { ok: false, error: 'Image too large (>12MB)' };
    const ext = path.extname(fullPath).toLowerCase();
    const mime =
      ext === '.png' ? 'image/png'
      : ext === '.webp' ? 'image/webp'
      : ext === '.gif' ? 'image/gif'
      : ext === '.svg' ? 'image/svg+xml'
      : 'image/jpeg';
    const b64 = fs.readFileSync(fullPath).toString('base64');
    return { ok: true, dataUrl: `data:${mime};base64,${b64}` };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

ipcMain.handle('ref-import-files', async (_event, { baseDir, stage, media }) => {
  if (!mainWindow) return { ok: false };
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: '레퍼런스 자료 가져오기 (이미지 · PDF · CAD · PSD)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '건축 레퍼런스', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'pdf', 'dwg', 'dxf', 'psd', 'ai', 'skp', '3dm'] },
        { name: '모든 파일', extensions: ['*'] },
      ],
    });
    if (canceled || !filePaths.length) return { ok: false, canceled: true };
    const targetDir =
      stage === '00_임시수집함_Inbox'
        ? path.join(baseDir, stage)
        : media && media !== 'ALL' && media !== '기타'
        ? path.join(baseDir, stage, media)
        : path.join(baseDir, stage);
    fs.mkdirSync(targetDir, { recursive: true });
    let copied = 0;
    for (const src of filePaths) {
      const dest = path.join(targetDir, path.basename(src));
      fs.copyFileSync(src, dest);
      copied++;
    }
    return { ok: true, copied, targetDir };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

ipcMain.handle('open-path', async (_event, targetPath) => {
  if (!targetPath) return { ok: false };
  const err = await shell.openPath(targetPath);
  return { ok: !err, error: err || undefined };
});

ipcMain.handle('open-external', async (_event, url) => {
  if (!url) return { ok: false };
  await shell.openExternal(url);
  return { ok: true };
});

// ======================== JIBUN AUTO-LOOKUP IPC (v3.0.0) ========================
function wgs84RingToMeters(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const lons = ring.map((c) => Number(c[0]));
  const lats = ring.map((c) => Number(c[1]));
  const cLon = lons.reduce((a, b) => a + b, 0) / lons.length;
  const cLat = lats.reduce((a, b) => a + b, 0) / lats.length;
  const mPerLat = 111320;
  const mPerLon = 111320 * Math.cos((cLat * Math.PI) / 180);
  // Drop duplicate closing point if present; invert Y so -Y is North (matching app convention)
  const pts = ring.map((c) => ({
    x: Math.round((Number(c[0]) - cLon) * mPerLon * 100) / 100,
    y: Math.round(-(Number(c[1]) - cLat) * mPerLat * 100) / 100,
  }));
  if (pts.length > 3) {
    const first = pts[0], last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 0.05) pts.pop();
  }
  return pts;
}

ipcMain.handle('lookup-jibun', async (_event, { address, vworldKey }) => {
  const result = {
    ok: false,
    address,
    lat: null,
    lon: null,
    zoningName: '',
    parcelMeters: [],
    nearby: { roads: [], parks: [], schools: [], transit: [] },
    source: '',
    error: '',
  };

  try {
    // 1. Try VWorld API first if user provided a free VWorld key
    if (vworldKey && vworldKey.trim().length > 8) {
      const key = encodeURIComponent(vworldKey.trim());
      const q = encodeURIComponent(address);
      const geoUrl = `https://api.vworld.kr/req/address?service=address&request=getcoord&version=2.0&crs=epsg:4326&address=${q}&refine=true&simple=false&format=json&type=parcel&key=${key}`;
      const gRes = await fetch(geoUrl);
      const gJson = await gRes.json();
      const pt = gJson?.response?.result?.point;
      if (pt?.x && pt?.y) {
        result.lon = Number(pt.x);
        result.lat = Number(pt.y);
        result.source = 'VWorld API';

        // Continuous cadastral parcel polygon (LP_PA_CBND_BUBUN)
        const pUrl = `https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=${key}&geomFilter=POINT(${result.lon} ${result.lat})&crs=EPSG:4326&format=json&geometry=true`;
        const pRes = await fetch(pUrl);
        const pJson = await pRes.json();
        const feat = pJson?.response?.result?.featureCollection?.features?.[0];
        const coords = feat?.geometry?.coordinates;
        if (coords) {
          const ring = feat.geometry.type === 'MultiPolygon' ? coords[0][0] : coords[0];
          result.parcelMeters = wgs84RingToMeters(ring);
        }

        // Urban zoning district (LT_C_UQ111)
        const zUrl = `https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LT_C_UQ111&key=${key}&geomFilter=POINT(${result.lon} ${result.lat})&crs=EPSG:4326&format=json&geometry=false`;
        const zRes = await fetch(zUrl);
        const zJson = await zRes.json();
        const zFeat = zJson?.response?.result?.featureCollection?.features?.[0];
        if (zFeat?.properties?.uname) {
          result.zoningName = String(zFeat.properties.uname);
        }
        result.ok = true;
      }
    }

    // 2. Free fallback: OpenStreetMap Nominatim Geocoding (no API key needed)
    if (!result.lat || !result.lon) {
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=kr&q=${encodeURIComponent(address)}`;
      const nRes = await fetch(nomUrl, {
        headers: { 'User-Agent': 'ArchPlanStudio/3.0 (desktop architectural planner)' },
      });
      if (nRes.ok) {
        const arr = await nRes.json();
        if (arr && arr[0]) {
          result.lat = Number(arr[0].lat);
          result.lon = Number(arr[0].lon);
          result.source = result.source || 'OpenStreetMap';
          result.ok = true;
        }
      }
    }

    // 3. Query surrounding real context within 300m via Overpass API
    if (result.lat && result.lon) {
      try {
        const ql = `[out:json][timeout:8];(
          way(around:120,${result.lat},${result.lon})["highway"]["name"];
          nwr(around:350,${result.lat},${result.lon})["leisure"="park"]["name"];
          nwr(around:400,${result.lat},${result.lon})["amenity"="school"]["name"];
          nwr(around:450,${result.lat},${result.lon})["railway"="station"]["name"];
        );out tags 25;`;
        const ovRes = await fetch('https://overpass-api.de/api/interpreter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(ql),
        });
        if (ovRes.ok) {
          const ov = await ovRes.json();
          const uniq = (arr) => Array.from(new Set(arr)).slice(0, 4);
          const roads = [], parks = [], schools = [], transit = [];
          for (const el of ov.elements || []) {
            const t = el.tags || {};
            if (!t.name) continue;
            if (t.highway) roads.push(t.name);
            if (t.leisure === 'park') parks.push(t.name);
            if (t.amenity === 'school') schools.push(t.name);
            if (t.railway === 'station') transit.push(t.name);
          }
          result.nearby = {
            roads: uniq(roads),
            parks: uniq(parks),
            schools: uniq(schools),
            transit: uniq(transit),
          };
        }
      } catch {
        // Surrounding context lookup is optional; ignore network timeout
      }
    }

    if (!result.ok) {
      result.error = '주소를 찾지 못했습니다. 지번(시/구/동/번지)을 정확히 입력하거나 토지이용계획확인원/등기부 PDF를 첨부하세요.';
    }
    return result;
  } catch (err) {
    return { ...result, ok: false, error: `네트워크 오프라인 또는 조회 오류: ${String(err)}` };
  }
});

// ======================== WEB CONCEPT MEDIA SEARCH & DOWNLOAD (v3.4.0) ========================
async function fetchJsonTimeout(url, ms = 7000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'ArchPlanStudio/3.4 (architectural reference research)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('search-web-media', async (_event, { query, category = 'all', limit = 16 }) => {
  const q = String(query || '').trim();
  if (!q) return { ok: false, items: [], sources: [], error: '검색어를 입력하세요.' };
  const items = [];
  const sources = [];
  const jobs = [];

  // 1) Openverse (Creative Commons architecture / photography / patterns / materials)
  jobs.push(
    (async () => {
      const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${Math.min(18, limit)}`;
      const d = await fetchJsonTimeout(url, 7500);
      const list = Array.isArray(d.results) ? d.results : [];
      if (list.length) sources.push('Openverse');
      for (const r of list) {
        if (!r.url && !r.thumbnail) continue;
        items.push({
          id: `ov_${r.id}`,
          title: String(r.title || q).slice(0, 90),
          creator: String(r.creator || 'CC Creator').slice(0, 50),
          source: 'Openverse',
          license: String(r.license || 'CC').toUpperCase(),
          licenseUrl: r.license_url || '',
          landingUrl: r.foreign_landing_url || r.url || '',
          thumbUrl: r.thumbnail || r.url,
          fullUrl: r.url || r.thumbnail,
          width: r.width || undefined,
          height: r.height || undefined,
          category,
        });
      }
    })().catch(() => {})
  );

  // 2) Cleveland Museum of Art Open Access (CC0 sculptures, geometric forms, drawings)
  if (category === 'all' || category === 'sculpture' || category === 'geometry' || category === 'material') {
    jobs.push(
      (async () => {
        const url = `https://openaccess-api.clevelandart.org/api/artworks/?q=${encodeURIComponent(q)}&has_image=1&limit=8`;
        const d = await fetchJsonTimeout(url, 7500);
        const list = Array.isArray(d.data) ? d.data : [];
        if (list.length) sources.push('Cleveland');
        for (const r of list) {
          const web = r.images && r.images.web && r.images.web.url;
          if (!web) continue;
          const creator =
            Array.isArray(r.creators) && r.creators[0] && r.creators[0].description
              ? r.creators[0].description
              : 'Cleveland Museum';
          items.push({
            id: `cma_${r.id}`,
            title: String(r.title || q).slice(0, 90),
            creator: String(creator).slice(0, 50),
            source: 'Cleveland',
            license: 'CC0',
            landingUrl: r.url || '',
            thumbUrl: web,
            fullUrl: web,
            category,
          });
        }
      })().catch(() => {})
    );
  }

  // 3) Art Institute of Chicago Open Access (IIIF art, sculptures, architectural drawings)
  jobs.push(
    (async () => {
      const url = `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(q)}&limit=8&fields=id,title,artist_title,image_id`;
      const d = await fetchJsonTimeout(url, 7500);
      const list = Array.isArray(d.data) ? d.data : [];
      const iiif = (d.config && d.config.iiif_url) || 'https://www.artic.edu/iiif/2';
      let added = 0;
      for (const r of list) {
        if (!r.image_id) continue;
        added++;
        items.push({
          id: `aic_${r.id}`,
          title: String(r.title || q).slice(0, 90),
          creator: String(r.artist_title || 'Art Institute of Chicago').slice(0, 50),
          source: 'AIC',
          license: 'Public/Open',
          landingUrl: `https://www.artic.edu/artworks/${r.id}`,
          thumbUrl: `${iiif}/${r.image_id}/full/400,/0/default.jpg`,
          fullUrl: `${iiif}/${r.image_id}/full/843,/0/default.jpg`,
          category,
        });
      }
      if (added) sources.push('AIC');
    })().catch(() => {})
  );

  await Promise.all(jobs);

  // Deduplicate by thumbUrl and cap nicely
  const seen = new Set();
  const dedup = [];
  for (const it of items) {
    if (seen.has(it.thumbUrl)) continue;
    seen.add(it.thumbUrl);
    dedup.push(it);
  }
  return {
    ok: dedup.length > 0,
    items: dedup.slice(0, Math.max(12, limit)),
    sources,
    error: dedup.length === 0 ? '검색 결과가 없거나 오프라인 상태입니다. 영문/간결한 건축 키워드로 다시 시도해 보세요.' : undefined,
  };
});

ipcMain.handle('download-web-media', async (_event, { url, fallbackUrl, filename, saveDir, meta }) => {
  try {
    const tryUrls = [url, fallbackUrl].filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
    let buf = null;
    let contentType = 'image/jpeg';
    for (const u of tryUrls) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch(u, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'ArchPlanStudio/3.4 (architectural reference download)' },
        });
        clearTimeout(t);
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
        if (!ct.startsWith('image/')) continue;
        const arr = Buffer.from(await res.arrayBuffer());
        if (arr.length < 512 || arr.length > 15 * 1024 * 1024) continue;
        buf = arr;
        contentType = ct;
        break;
      } catch {
        // try fallbackUrl
      }
    }
    if (!buf) return { ok: false, error: '원본 이미지를 내려받지 못했습니다 (서버 차단 또는 오프라인).' };

    const extMap = { 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg' };
    const ext = extMap[contentType] || '.jpg';
    const safeName =
      String(filename || `concept_${Date.now()}`)
        .replace(/[^a-zA-Z0-9가-힣._-]+/g, '_')
        .slice(0, 64)
        .replace(/\.(jpg|jpeg|png|webp|gif|svg)$/i, '') + ext;

    const targetDir =
      saveDir && typeof saveDir === 'string' && saveDir.trim()
        ? saveDir
        : path.join(app.getPath('appData'), 'ArchPlan', 'Concept_Media');
    fs.mkdirSync(targetDir, { recursive: true });
    const filePath = path.join(targetDir, safeName);
    fs.writeFileSync(filePath, buf);

    // Append attribution log alongside downloaded images
    try {
      const logPath = path.join(targetDir, '_sources.json');
      let logs = [];
      if (fs.existsSync(logPath)) logs = JSON.parse(fs.readFileSync(logPath, 'utf-8'));
      logs.unshift({ file: safeName, savedAt: new Date().toISOString(), ...(meta || {}) });
      fs.writeFileSync(logPath, JSON.stringify(logs.slice(0, 500), null, 2), 'utf-8');
    } catch {
      /* ignore metadata write error */
    }

    const dataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
    return { ok: true, filePath, dataUrl };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});



