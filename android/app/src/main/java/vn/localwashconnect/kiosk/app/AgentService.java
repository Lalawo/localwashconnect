package vn.localwashconnect.kiosk.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Dịch vụ nền (foreground) giữ cho tiến trình kiosk không bị Android tắt khi đang giám sát máy rửa. */
public final class AgentService extends Service {
    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("kiosk", "Kiosk máy rửa", NotificationManager.IMPORTANCE_LOW));
        PendingIntent pi = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, "kiosk")
            .setContentTitle("LocalWashConnect đang chạy")
            .setContentText("Đang giám sát máy rửa")
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setContentIntent(pi)
            .setOngoing(true)
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, n);
        } catch (Exception e) {
            KioskApp.LOG.warn("startForeground: " + e.getMessage());
        }
        return START_STICKY;
    }
}
