package vn.localwashconnect.kiosk.core;

/** Các mốc thời gian của luồng bán hàng (có thể chỉnh để chạy thử nhanh). */
public final class KioskSettings {
    public String softwareVersion = "0.1.0";
    public long paymentPollMs = 2500;
    public int positioningTimeoutS = 300;
    public int doneScreenS = 25;
    public int failScreenS = 60;
    public int expiredScreenS = 10;
    public int paidMachineWaitS = 90;
    public int washingOfflineFaultS = 600;
    public int heartbeatS = 30;
    public int configRefreshS = 300;
    public int commandsPollS = 15;
    public long outboxFlushMs = 3000;
    public int backendOfflineS = 90;
    public long tickMs = 300;
    public int recoveryWaitS = 20;
    public long anprPollMs = 3000;
    public int anprMaxAgeS = 180;
}
