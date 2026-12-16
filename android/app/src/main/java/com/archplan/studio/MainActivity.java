package com.archplan.studio;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new AndroidFileBridge(), "ArchPlanAndroid");
        }
    }

    public class AndroidFileBridge {
        @JavascriptInterface
        public String saveFile(String filename, String content, String mimeType, boolean isBase64) {
            try {
                String safeName = (filename == null || filename.trim().isEmpty())
                        ? ("archplan_" + System.currentTimeMillis() + ".bin")
                        : filename.replaceAll("[\\\\/:*?\"<>|]+", "_");
                String mime = (mimeType == null || mimeType.trim().isEmpty())
                        ? "application/octet-stream"
                        : mimeType.split(";")[0].trim();

                byte[] bytes;
                if (isBase64) {
                    String raw = content;
                    int comma = raw.indexOf(',');
                    if (comma >= 0) raw = raw.substring(comma + 1);
                    bytes = Base64.decode(raw, Base64.DEFAULT);
                } else {
                    bytes = content.getBytes(StandardCharsets.UTF_8);
                }

                String savedLabel;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                    cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ArchPlan");
                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) throw new Exception("MediaStore insert failed");
                    try (OutputStream os = resolver.openOutputStream(uri)) {
                        if (os == null) throw new Exception("OutputStream null");
                        os.write(bytes);
                        os.flush();
                    }
                    savedLabel = "Downloads/ArchPlan/" + safeName;
                } else {
                    File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "ArchPlan");
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    savedLabel = out.getAbsolutePath();
                }

                final String toastMsg = "저장 완료: " + savedLabel;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, toastMsg, Toast.LENGTH_SHORT).show());
                return "OK:" + savedLabel;
            } catch (Exception e) {
                return "ERR:" + e.getMessage();
            }
        }
    }
}
