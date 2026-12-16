"use client";
import { useEffect, useState } from "react";
import { kioskConfig } from "@/config/kiosk.config";
import { kioskStore, useKioskStore } from "@/store/kiosk.store";
import { useKioskContext } from "./KioskProvider";
import { useANPR } from "./useANPR";
import { usePayment } from "./usePayment";
import { useWashController } from "./useWashController";

/**
 * Điều phối toàn phiên kiosk: gắn các hook nghiệp vụ, bộ đếm bỏ dở giao dịch và tự trở về màn hình chờ.
 * Gọi một lần ở trang /kiosk; các màn hình con đọc store và gọi `flow` để gửi ý định của khách.
 */
export function useKiosk() {
  const { flow, services } = useKioskContext();
  const anpr = useANPR();
  const payment = usePayment();
  useWashController();

  const status = useKioskStore((s) => s.status);
  const step = useKioskStore((s) => s.currentStep);
  const [resetIn, setResetIn] = useState<number | null>(null);

  // Màn hoàn thành / lỗi: đếm ngược rồi về màn hình chờ xe tiếp theo.
  useEffect(() => {
    const secs = step === "COMPLETED" ? kioskConfig.timeouts.completedResetSeconds : step === "ERROR" ? kioskConfig.timeouts.errorResetSeconds : 0;
    if (!secs) {
      setResetIn(null);
      return;
    }
    let left = secs;
    setResetIn(left);
    const id = setInterval(() => {
      left -= 1;
      setResetIn(left);
      if (left <= 0) {
        clearInterval(id);
        flow.reset();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [step, status, flow]);

  // Khách bỏ dở ở bước 1-2 (chưa có tiền): về màn hình chờ sau idleSeconds không chạm.
  useEffect(() => {
    if (status !== "VEHICLE_DETECTED" && status !== "VEHICLE_CONFIRMED" && status !== "SERVICE_SELECTED") return;
    const id = setInterval(() => {
      if (Date.now() - kioskStore.getState().lastInteractionAt > kioskConfig.timeouts.idleSeconds * 1000) flow.reset();
    }, 1000);
    return () => clearInterval(id);
  }, [status, flow]);

  return { flow, services, status, step, resetIn, anpr, payment, demo: services.demo };
}
