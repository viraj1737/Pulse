package com.pulse.expense;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private File otaDir;
    private File otaIndexFile;
    private ActivityResultLauncher<Intent> filePickerLauncher;
    private ActivityResultLauncher<String[]> openDocFallbackLauncher;
    private String pendingPickPurpose = "statement";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        otaDir = new File(getFilesDir(), "ota");
        otaIndexFile = new File(otaDir, "index.html");

        // Clear stale OTA HTML whenever a newer APK is installed or updated
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            long apkUpdatedAt = pi.lastUpdateTime;
            SharedPreferences prefs = getSharedPreferences("pulse_ota_prefs", MODE_PRIVATE);
            long prevUpdatedAt = prefs.getLong("apk_updated_at", -1L);
            if (apkUpdatedAt != prevUpdatedAt) {
                if (otaIndexFile.exists()) otaIndexFile.delete();
                prefs.edit().putLong("apk_updated_at", apkUpdatedAt).apply();
            }
        } catch (Exception ignored) {}

        filePickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            res -> handlePickedUri(res.getData() != null ? res.getData().getData() : null)
        );
        openDocFallbackLauncher = registerForActivityResult(
            new ActivityResultContracts.OpenDocument(),
            uri -> handlePickedUri(uri)
        );

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        applySystemBarAppearance(false);

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(Color.parseColor("#050608"));
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebSettings settings = this.bridge.getWebView().getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setAllowFileAccess(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            this.bridge.getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
            this.bridge.getWebView().addJavascriptInterface(new PulseNativeBridge(), "PulseNative");

            if (otaIndexFile.exists() && otaIndexFile.length() > 1024) {
                ensureOtaVendorAssets();
                this.bridge.setServerBasePath(otaDir.getAbsolutePath());
            }
        }
    }

    private void handlePickedUri(Uri uri) {
        if (uri == null || this.bridge == null || this.bridge.getWebView() == null) return;
        final String purpose = pendingPickPurpose;
        new Thread(() -> {
            try {
                String filename = "statement";
                try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        if (idx >= 0 && cursor.getString(idx) != null) filename = cursor.getString(idx);
                    }
                }
                String mime = getContentResolver().getType(uri);
                if (!filename.contains(".") && "application/pdf".equalsIgnoreCase(mime)) {
                    filename = filename + ".pdf";
                }
                final String finalName = filename;
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                try (InputStream is = getContentResolver().openInputStream(uri)) {
                    if (is == null) return;
                    byte[] buf = new byte[16384];
                    int read;
                    int total = 0;
                    while ((read = is.read(buf)) != -1 && total < 25 * 1024 * 1024) {
                        baos.write(buf, 0, read);
                        total += read;
                    }
                }
                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                String js = "window.__onNativeFilePicked && window.__onNativeFilePicked("
                    + JSONObject.quote(purpose) + ","
                    + JSONObject.quote(finalName) + ","
                    + JSONObject.quote(b64) + ");";
                runOnUiThread(() -> {
                    if (bridge != null && bridge.getWebView() != null) {
                        bridge.getWebView().evaluateJavascript(js, null);
                    }
                });
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : "Could not read selected file";
                String jsErr = "window.toast && window.toast(" + JSONObject.quote("File error: " + msg) + ");";
                runOnUiThread(() -> {
                    if (bridge != null && bridge.getWebView() != null) {
                        bridge.getWebView().evaluateJavascript(jsErr, null);
                    }
                });
            }
        }).start();
    }

    private void ensureOtaVendorAssets() {
        try {
            File vendorDir = new File(otaDir, "vendor");
            if (!vendorDir.exists()) vendorDir.mkdirs();
            String[] files = { "pdf.min.mjs", "pdf.worker.min.mjs" };
            for (String f : files) {
                File target = new File(vendorDir, f);
                if (target.exists() && target.length() > 1024) continue;
                try (InputStream is = getAssets().open("public/vendor/" + f);
                     FileOutputStream fos = new FileOutputStream(target)) {
                    byte[] buf = new byte[16384];
                    int r;
                    while ((r = is.read(buf)) != -1) fos.write(buf, 0, r);
                } catch (Exception ignored) {}
            }
        } catch (Exception ignored) {}
    }

    private void applySystemBarAppearance(boolean isLight) {
        runOnUiThread(() -> {
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(isLight);
                controller.setAppearanceLightNavigationBars(isLight);
            }
            View content = findViewById(android.R.id.content);
            if (content != null) {
                content.setBackgroundColor(Color.parseColor(isLight ? "#f3f5f9" : "#050608"));
            }
        });
    }

    public class PulseNativeBridge {
        @JavascriptInterface
        public void pickFile(String purpose) {
            pendingPickPurpose = purpose != null ? purpose : "statement";
            runOnUiThread(() -> {
                try {
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("*/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    if (filePickerLauncher != null) {
                        filePickerLauncher.launch(Intent.createChooser(pick, "Select statement or backup"));
                    } else if (openDocFallbackLauncher != null) {
                        openDocFallbackLauncher.launch(new String[] { "*/*" });
                    }
                } catch (Exception e) {
                    if (openDocFallbackLauncher != null) {
                        openDocFallbackLauncher.launch(new String[] { "*/*" });
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean applyOtaHtml(String html) {
            if (html == null || html.length() < 1024) return false;
            try {
                if (!otaDir.exists() && !otaDir.mkdirs()) return false;
                ensureOtaVendorAssets();
                File tmp = new File(otaDir, "index.html.tmp");
                try (FileOutputStream fos = new FileOutputStream(tmp)) {
                    fos.write(html.getBytes(StandardCharsets.UTF_8));
                    fos.flush();
                }
                if (otaIndexFile.exists()) otaIndexFile.delete();
                if (!tmp.renameTo(otaIndexFile)) return false;

                runOnUiThread(() -> {
                    if (bridge != null) {
                        bridge.setServerBasePath(otaDir.getAbsolutePath());
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void resetOta() {
            if (otaIndexFile.exists()) otaIndexFile.delete();
            runOnUiThread(() -> {
                if (bridge != null) {
                    bridge.setServerAssetPath("public");
                }
            });
        }

        @JavascriptInterface
        public boolean isUsingOta() {
            return otaIndexFile.exists() && otaIndexFile.length() > 1024;
        }

        @JavascriptInterface
        public void setThemeLight(boolean isLight) {
            applySystemBarAppearance(isLight);
        }

        @JavascriptInterface
        public boolean exportFile(String filename, String content, String mimeType) {
            try {
                File out = new File(getCacheDir(), filename);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                    fos.flush();
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", out);
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType(mimeType != null ? mimeType : "text/plain");
                share.putExtra(Intent.EXTRA_STREAM, uri);
                share.putExtra(Intent.EXTRA_SUBJECT, filename);
                share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(share, "Save or Share " + filename));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void copyText(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("PULSE", text));
            });
        }

        @JavascriptInterface
        public void haptic(String style) {
            runOnUiThread(() -> {
                View decor = getWindow().getDecorView();
                int code = HapticFeedbackConstants.KEYBOARD_TAP;
                if ("medium".equals(style) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    code = HapticFeedbackConstants.CONTEXT_CLICK;
                } else if ("success".equals(style) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    code = HapticFeedbackConstants.CONFIRM;
                } else if ("tick".equals(style)) {
                    code = HapticFeedbackConstants.CLOCK_TICK;
                }
                decor.performHapticFeedback(code);
            });
        }
    }
}
