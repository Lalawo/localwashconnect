package vn.localwashconnect.kiosk.app;

import android.annotation.TargetApi;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;

/**
 * Các lệnh chỉ có từ Android 11 (API 30). Tách ra lớp riêng và chỉ gọi sau khi đã kiểm tra
 * Build.VERSION.SDK_INT, để thiết bị Android 8 đến 10 không bao giờ nạp lớp này.
 */
@TargetApi(30)
final class Api30 {
    private Api30() { }

    static void hideSystemBars(Window w) {
        WindowInsetsController c = w.getInsetsController();
        if (c == null) return;
        c.hide(WindowInsets.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
