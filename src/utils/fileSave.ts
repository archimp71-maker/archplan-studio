/**
 * Universal file saver for Windows Electron, Android Capacitor (ArchPlanAndroid JS bridge), and Web browsers.
 */

interface AndroidBridgeWindow extends Window {
  ArchPlanAndroid?: {
    saveFile: (filename: string, content: string, mimeType: string, isBase64: boolean) => string;
  };
}

export function saveTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): string | null {
  const android = (window as AndroidBridgeWindow).ArchPlanAndroid;
  if (android?.saveFile) {
    const r = android.saveFile(filename, content, mime, false);
    if (r.startsWith('OK:')) return r.slice(3);
  }
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return null;
}

export function saveDataUrlDownload(filename: string, dataUrl: string): string | null {
  const android = (window as AndroidBridgeWindow).ArchPlanAndroid;
  if (android?.saveFile && dataUrl.startsWith('data:')) {
    const mimeMatch = dataUrl.match(/^data:([^;]+);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const r = android.saveFile(filename, dataUrl, mime, true);
    if (r.startsWith('OK:')) return r.slice(3);
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
  return null;
}
