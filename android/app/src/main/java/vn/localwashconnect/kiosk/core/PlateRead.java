package vn.localwashconnect.kiosk.core;

/** Một lần camera đọc được biển số, đã đưa về cùng một dạng cho mọi hãng camera. */
public final class PlateRead {
    /** Đọc chưa đủ chắc chắn thì kiosk hỏi khách xác nhận (máy chủ mặc định hỏi khi dưới 90). */
    static final int UNSURE = 50, NOT_REPORTED = 80;

    public final String plate;
    /** 0 đến 100. */
    public final int confidence;
    /** Mã lần đọc của camera, để camera gửi lại cùng một lần đọc thì không tính hai lần. */
    public final String eventId;
    /** Kênh của camera (đầu đọc nhiều camera dùng chung một IP), "" nếu không có. */
    public final String channel;

    PlateRead(String plate, int confidence, String eventId, String channel) {
        this.plate = plate; this.confidence = confidence; this.eventId = eventId; this.channel = channel;
    }

    /** Trả null nếu chữ camera gửi không phải biển số. confidence âm nghĩa là camera không báo độ chắc chắn. */
    static PlateRead of(String raw, double confidence, String eventId, String channel) {
        String k = PlateText.key(raw);
        if (!PlateText.plausible(k)) return null;
        double c = confidence < 0 ? NOT_REPORTED : confidence > 0 && confidence <= 1 ? confidence * 100 : confidence > 100 ? confidence * 100 / 255 : confidence;
        // Không đúng kiểu biển Việt Nam thì chắc camera đọc sót hoặc nhầm ký tự: luôn để khách xác nhận.
        if (!PlateText.wellFormed(k)) c = Math.min(c, UNSURE);
        return new PlateRead(k, (int) Math.max(0, Math.min(100, Math.round(c))), eventId, channel == null ? "" : channel);
    }
}
