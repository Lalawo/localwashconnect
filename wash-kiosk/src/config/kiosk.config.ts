/**
 * Cấu hình kiosk theo từng trạm. Giá, gói và chương trình rửa KHÔNG nằm ở đây: kiosk lấy từ Wash Management Platform.
 * Ở đây chỉ có định danh thiết bị, chế độ chạy và các ngưỡng thời gian của giao diện.
 */
export type KioskMode = "demo" | "live";

export interface KioskConfig {
  mode: KioskMode;
  kioskId: string;
  washSiteId: string;
  siteName: string;
  hotline: string;
  apiBaseUrl: string;
  washWsUrl?: string;
  defaultLanguage: "vi" | "en";
  anpr: {
    /** Độ tin cậy từ mức này trở lên coi là "Đã nhận diện"; thấp hơn thì nhắc khách kiểm tra kỹ. */
    confidenceThreshold: number;
    /**
     * Tự xác nhận khi độ tin cậy ≥ ngưỡng này (đếm ngược autoConfirmSeconds rồi đi tiếp).
     * Đặt > 1 để luôn bắt khách bấm xác nhận, tránh nhận nhầm xe.
     */
    autoConfirmThreshold: number;
    autoConfirmSeconds: number;
  };
  timeouts: {
    /** Khách bỏ dở ở bước chọn dịch vụ / nhận diện: quay về màn hình chờ. */
    idleSeconds: number;
    /** Mã thanh toán hết hạn. */
    paymentSeconds: number;
    /** Màn hình hoàn thành tự về màn hình chờ. */
    completedResetSeconds: number;
    /** Màn hình lỗi tự về màn hình chờ. */
    errorResetSeconds: number;
    /** Mất kết nối máy rửa quá thời gian này khi đang rửa thì báo lỗi máy. */
    washHeartbeatSeconds: number;
  };
}

const env = (k: string, d: string): string => {
  const v = typeof process !== "undefined" ? process.env[k] : undefined;
  return v && v.trim() ? v.trim() : d;
};

export const kioskConfig: KioskConfig = {
  mode: (process.env.NEXT_PUBLIC_KIOSK_MODE === "live" ? "live" : "demo") as KioskMode,
  kioskId: env("NEXT_PUBLIC_KIOSK_ID", "KIOSK-001"),
  washSiteId: env("NEXT_PUBLIC_WASH_SITE_ID", "SITE-HCM-01"),
  siteName: env("NEXT_PUBLIC_SITE_NAME", "AUTO WASH Quận 7"),
  hotline: env("NEXT_PUBLIC_HOTLINE", "1900 1234"),
  apiBaseUrl: env("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8080"),
  washWsUrl: process.env.NEXT_PUBLIC_WASH_WS_URL || undefined,
  defaultLanguage: "vi",
  anpr: { confidenceThreshold: 0.85, autoConfirmThreshold: 1.01, autoConfirmSeconds: 5 },
  timeouts: { idleSeconds: 90, paymentSeconds: 300, completedResetSeconds: 20, errorResetSeconds: 60, washHeartbeatSeconds: 15 },
};
