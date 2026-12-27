package vn.localwashconnect.kiosk.core;

/**
 * Giao diện chung cho mọi loại máy rửa và bộ điều khiển khoang tự rửa.
 * Thêm hãng máy mới = viết một lớp mới theo giao diện này.
 * Mọi lệnh đều chặn (blocking) tới khi máy xác nhận hoặc hết giờ; không bao giờ gửi lại lệnh mù.
 */
public interface MachineDriver {
    interface Listener { void onStatus(MachineStatus status); }

    String name();
    /** Số khoang mà bộ điều khiển tự báo (30014), 0 nếu nó không báo (LNK-03). */
    default int bayCode() { return 0; }
    void start(Listener listener);
    void stop();
    MachineStatus status();

    /**
     * Rửa tự động: chạy chương trình rửa. Ném lỗi nếu máy không xác nhận.
     * plan = kế hoạch công đoạn lấy từ quy trình của lượt, mỗi phần tử {mã chức năng, số giây};
     * null hoặc rỗng thì máy chạy theo chương trình có sẵn của nó.
     */
    void startProgram(int programId, int optionsMask, int seq, int expectedDurationS, int[][] plan) throws Exception;
    void softStop(int seq) throws Exception;
    void resetFault(int seq) throws Exception;

    /**
     * Tự rửa: bật MỘT chức năng (WATER, FOAM...) và tắt mọi chức năng khác; function = null là tắt hết.
     * maxSeconds: bộ điều khiển phải tự tắt sau ngần ấy giây dù kiosk có treo.
     */
    void setFunction(String function, int maxSeconds, int seq) throws Exception;

    /** Thiết bị tại trạm có làm được chức năng này không (đã khai báo relay hoặc PLC biết mã). */
    boolean supportsFunction(String function);

    /** Có máy nhận tiền giấy nối qua driver này không. */
    boolean supportsCash();

    /** Mở hoặc khóa khe nhận tiền. Chỉ mở khi phiên đang chờ trả tiền. */
    void setCashEnabled(boolean on) throws Exception;

    /**
     * Rửa tự động: HOÀN TẤT có kéo dài tới khi xe rời khoang không, tức là lúc máy về SẴN SÀNG là lúc xe ra (EXIT-02).
     * false khi HOÀN TẤT chỉ kết thúc theo giờ đặt sẵn: kiosk không được coi đó là giờ xe ra (EXIT-03).
     */
    default boolean sensesExit() { return true; }
}
