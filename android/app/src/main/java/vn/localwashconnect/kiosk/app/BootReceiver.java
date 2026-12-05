package vn.localwashconnect.kiosk.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Bật máy (hoặc vừa cập nhật ứng dụng) là tự mở kiosk. */
public final class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        KioskApp app = (KioskApp) ctx.getApplicationContext();
        if (app.isConfigured()) app.startService();
        try {
            Intent i = new Intent(ctx, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception e) {
            // Android 10+ chặn mở màn hình từ nền, trừ khi ứng dụng là màn hình chính (Home) hoặc Device Owner.
            KioskApp.LOG.warn("Không tự mở được màn hình: " + e.getMessage());
        }
    }
}
