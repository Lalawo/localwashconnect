"use client";
import { useEffect, useState } from "react";
import { kioskConfig } from "@/config/kiosk.config";
import { useKioskStore } from "@/store/kiosk.store";
import { useKioskContext } from "./KioskProvider";

/**
 * Bước 1: nghe camera khi kiosk đang chờ xe (và khi đang hiện kết quả, để xe khác vào thì cập nhật).
 * Tự xác nhận chỉ khi cấu hình cho phép và độ tin cậy đủ cao; mặc định khách phải bấm xác nhận để tránh nhận nhầm xe.
 */
export function useANPR() {
  const { flow } = useKioskContext();
  const status = useKioskStore((s) => s.status);
  const vehicle = useKioskStore((s) => s.vehicle);
  const listening = status === "IDLE" || status === "VEHICLE_DETECTED" || status === "ANPR_FAILED";

  useEffect(() => {
    if (!listening) return;
    return flow.watchAnpr();
  }, [listening, flow]);

  const canAuto =
    status === "VEHICLE_DETECTED" &&
    !!vehicle &&
    vehicle.source === "ANPR" &&
    vehicle.vehicleType !== "UNKNOWN" &&
    vehicle.confidence >= kioskConfig.anpr.autoConfirmThreshold;
  const [autoLeft, setAutoLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!canAuto) {
      setAutoLeft(null);
      return;
    }
    let left = kioskConfig.anpr.autoConfirmSeconds;
    setAutoLeft(left);
    const id = setInterval(() => {
      left -= 1;
      setAutoLeft(left);
      if (left <= 0) {
        clearInterval(id);
        void flow.confirmVehicle();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [canAuto, vehicle?.detectedAt, flow]);

  return {
    autoConfirmIn: autoLeft,
    lowConfidence: !!vehicle && vehicle.source === "ANPR" && vehicle.confidence < kioskConfig.anpr.confidenceThreshold,
  };
}
