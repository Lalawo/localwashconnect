package vn.localwashconnect.kiosk.core;

public final class ApiException extends Exception {
    public final int status;       // 0 = lỗi mạng
    public final String code;      // ví dụ BAY_BUSY, METHOD_NOT_AVAILABLE

    public ApiException(String message, int status, String code) {
        super(message);
        this.status = status; this.code = code;
    }

    public boolean isNetwork() { return status == 0; }
    public static ApiException network(String m) { return new ApiException(m, 0, null); }
}
