package vn.localwashconnect.kiosk.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Màn hình kiosk toàn màn hình: WebView hiển thị giao diện trong assets/ui. */
public final class MainActivity extends Activity {
    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#06224A"));
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setSupportZoom(false);
        ws.setTextZoom(100);
        ws.setMediaPlaybackRequiresUserGesture(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setLongClickable(false);
        web.setOnLongClickListener(v -> true);
        web.setHapticFeedbackEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return !url.startsWith("file:///android_asset/"); // không cho rời giao diện kiosk
            }
        });
        web.addJavascriptInterface(new KioskBridge(this), "Kiosk");
        setContentView(web);
        web.loadUrl("file:///android_asset/ui/index.html");
    }

    @Override protected void onResume() {
        super.onResume();
        hideSystemBars();
        tryLockTask();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        // Cờ kiểu cũ chạy được trên mọi đời Android (8 trở lên). Lệnh kiểu mới chỉ có từ Android 11 (API 30)
        // nên phải kiểm tra phiên bản trước, và để trong lớp riêng để máy đời cũ không bao giờ nạp tới.
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        if (Build.VERSION.SDK_INT >= 30) Api30.hideSystemBars(getWindow());
    }

    boolean isDeviceOwner() {
        DevicePolicyManager dpm = getSystemService(DevicePolicyManager.class);
        return dpm != null && dpm.isDeviceOwnerApp(getPackageName());
    }

    /** Nếu ứng dụng là Device Owner: khóa cứng vào kiosk (không thoát được bằng nút Home/Back/đa nhiệm). */
    private void tryLockTask() {
        try {
            if (!isDeviceOwner()) return;
            if (!((KioskApp) getApplication()).prefs().getBoolean("lockTask", true)) return;
            DevicePolicyManager dpm = getSystemService(DevicePolicyManager.class);
            ComponentName admin = new ComponentName(this, AdminReceiver.class);
            dpm.setLockTaskPackages(admin, new String[]{getPackageName()});
            startLockTask();
        } catch (Exception e) {
            KioskApp.LOG.warn("Lock task: " + e.getMessage());
        }
    }

    /** Nhân viên thoát kiosk để bảo trì thiết bị (sau khi nhập PIN). */
    void exitKiosk() {
        runOnUiThread(() -> {
            try { stopLockTask(); } catch (Exception ignored) { }
            ((KioskApp) getApplication()).prefs().edit().putBoolean("lockTask", false).apply();
            try { startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
            catch (Exception ignored) { }
        });
    }

    void relock() {
        ((KioskApp) getApplication()).prefs().edit().putBoolean("lockTask", true).apply();
        runOnUiThread(this::tryLockTask);
    }

    @Override public void onBackPressed() { /* kiosk: bỏ qua nút Back */ }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP || k == KeyEvent.KEYCODE_APP_SWITCH) return true;
        return super.dispatchKeyEvent(e);
    }

    @Override protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
