package com.pulse.expense;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {

    private File otaDir;
    private File otaIndexFile;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        otaDir = new File(getFilesDir(), "ota");
        otaIndexFile = new File(otaDir, "index.html");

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
                this.bridge.setServerBasePath(otaDir.getAbsolutePath());
            }
        }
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
        public boolean applyOtaHtml(String html) {
            if (html == null || html.length() < 1024) return false;
            try {
                if (!otaDir.exists() && !otaDir.mkdirs()) return false;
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
