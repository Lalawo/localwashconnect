package vn.localwashconnect.kiosk.core;

/**
 * Giao diện chung cho mọi loại máy rửa. Thêm hãng máy mới = viết một lớp mới theo giao diện này.
 * Mọi lệnh đều chặn (blocking) tới khi máy xác nhận hoặc hết giờ; không bao giờ gửi lại lệnh mù.
 */
public interface MachineDriver {
    interface Listener { void onStatus(MachineStatus status); }

    String name();
    void start(Listener listener);
    void stop();
    MachineStatus status();

    /** Chạy chương trình rửa. Ném lỗi nếu máy không xác nhận. */
    void startProgram(int programId, int optionsMask, int seq, int expectedDurationS) throws Exception;
    void softStop(int seq) throws Exception;
    void resetFault(int seq) throws Exception;
}
