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
    public long tickMs = 200;
    public int recoveryWaitS = 20;
    public long anprPollMs = 3000;
    public int anprMaxAgeS = 180;
    /** Xe vào làn khi khoang còn bận với khách trước: nhớ biển số tối đa ngần này giây để mời ngay khi khoang trống (ANPR-14). Máy chủ cho tối đa 900. */
    public int anprQueueS = 900;

    // ----- Tự rửa -----
    /** Đã trả tiền mà quá ngần này giây không bấm Bắt đầu thì bỏ dở lượt (máy chủ ghi credit). */
    public int selfStartTimeoutS = 300;
    /** Mất kết nối bộ điều khiển quá ngần này giây khi đang tự rửa thì dừng lượt. */
    public int selfOfflineFaultS = 20;
    /** Mất điện giữa lúc tự rửa: gián đoạn dài hơn ngần này giây thì dừng lượt thay vì chạy tiếp. */
    public int selfRecoveryMaxGapS = 30;
    /** Tạm dừng lâu hơn ngần này giây thì tự chạy tiếp, để khoang không bị giữ mãi. */
    public int pauseMaxS = 120;
    /** Số giây cộng thêm vào thời gian tối đa gửi kèm lệnh bật chức năng (bộ điều khiển tự tắt sau đó). */
    public int functionGuardS = 5;
    /** Thử bật/tắt chức năng không được ngần này lần liên tiếp thì dừng lượt. */
    public int functionMaxFailures = 4;
    /** Chu kỳ hỏi máy chủ về lượt đang tự rửa, để làm theo nhân viên. */
    public long visitPollMs = 3000;

    /** Khoang có nút Bắt đầu và Tạm dừng nối vào bộ điều khiển (30012, 30013). Tắt thì bỏ qua hai thanh ghi này (BTN-01). */
    public boolean bayButtons = false;

    /** Màn hình này coi đây là khoang số mấy, để so với số khoang bộ điều khiển báo. 0 = không so (LNK-03). */
    public int bayNumber = 0;
    /** Xe vừa rửa xong đang chạy ra: camera đọc lại biển này trong ngần này giây thì không coi là khách mới (ANPR-11). */
    public int washedPlateS = 120;

    // ----- Tiền mặt -----
    /** Mỗi xung của máy nhận tiền giấy ứng với bao nhiêu đồng. */
    public int cashPulseValue = 10000;
}
