"use client";
import { useEffect } from "react";
import { useKioskStore } from "@/store/kiosk.store";
import { useKioskContext } from "./KioskProvider";

/**
 * Bước 4: khi platform xác nhận đã thanh toán thì gửi lệnh chạy chương trình (một lần) và theo dõi trạng thái MCU.
 * Kiosk không tự đẩy thanh tiến trình: mọi con số trên màn hình rửa đến từ WashStatus của máy.
 */
export function useWashController() {
  const { flow } = useKioskContext();
  const status = useKioskStore((s) => s.status);

  useEffect(() => {
    if (status === "PAYMENT_CONFIRMED") void flow.startWash();
  }, [status, flow]);
}
