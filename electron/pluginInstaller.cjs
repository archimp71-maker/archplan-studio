'use strict';
/**
 * Plugin installer for ArchPlan Bridge host plugins (SketchUp / CAD / Revit).
 * Copies bundled plugin files from <resources>/plugins into the per-user plugin folders.
 * Never needs admin rights (everything goes under %APPDATA%).
 */
const fs = require('fs');
const path = require('path');

const REVIT_YEARS = ['2022', '2023', '2024', '2025', '2026'];

function copyRecursive(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) copyRecursive(path.join(src, name), path.join(dst, name));
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function listDirs(p) {
  try {
    return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

function createInstaller({ pluginsDir, appDataDir }) {
  const paths = {
    sketchupRoot: path.join(appDataDir, 'SketchUp'),
    autodeskPlugins: path.join(appDataDir, 'Autodesk', 'ApplicationPlugins'),
    revitAddins: path.join(appDataDir, 'Autodesk', 'Revit', 'Addins'),
    archplanCad: path.join(appDataDir, 'ArchPlan', 'plugins', 'cad'),
    archplanRevit: path.join(appDataDir, 'ArchPlan', 'plugins', 'revit'),
  };

  function sketchupPluginDirs() {
    // %APPDATA%\SketchUp\SketchUp 2024\SketchUp\Plugins
    return listDirs(paths.sketchupRoot)
      .filter((n) => /^SketchUp \d{4}$/i.test(n))
      .map((n) => ({ version: n.replace(/\D/g, ''), dir: path.join(paths.sketchupRoot, n, 'SketchUp', 'Plugins') }));
  }

  function revitYearsDetected() {
    return listDirs(paths.revitAddins).filter((n) => REVIT_YEARS.includes(n));
  }

  function bundled() {
    const has = (...p) => fs.existsSync(path.join(pluginsDir, ...p));
    return {
      sketchup: has('sketchup', 'archplan_bridge.rb'),
      sketchupRbz: has('ArchPlanBridge_SketchUp.rbz'),
      cad: has('cad', 'archplan_bridge.lsp'),
      cadBundle: has('cad', 'ArchPlanBridge.bundle', 'PackageContents.xml'),
      revitYears: REVIT_YEARS.filter((y) => has('revit', y, 'ArchPlanBridge.dll')),
      revitTemplate: has('revit', 'ArchPlanBridge.addin.template'),
    };
  }

  function detect() {
    const b = bundled();
    const su = sketchupPluginDirs().map((s) => ({
      ...s,
      installed: fs.existsSync(path.join(s.dir, 'archplan_bridge.rb')),
    }));
    const revitDetected = revitYearsDetected();
    const revit = REVIT_YEARS.map((y) => ({
      year: y,
      detected: revitDetected.includes(y),
      bundled: b.revitYears.includes(y),
      installed: fs.existsSync(path.join(paths.revitAddins, y, 'ArchPlanBridge.addin')),
    }));
    return {
      pluginsDir,
      bundled: b,
      sketchup: { versions: su, rbz: b.sketchupRbz ? path.join(pluginsDir, 'ArchPlanBridge_SketchUp.rbz') : '' },
      cad: {
        autocadBundleInstalled: fs.existsSync(path.join(paths.autodeskPlugins, 'ArchPlanBridge.bundle', 'PackageContents.xml')),
        autodeskDetected: fs.existsSync(path.join(appDataDir, 'Autodesk')),
        lspPath: path.join(paths.archplanCad, 'archplan_bridge.lsp'),
        lspInstalled: fs.existsSync(path.join(paths.archplanCad, 'archplan_bridge.lsp')),
      },
      revit,
    };
  }

  function installSketchup() {
    const b = bundled();
    if (!b.sketchup) return { ok: false, error: 'SketchUp 플러그인 파일이 패키지에 없습니다.' };
    let targets = sketchupPluginDirs();
    const done = [];
    if (!targets.length) {
      return {
        ok: false,
        error:
          'SketchUp 사용자 폴더(%APPDATA%\\SketchUp\\SketchUp 20XX)를 찾지 못했습니다. SketchUp을 한 번 실행한 뒤 다시 시도하거나, 확장 프로그램 관리자에서 .rbz 파일로 설치하세요.',
        rbz: b.sketchupRbz ? path.join(pluginsDir, 'ArchPlanBridge_SketchUp.rbz') : '',
      };
    }
    for (const t of targets) {
      copyRecursive(path.join(pluginsDir, 'sketchup', 'archplan_bridge.rb'), path.join(t.dir, 'archplan_bridge.rb'));
      copyRecursive(path.join(pluginsDir, 'sketchup', 'archplan_bridge'), path.join(t.dir, 'archplan_bridge'));
      done.push(`SketchUp ${t.version}`);
    }
    return { ok: true, installed: done, note: 'SketchUp을 다시 시작하면 [확장 프로그램 ▸ ArchPlan Bridge] 메뉴가 생깁니다.' };
  }

  function installCad() {
    const b = bundled();
    if (!b.cad) return { ok: false, error: 'CAD 플러그인 파일이 패키지에 없습니다.' };
    const done = [];
    copyRecursive(path.join(pluginsDir, 'cad', 'archplan_bridge.lsp'), path.join(paths.archplanCad, 'archplan_bridge.lsp'));
    done.push('ZWCAD·BricsCAD용 LISP');
    if (b.cadBundle) {
      copyRecursive(path.join(pluginsDir, 'cad', 'ArchPlanBridge.bundle'), path.join(paths.autodeskPlugins, 'ArchPlanBridge.bundle'));
      done.push('AutoCAD 자동 로드 번들');
    }
    return {
      ok: true,
      installed: done,
      lspPath: path.join(paths.archplanCad, 'archplan_bridge.lsp'),
      note:
        'AutoCAD는 재시작 시 자동 로드됩니다. ZWCAD·BricsCAD는 APPLOAD → 시작하기 세트(Startup Suite)에 위 LISP 파일을 추가하세요. 명령어: APBUILD, APSYNC, APSEND, APHELP',
    };
  }

  function installRevit(years) {
    const b = bundled();
    if (!b.revitYears.length || !b.revitTemplate) return { ok: false, error: 'Revit 애드인(DLL)이 패키지에 없습니다.' };
    const detected = revitYearsDetected();
    let targets = Array.isArray(years) && years.length ? years : detected;
    if (!targets.length) targets = b.revitYears.slice();
    targets = targets.filter((y) => b.revitYears.includes(y));
    const tpl = fs.readFileSync(path.join(pluginsDir, 'revit', 'ArchPlanBridge.addin.template'), 'utf-8');
    const done = [];
    for (const y of targets) {
      const dllDir = path.join(paths.archplanRevit, y);
      copyRecursive(path.join(pluginsDir, 'revit', y), dllDir);
      const dllPath = path.join(dllDir, 'ArchPlanBridge.dll');
      const addinDir = path.join(paths.revitAddins, y);
      fs.mkdirSync(addinDir, { recursive: true });
      const xmlPath = dllPath.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      fs.writeFileSync(path.join(addinDir, 'ArchPlanBridge.addin'), tpl.split('{{ASSEMBLY_PATH}}').join(xmlPath), 'utf-8');
      done.push(`Revit ${y}`);
    }
    return { ok: true, installed: done, note: 'Revit을 다시 시작하면 리본에 [ArchPlan] 탭이 생깁니다. (처음 로드 시 "항상 로드" 선택)' };
  }

  function install(host, opts) {
    try {
      if (host === 'sketchup') return installSketchup();
      if (host === 'cad') return installCad();
      if (host === 'revit') return installRevit(opts && opts.years);
      if (host === 'all') {
        const r = { sketchup: installSketchup(), cad: installCad(), revit: installRevit() };
        return { ok: r.sketchup.ok || r.cad.ok || r.revit.ok, results: r };
      }
      return { ok: false, error: 'unknown host' };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }

  function uninstall(host) {
    const rm = (p) => {
      try {
        fs.rmSync(p, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    };
    if (host === 'sketchup') {
      for (const t of sketchupPluginDirs()) {
        rm(path.join(t.dir, 'archplan_bridge.rb'));
        rm(path.join(t.dir, 'archplan_bridge'));
      }
    } else if (host === 'cad') {
      rm(path.join(paths.autodeskPlugins, 'ArchPlanBridge.bundle'));
      rm(paths.archplanCad);
    } else if (host === 'revit') {
      for (const y of REVIT_YEARS) rm(path.join(paths.revitAddins, y, 'ArchPlanBridge.addin'));
      rm(paths.archplanRevit);
    }
    return { ok: true };
  }

  return { detect, install, uninstall, paths };
}

module.exports = { createInstaller, REVIT_YEARS };
