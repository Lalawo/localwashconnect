package vn.localwashconnect.kiosk.core;

/**
 * Mã chức năng thiết bị (trường deviceFunction của một công đoạn) và số tương ứng trong bảng thanh ghi
 * (docs/BANG-THANH-GHI-PLC.md). Tên do WashConnect cấu hình; kiosk chỉ bật được những tên có ở đây.
 */
public final class Functions {
    private Functions() { }

    /** Vị trí trong mảng = mã số ghi xuống PLC. 0 = không bật gì. */
    private static final String[] NAMES = {"", "WATER", "FOAM", "BRUSH", "WAX", "DRY", "UNDERBODY", "VACUUM", "AIR"};

    /** Mã số của một tên chức năng, 0 nếu tên rỗng hoặc kiosk không biết. */
    public static int code(String name) {
        if (name == null) return 0;
        String n = name.trim().toUpperCase();
        for (int i = 1; i < NAMES.length; i++) if (NAMES[i].equals(n)) return i;
        return 0;
    }

    public static String name(int code) { return code > 0 && code < NAMES.length ? NAMES[code] : null; }

    public static boolean known(String name) { return code(name) > 0; }
}
