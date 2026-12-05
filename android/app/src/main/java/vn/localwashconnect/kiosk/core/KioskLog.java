package vn.localwashconnect.kiosk.core;

public interface KioskLog {
    void info(String msg);
    void warn(String msg);
    void error(String msg, Throwable t);

    KioskLog STDOUT = new KioskLog() {
        public void info(String m) { System.out.println("[I] " + m); }
        public void warn(String m) { System.out.println("[W] " + m); }
        public void error(String m, Throwable t) { System.out.println("[E] " + m + (t != null ? ": " + t : "")); }
    };
}
